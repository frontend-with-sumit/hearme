import type { PrismaClient } from "../generated/prisma/client";

/// The database guard in front of a new hold (spec 0008, AC-8). It works when
/// Redis is down: it only counts `HELD` bookings whose hold has not run out.
/// At most one live hold per email and 30 in total. The visitor's own hold
/// (when they are updating it) is passed in and not counted. Both numbers are
/// first guesses, kept as named constants so they are easy to move.

export const MAX_HELD_PER_EMAIL = 1;
export const MAX_HELD_TOTAL = 30;

export type HoldCaps = { perEmail: number; total: number };

export const DEFAULT_HOLD_CAPS: HoldCaps = {
  perEmail: MAX_HELD_PER_EMAIL,
  total: MAX_HELD_TOTAL,
};

export type HoldLimit = "EMAIL" | "TOTAL";

/// Returns which cap is hit, or undefined when a new hold may be taken. The two
/// counts are not in one transaction, so a burst of simultaneous submits can
/// overshoot by a few; the rate limiter and the exclusion constraint are the
/// other guards.
export async function holdLimitHit(
  db: PrismaClient,
  input: {
    emailLookupHmac: string;
    now: Date;
    ownBookingId?: string;
    caps?: HoldCaps;
  },
): Promise<HoldLimit | undefined> {
  const live = {
    status: "HELD" as const,
    holdExpiresAt: { gt: input.now },
    ...(input.ownBookingId ? { id: { not: input.ownBookingId } } : {}),
  };
  const [forEmail, total] = await Promise.all([
    db.booking.count({
      where: { ...live, emailLookupHmac: input.emailLookupHmac },
    }),
    db.booking.count({ where: live }),
  ]);
  const caps = input.caps ?? DEFAULT_HOLD_CAPS;
  if (forEmail >= caps.perEmail) return "EMAIL";
  if (total >= caps.total) return "TOTAL";
  return undefined;
}
