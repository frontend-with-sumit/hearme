import type { PrismaClient } from "../generated/prisma/client";
import { decryptField, type Envelope } from "./../shared/encryption";
import { log } from "../shared/logger";
import type { CalendarProvider } from "../shared/calendar/calendar-provider";
import type { EmailProvider } from "../shared/email/email-provider";
import { renderConfirmationEmail } from "./confirmation-email";

/// The two steps behind `booking/confirmed` (spec 0004, AC-10 to AC-12), as plain
/// functions with injected adapters so tests can stub them. The Inngest
/// function only wires them into step.run. A calendar or email failure never
/// changes Booking.status.

/// Inngest retries per step; the attempt numbered CALENDAR_RETRIES is the last.
export const CALENDAR_RETRIES = 3;

export type ConfirmDeps = {
  db: PrismaClient;
  calendar: CalendarProvider;
  email: EmailProvider;
  fromEmail: string;
  appBaseUrl: string;
  now: () => Date;
};

export type CalendarStepResult =
  | { kind: "SYNCED"; meetLink: string }
  | { kind: "FAILED" }
  /// A retryable error with attempts left: the caller throws so Inngest retries.
  | { kind: "RETRY"; message: string };

async function readRange(
  db: PrismaClient,
  bookingId: string,
): Promise<{ startsAt: Date; endsAt: Date }> {
  const [range] = await db.$queryRaw<{ startsAt: Date; endsAt: Date }[]>`
    SELECT lower("timeRange") AS "startsAt", upper("timeRange") AS "endsAt"
    FROM "Booking" WHERE "id" = ${bookingId}
  `;
  if (!range) {
    throw new Error("Booking not found");
  }
  return range;
}

/// Step 1: create the calendar event and store the result. Idempotent: an
/// already SYNCED booking returns at once, and the event id is derived from the
/// booking id.
export async function calendarStep(
  bookingId: string,
  deps: ConfirmDeps,
  isLastAttempt: boolean,
): Promise<CalendarStepResult> {
  try {
    return await runCalendar(bookingId, deps, isLastAttempt);
  } catch (error) {
    // An unexpected throw must not stop the email on the last attempt (AC-11):
    // record the failure and return it as a value. Earlier attempts retry.
    if (!isLastAttempt) {
      throw error;
    }
    const message =
      error instanceof Error ? error.message : "Calendar step failed";
    return recordFailure(deps, bookingId, message, "unexpected");
  }
}

async function runCalendar(
  bookingId: string,
  deps: ConfirmDeps,
  isLastAttempt: boolean,
): Promise<CalendarStepResult> {
  const { db } = deps;
  const booking = await db.booking.findUniqueOrThrow({
    where: { id: bookingId },
  });
  if (booking.calendarSyncStatus === "SYNCED" && booking.meetLink) {
    return { kind: "SYNCED", meetLink: booking.meetLink };
  }
  if (!booking.clientName) {
    return recordFailure(deps, bookingId, "Contact details were erased");
  }
  const { startsAt, endsAt } = await readRange(db, bookingId);
  const name = decryptField(
    booking.clientName as Envelope,
    bookingId,
    "clientName",
  );

  const result = await deps.calendar.createEvent({
    eventId: bookingId.replaceAll("-", ""),
    meetRequestId: bookingId,
    title: `HearMe session with ${name}`,
    startsAt,
    endsAt,
  });

  if (result.ok) {
    await db.booking.update({
      where: { id: bookingId },
      data: {
        calendarEventId: result.value.eventId,
        meetLink: result.value.meetLink,
        calendarSyncStatus: "SYNCED",
        calendarSyncError: null,
        lastSyncAttemptAt: deps.now(),
      },
    });
    return { kind: "SYNCED", meetLink: result.value.meetLink };
  }
  if (result.error.kind === "RETRYABLE" && !isLastAttempt) {
    await db.booking.update({
      where: { id: bookingId },
      data: { lastSyncAttemptAt: deps.now() },
    });
    return { kind: "RETRY", message: result.error.message };
  }
  // Terminal, or out of retries: record it and let the email step still run.
  return recordFailure(
    deps,
    bookingId,
    result.error.message,
    result.error.code,
  );
}

async function recordFailure(
  deps: ConfirmDeps,
  bookingId: string,
  message: string,
  code?: string,
): Promise<CalendarStepResult> {
  await deps.db.booking.update({
    where: { id: bookingId },
    data: {
      calendarSyncStatus: "FAILED",
      calendarSyncError: code ? `${code}: ${message}` : message,
      lastSyncAttemptAt: deps.now(),
    },
  });
  log.error("calendar sync failed", { bookingId, code });
  return { kind: "FAILED" };
}

export type EmailStepResult =
  | { kind: "SENT" }
  | { kind: "SKIPPED" }
  | { kind: "FAILED" }
  | { kind: "RETRY"; message: string };

/// Step 2: send the confirmation email once. The EmailLog row (QUEUED, then
/// SENT) and the Resend idempotency key share the same key, so a retry after a
/// send neither emails twice nor changes the payload. The body comes from
/// stored columns only, never from a live calendar read.
export async function emailStep(
  bookingId: string,
  deps: ConfirmDeps,
  isLastAttempt = false,
): Promise<EmailStepResult> {
  try {
    return await sendConfirmationEmail(bookingId, deps, isLastAttempt);
  } catch (error) {
    if (!isLastAttempt) {
      // Earlier attempts: let Inngest retry the step.
      throw error;
    }
    // Out of retries: turn the throw into a recorded value, so the row never
    // stays QUEUED with no trace. Best effort, the log below is the fallback.
    await deps.db.emailLog
      .updateMany({
        where: {
          bookingId,
          emailType: "CONFIRMATION",
          status: { not: "SENT" },
        },
        data: { status: "FAILED" },
      })
      .catch(() => undefined);
    log.error("confirmation email step threw on the last attempt", {
      bookingId,
    });
    return { kind: "FAILED" };
  }
}

async function sendConfirmationEmail(
  bookingId: string,
  deps: ConfirmDeps,
  isLastAttempt: boolean,
): Promise<EmailStepResult> {
  const { db } = deps;
  const booking = await db.booking.findUniqueOrThrow({
    where: { id: bookingId },
  });
  if (booking.status !== "CONFIRMED" || !booking.clientEmail) {
    return { kind: "SKIPPED" };
  }
  const key = `CONFIRMATION:${bookingId}:${booking.rescheduleCount}`;
  const log_ = await db.emailLog.upsert({
    where: { idempotencyKey: key },
    create: {
      bookingId,
      emailType: "CONFIRMATION",
      idempotencyKey: key,
      status: "QUEUED",
    },
    update: {},
  });
  if (log_.status === "SENT") {
    return { kind: "SKIPPED" };
  }

  const { startsAt } = await readRange(db, bookingId);
  const { subject, text } = renderConfirmationEmail({
    startsAt,
    timeZone: booking.timeZone,
    meetLink:
      booking.calendarSyncStatus === "SYNCED" && booking.meetLink
        ? booking.meetLink
        : undefined,
    statusUrl: `${deps.appBaseUrl}/booking/${booking.joinToken}`,
    termsUrl: `${deps.appBaseUrl}/terms`,
  });
  const to = decryptField(
    booking.clientEmail as Envelope,
    bookingId,
    "clientEmail",
  );

  const sent = await deps.email.send(
    { from: deps.fromEmail, to, subject, text },
    key,
  );
  if (sent.ok) {
    await db.emailLog.update({
      where: { idempotencyKey: key },
      data: {
        status: "SENT",
        sentAt: deps.now(),
        providerMessageId: sent.value.messageId,
      },
    });
    return { kind: "SENT" };
  }
  if (sent.error.kind === "RETRYABLE" && !isLastAttempt) {
    return { kind: "RETRY", message: sent.error.message };
  }
  // Terminal, or out of retries: mark it so a person can see it.
  await db.emailLog.update({
    where: { idempotencyKey: key },
    data: { status: "FAILED" },
  });
  log.error("confirmation email failed", { bookingId, code: sent.error.code });
  return { kind: "FAILED" };
}
