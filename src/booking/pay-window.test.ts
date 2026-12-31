import { describe, expect, it } from "vitest";

import {
  BROWSER_CUTOFF_MS,
  PAY_CUTOFF_MS,
  announcementFor,
  browserPhase,
  formatClock,
  laterPhase,
  secondsLeft,
  serverPhase,
} from "./pay-window";

/// The pay window rules (spec 0009, AC-3, AC-4, AC-5, AC-12, AC-14).

describe("serverPhase", () => {
  it("is waiting at 61 seconds and closed at exactly 60", () => {
    expect(serverPhase(61_000)).toBe("WAITING");
    expect(serverPhase(PAY_CUTOFF_MS)).toBe("PAY_CLOSED");
  });
  it("is ended at zero and below", () => {
    expect(serverPhase(1)).toBe("PAY_CLOSED");
    expect(serverPhase(0)).toBe("ENDED");
    expect(serverPhase(-5)).toBe("ENDED");
  });
});

describe("browserPhase", () => {
  it("closes Pay two seconds before the server does", () => {
    expect(BROWSER_CUTOFF_MS).toBe(PAY_CUTOFF_MS + 2_000);
    expect(browserPhase(63_000)).toBe("WAITING");
    expect(browserPhase(62_000)).toBe("PAY_CLOSED");
    expect(browserPhase(0)).toBe("ENDED");
  });
});

describe("laterPhase", () => {
  it("never goes back", () => {
    expect(laterPhase("PAY_CLOSED", "WAITING")).toBe("PAY_CLOSED");
    expect(laterPhase("ENDED", "PAY_CLOSED")).toBe("ENDED");
    expect(laterPhase("WAITING", "ENDED")).toBe("ENDED");
  });
});

describe("formatClock", () => {
  it("rounds up so it never shows 0:00 before the end", () => {
    expect(formatClock(582_000)).toBe("9:42");
    expect(formatClock(581_001)).toBe("9:42");
    expect(formatClock(1)).toBe("0:01");
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(-100)).toBe("0:00");
    expect(formatClock(600_000)).toBe("10:00");
  });
  it("matches secondsLeft", () => {
    expect(secondsLeft(1_001)).toBe(2);
    expect(secondsLeft(-1)).toBe(0);
  });
});

describe("announcementFor", () => {
  it("announces a moment only when it is crossed", () => {
    expect(announcementFor(121_000, 120_000)).toBe("TWO_MINUTES");
    expect(announcementFor(61_000, 60_000)).toBe("CUTOFF");
    expect(announcementFor(1_000, 0)).toBe("ENDED");
    expect(announcementFor(119_000, 118_000)).toBeUndefined();
  });
  it("says nothing for a moment already passed at load", () => {
    expect(announcementFor(90_000, 90_000)).toBeUndefined();
  });
  it("announces only the latest moment when a sleep skips several", () => {
    expect(announcementFor(200_000, 30_000)).toBe("CUTOFF");
    expect(announcementFor(200_000, -10_000)).toBe("ENDED");
  });
});
