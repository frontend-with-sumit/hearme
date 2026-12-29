import { blockedRangeFor } from "../shared/booking";
import {
  minutesOfDay,
  WEEKDAY_KEYS,
  type AvailabilitySettings,
  type WeekdayKey,
} from "./availability-settings";

/// Which session starts are open (spec 0007, AC-2). Pure: the same inputs
/// always give the same answer, `now` is passed in, and nothing is read from a
/// database or the clock. The /book page and `startBooking` both call this on
/// freshly loaded data, so the page never offers what the action would refuse.
/// Every date, weekday and clock time is IST, which has no daylight saving.

const IST_OFFSET_MS = 330 * 60_000;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/// Starts sit on a 30 minute grid counted from the start of each hours range.
const GRID_MINUTES = 30;

/// A booking as the availability read returns it: schedule columns only, never
/// a name, email or note (AC-10).
export type BookingSchedule = {
  /// The booking id, so a visitor's own hold can be left out (spec 0008, AC-5).
  id?: string;
  /// lower(timeRange): when the session starts, used for `maxPerDay`.
  startsAt: Date;
  /// The stored blockedRange, which already includes the buffer as of hold time.
  blockedStart: Date;
  blockedEnd: Date;
  status: "HELD" | "CONFIRMED" | "COMPLETED";
  holdExpiresAt: Date | undefined;
};

/// A time she is busy elsewhere (a calendar). Empty today; item 13 feeds it.
export type BusyBlock = { start: Date; end: Date };

export type OpenStartsInput = {
  now: Date;
  durationMinutes: number;
  settings: AvailabilitySettings;
  bookings: readonly BookingSchedule[];
  busyBlocks: readonly BusyBlock[];
};

/// The IST calendar date of an instant, as `YYYY-MM-DD`.
export function istDateOf(instant: Date): string {
  return new Date(instant.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/// The instant an IST calendar date starts.
function istDayStartMs(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) - IST_OFFSET_MS;
}

const overlaps = (
  a: { start: number; end: number },
  b: { start: number; end: number },
): boolean => a.start < b.end && b.start < a.end;

/// A booking blocks time when it is confirmed or done, or held and the hold has
/// not run out. A held booking with no expiry counts, a lapsed hold is free,
/// matching what `createBookingHold` does to it.
function isActive(booking: BookingSchedule, now: Date): boolean {
  if (booking.status !== "HELD") return true;
  return (
    booking.holdExpiresAt === undefined ||
    booking.holdExpiresAt.getTime() >= now.getTime()
  );
}

/// Every open start in the booking window, earliest first.
export function computeOpenStarts(input: OpenStartsInput): Date[] {
  const { now, durationMinutes, settings, bookings, busyBlocks } = input;
  const durationMs = durationMinutes * MINUTE_MS;
  const earliestMs = now.getTime() + settings.minNoticeMinutes * MINUTE_MS;
  const todayStartMs = istDayStartMs(istDateOf(now));
  const active = bookings.filter((booking) => isActive(booking, now));

  const bookedRanges = active.map((booking) => ({
    start: booking.blockedStart.getTime(),
    end: booking.blockedEnd.getTime(),
  }));
  // Busy blocks are padded exactly like a new session, with the current buffer.
  const busyRanges = busyBlocks.map((block) => ({
    start: block.start.getTime(),
    end: block.end.getTime(),
  }));
  const bookedPerDay = active.reduce<ReadonlyMap<string, number>>(
    (counts, booking) => {
      const day = istDateOf(booking.startsAt);
      return new Map(counts).set(day, (counts.get(day) ?? 0) + 1);
    },
    new Map(),
  );

  const blocked = new Set(settings.blockedDates);

  const isFree = (startMs: number): boolean => {
    const padded = blockedRangeFor(
      new Date(startMs),
      new Date(startMs + durationMs),
      settings.bufferMinutes,
    );
    const range = {
      start: padded.blockedStart.getTime(),
      end: padded.blockedEnd.getTime(),
    };
    const clashesWithBlock = busyRanges.some((busy) => {
      const paddedBusy = blockedRangeFor(
        new Date(busy.start),
        new Date(busy.end),
        settings.bufferMinutes,
      );
      return overlaps(range, {
        start: paddedBusy.blockedStart.getTime(),
        end: paddedBusy.blockedEnd.getTime(),
      });
    });
    return (
      !clashesWithBlock &&
      !bookedRanges.some((booked) => overlaps(range, booked))
    );
  };

  return Array.from({ length: settings.bookingWindowDays }, (_, offset) => {
    const dayStartMs = todayStartMs + offset * DAY_MS;
    const date = istDateOf(new Date(dayStartMs));
    if (blocked.has(date)) return [];
    if ((bookedPerDay.get(date) ?? 0) >= settings.maxPerDay) return [];

    const weekday: WeekdayKey | undefined =
      WEEKDAY_KEYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7];
    const ranges = (weekday && settings.weeklyHours[weekday]) ?? [];

    return ranges.flatMap((range) => {
      const from = minutesOfDay(range.start) ?? 0;
      const to = minutesOfDay(range.end) ?? 0;
      const count =
        to - from >= durationMinutes
          ? Math.floor((to - from - durationMinutes) / GRID_MINUTES) + 1
          : 0;
      return Array.from(
        { length: count },
        (_unused, slot) =>
          dayStartMs + (from + slot * GRID_MINUTES) * MINUTE_MS,
      )
        .filter((startMs) => startMs >= earliestMs && isFree(startMs))
        .map((startMs) => new Date(startMs));
    });
  }).flat();
}

/// True when `start` is one of the open starts right now. Compared by epoch
/// milliseconds, never by string.
export function isOpenStart(input: OpenStartsInput, start: Date): boolean {
  const target = start.getTime();
  return computeOpenStarts(input).some((open) => open.getTime() === target);
}

/// The bookings without one of them, used to leave a visitor's own hold out of
/// the availability input and the `maxPerDay` count (spec 0008, AC-5).
export function withoutBooking(
  bookings: readonly BookingSchedule[],
  id: string | undefined,
): BookingSchedule[] {
  return id === undefined ? [...bookings] : bookings.filter((b) => b.id !== id);
}
