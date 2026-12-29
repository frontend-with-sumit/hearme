import { notFound } from "next/navigation";
import { connection } from "next/server";

import { CheckoutLauncher } from "@/booking/checkout-launcher";
import { deriveBookingView } from "@/booking/booking-view";
import type { BookingView } from "@/booking/booking-view";
import { bookHref } from "@/booking/step-two-view";
import { StatusRefresher } from "@/booking/status-refresher";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CrisisNotice } from "@/legal/crisis-notice";
import { StatusBadge } from "@/components/ui/status-badge";
import { snippets } from "@/legal/content/snippets";
import { getDb } from "@/shared/db";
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
  const db = getDb();

  // Name and email are never selected: this page must not show them.
  const booking = await db.booking.findUnique({
    where: { joinToken },
    select: {
      id: true,
      status: true,
      holdExpiresAt: true,
      calendarSyncStatus: true,
      meetLink: true,
      timeZone: true,
      sessionTypeId: true,
      payments: {
        select: { razorpayOrderId: true },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });
  if (!booking) {
    notFound();
  }
  const [range] = await db.$queryRaw<{ startsAt: Date }[]>`
    SELECT lower("timeRange") AS "startsAt" FROM "Booking" WHERE "id" = ${booking.id}
  `;

  const view = deriveBookingView({
    status: booking.status,
    holdExpiresAt: booking.holdExpiresAt ?? undefined,
    calendarSyncStatus: booking.calendarSyncStatus,
    paidFlag: query.paid === "1",
    now: new Date(),
  });
  const orderId = booking.payments[0]?.razorpayOrderId;
  const notBooked = view.state === "NOT_BOOKED" || view.state === "HOLD_ENDED";

  return (
    <Card radius="feature" padding="lg" className="gap-6">
      <div className="flex flex-col gap-3">
        {view.state === "CONFIRMED" ? (
          <StatusBadge tone="success">Confirmed</StatusBadge>
        ) : notBooked ? (
          <StatusBadge tone="danger">Not booked</StatusBadge>
        ) : (
          <StatusBadge tone="warning">
            {view.state === "PROCESSING"
              ? "Processing payment"
              : "Waiting for payment"}
          </StatusBadge>
        )}
        <h1 className="text-heading-1 font-serif">
          {view.state === "CONFIRMED"
            ? "Your session is booked"
            : notBooked
              ? "This session is not booked"
              : "Almost there"}
        </h1>
      </div>

      {view.state !== "NOT_BOOKED" && range ? (
        <dl className="flex flex-col gap-1">
          <dt className="text-label">When</dt>
          <dd>{formatIn("Asia/Kolkata", range.startsAt)}</dd>
          {booking.timeZone !== "Asia/Kolkata" ? (
            <dd className="text-muted-foreground">
              {formatIn(booking.timeZone, range.startsAt)}
            </dd>
          ) : undefined}
        </dl>
      ) : undefined}

      {view.state === "AWAITING_PAYMENT" ? (
        // React does not render the children of a noscript element, so the
        // markup is passed as a string. The text is a fixed snippet with no
        // characters that need escaping; keep it that way if the wording changes.
        <noscript
          dangerouslySetInnerHTML={{
            __html: `<p role="alert" class="text-helper bg-warning text-warning-foreground rounded-alert p-3.5">${snippets.payNeedsScripts}</p>`,
          }}
        />
      ) : undefined}

      {view.state === "AWAITING_PAYMENT" && booking.holdExpiresAt ? (
        <CheckoutLauncher
          joinToken={joinToken}
          orderId={orderId}
          keyId={getEnv().razorpayKeyId}
          holdExpiresAt={booking.holdExpiresAt.toISOString()}
          autoOpen={query.pay === "1"}
        />
      ) : undefined}

      {view.state === "AWAITING_PAYMENT" && range ? (
        <a
          href={bookHref({
            step: "details",
            session: booking.sessionTypeId,
            slot: range.startsAt.toISOString(),
            tz: booking.timeZone,
            hold: joinToken,
          })}
          className="touch-target text-primary hover:text-primary-hover inline-flex min-h-11 items-center self-start underline underline-offset-4"
        >
          {snippets.changeDetailsLink}
        </a>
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

      {notBooked ? (
        <Button asChild variant="outline" size="lg">
          <a href="/book">Choose another time</a>
        </Button>
      ) : undefined}

      {!view.final ? (
        <StatusRefresher
          key={view.state}
          giveUpMessage={GIVE_UP_MESSAGES[view.state]}
        />
      ) : undefined}
    </Card>
  );
}

/// Allowed to block (spec 0008, AC-7): the state changes as the webhook lands,
/// so the page is rendered per request and arrives as one document, not a
/// fallback plus a streamed piece that a browser with scripts turned off would
/// never reveal. That is also what lets the "payment needs scripts" message show.
export const instant = false;

/// The booking status page (spec 0004, AC-13). Public, protected only by the
/// unguessable join token; shows no name or email and never writes state.
export default function BookingPage(props: PageProps<"/booking/[joinToken]">) {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-8 px-6 py-16">
      <Status params={props.params} searchParams={props.searchParams} />
      <CrisisNotice />
    </div>
  );
}
