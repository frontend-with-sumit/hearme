import { describe, expect, it } from "vitest";

import { firstName } from "./first-name";

describe("firstName (spec 0009, AC-10)", () => {
  it("takes the first word", () => {
    expect(firstName("Asha Verma")).toBe("Asha");
    expect(firstName("  Sam  ")).toBe("Sam");
  });
  it("keeps the whole name when the first word is an initial", () => {
    expect(firstName("A Verma")).toBe("A Verma");
    expect(firstName("A. Verma")).toBe("A. Verma");
    expect(firstName("Dr. Rao")).toBe("Dr. Rao");
  });
  it("cuts at 40 characters, by character not by byte", () => {
    expect(firstName("x".repeat(60))).toHaveLength(40);
    expect(firstName("😀".repeat(50))).toBe("😀".repeat(40));
    expect(firstName("A " + "y".repeat(60))).toHaveLength(40);
  });
  it("gives an empty string for an empty name", () => {
    expect(firstName("   ")).toBe("");
  });
});
