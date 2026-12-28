import { cache } from "react";

import type { PrismaClient } from "../generated/prisma/client";
import { getDb } from "../shared/db";
import type { Result } from "../shared/result";
import {
  parseAvailabilitySettings,
  type AvailabilitySettings,
  type InvalidAvailabilitySettings,
} from "./availability-settings";
import { istDateOf, type BookingSchedule } from "./availability";

/// Reads what `computeOpenStarts` needs (spec 0007, AC-10): her settings and
/// the bookings in the booking window. Two reads, both selecting schedule
/// columns only, so no name, email, phone, note or envelope is ever loaded.

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const IST_OFFSET_MS = 330 * MINUTE_MS;

export type LoadedAvailability = {
  settings: Result<AvailabilitySettings, InvalidAvailabilitySettings>;
  /// How long a hold lasts; only read for the booking write, not step 2.
  holdLengthMinutes: number | undefined;
  bookings: BookingSchedule[];
};

type BookingRow = {
  id: string;
  startsAt: Date | string;
  blockedStart: Date | string;
  blockedEnd: Date | string;
  status: "HELD" | "CONFIRMED" | "COMPLETED";
  holdExpiresAt: Date | string | null;
};

/// The bookings read selects rows whose blockedRange overlaps from the start of
/// today (IST) to the end of the last window day plus the longest session and
/// the buffer. The hold rule is applied in the pure function, not here.
export function bookingsWindow(
  now: Date,
  settings: AvailabilitySettings,
  longestSessionMinutes: number,
): { from: Date; to: Date } {
  const todayStartMs =
    Date.parse(`${istDateOf(now)}T00:00:00Z`) - IST_OFFSET_MS;
  return {
    from: new Date(todayStartMs),
    to: new Date(
      todayStartMs +
        settings.bookingWindowDays * DAY_MS +
        (longestSessionMinutes + settings.bufferMinutes) * MINUTE_MS,
    ),
  };
}

/// Loads the settings, and the window's bookings when the settings are usable.
/// `longestSessionMinutes` is the longest bookable session, so a booking that
/// starts on the last window day is still inside the read.
export async function loadAvailability(
  db: PrismaClient,
  now: Date,
  longestSessionMinutes: number,
): Promise<LoadedAvailability> {
  const row = await db.availabilitySettings.findFirst({
    select: {
      weeklyHours: true,
      blockedDates: true,
      bufferMinutes: true,
      minNoticeMinutes: true,
      bookingWindowDays: true,
      maxPerDay: true,
      holdLengthMinutes: true,
    },
  });
  const settings = parseAvailabilitySettings(row ?? undefined);
  if (!settings.ok) {
    return { settings, holdLengthMinutes: undefined, bookings: [] };
  }

  const { from, to } = bookingsWindow(
    now,
    settings.value,
    longestSessionMinutes,
  );
  // The ranges are tstzrange columns, which Prisma's query builder cannot read.
  const rows = await db.$queryRaw<BookingRow[]>`
    SELECT "id",
           lower("timeRange") AS "startsAt",
           lower("blockedRange") AS "blockedStart",
           upper("blockedRange") AS "blockedEnd",
           "status"::text AS "status",
           "holdExpiresAt"
    FROM "Booking"
    WHERE "status" IN ('HELD', 'CONFIRMED', 'COMPLETED')
      AND "blockedRange" && tstzrange(${from}::timestamptz, ${to}::timestamptz, '[)')
  `;
  return {
    settings,
    holdLengthMinutes: row?.holdLengthMinutes,
    bookings: rows.map((booking) => ({
      id: booking.id,
      startsAt: new Date(booking.startsAt),
      blockedStart: new Date(booking.blockedStart),
      blockedEnd: new Date(booking.blockedEnd),
      status: booking.status,
      holdExpiresAt:
        booking.holdExpiresAt === null
          ? undefined
          : new Date(booking.holdExpiresAt),
    })),
  };
}

/// What one /book render needs: a single clock reading, the bookable sessions'
/// longest length, and the loaded data. Cached per request (no arguments) so the
/// page and its `<title>` share one read, like `loadSessions`.
export const loadPageAvailability = cache(
  async (longestSessionMinutes: number) => {
    const now = new Date();
    const loaded = await loadAvailability(getDb(), now, longestSessionMinutes);
    return { now, ...loaded };
  },
);
