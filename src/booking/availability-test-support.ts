import type { PrismaClient } from "../generated/prisma/client";
import { computeOpenStarts } from "./availability";
import { loadAvailability } from "./load-availability";

/// Helpers for the Postgres integration tests only (spec 0007, AC-13). They make
/// the singleton settings row usable on any day and clock, and pick open times
/// from the same function the app uses, so no test depends on the real weekday
/// or the time of day.

const EVERY_DAY = [{ start: "09:00", end: "18:00" }];

/// Makes sure the one settings row exists and is open every day 09:00 to 18:00
/// IST with room for many bookings a day. Safe to repeat. Only for a test database.
export async function ensureOpenHours(db: PrismaClient): Promise<void> {
  const data = {
    weeklyHours: {
      mon: EVERY_DAY,
      tue: EVERY_DAY,
      wed: EVERY_DAY,
      thu: EVERY_DAY,
      fri: EVERY_DAY,
      sat: EVERY_DAY,
      sun: EVERY_DAY,
    },
    blockedDates: [],
    bufferMinutes: 15,
    minNoticeMinutes: 60,
    bookingWindowDays: 30,
    maxPerDay: 50,
    holdLengthMinutes: 10,
    busyCalendarIds: [],
  };
  const existing = await db.availabilitySettings.findFirst({
    select: { id: true },
  });
  if (existing) {
    await db.availabilitySettings.update({ where: { id: existing.id }, data });
  } else {
    await db.availabilitySettings.create({ data });
  }
}

/// The open start `index` places along, taking every fourth start (two hours
/// apart) so neighbouring picks never clash through the buffer.
export async function openStart(
  db: PrismaClient,
  now: Date,
  durationMinutes: number,
  index: number,
): Promise<Date> {
  const loaded = await loadAvailability(db, now, 60);
  const settings = loaded.settings;
  if (!settings.ok) throw new Error("test settings are not usable");
  const starts = computeOpenStarts({
    now,
    durationMinutes,
    settings: settings.value,
    bookings: loaded.bookings,
    busyBlocks: [],
  });
  const start = starts[index * 4];
  if (!start) throw new Error(`no open start at index ${index}`);
  return start;
}
