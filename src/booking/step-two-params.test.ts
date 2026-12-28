import { describe, expect, it } from "vitest";

import { parseStepTwoParams } from "./step-two-params";

describe("parseStepTwoParams", () => {
  it("reads good values", () => {
    const parsed = parseStepTwoParams({
      month: "2026-12",
      date: "2026-12-29",
      slot: "2026-12-29T05:00:00.000Z",
      tz: "America/New_York",
    });
    expect(parsed.month).toBe("2026-12");
    expect(parsed.date).toBe("2026-12-29");
    expect(parsed.slot?.toISOString()).toBe("2026-12-29T05:00:00.000Z");
    expect(parsed.slotGiven).toBe(true);
    expect(parsed.tz).toBe("America/New_York");
  });

  it("treats every unusable value as absent", () => {
    const parsed = parseStepTwoParams({
      month: "2026-13",
      date: "2026-02-30",
      slot: "tomorrow",
      tz: "Mars/Olympus",
    });
    expect(parsed).toEqual({
      month: undefined,
      date: undefined,
      slot: undefined,
      slotGiven: true,
      tz: undefined,
    });
    expect(parseStepTwoParams({}).slotGiven).toBe(false);
    expect(parseStepTwoParams({ slot: "" }).slotGiven).toBe(false);
  });

  it("canonicalises the zone and drops offset zones", () => {
    expect(parseStepTwoParams({ tz: "america/new_york" }).tz).toBe(
      "America/New_York",
    );
    expect(parseStepTwoParams({ tz: "+05:30" }).tz).toBeUndefined();
  });

  it("uses the first value of a repeated parameter", () => {
    expect(parseStepTwoParams({ month: ["2026-12", "bad"] }).month).toBe(
      "2026-12",
    );
    expect(
      parseStepTwoParams({ month: ["bad", "2026-12"] }).month,
    ).toBeUndefined();
  });

  it("accepts any ISO datetime that parses, with or without milliseconds or an offset", () => {
    for (const slot of [
      "2026-12-29T05:00:00Z",
      "2026-12-29T05:00:00.000Z",
      "2026-12-29T10:30:00+05:30",
    ]) {
      expect(parseStepTwoParams({ slot }).slot?.getTime(), slot).toBe(
        Date.parse("2026-12-29T05:00:00Z"),
      );
    }
    expect(
      parseStepTwoParams({ slot: "2026-13-40T05:00:00Z" }).slot,
    ).toBeUndefined();
  });
});

describe("parseStepTwoParams hold (spec 0008, AC-6)", () => {
  const TOKEN = "00000000-0000-4000-8000-000000000001";
  it("keeps a token shaped value, lowercased, and ignores anything else", () => {
    expect(parseStepTwoParams({ hold: TOKEN }).hold).toBe(TOKEN);
    expect(parseStepTwoParams({ hold: TOKEN.toUpperCase() }).hold).toBe(TOKEN);
    expect(parseStepTwoParams({ hold: [TOKEN, "x"] }).hold).toBe(TOKEN);
    expect(parseStepTwoParams({ hold: "nope" }).hold).toBeUndefined();
    expect(parseStepTwoParams({ hold: "" }).hold).toBeUndefined();
    expect(parseStepTwoParams({}).hold).toBeUndefined();
  });
});
