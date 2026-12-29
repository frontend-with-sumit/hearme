import { describe, expect, it } from "vitest";
import { summaryLines, whenIn } from "./summary-line";

/// The step 3 summary pill text (spec 0008, AC-1).
const SLOT = new Date("2026-10-08T11:00:00Z"); // 4:30 PM IST

describe("whenIn", () => {
  it("matches the Figma wording for IST", () => {
    expect(whenIn(SLOT, 60, "Asia/Kolkata")).toBe(
      "Thu 8 Oct · 4:30–5:30 PM IST",
    );
  });

  it("names both meridiems when the session crosses noon", () => {
    expect(whenIn(new Date("2026-10-08T06:00:00Z"), 60, "Asia/Kolkata")).toBe(
      "Thu 8 Oct · 11:30 AM–12:30 PM IST",
    );
  });

  it("uses the visitor's own day and hours in another zone", () => {
    const text = whenIn(SLOT, 30, "America/New_York");
    expect(text).toMatch(/^Thu 8 Oct · 7:00–7:30 AM /);
  });

  it("rolls the day over for a zone that is already tomorrow", () => {
    expect(whenIn(new Date("2026-10-08T20:00:00Z"), 60, "Asia/Kolkata")).toBe(
      "Fri 9 Oct · 1:30–2:30 AM IST",
    );
  });
});

describe("summaryLines", () => {
  it("adds the IST line only outside IST", () => {
    expect(summaryLines(SLOT, 60, "Asia/Kolkata").ist).toBeUndefined();
    expect(summaryLines(SLOT, 60, "America/New_York").ist).toBe(
      "Thu 8 Oct · 4:30–5:30 PM IST",
    );
  });
});
