import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { PrismaClient } from "../generated/prisma/client";
import { CONSENT_VERSION, snippets } from "../legal/content";
import { createBookingHold } from "../shared/booking";
import { encryptField, hmacEmail } from "../shared/encryption";
import { log } from "../shared/logger";
import type { PaymentProvider } from "../shared/payments/payment-provider";
import type { Result } from "../shared/result";
import { priceIncludingGst } from "./price";
import { isOpenStart } from "./availability";
import { loadAvailability } from "./load-availability";
import { IST_ZONE, isValidTimeZone } from "./time-zone";

/// The server side of "submit the /book form" (spec 0004, AC-1 to AC-4): validate,
/// hold the slot in one insert with the encrypted contact details, create the
/// Razorpay Order and its Payment row, and free the slot again if the order
/// cannot be created. Dependencies are passed in so tests can use a fake
/// payment provider and a real database.

export type StartBookingInput = {
  /// The session type the visitor chose on step 1 (spec 0006). Only an id: the
  /// length and price are read from that row, never from the browser.
  sessionTypeId: string;
  slotStart: string;
  preferredName: string;
  email: string;
  timeZone: string;
  /// True only when the visitor ticked the "18 or over, accept the terms" box.
  consentAccepted: boolean;
  /// The consent version the form was rendered with, to detect stale terms.
  consentVersionSeen: string;
};

export type StartBookingError =
  | { kind: "INVALID_INPUT"; fieldErrors: Record<string, string> }
  | { kind: "SLOT_TAKEN" }
  /// Her hours are missing or unusable: a calm "not open" for the visitor (spec 0007, AC-8).
  | { kind: "NOT_OPEN" }
  | { kind: "PAYMENT_UNAVAILABLE" };

export type StartBookingDeps = {
  db: PrismaClient;
  payments: PaymentProvider;
  now: () => Date;
};

/// The one message for a missing, unknown or not bookable session (spec 0006, AC-5).
const SESSION_ERROR = snippets.sessionUnavailableError;

const inputSchema = z.object({
  sessionTypeId: z.uuid({ message: SESSION_ERROR }),
  slotStart: z.iso.datetime({ message: "Choose a time" }),
  preferredName: z
    .string()
    .trim()
    .min(1, "Enter the name you would like to be called")
    .max(80, "Use 80 characters or fewer"),
  email: z
    .string()
    .trim()
    .max(254, "Use 254 characters or fewer")
    .pipe(z.email("Enter a valid email address")),
  // A bad zone falls back to IST instead of blocking the booking.
  timeZone: z
    .string()
    .transform((value) => (isValidTimeZone(value) ? value : IST_ZONE)),
});

/// The consent error to show, if any (spec 0005, AC-6). A box left unticked wins
/// over a stale version, because the visitor must tick it again either way.
function consentError(input: StartBookingInput): string | undefined {
  if (!input.consentAccepted) return snippets.consentRequiredError;
  if (input.consentVersionSeen !== CONSENT_VERSION) {
    return snippets.consentOutdatedError;
  }
  return undefined;
}

/// Holds the slot and creates the payment order. On success the caller sends the
/// visitor to /booking/<joinToken>?pay=1. Consent is checked here, on the server,
/// before anything is written: no hold, order or payment row exists without it.
export async function startBooking(
  rawInput: StartBookingInput,
  deps: StartBookingDeps,
): Promise<Result<{ joinToken: string }, StartBookingError>> {
  const parsed = inputSchema.safeParse(rawInput);
  const consent = consentError(rawInput);
  if (!parsed.success || consent) {
    const fieldErrors: Record<string, string> = {
      ...(parsed.success
        ? {}
        : Object.fromEntries(
            parsed.error.issues.map((issue) => [
              // The form field is `sessionTypeId`; the error key is `session`.
              issue.path[0] === "sessionTypeId"
                ? "session"
                : String(issue.path[0]),
              issue.message,
            ]),
          )),
      ...(consent ? { consent } : {}),
    };
    return { ok: false, error: { kind: "INVALID_INPUT", fieldErrors } };
  }
  const input = parsed.data;
  const { db, payments } = deps;
  const now = deps.now();

  const sessionType = await db.sessionType.findFirst({
    where: { id: input.sessionTypeId, isBookable: true },
  });
  if (!sessionType) {
    // An unknown or retired session is something the visitor can fix by choosing
    // again; nothing has been written yet.
    return {
      ok: false,
      error: {
        kind: "INVALID_INPUT",
        fieldErrors: { session: SESSION_ERROR },
      },
    };
  }
  const policy = await db.cancellationPolicy.findFirst({
    where: { effectiveFrom: { lte: now } },
    orderBy: { effectiveFrom: "desc" },
  });
  if (!policy) {
    // Missing seed data is a setup error, not something a visitor can fix.
    throw new Error("Seed data is missing: run the database seed");
  }

  // The same loaded data and the same pure function the step 2 page uses, so
  // the page never offers a time this check would refuse (spec 0007, AC-8).
  const availability = await loadAvailability(
    db,
    now,
    sessionType.durationMinutes,
  );
  if (
    !availability.settings.ok ||
    availability.holdLengthMinutes === undefined
  ) {
    log.error("availability settings missing or unusable", {
      fields: availability.settings.ok
        ? []
        : availability.settings.error.fields,
    });
    return { ok: false, error: { kind: "NOT_OPEN" } };
  }
  const startsAt = new Date(input.slotStart);
  const open = isOpenStart(
    {
      now,
      durationMinutes: sessionType.durationMinutes,
      settings: availability.settings.value,
      bookings: availability.bookings,
      busyBlocks: [],
    },
    startsAt,
  );
  if (!open) {
    return { ok: false, error: { kind: "SLOT_TAKEN" } };
  }
  const endsAt = new Date(
    startsAt.getTime() + sessionType.durationMinutes * 60_000,
  );

  // The amount charged: the same function the step 1 cards use (spec 0006, AC-6).
  const totalInPaise = priceIncludingGst(
    sessionType.priceInPaise,
    sessionType.gstRatePercent,
  );
  const bookingId = randomUUID();
  const hold = await createBookingHold(
    {
      id: bookingId,
      clientName: encryptField(input.preferredName, bookingId, "clientName"),
      clientEmail: encryptField(input.email, bookingId, "clientEmail"),
      emailLookupHmac: hmacEmail(input.email),
      sessionTypeId: sessionType.id,
      cancellationPolicyId: policy.id,
      priceInPaise: sessionType.priceInPaise,
      gstRatePercent: sessionType.gstRatePercent,
      timeZone: input.timeZone,
      consentVersion: CONSENT_VERSION,
      startsAt,
      endsAt,
      holdExpiresAt: new Date(
        now.getTime() + availability.holdLengthMinutes * 60_000,
      ),
    },
    db,
  );
  if (!hold.ok) {
    if (hold.error.kind === "SLOT_TAKEN") {
      return { ok: false, error: { kind: "SLOT_TAKEN" } };
    }
    throw new Error("Generated slot has an invalid range");
  }

  const order = await payments.createOrder(
    {
      amountInPaise: totalInPaise,
      currency: "INR",
      receipt: bookingId,
    },
    `order-${bookingId}`,
  );
  if (!order.ok) {
    // Free the slot at once instead of leaving it held for the full hold time.
    // If even that fails the hold simply expires on its own, so never let it
    // turn a clean "payment unavailable" answer into a thrown error.
    await db.booking
      .update({
        where: { id: bookingId },
        data: { status: "CANCELLED", cancelledBy: "SYSTEM", cancelledAt: now },
      })
      .catch(() => undefined);
    log.warn("order creation failed, hold cancelled", {
      bookingId,
      kind: order.error.kind,
      code: order.error.code,
    });
    return { ok: false, error: { kind: "PAYMENT_UNAVAILABLE" } };
  }

  try {
    await db.payment.create({
      data: {
        bookingId,
        razorpayOrderId: order.value.orderId,
        amountInPaise: totalInPaise,
        status: "CREATED",
        idempotencyKey: `order-${bookingId}`,
      },
    });
  } catch {
    // The order exists but cannot be paid for: free the slot, like an order failure.
    await db.booking
      .update({
        where: { id: bookingId },
        data: { status: "CANCELLED", cancelledBy: "SYSTEM", cancelledAt: now },
      })
      .catch(() => undefined);
    log.error("payment row not saved, hold cancelled", { bookingId });
    return { ok: false, error: { kind: "PAYMENT_UNAVAILABLE" } };
  }
  log.info("booking held", { bookingId });
  return { ok: true, value: { joinToken: hold.value.joinToken } };
}
