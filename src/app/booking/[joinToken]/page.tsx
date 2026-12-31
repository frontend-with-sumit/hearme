import { Lock } from "lucide-react";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { deriveBookingView } from "@/booking/booking-view";
import type { BookingView } from "@/booking/booking-view";
import { BookingShell } from "@/booking/booking-shell";
import { fillTokens } from "@/booking/fill-tokens";
import { firstName } from "@/booking/first-name";
import { formatMoneyLines, moneyLines } from "@/booking/order-summary";
import { PayScreen } from "@/booking/pay-screen";
import { bookHref } from "@/booking/step-two-view";
import { StatusRefresher } from "@/booking/status-refresher";
import { clock24In, clockIn, startIn } from "@/booking/summary-line";
import { IST_ZONE } from "@/booking/time-zone";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icon";
import { StatusBadge } from "@/components/ui/status-badge";
import { snippets } from "@/legal/content/snippets";
import { CrisisNotice } from "@/legal/crisis-notice";
import { cancellationRulesSchema } from "@/legal/policy";
import { getDb } from "@/shared/db";
import { decryptField, type Envelope } from "@/shared/encryption";
import { getEnv } from "@/shared/env";

export const metadata = {
  title: "Your session · HearMe",
  robots: { index: false },
};

const formatIn = (timeZone: string, date: Date) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);

/// What to say when the page stops refreshing, per state. Only states where an
/// email really follows get a promise. AWAITING_PAYMENT gets none: an unpaid
/// visitor is emailed nothing. HOLD_ENDED is honest about both outcomes: a late
/// payment is either confirmed (confirmation email) or refunded.
const GIVE_UP_MESSAGES: Partial<Record<BookingView["state"], string>> = {
  PROCESSING:
    "This is taking longer than usual. We will email you as soon as it is done.",
  CONFIRMED:
    "Your video link is taking longer than usual. We will email you as soon as it is ready.",
  HOLD_ENDED:
    "If you paid, we will email you once your booking is confirmed. If it cannot be booked, you will be refunded automatically.",
};

/// One booking as this page reads it, in one query so the time left comes from
/// the database clock (spec 0009, AC-3). No name, email, phone or note.
type Row = {
  id: string;
  status: "HELD" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "EXPIRED";
  calendarSyncStatus: "PENDING" | "SYNCED" | "FAILED";
  meetLink: string | null;
  timeZone: string;
  sessionTypeId: string;
  priceInPaise: number;
  gstRatePercent: number;
  startsAt: Date | string;
  holdExpiresAt: Date | string | null;
  remainingMs: number | null;
  sessionName: string;
  policyRules: unknown;
  orderAmountInPaise: number | null;
};

async function readBooking(joinToken: string): Promise<Row | undefined> {
  const [row] = await getDb().$queryRaw<Row[]>`
    SELECT b."id", b."status"::text AS "status",
           b."calendarSyncStatus"::text AS "calendarSyncStatus",
           b."meetLink", b."timeZone", b."sessionTypeId",
           b."priceInPaise", b."gstRatePercent",
           lower(b."timeRange") AS "startsAt", b."holdExpiresAt",
           (EXTRACT(EPOCH FROM (b."holdExpiresAt" - now())) * 1000)::float8 AS "remainingMs",
           st."name" AS "sessionName", cp."rules" AS "policyRules",
           (SELECT p."amountInPaise" FROM "Payment" p
             WHERE p."bookingId" = b."id" ORDER BY p."createdAt" DESC LIMIT 1) AS "orderAmountInPaise"
    FROM "Booking" b
    JOIN "SessionType" st ON st."id" = b."sessionTypeId"
    JOIN "CancellationPolicy" cp ON cp."id" = b."cancellationPolicyId"
    WHERE b."joinToken" = ${joinToken}
  `;
  return row;
}

/// The first name, decrypted on the server only for the waiting state (spec
/// 0009, AC-10). It goes into server rendered markup and nowhere else: not a
/// client prop, a log line, the title or the address. An erased name gives none.
async function readFirstName(bookingId: string): Promise<string | undefined> {
  const found = await getDb().booking.findUnique({
    where: { id: bookingId },
    select: { clientName: true },
  });
  if (!found?.clientName) return undefined;
  try {
    return (
      firstName(
        decryptField(found.clientName as Envelope, bookingId, "clientName"),
      ) || undefined
    );
  } catch {
    return undefined;
  }
}

/// The status card used for processing, hold ended, not booked and confirmed:
/// their copy and logic are unchanged (spec 0009, AC-9). It sits inside the same
/// step 4 shell.
function StatusCard({
  view,
  booking,
  startsAt,
  pickAnotherHref,
}: {
  view: BookingView;
  booking: Row;
  startsAt: Date;
  pickAnotherHref: string;
}) {
  const notBooked = view.state === "NOT_BOOKED" || view.state === "HOLD_ENDED";
  return (
    <Card radius="feature" padding="lg" className="mx-5 gap-6">
      <div className="flex flex-col gap-3">
        {view.state === "CONFIRMED" ? (
          <StatusBadge tone="success">Confirmed</StatusBadge>
        ) : notBooked ? (
          <StatusBadge tone="danger">Not booked</StatusBadge>
        ) : (
          <StatusBadge tone="warning">Processing payment</StatusBadge>
        )}
        <h1 className="text-heading-1 font-serif">
          {view.state === "CONFIRMED"
            ? "Your session is booked"
            : notBooked
              ? "This session is not booked"
              : "Almost there"}
        </h1>
      </div>

      {view.state !== "NOT_BOOKED" ? (
        <dl className="flex flex-col gap-1">
          <dt className="text-label">When</dt>
          <dd>{formatIn(IST_ZONE, startsAt)}</dd>
          {booking.timeZone !== IST_ZONE ? (
            <dd className="text-muted-foreground">
              {formatIn(booking.timeZone, startsAt)}
            </dd>
          ) : undefined}
        </dl>
      ) : undefined}

      {view.state === "PROCESSING" ? (
        <Alert tone="info">
          We are confirming your payment. This page updates by itself.
        </Alert>
      ) : undefined}

      {view.state === "HOLD_ENDED" ? (
        <Alert tone="warning">
          This hold has ended. If you already paid, this page will update by
          itself.
        </Alert>
      ) : undefined}

      {view.state === "NOT_BOOKED" ? (
        <Alert tone="warning">
          This time was not booked. If you paid, we will refund you
          automatically.
        </Alert>
      ) : undefined}

      {view.state === "CONFIRMED" ? (
        booking.meetLink ? (
          <Button asChild size="lg">
            <a href={booking.meetLink}>Join on Google Meet</a>
          </Button>
        ) : booking.calendarSyncStatus === "FAILED" ? (
          <Alert tone="warning">
            We could not create your video link yet. We will send it before your
            session.
          </Alert>
        ) : (
          <p className="text-helper text-muted-foreground">
            Your video link is being prepared.
          </p>
        )
      ) : undefined}

      {view.state === "HOLD_ENDED" ? (
        <Button asChild variant="outline" size="lg">
          <a href={pickAnotherHref}>Choose another time</a>
        </Button>
      ) : undefined}
      {view.state === "NOT_BOOKED" ? (
        <Button asChild variant="outline" size="lg">
          <a href="/book">Choose another time</a>
        </Button>
      ) : undefined}
    </Card>
  );
}

/// One row of the order summary. A row is one `div` holding its term and
/// description, so the list stays valid; the optional second line (the time in
/// the visitor's own zone) is a further description under the same term.
const SummaryRow = ({
  label,
  value,
  extra,
}: {
  label: string;
  value: string;
  extra?: string | undefined;
}) => (
  <div className="grid grid-cols-[auto_1fr] items-start gap-x-4 gap-y-0.5 text-[0.9375rem]">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="text-right font-semibold">{value}</dd>
    {extra ? (
      <dd className="text-muted-foreground col-start-2 text-right text-[0.8125rem] font-normal">
        {extra}
      </dd>
    ) : undefined}
  </div>
);

async function Status({
  params,
  searchParams,
}: {
  params: Promise<{ joinToken: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // Per request: the state changes as the webhook lands.
  await connection();
  const { joinToken } = await params;
  const query = await searchParams;

  const booking = await readBooking(joinToken);
  if (!booking) {
    notFound();
  }
  const startsAt = new Date(booking.startsAt);
  // The view follows the time left by the database clock, never `status`.
  const remainingMs = booking.remainingMs ?? undefined;
  const view = deriveBookingView({
    status: booking.status,
    remainingMs,
    calendarSyncStatus: booking.calendarSyncStatus,
    // A stray `?pay=1` means nothing here; only `?paid=1` is read.
    paidFlag: query.paid === "1",
  });

  const slot = startsAt.toISOString();
  const pickAnotherHref = bookHref({
    step: "time",
    session: booking.sessionTypeId,
    tz: booking.timeZone,
  });
  const backHref = bookHref({
    step: "details",
    session: booking.sessionTypeId,
    slot,
    tz: booking.timeZone,
    hold: joinToken,
  });

  const waiting =
    view.state === "AWAITING_PAYMENT" || view.state === "PAY_CLOSED";

  return (
    <BookingShell step={4} backHref={backHref}>
      {waiting && booking.holdExpiresAt && remainingMs !== undefined ? (
        <WaitingView
          joinToken={joinToken}
          booking={booking}
          startsAt={startsAt}
          holdExpiresAt={new Date(booking.holdExpiresAt)}
          remainingMs={remainingMs}
          backHref={pickAnotherHref}
          endedView={
            <StatusCard
              view={{ state: "HOLD_ENDED", final: false }}
              booking={booking}
              startsAt={startsAt}
              pickAnotherHref={pickAnotherHref}
            />
          }
        />
      ) : (
        <>
          <StatusCard
            view={view}
            booking={booking}
            startsAt={startsAt}
            pickAnotherHref={pickAnotherHref}
          />
          {!view.final ? (
            <StatusRefresher
              key={view.state}
              giveUpMessage={GIVE_UP_MESSAGES[view.state]}
            />
          ) : undefined}
        </>
      )}
    </BookingShell>
  );
}

/// The waiting for payment state: the real step 4 screen (spec 0009, AC-1, AC-2).
async function WaitingView({
  joinToken,
  booking,
  startsAt,
  holdExpiresAt,
  remainingMs,
  backHref: pickAnotherHref,
  endedView,
}: {
  joinToken: string;
  booking: Row;
  startsAt: Date;
  holdExpiresAt: Date;
  remainingMs: number;
  backHref: string;
  endedView: React.ReactNode;
}) {
  const name = await readFirstName(booking.id);
  const lines = moneyLines({
    priceInPaise: booking.priceInPaise,
    gstRatePercent: booking.gstRatePercent,
    orderAmountInPaise: booking.orderAmountInPaise ?? undefined,
  });
  const money = formatMoneyLines(lines);
  const rules = cancellationRulesSchema.safeParse(booking.policyRules);

  return (
    <PayScreen
      joinToken={joinToken}
      keyId={getEnv().razorpayKeyId}
      remainingMs={remainingMs}
      timeText={clockIn(startsAt, IST_ZONE)}
      untilText={clock24In(holdExpiresAt, IST_ZONE)}
      payLabel={fillTokens(snippets.payButton, { amount: money.total })}
      refundLine={
        rules.success
          ? fillTokens(snippets.payRefundLine, {
              hours: rules.data.fullRefundUntilHoursBefore,
            })
          : ""
      }
      pickAnotherHref={pickAnotherHref}
      endedView={endedView}
      endedGiveUp={GIVE_UP_MESSAGES.HOLD_ENDED ?? ""}
    >
      {/* React does not render the children of a noscript element, so the
          markup is passed as a string. The text is a fixed snippet with no
          characters that need escaping; keep it that way if the wording changes. */}
      <noscript
        dangerouslySetInnerHTML={{
          __html: `<p role="alert" class="text-helper bg-warning text-warning-foreground rounded-alert p-3.5">${snippets.payNeedsScripts}</p>`,
        }}
      />
      <Card radius="feature" padding="md" className="gap-3.5">
        <dl className="flex flex-col gap-3.5">
          <SummaryRow
            label={snippets.paySessionRow}
            value={booking.sessionName}
          />
          <SummaryRow
            label={snippets.payWhenRow}
            value={startIn(startsAt, IST_ZONE)}
            extra={
              booking.timeZone !== IST_ZONE
                ? startIn(startsAt, booking.timeZone)
                : undefined
            }
          />
          {name ? (
            <SummaryRow label={snippets.payForRow} value={name} />
          ) : undefined}
        </dl>
        <div className="bg-border h-px" aria-hidden="true" />
        <dl className="flex flex-col gap-3.5">
          <SummaryRow label={snippets.payPriceRow} value={money.price} />
          <SummaryRow
            label={fillTokens(snippets.payGstRow, {
              rate: booking.gstRatePercent,
            })}
            value={money.gst}
          />
          <div className="flex items-baseline justify-between gap-4">
            <dt className="font-semibold">{snippets.payTotalRow}</dt>
            <dd className="text-[1.625rem] font-bold">{money.total}</dd>
          </div>
        </dl>
      </Card>
      <div className="flex items-start gap-3">
        <Icon icon={Lock} size={20} className="text-muted-foreground mt-px" />
        <p className="text-muted-foreground text-[0.8125rem] leading-normal">
          {snippets.paySecureNote}
        </p>
      </div>
    </PayScreen>
  );
}

/// Allowed to block (spec 0008, AC-7): the state changes as the webhook lands,
/// so the page is rendered per request and arrives as one document, not a
/// fallback plus a streamed piece that a browser with scripts turned off would
/// never reveal. That is also what lets the "payment needs scripts" message show.
export const instant = false;

/// The booking page, step 4 (spec 0009; status states from spec 0004, AC-13).
/// Public, protected only by the unguessable join token. The first name shows in
/// the waiting state only; the email, phone and note are never read. Never writes state.
export default function BookingPage(props: PageProps<"/booking/[joinToken]">) {
  return (
    <>
      <Status params={props.params} searchParams={props.searchParams} />
      <div className="mx-auto w-full max-w-xl px-5 pb-8">
        <CrisisNotice />
      </div>
    </>
  );
}
