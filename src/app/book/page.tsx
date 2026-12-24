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
import { BookingForm } from "@/booking/booking-form";
import { BookingShell } from "@/booking/booking-shell";
import { fillTokens } from "@/booking/fill-tokens";
import { NoChoiceGuard } from "@/booking/no-choice-guard";
import { formatPrice, priceIncludingGst } from "@/booking/price";
import {
  SESSION_ERROR_ID,
  SessionPicker,
  sessionErrorText,
  type SessionCard,
} from "@/booking/session-picker";
import { generateSlots } from "@/booking/slots";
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

const slotLabel = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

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

/// The page title carries the step 1 message, so a screen reader hears it first
/// even without scripts (spec 0006, AC-2).
export async function generateMetadata({
  searchParams,
}: PageProps<"/book">): Promise<Metadata> {
  await connection();
  const view = resolveBookView(await searchParams, await loadSessions());
  const base =
    view.kind === "choose" && view.error
      ? `${sessionErrorText(view.error)} · Book a session`
      : "Book a session";
  return { title: `${base} · ${TITLE_SUFFIX}` };
}

/// The booking form for the chosen session. The slots depend on the current
/// time, which is fine here: the page is rendered per request (`instant = false`).
function Slots({ session }: { session: BookableSession }) {
  const slots = generateSlots(new Date(), session.durationMinutes).map(
    (slot) => ({
      value: slot.startsAt.toISOString(),
      label: slotLabel.format(slot.startsAt),
      endsAt: slot.endsAt.toISOString(),
    }),
  );
  return (
    <BookingForm
      slots={slots}
      consentVersion={CONSENT_VERSION}
      sessionTypeId={session.id}
    />
  );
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
            <p data-session-error-text>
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
        chooseMessage={snippets.chooseSessionError}
      />
    </BookingShell>
  );
}

async function BookContent({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await connection();
  const sessions = await loadSessions();
  const view = resolveBookView(await searchParams, sessions);

  if (view.kind === "closed") {
    // Not a 500: a calm message, and an error in the log for the owner (AC-10).
    log.error("no bookable session type on /book");
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-6 px-5 py-16">
        <h1 className="text-heading-1 font-serif">
          {snippets.bookStepTimeHeading}
        </h1>
        <p>{snippets.bookingClosed}</p>
        <CrisisNotice />
      </div>
    );
  }

  if (view.kind === "time") {
    return (
      <BookingShell step={2} backHref={`/book?session=${view.session.id}`}>
        <div className="flex flex-col gap-8 px-5 pb-10">
          <h1 className="text-heading-1 font-serif">
            {snippets.bookStepTimeHeading}
          </h1>
          <CrisisNotice />
          <Slots session={view.session} />
        </div>
      </BookingShell>
    );
  }

  return (
    <StepOne
      sessions={sessions}
      selectedId={view.selectedId}
      error={view.error}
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
/// nothing is stored. Taken slots stay listed on purpose: the database rejects a
/// second attempt, which the e2e run checks.
export default function BookPage({ searchParams }: PageProps<"/book">) {
  return <BookContent searchParams={searchParams} />;
}
