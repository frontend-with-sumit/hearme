import { describe, expect, it } from "vitest";

import type { AvailabilitySettings } from "./availability-settings";
import { bookHref, resolveStepView, type StepTwoInput } from "./step-two-view";

const DAY = [{ start: "10:00", end: "13:00" }];
const settings: AvailabilitySettings = {
  weeklyHours: {
    mon: DAY,
    tue: DAY,
    wed: DAY,
    thu: DAY,
    fri: DAY,
    sat: DAY,
    sun: [],
  },
  blockedDates: [],
  bufferMinutes: 15,
  minNoticeMinutes: 0,
  bookingWindowDays: 60,
  maxPerDay: 4,
};
// Monday 21 December 2026, 08:00 IST.
const now = new Date("2026-12-21T02:30:00Z");

const view = (
  params: StepTwoInput["params"],
  over: Partial<StepTwoInput> = {},
) =>
  resolveStepView({
    params,
    step: "time",
    durationMinutes: 60,
    now,
    settings,
    bookings: [],
    ...over,
  });

const timeView = (...args: Parameters<typeof view>) => {
  const result = view(...args);
  if (result.kind !== "time")
    throw new Error(`expected time, got ${result.kind}`);
  return result;
};

describe("resolveStepView", () => {
  it("opens on the first month with an open date, earliest date selected", () => {
    const v = timeView({});
    expect(v.month).toBe("2026-12");
    expect(v.date).toBe("2026-12-21");
    expect(v.times.map((t) => t.label)).toEqual([
      "10:00 AM",
      "10:30 AM",
      "11:00 AM",
      "11:30 AM",
      "12:00 PM",
    ]);
    expect(v.selected).toBeUndefined();
    expect(v.alert).toBeUndefined();
    expect(v.zoneLabel).toBe("India Standard Time (IST)");
  });

  it("selects the earliest date of a requested month and links arrows to months with dates", () => {
    const v = timeView({ month: "2027-01" });
    expect(v.date).toBe("2027-01-01");
    expect(v.previousMonth).toBe("2026-12");
    expect(v.nextMonth).toBe("2027-02");
    const first = timeView({});
    expect(first.previousMonth).toBeUndefined();
  });

  it("lets date decide the month, and a valid open slot override both", () => {
    expect(timeView({ month: "2026-12", date: "2027-01-05" }).month).toBe(
      "2027-01",
    );
    const slot = "2026-12-29T05:00:00.000Z"; // 10:30 IST
    const v = timeView({ month: "2027-01", date: "2027-01-05", slot });
    expect(v.date).toBe("2026-12-29");
    expect(v.selected).toBe(slot);
  });

  it("treats bad, closed or out of window values as absent, never an error", () => {
    const v = timeView({
      month: "nonsense",
      date: "2026-12-27", // a Sunday, closed
      tz: "Mars/Olympus",
    });
    expect(v.date).toBe("2026-12-21");
    expect(v.zone).toBe("Asia/Kolkata");
    expect(timeView({ month: "2031-01" }).month).toBe("2026-12");
  });

  it("uses the first value of a repeated parameter", () => {
    expect(timeView({ date: ["2026-12-23", "2026-12-24"] }).date).toBe(
      "2026-12-23",
    );
  });

  it("drops a stale or invalid slot with the slot gone alert", () => {
    expect(timeView({ slot: "2026-12-22T05:10:00.000Z" }).alert).toBe(
      "slotGone",
    );
    expect(timeView({ slot: "garbage" }).alert).toBe("slotGone");
    expect(timeView({ slot: "garbage" }).selected).toBeUndefined();
  });

  it("accepts any ISO datetime that parses, compared by instant", () => {
    const v = timeView({ slot: "2026-12-29T10:30:00+05:30" });
    expect(v.selected).toBe("2026-12-29T05:00:00.000Z");
    expect(v.alert).toBeUndefined();
  });

  it("shows the visitor's own dates and times in their zone", () => {
    // 10:00 AM IST is 11:30 PM the evening before in New York.
    const v = timeView({
      tz: "America/New_York",
      slot: "2026-12-29T04:30:00.000Z",
    });
    expect(v.date).toBe("2026-12-28");
    expect(v.times.map((t) => t.label)).toContain("11:30 PM");
    expect(v.zoneLabel).toBe("Eastern Standard Time (UTC\u221205:00)");
    expect(v.tzGiven).toBe(true);
  });

  it("goes to step 3 only for a valid open slot", () => {
    const slot = "2026-12-29T05:00:00.000Z";
    const ok = view({ slot, tz: "Asia/Kolkata" }, { step: "details" });
    expect(ok.kind).toBe("details");
    const none = view({}, { step: "details" });
    expect(none.kind === "time" && none.alert).toBe("chooseTime");
    const gone = view(
      { slot: "2026-12-29T05:10:00.000Z" },
      { step: "details" },
    );
    expect(gone.kind === "time" && gone.alert).toBe("slotGone");
  });

  it("says not open for missing settings and no times for an empty window", () => {
    expect(view({}, { settings: undefined }).kind).toBe("notOpen");
    expect(view({}, { settings: { ...settings, maxPerDay: 0 } })).toEqual({
      kind: "noTimes",
      days: 60,
    });
  });
});

describe("bookHref", () => {
  it("builds the address and leaves undefined values out, so zone detection can still run", () => {
    expect(
      bookHref({
        step: "time",
        session: "abc",
        tz: undefined,
        month: "2026-12",
      }),
    ).toBe("/book?step=time&session=abc&month=2026-12");
  });

  it("encodes values such as a zone name and a UTC instant", () => {
    expect(
      bookHref({
        step: "details",
        tz: "America/New_York",
        slot: "2026-12-29T05:00:00.000Z",
      }),
    ).toBe(
      "/book?step=details&tz=America%2FNew_York&slot=2026-12-29T05%3A00%3A00.000Z",
    );
  });
});
