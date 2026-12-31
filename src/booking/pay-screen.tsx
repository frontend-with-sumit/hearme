"use client";

import { Timer } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { snippets } from "@/legal/content/snippets";

import { startPaymentAction } from "./actions";
import { loadCheckoutScript } from "./checkout-script";
import { fillTokens } from "./fill-tokens";
import {
  RESYNC_EVERY_MS,
  announcementFor,
  browserPhase,
  formatClock,
  laterPhase,
  secondsLeft,
  serverPhase,
  type Announcement,
  type PayPhase,
} from "./pay-window";
import { StatusRefresher } from "./status-refresher";

/// The live part of the step 4 screen (spec 0009, AC-3 to AC-8, AC-12): the
/// hold timer, the Pay button and the paths around it. The order summary comes
/// in as `children`, rendered on the server, so the first name never passes
/// through this component's props. The countdown is a display only: the server's
/// number (milliseconds left by the database clock) is the authority, the browser
/// counts between server numbers on a monotonic clock, and a fresh server number
/// is always taken. The view only moves forward.

export type PayScreenProps = {
  joinToken: string;
  keyId: string;
  /// Milliseconds left on the hold by the database clock, at render.
  remainingMs: number;
  /// The booked start in IST, as "4:30 PM".
  timeText: string;
  /// The end of the hold in IST, as "16:32", for the no script card.
  untilText: string;
  /// "Pay ₹1,600".
  payLabel: string;
  /// The refund line, hours already filled in.
  refundLine: string;
  pickAnotherHref: string;
  /// What to show when the hold ends in the browser, rendered on the server.
  endedView: ReactNode;
  /// Said when the page stops refreshing in the ended view.
  endedGiveUp: string;
  /// The order summary and the secure checkout row.
  children: ReactNode;
};

const ANNOUNCEMENTS: Record<Announcement, string> = {
  TWO_MINUTES: snippets.payAnnounceTwoMinutes,
  CUTOFF: snippets.payAnnounceCutoff,
  ENDED: snippets.payAnnounceEnded,
};

const TICK_MS = 250;

// Razorpay needs a literal colour, so read the --primary token at press time.
const primaryColor = (): string =>
  getComputedStyle(document.documentElement)
    .getPropertyValue("--primary")
    .trim() || "currentColor";

const subscribeNothing = () => () => undefined;

export function PayScreen(props: PayScreenProps) {
  const { joinToken, keyId, remainingMs: serverMs } = props;
  const router = useRouter();
  const mounted = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );

  // The server number and when the browser got it, on the monotonic clock.
  const base = useRef({ ms: serverMs, at: 0 });
  const lastRaw = useRef(serverMs);
  const [remainingMs, setRemainingMs] = useState(serverMs);
  const [phase, setPhase] = useState<PayPhase>(() =>
    laterPhase(serverPhase(serverMs), browserPhase(serverMs)),
  );
  const [announcement, setAnnouncement] = useState<Announcement | undefined>();

  const [pressing, setPressing] = useState(false);
  const [windowOpen, setWindowOpen] = useState(false);
  const [problem, setProblem] = useState<
    "RETRY" | "SCRIPT" | "FAILED" | undefined
  >();
  // A `payment.failed` event that happened in the open window. Shown only once
  // the window is dismissed, and dropped by a later success.
  const failureInWindow = useRef(false);

  /// Takes a number from the server: restarts the monotonic count from it and
  /// says the latest moment it jumped past. The phase never moves back.
  const take = useCallback((ms: number) => {
    base.current = { ms, at: performance.now() };
    const note = announcementFor(lastRaw.current, ms);
    lastRaw.current = ms;
    if (note) setAnnouncement(note);
    setRemainingMs(ms);
    setPhase((before) =>
      laterPhase(before, laterPhase(serverPhase(ms), browserPhase(ms))),
    );
  }, []);

  // A fresh server number (first render, or after any refresh).
  useEffect(() => {
    take(serverMs);
  }, [serverMs, take]);

  // The countdown between server numbers.
  useEffect(() => {
    const timer = setInterval(() => {
      const ms = base.current.ms - (performance.now() - base.current.at);
      const note = announcementFor(lastRaw.current, ms);
      lastRaw.current = ms;
      if (note) setAnnouncement(note);
      setRemainingMs((before) =>
        secondsLeft(before) === secondsLeft(ms) ? before : ms,
      );
      setPhase((before) => laterPhase(before, browserPhase(ms)));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, []);

  // Ask the server again when the tab comes back (a sleeping device pauses a
  // monotonic clock) and on a named interval while waiting.
  useEffect(() => {
    const refresh = () => router.refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", refresh);
    const timer = setInterval(refresh, RESYNC_EVERY_MS);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", refresh);
      clearInterval(timer);
    };
  }, [router]);

  const press = useCallback(async () => {
    setPressing(true);
    setProblem(undefined);
    failureInWindow.current = false;
    const Razorpay = await loadCheckoutScript().catch(() => undefined);
    if (!Razorpay) {
      setPressing(false);
      setProblem("SCRIPT");
      return;
    }
    // Every press asks the server, even when an order exists: it enforces the
    // real cutoff. A rejected call (network failure, crash) is a refusal.
    const result = await startPaymentAction(joinToken).catch(() => undefined);
    if (!result?.ok) {
      setPressing(false);
      if (result?.error.kind === "PAY_CUTOFF") {
        setPhase((before) => laterPhase(before, "PAY_CLOSED"));
      } else {
        setProblem("RETRY");
      }
      router.refresh();
      return;
    }
    // The server's number, not the browser's, sets the window's timeout.
    take(result.value.secondsLeft * 1000);
    const checkout = new Razorpay({
      key: keyId,
      order_id: result.value.orderId,
      name: "HearMe",
      timeout: result.value.secondsLeft,
      theme: { color: primaryColor() },
      // Navigation only: the verified webhook is what confirms a booking.
      handler: () => {
        failureInWindow.current = false;
        router.replace(`/booking/${joinToken}?paid=1`);
      },
      modal: {
        ondismiss: () => {
          setWindowOpen(false);
          setPressing(false);
          if (failureInWindow.current) {
            failureInWindow.current = false;
            setProblem("FAILED");
          }
        },
      },
    });
    checkout.on("payment.failed", () => {
      failureInWindow.current = true;
    });
    setWindowOpen(true);
    checkout.open();
  }, [joinToken, keyId, router, take]);

  // One polite region, first in every view. It stays the same element when the
  // screen swaps to the ended view at zero, so a screen reader reads "The hold
  // has ended." (AC-12). A region that is mounted together with its text is
  // often not announced, which is why it must not live inside a view that goes.
  const liveRegion = (
    <p role="status" className="sr-only">
      {announcement ? ANNOUNCEMENTS[announcement] : ""}
    </p>
  );

  if (phase === "ENDED") {
    return (
      <>
        {liveRegion}
        {props.endedView}
        <StatusRefresher giveUpMessage={props.endedGiveUp} />
      </>
    );
  }

  const closed = phase === "PAY_CLOSED";
  return (
    <>
      {liveRegion}
      <div className="flex flex-1 flex-col gap-5 px-5 pt-1.5">
        <h1 className="text-heading-1 font-serif text-[2rem] leading-[1.1]">
          {snippets.payStepHeading}
        </h1>
        <div className="bg-secondary text-secondary-foreground rounded-card flex items-center gap-3 px-4 py-3.5">
          <Icon icon={Timer} size={22} className="shrink-0" />
          <div className="text-[0.875rem] leading-[1.4]">
            <noscript
              dangerouslySetInnerHTML={{
                __html: `<p>${escape(
                  fillTokens(snippets.payHoldTimerStatic, {
                    time: props.timeText,
                    until: props.untilText,
                  }),
                )}</p>`,
              }}
            />
            {mounted ? (
              <>
                <p className="sr-only">
                  {fillTokens(snippets.payHoldTimerSr, {
                    time: props.timeText,
                  })}
                </p>
                <p aria-hidden="true">
                  {fillTokens(snippets.payHoldTimer, {
                    time: props.timeText,
                    remaining: formatClock(remainingMs),
                  })}
                </p>
              </>
            ) : undefined}
          </div>
        </div>
        {props.children}
      </div>
      <div className="mt-auto flex flex-col gap-2.5 px-5 pt-3.5 pb-6">
        <div role="status" className="flex flex-col gap-2.5 empty:hidden">
          {closed ? (
            <Alert tone="warning">
              <span className="flex flex-col gap-1">
                <span>{snippets.payClosedMessage}</span>
                <a
                  href={props.pickAnotherHref}
                  className="touch-target text-primary hover:text-primary-hover inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                >
                  {snippets.payPickAnotherTime}
                </a>
              </span>
            </Alert>
          ) : undefined}
          {problem === "RETRY" ? (
            <Alert tone="warning">{snippets.payRetryMessage}</Alert>
          ) : undefined}
          {problem === "SCRIPT" ? (
            <Alert tone="warning">{snippets.payScriptFailed}</Alert>
          ) : undefined}
          {problem === "FAILED" ? (
            <Alert tone="warning">{snippets.payFailedMessage}</Alert>
          ) : undefined}
        </div>
        <Button
          size="lg"
          className="w-full"
          onClick={() => void press()}
          disabled={closed}
          loading={pressing || windowOpen}
        >
          {problem === "SCRIPT" || problem === "RETRY"
            ? snippets.payRetryButton
            : props.payLabel}
        </Button>
        <p className="text-muted-foreground text-center text-[0.8125rem] leading-[1.45]">
          {props.refundLine}
        </p>
      </div>
    </>
  );
}

// The noscript markup is a string, so the copy is escaped into it.
const escape = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
