import { describe, expect, it } from "vitest";
import { findSlot, generateSlots } from "./slots";

describe("generateSlots", () => {
  it("gives 10 slots: the next 5 IST days from tomorrow, at 10:00 and 15:00 IST", () => {
    const slots = generateSlots(new Date("2027-03-10T06:00:00.000Z"), 30); // 11:30 IST on the 10th

    expect(slots.map((s) => s.startsAt.toISOString())).toEqual([
      "2027-03-11T04:30:00.000Z",
      "2027-03-11T09:30:00.000Z",
      "2027-03-12T04:30:00.000Z",
      "2027-03-12T09:30:00.000Z",
      "2027-03-13T04:30:00.000Z",
      "2027-03-13T09:30:00.000Z",
      "2027-03-14T04:30:00.000Z",
      "2027-03-14T09:30:00.000Z",
      "2027-03-15T04:30:00.000Z",
      "2027-03-15T09:30:00.000Z",
    ]);
  });

  it("makes each slot as long as the session type", () => {
    const [first] = generateSlots(new Date("2027-03-10T06:00:00.000Z"), 45);

    expect(first.endsAt.getTime() - first.startsAt.getTime()).toBe(45 * 60_000);
  });

  it("uses the IST date, not the UTC date: 23:00 UTC on the 10th is already the 11th in IST", () => {
    const [first] = generateSlots(new Date("2027-03-10T23:00:00.000Z"), 30);

    // IST "today" is the 11th, so tomorrow is the 12th.
    expect(first.startsAt.toISOString()).toBe("2027-03-12T04:30:00.000Z");
  });

  it("is pure: the same now gives the same slots", () => {
    const now = new Date("2027-03-10T06:00:00.000Z");

    expect(generateSlots(now, 30)).toEqual(generateSlots(now, 30));
  });
});

describe("findSlot", () => {
  const slots = generateSlots(new Date("2027-03-10T06:00:00.000Z"), 30);

  it("finds a generated slot by its exact start", () => {
    expect(findSlot(slots, new Date("2027-03-11T04:30:00.000Z"))).toBe(
      slots[0],
    );
  });

  it("rejects a time that is not a generated slot", () => {
    expect(findSlot(slots, new Date("2027-03-11T04:45:00.000Z"))).toBe(
      undefined,
    );
  });
});
