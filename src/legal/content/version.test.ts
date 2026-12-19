import { describe, expect, it } from "vitest";

import { compareVersions, parseVersion } from "./version";

describe("parseVersion", () => {
  it("reads a plain date as revision 0", () => {
    expect(parseVersion("2026-12-20")).toEqual({
      year: 2026,
      month: 12,
      day: 20,
      revision: 0,
    });
  });

  it("reads a date with a revision number", () => {
    expect(parseVersion("2026-12-20-3")?.revision).toBe(3);
  });

  it.each([
    "",
    "tracer-0",
    "2026-12",
    "2026-13-01",
    "2026-02-30",
    "2026-12-20-",
    "2026-12-20-x",
    "26-12-20",
    " 2026-12-20",
  ])("rejects %j", (value) => {
    expect(parseVersion(value)).toBeUndefined();
  });
});

describe("compareVersions", () => {
  const v = (value: string) => {
    const parsed = parseVersion(value);
    if (!parsed) throw new Error(`test version ${value} is invalid`);
    return parsed;
  };

  it("orders by date first", () => {
    expect(compareVersions(v("2026-12-19"), v("2026-12-20"))).toBeLessThan(0);
    expect(compareVersions(v("2027-01-01"), v("2026-12-31"))).toBeGreaterThan(
      0,
    );
  });

  it("puts a revision after the plain date of the same day", () => {
    expect(compareVersions(v("2026-12-20"), v("2026-12-20-1"))).toBeLessThan(0);
  });

  it("compares revisions as numbers, not as text", () => {
    expect(
      compareVersions(v("2026-12-20-10"), v("2026-12-20-2")),
    ).toBeGreaterThan(0);
  });

  it("treats the same version as equal", () => {
    expect(compareVersions(v("2026-12-20-2"), v("2026-12-20-2"))).toBe(0);
  });
});
