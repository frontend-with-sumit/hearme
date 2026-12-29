import { describe, expect, it } from "vitest";
import { withoutBooking } from "./availability";
import {
  classifyHold,
  ownHoldIdFor,
  parseHoldToken,
  type HoldRecord,
} from "./own-hold";

/// The visitor's own hold (spec 0008, AC-5, AC-6): what a found booking means.
const NOW = new Date("2030-01-01T10:00:00.000Z");
const START = new Date("2030-01-02T04:30:00.000Z");

const record = (change: Partial<HoldRecord> = {}): HoldRecord => ({
  id: "b1",
  joinToken: "00000000-0000-4000-8000-000000000001",
  status: "HELD",
  holdExpiresAt: new Date("2030-01-01T10:05:00.000Z"),
  sessionTypeId: "s1",
  startsAt: START,
  paid: false,
  ...change,
});

describe("parseHoldToken", () => {
  it("accepts a uuid shaped token and rejects the rest", () => {
    expect(parseHoldToken(record().joinToken)).toBe(record().joinToken);
    expect(parseHoldToken("x")).toBeUndefined();
    expect(parseHoldToken(undefined)).toBeUndefined();
  });
});

describe("classifyHold", () => {
  it("is editable while held and not expired", () => {
    expect(classifyHold(record(), NOW)).toMatchObject({ kind: "EDITABLE" });
  });

  it.each([
    ["confirmed", record({ status: "CONFIRMED", holdExpiresAt: undefined })],
    ["completed", record({ status: "COMPLETED", holdExpiresAt: undefined })],
    ["held with a captured payment", record({ paid: true })],
  ])("is paid when %s, so the status page takes over", (_name, found) => {
    expect(classifyHold(found, NOW)).toEqual({
      kind: "PAID",
      joinToken: found.joinToken,
    });
  });

  it.each([
    ["unknown", undefined],
    ["expired by time", record({ holdExpiresAt: NOW })],
    ["cancelled", record({ status: "CANCELLED" })],
    ["marked expired", record({ status: "EXPIRED" })],
  ])("is nothing when %s", (_name, found) => {
    expect(classifyHold(found, NOW)).toBeUndefined();
  });
});

describe("ownHoldIdFor", () => {
  const state = classifyHold(record(), NOW);

  it("names an editable hold whatever its session or start", () => {
    expect(ownHoldIdFor(state)).toBe("b1");
    expect(ownHoldIdFor(undefined)).toBeUndefined();
  });

  it("names nothing for a paid, expired or unknown hold", () => {
    expect(
      ownHoldIdFor(classifyHold(record({ status: "CONFIRMED" }), NOW)),
    ).toBeUndefined();
    expect(
      ownHoldIdFor(
        classifyHold(
          record({ holdExpiresAt: new Date("2030-01-01T09:00:00.000Z") }),
          NOW,
        ),
      ),
    ).toBeUndefined();
  });
});

describe("withoutBooking", () => {
  const rows = [{ id: "a" }, { id: "b" }, {}] as never[];
  it("leaves one booking out, or none", () => {
    expect(withoutBooking(rows, "a")).toHaveLength(2);
    expect(withoutBooking(rows, undefined)).toHaveLength(3);
  });
});
