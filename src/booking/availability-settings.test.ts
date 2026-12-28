import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  LAUNCH_WEEKLY_HOURS,
  isRealIstDate,
  parseAvailabilitySettings,
} from "./availability-settings";

const valid = {
  weeklyHours: LAUNCH_WEEKLY_HOURS,
  blockedDates: ["2026-12-25"],
  bufferMinutes: 15,
  minNoticeMinutes: 60,
  bookingWindowDays: 30,
  maxPerDay: 4,
};

const fieldsOf = (row: unknown): string[] => {
  const result = parseAvailabilitySettings(row);
  return result.ok ? [] : result.error.fields;
};

describe("parseAvailabilitySettings", () => {
  it("accepts the launch settings", () => {
    expect(parseAvailabilitySettings(valid).ok).toBe(true);
  });

  it("accepts a missing day and an empty day as closed", () => {
    const row = {
      ...valid,
      weeklyHours: { mon: [], tue: [{ start: "09:00", end: "10:00" }] },
    };
    expect(parseAvailabilitySettings(row).ok).toBe(true);
  });

  it("treats a missing row as invalid, without throwing", () => {
    expect(parseAvailabilitySettings(undefined).ok).toBe(false);
    expect(parseAvailabilitySettings(null).ok).toBe(false);
  });

  it("rejects the old empty array and unknown keys", () => {
    expect(fieldsOf({ ...valid, weeklyHours: [] })).toContain("weeklyHours");
    expect(fieldsOf({ ...valid, weeklyHours: { monday: [] } })).toContain(
      "weeklyHours",
    );
  });

  it.each([
    ["start after end", [{ start: "13:00", end: "10:00" }]],
    ["start equals end", [{ start: "10:00", end: "10:00" }]],
    ["24:00 end", [{ start: "10:00", end: "24:00" }]],
    ["bad format", [{ start: "9:00", end: "10:00" }]],
    [
      "overlap",
      [
        { start: "10:00", end: "12:00" },
        { start: "11:00", end: "13:00" },
      ],
    ],
  ])("rejects %s", (_name, ranges) => {
    expect(
      fieldsOf({ ...valid, weeklyHours: { mon: ranges } }).some((f) =>
        f.startsWith("weeklyHours.mon"),
      ),
    ).toBe(true);
  });

  it("allows ranges that touch", () => {
    const row = {
      ...valid,
      weeklyHours: {
        mon: [
          { start: "10:00", end: "12:00" },
          { start: "12:00", end: "13:00" },
        ],
      },
    };
    expect(parseAvailabilitySettings(row).ok).toBe(true);
  });

  it("rejects blocked dates that are not real dates", () => {
    expect(fieldsOf({ ...valid, blockedDates: ["2026-02-30"] })).toContain(
      "blockedDates.0",
    );
    expect(isRealIstDate("2028-02-29")).toBe(true);
    expect(isRealIstDate("2026-02-29")).toBe(false);
    expect(isRealIstDate("26-1-1")).toBe(false);
  });

  it("rejects negative, fractional and oversized numbers", () => {
    expect(fieldsOf({ ...valid, bufferMinutes: -1 })).toContain(
      "bufferMinutes",
    );
    expect(fieldsOf({ ...valid, maxPerDay: 1.5 })).toContain("maxPerDay");
    expect(fieldsOf({ ...valid, bookingWindowDays: 181 })).toContain(
      "bookingWindowDays",
    );
    expect(
      parseAvailabilitySettings({ ...valid, bookingWindowDays: 180 }).ok,
    ).toBe(true);
    expect(
      parseAvailabilitySettings({
        ...valid,
        maxPerDay: 0,
        bookingWindowDays: 0,
      }).ok,
    ).toBe(true);
  });

  it("reports field names only, never values", () => {
    expect(
      JSON.stringify(fieldsOf({ ...valid, blockedDates: ["secret-9"] })),
    ).not.toContain("secret");
  });
});

describe("migration 0004 literal", () => {
  const sql = readFileSync(
    new URL(
      "../../prisma/migrations/0004_fill_launch_weekly_hours/migration.sql",
      import.meta.url,
    ),
    "utf8",
  );

  it("equals LAUNCH_WEEKLY_HOURS", () => {
    const literal = /SET "weeklyHours" = '(.+?)'::jsonb/.exec(sql)?.[1];
    expect(literal).toBeDefined();
    expect(JSON.parse(literal ?? "")).toEqual(LAUNCH_WEEKLY_HOURS);
  });

  it("only fills the empty seed value", () => {
    expect(sql).toContain(`WHERE "weeklyHours" = '{}'::jsonb`);
  });
});
