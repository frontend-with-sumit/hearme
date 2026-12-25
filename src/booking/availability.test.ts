import { describe, expect, it } from "vitest";

import {
  computeOpenStarts,
  isOpenStart,
  istDateOf,
  type BookingSchedule,
  type OpenStartsInput,
} from "./availability";
import type { AvailabilitySettings } from "./availability-settings";

/// An IST wall clock time as an instant ("2026-12-22", "09:30").
const ist = (date: string, time: string): Date =>
  new Date(`${date}T${time}:00+05:30`);

const DAY = [{ start: "09:00", end: "14:00" }];
const everyDay = {
  mon: DAY,
  tue: DAY,
  wed: DAY,
  thu: DAY,
  fri: DAY,
  sat: DAY,
  sun: DAY,
};

/// Every test sets its own hours and injects `now`; none reads the real clock.
const NOW = ist("2026-12-21", "08:00"); // a Monday, an hour before opening
const settings = (
  overrides: Partial<AvailabilitySettings> = {},
): AvailabilitySettings => ({
  weeklyHours: everyDay,
  blockedDates: [],
  bufferMinutes: 15,
  minNoticeMinutes: 0,
  bookingWindowDays: 30,
  maxPerDay: 10,
  ...overrides,
});

const booking = (
  from: string,
  to: string,
  extra: Partial<BookingSchedule> = {},
  date = "2026-12-22",
  bufferMinutes = 15,
): BookingSchedule => {
  const start = ist(date, from);
  const end = ist(date, to);
  const half = (bufferMinutes * 60_000) / 2;
  return {
    startsAt: start,
    blockedStart: new Date(start.getTime() - half),
    blockedEnd: new Date(end.getTime() + half),
    status: "CONFIRMED",
    holdExpiresAt: undefined,
    ...extra,
  };
};

const input = (over: Partial<OpenStartsInput> = {}): OpenStartsInput => ({
  now: NOW,
  durationMinutes: 60,
  settings: settings(),
  bookings: [],
  busyBlocks: [],
  ...over,
});

const timesOn = (starts: Date[], date: string): string[] =>
  starts
    .filter((s) => istDateOf(s) === date)
    .map((s) =>
      new Date(s.getTime() + 330 * 60_000).toISOString().slice(11, 16),
    );

describe("range fit and grid", () => {
  it("offers a 60 minute start every 30 minutes, last one at range end minus 60", () => {
    expect(timesOn(computeOpenStarts(input()), "2026-12-22")).toEqual([
      "09:00",
      "09:30",
      "10:00",
      "10:30",
      "11:00",
      "11:30",
      "12:00",
      "12:30",
      "13:00",
    ]);
  });

  it("offers a 30 minute start up to range end minus 30", () => {
    const times = timesOn(
      computeOpenStarts(input({ durationMinutes: 30 })),
      "2026-12-22",
    );
    expect(times[0]).toBe("09:00");
    expect(times.at(-1)).toBe("13:30");
    expect(times).toHaveLength(10);
  });

  it("counts the grid from each range start, over several ranges", () => {
    const weeklyHours = {
      ...everyDay,
      tue: [
        { start: "10:00", end: "11:30" },
        { start: "15:15", end: "17:00" },
      ],
    };
    const times = timesOn(
      computeOpenStarts(input({ settings: settings({ weeklyHours }) })),
      "2026-12-22",
    );
    expect(times).toEqual(["10:00", "10:30", "15:15", "15:45"]);
  });

  it("offers nothing on a closed or missing weekday", () => {
    const weeklyHours = { ...everyDay, tue: [], wed: undefined };
    const starts = computeOpenStarts(
      input({ settings: settings({ weeklyHours }) }),
    );
    expect(timesOn(starts, "2026-12-22")).toEqual([]);
    expect(timesOn(starts, "2026-12-23")).toEqual([]);
    expect(timesOn(starts, "2026-12-24")).not.toEqual([]);
  });

  it("offers nothing when a range is shorter than the session", () => {
    const weeklyHours = {
      ...everyDay,
      tue: [{ start: "10:00", end: "10:45" }],
    };
    expect(
      timesOn(
        computeOpenStarts(input({ settings: settings({ weeklyHours }) })),
        "2026-12-22",
      ),
    ).toEqual([]);
  });
});

describe("buffer padding around bookings", () => {
  const withBooking = (bookings: BookingSchedule[]) =>
    timesOn(computeOpenStarts(input({ bookings })), "2026-12-22");

  it("blocks starts within the buffer of a booking and keeps 9:30 and 12:30", () => {
    const times = withBooking([booking("11:00", "12:00")]);
    for (const blocked of ["10:00", "10:30", "11:00", "11:30", "12:00"]) {
      expect(times).not.toContain(blocked);
    }
    expect(times).toContain("09:30");
    expect(times).toContain("12:30");
  });

  it("uses the stored range, not a recomputed one", () => {
    // Stored with a 60 minute buffer: 12:30 is now inside the padding.
    const times = withBooking([
      booking("11:00", "12:00", {}, "2026-12-22", 60),
    ]);
    expect(times).not.toContain("12:30");
    expect(times).toContain("13:00");
  });

  it("treats ranges that only touch as not overlapping (half open)", () => {
    const zeroBuffer = computeOpenStarts(
      input({
        settings: settings({ bufferMinutes: 0 }),
        bookings: [booking("11:00", "12:00", {}, "2026-12-22", 0)],
      }),
    );
    const times = timesOn(zeroBuffer, "2026-12-22");
    expect(times).toContain("10:00"); // ends at 11:00 exactly
    expect(times).toContain("12:00"); // starts at 12:00 exactly
    expect(times).not.toContain("10:30");
    expect(times).not.toContain("11:30");
  });

  it("applies a booking on each side", () => {
    const times = withBooking([
      booking("09:00", "10:00"),
      booking("13:00", "14:00"),
    ]);
    expect(times).toEqual(["10:30", "11:00", "11:30"]);
  });
});

describe("minimum notice", () => {
  const noticeSettings = settings({ minNoticeMinutes: 120 });
  const at = (now: Date) =>
    timesOn(
      computeOpenStarts(input({ now, settings: noticeSettings })),
      "2026-12-21",
    );

  it("allows a start exactly at now plus the notice", () => {
    expect(at(ist("2026-12-21", "08:00"))).toContain("10:00");
  });

  it("refuses a start one minute short of the notice", () => {
    const times = at(ist("2026-12-21", "08:01"));
    expect(times).not.toContain("10:00");
    expect(times).toContain("10:30");
  });
});

describe("booking window", () => {
  it("gives exactly bookingWindowDays dates, today being day 1", () => {
    const starts = computeOpenStarts(
      input({
        now: ist("2026-12-21", "00:30"),
        settings: settings({ bookingWindowDays: 30 }),
      }),
    );
    const days = new Set(starts.map(istDateOf));
    expect(days.size).toBe(30);
    expect(days.has("2026-12-21")).toBe(true);
    expect(days.has("2027-01-19")).toBe(true); // day 30
    expect(days.has("2027-01-20")).toBe(false);
  });

  it("offers nothing when the window or maxPerDay is 0", () => {
    expect(
      computeOpenStarts(
        input({ settings: settings({ bookingWindowDays: 0 }) }),
      ),
    ).toEqual([]);
    expect(
      computeOpenStarts(input({ settings: settings({ maxPerDay: 0 }) })),
    ).toEqual([]);
  });

  it("reads today in IST, not UTC", () => {
    // 2026-12-21 20:00 UTC is already 22 December 01:30 IST.
    const starts = computeOpenStarts(
      input({ now: new Date("2026-12-21T20:00:00Z") }),
    );
    expect(istDateOf(starts[0] as Date)).toBe("2026-12-22");
  });
});

describe("blocked dates and maxPerDay", () => {
  it("closes a blocked IST date", () => {
    const starts = computeOpenStarts(
      input({ settings: settings({ blockedDates: ["2026-12-22"] }) }),
    );
    expect(timesOn(starts, "2026-12-22")).toEqual([]);
    expect(timesOn(starts, "2026-12-23")).not.toEqual([]);
  });

  it("closes a day that has reached maxPerDay", () => {
    const bookings = [booking("09:00", "10:00"), booking("12:00", "13:00")];
    const full = computeOpenStarts(
      input({ settings: settings({ maxPerDay: 2 }), bookings }),
    );
    expect(timesOn(full, "2026-12-22")).toEqual([]);
    const notFull = computeOpenStarts(
      input({ settings: settings({ maxPerDay: 3 }), bookings }),
    );
    expect(timesOn(notFull, "2026-12-22")).not.toEqual([]);
  });

  it("counts a completed session toward maxPerDay", () => {
    const bookings = [booking("09:00", "10:00", { status: "COMPLETED" })];
    const starts = computeOpenStarts(
      input({ settings: settings({ maxPerDay: 1 }), bookings }),
    );
    expect(timesOn(starts, "2026-12-22")).toEqual([]);
  });

  it("counts a booking on its IST date, not its UTC date", () => {
    // 00:30 IST on the 22nd is 19:00 UTC on the 21st.
    const early = booking("00:30", "01:30");
    const starts = computeOpenStarts(
      input({ settings: settings({ maxPerDay: 1 }), bookings: [early] }),
    );
    expect(timesOn(starts, "2026-12-22")).toEqual([]);
    expect(timesOn(starts, "2026-12-21")).not.toEqual([]);
  });
});

describe("holds", () => {
  const held = (expiry: Date | undefined) =>
    booking("11:00", "12:00", { status: "HELD", holdExpiresAt: expiry });

  it("blocks while a hold is live, including exactly at expiry", () => {
    const times = timesOn(
      computeOpenStarts(input({ bookings: [held(NOW)] })),
      "2026-12-22",
    );
    expect(times).not.toContain("11:00");
  });

  it("frees a lapsed hold", () => {
    const lapsed = new Date(NOW.getTime() - 1);
    const times = timesOn(
      computeOpenStarts(input({ bookings: [held(lapsed)] })),
      "2026-12-22",
    );
    expect(times).toContain("11:00");
  });

  it("counts a hold with no expiry as active", () => {
    const times = timesOn(
      computeOpenStarts(input({ bookings: [held(undefined)] })),
      "2026-12-22",
    );
    expect(times).not.toContain("11:00");
  });

  it("does not count a lapsed hold toward maxPerDay", () => {
    const lapsed = new Date(NOW.getTime() - 1);
    const starts = computeOpenStarts(
      input({
        settings: settings({ maxPerDay: 1 }),
        bookings: [held(lapsed)],
      }),
    );
    expect(timesOn(starts, "2026-12-22")).not.toEqual([]);
  });
});

describe("busy blocks", () => {
  it("hides starts that clash with a block padded like a session", () => {
    const busy = [
      { start: ist("2026-12-22", "11:00"), end: ist("2026-12-22", "12:00") },
    ];
    const times = timesOn(
      computeOpenStarts(input({ busyBlocks: busy })),
      "2026-12-22",
    );
    expect(times).not.toContain("10:30");
    expect(times).not.toContain("12:00");
    expect(times).toContain("09:30");
    expect(times).toContain("12:30");
  });
});

describe("time zones", () => {
  it("returns instants, so the visitor's own date can differ from IST", () => {
    const first = computeOpenStarts(input())[0] as Date;
    expect(istDateOf(first)).toBe("2026-12-21");
    const newYork = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/New_York",
    }).format(first);
    const auckland = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Pacific/Auckland",
    }).format(first);
    // 09:00 IST on the 21st is 22:30 on the 20th in New York and 16:30 on the 21st in Auckland.
    expect(newYork).toBe("2026-12-20");
    expect(auckland).toBe("2026-12-21");
  });
});

describe("isOpenStart", () => {
  it("matches by epoch milliseconds", () => {
    expect(isOpenStart(input(), ist("2026-12-22", "10:30"))).toBe(true);
    expect(isOpenStart(input(), new Date("2026-12-22T05:00:00.000Z"))).toBe(
      true,
    ); // 10:30 IST
    expect(isOpenStart(input(), ist("2026-12-22", "10:15"))).toBe(false);
    expect(isOpenStart(input(), ist("2026-12-22", "13:30"))).toBe(false);
  });
});
