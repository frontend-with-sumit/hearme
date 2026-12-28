import type { Metadata } from "next";
import { connection } from "next/server";
import { cache } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  resolveBookView,
  type BookableSession,
  type SearchParams,
} from "@/booking/book-view";
import {
  alertText,
  DatePicker,
  TIME_ERROR_ID,
  TIME_FIELDSET_ID,
  TIME_FORM_ID,
} from "@/booking/date-picker";
import { dateInZone, dayHeading, timeLabel } from "@/booking/calendar-view";
import { withoutBooking } from "@/booking/availability";
import { loadPageAvailability } from "@/booking/load-availability";
import { loadHoldState, ownHoldIdFor } from "@/booking/own-hold";
import { parseStepTwoParams } from "@/booking/step-two-params";
import {
  bookHref,
  resolveStepView,
  type StepView,
} from "@/booking/step-two-view";
import { IST_ZONE } from "@/booking/time-zone";
import { ZoneDetect } from "@/booking/zone-detect";
import { BookingForm } from "@/booking/booking-form";
import { BookingShell } from "@/booking/booking-shell";
import { fillTokens } from "@/booking/fill-tokens";
import { NoChoiceGuard } from "@/booking/no-choice-guard";
import { formatPrice, priceIncludingGst } from "@/booking/price";
import {
  SESSION_ERROR_ID,
  SESSION_FIELDSET_ID,
  SessionPicker,
  sessionErrorText,
  type SessionCard,
} from "@/booking/session-picker";
import { CONSENT_VERSION, REFUND_WINDOW_HOURS } from "@/legal/content";
import { snippets } from "@/legal/content/snippets";
import { CrisisNotice } from "@/legal/crisis-notice";
import { getDb } from "@/shared/db";
import { log } from "@/shared/logger";
import { Check } from "lucide-react";
import { Icon } from "@/components/ui/icon";

const FORM_ID = "choose-session";
const HEADING_ID = "book-heading";
const TITLE_SUFFIX = "HearMe";

/// The bookable sessions in card order. Cached per request so the page and its
/// title read the table once.
const loadSessions = cache(async (): Promise<BookableSession[]> =>
  getDb().sessionType.findMany({
    where: { isBookable: true },
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      name: true,
      tagline: true,
      durationMinutes: true,
      priceInPaise: true,
      gstRatePercent: true,
    },
  }),
);

/// "30 minutes · one thing off your chest", or just "30 minutes" with no tagline.
const lengthLine = (session: BookableSession): string => {
  const length = fillTokens(snippets.sessionLength, {
    minutes: session.durationMinutes,
  });
  return session.tagline ? `${length} · ${session.tagline}` : length;
};

const toCard = (session: BookableSession): SessionCard => ({
  id: session.id,
  name: session.name,
  lengthLine: lengthLine(session),
  // The same function that sets the Razorpay Order amount (spec 0006, AC-6).
  priceText: formatPrice(
    priceIncludingGst(session.priceInPaise, session.gstRatePercent),
  ),
});

/// Everything the page and its title need: the bookable sessions, the step 1
/// view, and for steps 2 and 3 the step view worked out by one pure function.
/// Both the page and `generateMetadata` call this, so they always agree, and the
/// loads are cached per request (spec 0007, AC-10).
async function resolveScreen(searchParams: Promise<SearchParams>) {
  const sessions = await loadSessions();
  const params = await searchParams;
  const view = resolveBookView(params, sessions);
  if (view.kind !== "time" && view.kind !== "details") {
    return {
      sessions,
      view,
      step: undefined,
      hold: undefined,
      paidJoinToken: undefined,
    };
  }
  const longest = Math.max(...sessions.map((s) => s.durationMinutes));
  const loaded = await loadPageAvailability(longest);
  // The visitor's own hold never makes their own time look taken (spec 0008, AC-5).
  const parsedParams = parseStepTwoParams(params);
  const hold = parsedParams.hold;
  const holdState = hold
    ? await loadHoldState(hold, loaded.now.getTime())
    : undefined;
  const step = resolveStepView({
    params,
    step: view.kind,
    durationMinutes: view.session.durationMinutes,
    now: loaded.now,
    settings: loaded.settings.ok ? loaded.settings.value : undefined,
    bookings: withoutBooking(
      loaded.bookings,
      ownHoldIdFor(holdState, view.session.id, parsedParams.slot),
    ),
  });
  return {
    sessions,
    view,
    step,
    hold,
    paidJoinToken: holdState?.kind === "PAID" ? holdState.joinToken : undefined,
    settingsError: loaded.settings.ok ? undefined : loaded.settings.error,
  };
}

/// The title names the page the visitor is on (WCAG 2.4.2): the step 2 title,
/// with any alert first, only on the date and time screen; the step 3 heading,
/// the closed wording or the no times wording on the others.
function pageTitle(
  view: Awaited<ReturnType<typeof resolveScreen>>["view"],
  step: Awaited<ReturnType<typeof resolveScreen>>["step"],
): string {
  if (view.kind === "closed") return snippets.bookingClosed;
  if (view.kind === "choose") {
    return view.error
      ? `${sessionErrorText(view.error)} · Book a session`
      : "Book a session";
  }
  if (!step) return "Book a session";
  switch (step.kind) {
    case "notOpen":
      return snippets.bookingClosed;
    case "noTimes":
      return fillTokens(snippets.noTimesOpen, { days: step.days });
    case "details":
      return snippets.detailsStepHeading;
    case "time":
      return step.alert
        ? `${alertText(step.alert)} · ${snippets.stepTwoTitle}`
        : snippets.stepTwoTitle;
  }
}

/// The page title carries the first message, so a screen reader hears it first
/// even without scripts (spec 0006, AC-2; spec 0007, AC-6).
export async function generateMetadata({
  searchParams,
}: PageProps<"/book">): Promise<Metadata> {
  await connection();
  const { view, step } = await resolveScreen(searchParams);
  const base = pageTitle(view, step);
  return { title: `${base} · ${TITLE_SUFFIX}` };
}

const ticks = [
  snippets.tickMeet,
  snippets.tickAge,
  fillTokens(snippets.tickRefund, { hours: REFUND_WINDOW_HOURS }),
];

function StepOne({
  sessions,
  selectedId,
  error,
}: {
  sessions: readonly BookableSession[];
  selectedId: string | undefined;
  error: "choose" | "unavailable" | undefined;
}) {
  return (
    <BookingShell step={1} backHref="/">
      <form
        id={FORM_ID}
        method="get"
        action="/book"
        className="flex flex-1 flex-col"
      >
        <input type="hidden" name="step" value="time" />
        <div className="flex flex-col gap-5 px-5 pt-1.5">
          {/* Always rendered, hidden until needed, so the script can show it. */}
          <Alert
            id={SESSION_ERROR_ID}
            tone="danger"
            tabIndex={-1}
            hidden={error === undefined}
          >
            <p data-choice-error-text>
              {error ? sessionErrorText(error) : snippets.chooseSessionError}
            </p>
          </Alert>
          <div className="flex flex-col gap-2">
            <h1
              id={HEADING_ID}
              className="text-heading-1 font-serif text-[2.125rem]"
            >
              {snippets.bookStepQuestion}
            </h1>
            <p className="text-muted-foreground text-[0.9375rem] leading-normal">
              {snippets.bookStepHint}
            </p>
          </div>
          <CrisisNotice />
          <SessionPicker
            cards={sessions.map(toCard)}
            selectedId={selectedId}
            invalid={error !== undefined}
            headingId={HEADING_ID}
          />
          <section
            aria-labelledby="before-you-book"
            className="bg-card rounded-card flex flex-col gap-3 p-[18px]"
          >
            <h2
              id="before-you-book"
              className="text-eyebrow text-primary uppercase"
            >
              {snippets.beforeYouBookLabel}
            </h2>
            <p className="text-body-small leading-[1.55]">
              {snippets.whatThisIs}
            </p>
            <p className="text-body-small text-muted-foreground leading-[1.55]">
              {snippets.whatItIsnt}
            </p>
            <a
              href="/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="touch-target text-primary hover:text-primary-hover text-body-small inline-flex min-h-11 items-center self-start font-semibold underline underline-offset-4"
            >
              {snippets.plainTermsLink}
              <span className="sr-only"> {snippets.opensInNewTab}</span>
            </a>
          </section>
          <ul className="flex flex-col gap-2.5 px-1">
            {ticks.map((tick) => (
              <li key={tick} className="flex items-start gap-2.5">
                <Icon icon={Check} size={16} className="text-primary mt-0.5" />
                <span className="text-body-small leading-[1.45]">{tick}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-auto px-5 pt-3.5 pb-6">
          <Button type="submit" size="lg" className="w-full">
            {snippets.chooseTimeButton}
          </Button>
        </div>
      </form>
      <NoChoiceGuard
        formId={FORM_ID}
        messageId={SESSION_ERROR_ID}
        fieldsetId={SESSION_FIELDSET_ID}
        inputName="session"
        chooseMessage={snippets.chooseSessionError}
      />
    </BookingShell>
  );
}

const centred = "mx-auto flex w-full max-w-xl flex-col gap-6 px-5 py-16";

/// A calm full page message (not open, no times open): never an error page.
function CalmMessage({ children }: { children: string }) {
  return (
    <div className={centred}>
      <h1 className="text-heading-1 font-serif">
        {snippets.bookStepTimeHeading}
      </h1>
      <p>{children}</p>
      <CrisisNotice />
    </div>
  );
}

/// "Thursday, 8 October · 4:30 PM" for an instant in a zone.
const whenText = (slot: Date, zone: string): string =>
  `${dayHeading(dateInZone(slot, zone))} · ${timeLabel(slot, zone, false)}`;

function StepThree({
  step,
  sessionId,
  hold,
}: {
  step: Extract<StepView, { kind: "details" }>;
  sessionId: string;
  hold: string | undefined;
}) {
  const slot = step.slot.toISOString();
  return (
    <BookingShell
      step={3}
      backHref={bookHref({
        step: "time",
        session: sessionId,
        tz: step.zone,
        slot,
        hold,
      })}
    >
      <div className="flex flex-col gap-6 px-5 pb-10">
        <h1 className="text-heading-1 font-serif">
          {snippets.detailsStepHeading}
        </h1>
        <CrisisNotice />
        <section
          aria-labelledby="chosen-time"
          className="bg-card rounded-card flex flex-col gap-1 p-[18px]"
        >
          <h2 id="chosen-time" className="text-eyebrow text-primary uppercase">
            {snippets.chosenTimeLabel}
          </h2>
          <p className="font-semibold">{whenText(step.slot, step.zone)}</p>
          <p className="text-muted-foreground text-body-small">
            {fillTokens(snippets.chosenTimeInIst, {
              time: whenText(step.slot, IST_ZONE),
            })}
          </p>
        </section>
        <BookingForm
          slotStart={slot}
          timeZone={step.zone}
          consentVersion={CONSENT_VERSION}
          sessionTypeId={sessionId}
          holdToken={hold}
        />
      </div>
    </BookingShell>
  );
}

async function BookContent({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await connection();
  const { sessions, view, step, settingsError, hold, paidJoinToken } =
    await resolveScreen(searchParams);

  if (view.kind === "closed") {
    // Not a 500: a calm message, and an error in the log for the owner (AC-10).
    log.error("no bookable session type on /book");
    return <CalmMessage>{snippets.bookingClosed}</CalmMessage>;
  }

  if ((view.kind === "time" || view.kind === "details") && step) {
    const session = view.session;
    if (step.kind === "notOpen") {
      // Field names only, never values, so the log holds no personal data.
      log.error("availability settings missing or unusable", {
        fields: settingsError?.fields ?? [],
      });
      return <CalmMessage>{snippets.bookingClosed}</CalmMessage>;
    }
    if (step.kind === "noTimes") {
      return (
        <CalmMessage>
          {fillTokens(snippets.noTimesOpen, { days: step.days })}
        </CalmMessage>
      );
    }
    if (step.kind === "details") {
      // A hold that was paid or confirmed meanwhile is not editable: show its
      // status page link instead of a form (spec 0008, AC-6).
      if (paidJoinToken) {
        return (
          <div className={centred}>
            <h1 className="text-heading-1 font-serif">
              {snippets.paidBookingHeading}
            </h1>
            <Button asChild size="lg">
              <a href={`/booking/${paidJoinToken}`}>
                {snippets.paidBookingLink}
              </a>
            </Button>
            <CrisisNotice />
          </div>
        );
      }
      return <StepThree step={step} sessionId={session.id} hold={hold} />;
    }
    return (
      <BookingShell step={2} backHref={`/book?session=${session.id}`}>
        <DatePicker
          view={step}
          sessionId={session.id}
          durationMinutes={session.durationMinutes}
          headline={snippets.stepTwoHeading}
          crisis={<CrisisNotice />}
          hold={hold}
        />
        <NoChoiceGuard
          formId={TIME_FORM_ID}
          messageId={TIME_ERROR_ID}
          fieldsetId={TIME_FIELDSET_ID}
          inputName="slot"
          chooseMessage={snippets.chooseTimeAlert}
        />
        {step.tzGiven || view.kind !== "time" ? undefined : <ZoneDetect />}
      </BookingShell>
    );
  }

  return (
    <StepOne
      sessions={sessions}
      selectedId={view.kind === "choose" ? view.selectedId : undefined}
      error={view.kind === "choose" ? view.error : undefined}
    />
  );
}

/// Allowed to block (spec 0006, AC-3): the step and the chosen session come from
/// the address, so the page is rendered per request and arrives as one document
/// instead of a static shell plus streamed pieces, which a browser with scripts
/// turned off would never reveal.
export const instant = false;

/// The one /book page (spec 0004, AC-1; spec 0006). The step and the chosen
/// session live in the address, so back, refresh and no scripts all work and
/// nothing is stored.
export default function BookPage({ searchParams }: PageProps<"/book">) {
  return <BookContent searchParams={searchParams} />;
}
