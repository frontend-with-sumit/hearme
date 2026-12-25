import { describe, expect, it } from "vitest";

import {
  dateInZone,
  dayHeading,
  groupByDate,
  monthGrid,
  monthLabel,
  neighbourMonths,
  timeLabel,
  timeLabels,
  weekdayLetters,
} from "./calendar-view";

describe("dates in a zone", () => {
  it("puts one instant on different dates in different zones", () => {
    const instant = new Date("2026-12-28T20:00:00Z");
    expect(dateInZone(instant, "Asia/Kolkata")).toBe("2026-12-29");
    expect(dateInZone(instant, "America/New_York")).toBe("2026-12-28");
    expect(dateInZone(instant, "Pacific/Auckland")).toBe("2026-12-29");
  });

  it("groups starts by the visitor's date, keeping order", () => {
    const starts = [
      new Date("2026-12-28T04:30:00Z"),
      new Date("2026-12-28T05:00:00Z"),
      new Date("2026-12-29T04:30:00Z"),
    ];
    const ny = groupByDate(starts, "America/New_York");
    expect([...ny.keys()]).toEqual(["2026-12-27", "2026-12-28"]);
    expect(ny.get("2026-12-27")).toHaveLength(1);
    expect(ny.get("2026-12-28")).toHaveLength(2);
  });
});

describe("month grid", () => {
  it("starts on Monday and fills the first and last week with neighbours", () => {
    const grid = monthGrid("2026-10", new Set(["2026-10-08"]));
    expect(grid.every((week) => week.length === 7)).toBe(true);
    // 1 October 2026 is a Thursday: three neighbouring days first.
    expect(grid[0]?.map((cell) => cell.date)).toEqual([
      "2026-09-28",
      "2026-09-29",
      "2026-09-30",
      "2026-10-01",
      "2026-10-02",
      "2026-10-03",
      "2026-10-04",
    ]);
    expect(grid[0]?.[0]?.inMonth).toBe(false);
    expect(grid.flat().filter((cell) => cell.available)).toHaveLength(1);
    expect(grid.at(-1)?.at(-1)?.date).toBe("2026-11-01");
  });

  it("never marks a neighbouring day available", () => {
    const grid = monthGrid("2026-10", new Set(["2026-09-30"]));
    expect(grid.flat().some((cell) => cell.available)).toBe(false);
  });

  it("handles a month that starts on Monday and a leap February", () => {
    expect(monthGrid("2026-06", new Set())[0]?.[0]?.date).toBe("2026-06-01");
    expect(
      monthGrid("2028-02", new Set())
        .flat()
        .filter((c) => c.inMonth),
    ).toHaveLength(29);
  });
});

describe("labels", () => {
  it("formats the month, weekdays and day heading as the design shows", () => {
    expect(monthLabel("2026-10")).toBe("October 2026");
    expect(weekdayLetters()).toEqual(["M", "T", "W", "T", "F", "S", "S"]);
    expect(dayHeading("2026-10-08")).toBe("Thursday, 8 October");
  });

  it("writes 12 hour times with a plain space and capital AM or PM", () => {
    const four30 = new Date("2026-10-08T11:00:00Z");
    expect(timeLabel(four30, "Asia/Kolkata", false)).toBe("4:30 PM");
    expect(
      timeLabel(new Date("2026-10-08T04:30:00Z"), "Asia/Kolkata", false),
    ).toBe("10:00 AM");
    expect(
      timeLabel(new Date("2026-10-08T06:30:00Z"), "Asia/Kolkata", false),
    ).toBe("12:00 PM");
    expect(
      timeLabel(new Date("2026-10-07T18:30:00Z"), "Asia/Kolkata", false),
    ).toBe("12:00 AM");
    expect(timeLabel(four30, "Asia/Kolkata", false)).not.toMatch(
      /\u202f|\u00a0/,
    );
  });

  it("adds the zone name only where a clock change repeats a label", () => {
    // 1 November 2026: 1:30 AM happens twice in New York.
    const starts = [
      new Date("2026-11-01T05:30:00Z"),
      new Date("2026-11-01T06:30:00Z"),
      new Date("2026-11-01T08:00:00Z"),
    ];
    expect(timeLabels(starts, "America/New_York")).toEqual([
      "1:30 AM EDT",
      "1:30 AM EST",
      "3:00 AM",
    ]);
  });
});

describe("neighbour months", () => {
  it("finds the nearest month with dates in each direction, skipping gaps", () => {
    const months = ["2026-12", "2027-01", "2027-04"];
    expect(neighbourMonths("2027-01", months)).toEqual({
      previous: "2026-12",
      next: "2027-04",
    });
    expect(neighbourMonths("2026-12", months).previous).toBeUndefined();
    expect(neighbourMonths("2027-04", months).next).toBeUndefined();
    expect(neighbourMonths("2027-02", months)).toEqual({
      previous: "2027-01",
      next: "2027-04",
    });
  });
});
