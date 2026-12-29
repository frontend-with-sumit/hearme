import { cache } from "react";

import type { PrismaClient } from "../generated/prisma/client";
import { getDb } from "../shared/db";

/// A visitor's own hold, found by the `joinToken` the address or form carries
/// (spec 0008, AC-5, AC-6). The token is a random capability, so holding it is
/// what proves the hold is theirs. A value that is not a known booking is
/// ignored, never an error.

/// A booking as the hold logic needs it: schedule and state columns only,
/// never a name, email, phone or note.
export type HoldRecord = {
  id: string;
  joinToken: string;
  status: "HELD" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "EXPIRED";
  holdExpiresAt: Date | undefined;
  sessionTypeId: string;
  startsAt: Date;
  /// A captured payment exists, so the booking is being confirmed.
  paid: boolean;
};

export type HoldState =
  /// Still the visitor's to change: `HELD` and the hold has not run out.
  | { kind: "EDITABLE"; hold: HoldRecord }
  /// Paid or confirmed: step 3 must not touch it, the status page takes over.
  | { kind: "PAID"; joinToken: string };

const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/// The `hold` address value as a token, or undefined when it is not shaped like
/// one (a wrong value is ignored, so the page never errors on it).
export function parseHoldToken(
  value: string | string[] | undefined,
): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return first !== undefined && TOKEN.test(first)
    ? first.toLowerCase()
    : undefined;
}

type Row = {
  id: string;
  joinToken: string;
  status: HoldRecord["status"];
  holdExpiresAt: Date | string | null;
  sessionTypeId: string;
  startsAt: Date | string;
  paid: boolean;
};

/// Reads the booking behind a token with one query, or undefined if none.
export async function findHoldRecord(
  db: PrismaClient,
  joinToken: string,
): Promise<HoldRecord | undefined> {
  const [row] = await db.$queryRaw<Row[]>`
    SELECT b."id", b."joinToken", b."status"::text AS "status",
           b."holdExpiresAt", b."sessionTypeId",
           lower(b."timeRange") AS "startsAt",
           EXISTS (
             SELECT 1 FROM "Payment" p
             WHERE p."bookingId" = b."id" AND p."status" = 'CAPTURED'
           ) AS "paid"
    FROM "Booking" b
    WHERE b."joinToken" = ${joinToken}
  `;
  return row
    ? {
        id: row.id,
        joinToken: row.joinToken,
        status: row.status,
        holdExpiresAt:
          row.holdExpiresAt === null ? undefined : new Date(row.holdExpiresAt),
        sessionTypeId: row.sessionTypeId,
        startsAt: new Date(row.startsAt),
        paid: row.paid,
      }
    : undefined;
}

/// What a found record means for step 3: editable, paid or confirmed, or nothing
/// (expired, cancelled, unknown), in which case the visitor simply starts a new hold.
export function classifyHold(
  record: HoldRecord | undefined,
  now: Date,
): HoldState | undefined {
  if (!record) return undefined;
  if (
    record.status === "CONFIRMED" ||
    record.status === "COMPLETED" ||
    (record.status === "HELD" && record.paid)
  ) {
    return { kind: "PAID", joinToken: record.joinToken };
  }
  return record.status === "HELD" &&
    record.holdExpiresAt !== undefined &&
    record.holdExpiresAt > now
    ? { kind: "EDITABLE", hold: record }
    : undefined;
}

/// The visitor's own editable hold, to leave out of availability on every
/// render and in the action (spec 0008, AC-5, AC-6). Any time, any session: a
/// submit either rewrites that hold or cancels it first, so it must never make
/// a nearby or overlapping time look taken. The page and the action use this one
/// rule, so they always agree on what is open.
export function ownHoldIdFor(state: HoldState | undefined): string | undefined {
  return state?.kind === "EDITABLE" ? state.hold.id : undefined;
}

/// Per request, so the page and its title read the booking once.
export const loadHoldState = cache(
  async (joinToken: string, nowMs: number): Promise<HoldState | undefined> =>
    classifyHold(await findHoldRecord(getDb(), joinToken), new Date(nowMs)),
);
