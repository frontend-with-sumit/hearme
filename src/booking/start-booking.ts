import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { PrismaClient } from "../generated/prisma/client";
import { CONSENT_VERSION, snippets } from "../legal/content";
import { createBookingHold, updateHoldDetails } from "../shared/booking";
import { encryptField, hmacEmail } from "../shared/encryption";
import { log } from "../shared/logger";
import type { RateLimiter } from "../shared/rate-limit/rate-limiter";
import type { Result } from "../shared/result";
import { detailsFields } from "./details-input";
import { classifyHold, findHoldRecord, parseHoldToken } from "./own-hold";
import { holdLimitHit } from "./hold-limits";
import type { HoldCaps, HoldLimit } from "./hold-limits";
import { isOpenStart, withoutBooking } from "./availability";
import { loadAvailability } from "./load-availability";
import { IST_ZONE, canonicalTimeZone } from "./time-zone";

/// The server side of "submit the /book form" (spec 0008, AC-4): validate and hold
/// the slot in one insert with the encrypted contact details. It makes no
/// Razorpay call: the pay page creates the order (see start-payment.ts).
/// Dependencies are passed in so tests can use a real database.

export type StartBookingInput = {
  /// The session type the visitor chose on step 1 (spec 0006). Only an id: the
  /// length and price are read from that row, never from the browser.
  sessionTypeId: string;
  slotStart: string;
  preferredName: string;
  email: string;
  /// Optional: empty means nothing is stored (spec 0008, AC-2).
  phone?: string;
  note?: string;
  timeZone: string;
  /// True only when the visitor ticked each box (spec 0008, AC-3).
  consentAge: boolean;
  consentTerms: boolean;
  /// The consent version the form was rendered with, to detect stale terms.
  consentVersionSeen: string;
  /// The `joinToken` of the visitor's own hold when they came back to change
  /// their details (spec 0008, AC-6). Anything that is not a known live hold is ignored.
  holdToken?: string;
};

export type StartBookingError =
  | { kind: "INVALID_INPUT"; fieldErrors: Record<string, string> }
  | { kind: "SLOT_TAKEN" }
  /// Her hours are missing or unusable: a calm "not open" for the visitor (spec 0007, AC-8).
  | { kind: "NOT_OPEN" }
  /// Too many submits from this address, or the limiter could not answer (spec
  /// 0008, AC-8): both fail closed with the same calm message.
  | { kind: "RATE_LIMITED" }
  /// A live hold already exists for this email, or too many holds in total.
  | { kind: "HOLD_LIMIT"; cap: HoldLimit }
  /// The `hold` was paid or confirmed meanwhile: send the visitor to its status page.
  | { kind: "ALREADY_BOOKED"; joinToken: string };

export type StartBookingDeps = {
  db: PrismaClient;
  limiter: RateLimiter;
  /// The rate limit key from the request, or undefined when there is no usable
  /// address on Vercel (then the submit is refused).
  rateKey: string | undefined;
  /// Test only: other caps than the real ones. Production passes nothing.
  holdCaps?: HoldCaps;
  now: () => Date;
};

/// The one message for a missing, unknown or not bookable session (spec 0006, AC-5).
const SESSION_ERROR = snippets.sessionUnavailableError;

const inputSchema = z.object({
  sessionTypeId: z.uuid({ message: SESSION_ERROR }),
  slotStart: z.iso.datetime({ message: "Choose a time" }),
  ...detailsFields,
  // A bad zone falls back to IST instead of blocking the booking.
  timeZone: z
    .string()
    .transform((value) => canonicalTimeZone(value) ?? IST_ZONE),
});

/// The consent errors to show, by field (spec 0008, AC-3). Each unticked box has
/// its own error; a stale version is reported only when both boxes are ticked,
/// because the visitor must tick them again either way.
function consentErrors(input: StartBookingInput): Record<string, string> {
  if (!input.consentAge || !input.consentTerms) {
    return {
      ...(input.consentAge
        ? {}
        : { consentAge: snippets.consentAgeRequiredError }),
      ...(input.consentTerms
        ? {}
        : { consentTerms: snippets.consentTermsRequiredError }),
    };
  }
  return input.consentVersionSeen === CONSENT_VERSION
    ? {}
    : { consent: snippets.consentOutdatedError };
}

/// The validated details as encrypted envelopes bound to a booking id, each field
/// on its own (spec 0008, AC-2, AC-4). An empty phone or note stays undefined.
function encryptedDetails(
  input: {
    preferredName: string;
    email: string;
    phone: string | undefined;
    note: string | undefined;
  },
  bookingId: string,
) {
  return {
    clientName: encryptField(input.preferredName, bookingId, "clientName"),
    clientEmail: encryptField(input.email, bookingId, "clientEmail"),
    emailLookupHmac: hmacEmail(input.email),
    clientPhone:
      input.phone === undefined
        ? undefined
        : encryptField(input.phone, bookingId, "clientPhone"),
    note:
      input.note === undefined
        ? undefined
        : encryptField(input.note, bookingId, "note"),
  };
}

/// Whether this submit may go ahead: false when the key is missing, the limit is
/// reached or the limiter cannot answer. Failures log an error with no personal
/// data (no address, no key).
async function checkAllowance(deps: StartBookingDeps): Promise<boolean> {
  if (deps.rateKey === undefined) {
    log.error("rate limit refused: no usable client address");
    return false;
  }
  const decision = await deps.limiter.check(deps.rateKey);
  if (decision.kind === "UNAVAILABLE") {
    log.error("rate limiter unavailable, failing closed", {
      reason: decision.reason,
    });
  }
  return decision.kind === "ALLOWED";
}

/// Holds the slot. On success the caller sends the
/// visitor to /booking/<joinToken>?pay=1. Consent is checked here, on the server,
/// before anything is written: no hold exists without it.
export async function startBooking(
  rawInput: StartBookingInput,
  deps: StartBookingDeps,
): Promise<Result<{ joinToken: string }, StartBookingError>> {
  const parsed = inputSchema.safeParse(rawInput);
  const consent = consentErrors(rawInput);
  if (!parsed.success || Object.keys(consent).length > 0) {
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
      ...consent,
    };
    return { ok: false, error: { kind: "INVALID_INPUT", fieldErrors } };
  }
  const input = parsed.data;
  const { db } = deps;
  const now = deps.now();

  // After validation, so typing mistakes never use up the allowance (AC-8).
  const allowance = await checkAllowance(deps);
  if (!allowance) {
    return { ok: false, error: { kind: "RATE_LIMITED" } };
  }

  // The visitor's own hold, if the form carried one that is still theirs to change.
  const holdToken = parseHoldToken(rawInput.holdToken);
  const holdState = classifyHold(
    holdToken ? await findHoldRecord(db, holdToken) : undefined,
    now,
  );
  if (holdState?.kind === "PAID") {
    return {
      ok: false,
      error: { kind: "ALREADY_BOOKED", joinToken: holdState.joinToken },
    };
  }
  const own = holdState?.hold;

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
      // Her own hold never makes her own time look taken (AC-5).
      bookings: withoutBooking(availability.bookings, own?.id),
      busyBlocks: [],
    },
    startsAt,
  );
  if (!open) {
    return { ok: false, error: { kind: "SLOT_TAKEN" } };
  }
  const cap = await holdLimitHit(db, {
    emailLookupHmac: hmacEmail(input.email),
    now,
    ownBookingId: own?.id,
    caps: deps.holdCaps,
  });
  if (cap) {
    return { ok: false, error: { kind: "HOLD_LIMIT", cap } };
  }
  const endsAt = new Date(
    startsAt.getTime() + sessionType.durationMinutes * 60_000,
  );

  // Back and submit again: rewrite the same hold in place when it is still for
  // this session and start (AC-6). If it ended meanwhile this falls through to a new hold.
  if (
    own &&
    own.sessionTypeId === sessionType.id &&
    own.startsAt.getTime() === startsAt.getTime()
  ) {
    const updated = await updateHoldDetails(
      {
        bookingId: own.id,
        sessionTypeId: sessionType.id,
        startsAt,
        now,
        ...encryptedDetails(input, own.id),
        timeZone: input.timeZone,
        consentVersion: CONSENT_VERSION,
      },
      db,
    );
    if (updated) {
      log.info("booking hold updated", { bookingId: own.id });
      return { ok: true, value: { joinToken: own.joinToken } };
    }
  }

  const bookingId = randomUUID();
  const hold = await createBookingHold(
    {
      id: bookingId,
      ...encryptedDetails(input, bookingId),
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
      // Moving to another time: the old hold goes in the same transaction.
      cancelBookingId: own?.id,
    },
    db,
  );
  if (!hold.ok) {
    if (hold.error.kind === "SLOT_TAKEN") {
      return { ok: false, error: { kind: "SLOT_TAKEN" } };
    }
    throw new Error("Generated slot has an invalid range");
  }

  log.info("booking held", { bookingId });
  return { ok: true, value: { joinToken: hold.value.joinToken } };
}
