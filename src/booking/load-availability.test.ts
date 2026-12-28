import { describe, expect, it } from "vitest";

import { bookingsWindow } from "./load-availability";
import type { AvailabilitySettings } from "./availability-settings";

/// The window the bookings read covers (spec 0007, AC-10): from the start of
/// today in IST to the end of the last window day plus the longest session and
/// the buffer. Pure, so no database is needed.

const settings = (
  over: Partial<AvailabilitySettings> = {},
): AvailabilitySettings => ({
  weeklyHours: {},
  blockedDates: [],
  bufferMinutes: 15,
  minNoticeMinutes: 60,
  bookingWindowDays: 30,
  maxPerDay: 4,
  ...over,
});

describe("bookingsWindow", () => {
  it("starts at the start of today in IST, not UTC", () => {
    // 20:00 UTC on the 21st is already the 22nd in IST.
    const { from } = bookingsWindow(
      new Date("2026-12-21T20:00:00Z"),
      settings(),
      60,
    );
    expect(from.toISOString()).toBe("2026-12-21T18:30:00.000Z"); // 22 Dec 00:00 IST
  });

  it("ends after the last window day plus the longest session and the buffer", () => {
    const { from, to } = bookingsWindow(
      new Date("2026-12-21T05:00:00Z"),
      settings(),
      60,
    );
    // 30 days after the start of today, plus 60 + 15 minutes.
    expect(to.getTime() - from.getTime()).toBe(30 * 86_400_000 + 75 * 60_000);
  });

  it("follows the window length and buffer", () => {
    const now = new Date("2026-12-21T05:00:00Z");
    const a = bookingsWindow(
      now,
      settings({ bookingWindowDays: 1, bufferMinutes: 0 }),
      30,
    );
    expect(a.to.getTime() - a.from.getTime()).toBe(86_400_000 + 30 * 60_000);
  });
});
