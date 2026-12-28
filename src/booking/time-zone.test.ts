import { describe, expect, it } from "vitest";

import { canonicalTimeZone, timeZoneLabel, timeZoneList } from "./time-zone";

describe("time zones", () => {
  it("accepts real zones and rejects the rest", () => {
    expect(canonicalTimeZone("Asia/Kolkata")).toMatch(
      /^Asia\/(Kolkata|Calcutta)$/,
    );
    expect(canonicalTimeZone("America/New_York")).toBe("America/New_York");
    expect(canonicalTimeZone("Mars/Olympus")).toBeUndefined();
    expect(canonicalTimeZone("")).toBeUndefined();
  });

  it("collapses case variants to one canonical name", () => {
    expect(canonicalTimeZone("america/new_york")).toBe("America/New_York");
    expect(canonicalTimeZone("AMERICA/NEW_YORK")).toBe("America/New_York");
    expect(canonicalTimeZone("asia/kolkata")).toBe("Asia/Kolkata");
    expect(canonicalTimeZone("ASIA/CALCUTTA")).toBe("Asia/Kolkata");
  });

  it("rejects bare offsets", () => {
    expect(canonicalTimeZone("+05:30")).toBeUndefined();
    expect(canonicalTimeZone("-08:00")).toBeUndefined();
  });

  it("labels IST from a snippet, including the old name", () => {
    const at = new Date("2026-12-28T05:00:00Z");
    expect(timeZoneLabel("Asia/Kolkata", at)).toBe("India Standard Time (IST)");
    expect(timeZoneLabel("Asia/Calcutta", at)).toBe(
      "India Standard Time (IST)",
    );
  });

  it("labels other zones with the long name and the offset at that instant", () => {
    expect(
      timeZoneLabel("America/New_York", new Date("2026-12-28T05:00:00Z")),
    ).toBe("Eastern Standard Time (UTC\u221205:00)");
    expect(
      timeZoneLabel("America/New_York", new Date("2026-07-01T05:00:00Z")),
    ).toBe("Eastern Daylight Time (UTC\u221204:00)");
    expect(
      timeZoneLabel("Pacific/Auckland", new Date("2026-12-28T05:00:00Z")),
    ).toMatch(/\(UTC\+13:00\)$/);
    expect(timeZoneLabel("UTC", new Date("2026-12-28T05:00:00Z"))).toMatch(
      /\(UTC\+00:00\)$/,
    );
  });

  it("lists zones and adds the current one when missing", () => {
    expect(timeZoneList("Asia/Kolkata")).toContain("Asia/Kolkata");
    const withOld = timeZoneList("Asia/Calcutta");
    expect(withOld).toContain("Asia/Calcutta");
    expect(withOld.length).toBeGreaterThan(100);
  });
});
