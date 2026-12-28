import { describe, expect, it } from "vitest";

import { resolveBookView, type BookableSession } from "./book-view";

const make = (id: string, minutes: number): BookableSession => ({
  id,
  name: `n${minutes}`,
  tagline: "",
  durationMinutes: minutes,
  priceInPaise: 1000,
  gstRatePercent: 0,
});
const A = "c3617395-57b4-4185-aec2-e63790412ff5";
const B = "3d4c2d65-9f03-4f39-a31d-91c8c082db69";
const two = [make(A, 30), make(B, 60)];

describe("resolveBookView", () => {
  it("shows step 1 with nothing chosen on a bare /book", () => {
    expect(resolveBookView({}, two)).toEqual({
      kind: "choose",
      selectedId: undefined,
      error: undefined,
    });
  });

  it("selects the card named by a valid session (AC-2)", () => {
    expect(resolveBookView({ session: B }, two)).toEqual({
      kind: "choose",
      selectedId: B,
      error: undefined,
    });
  });

  it("goes to step 2 only for step=time with a valid session (AC-3)", () => {
    expect(resolveBookView({ step: "time", session: B }, two)).toEqual({
      kind: "time",
      session: two[1],
    });
  });

  it("goes to the placeholder step 3 only for step=details with a valid session (spec 0007, AC-7)", () => {
    expect(resolveBookView({ step: "details", session: B }, two)).toEqual({
      kind: "details",
      session: two[1],
    });
  });

  it("treats step=details like step=time when the session is missing or bad (spec 0006, AC-4)", () => {
    expect(resolveBookView({ step: "details" }, two)).toMatchObject({
      kind: "choose",
      error: "choose",
    });
    expect(
      resolveBookView({ step: "details", session: "not-a-uuid" }, two),
    ).toMatchObject({ kind: "choose", error: "unavailable" });
  });

  it("asks to choose for step=time with no or an empty session (AC-2, AC-4)", () => {
    for (const params of [{ step: "time" }, { step: "time", session: "" }]) {
      expect(resolveBookView(params, two)).toMatchObject({
        kind: "choose",
        error: "choose",
      });
    }
  });

  it("says not available for a bad, unknown or retired session (AC-4)", () => {
    const unknown = "11111111-1111-4111-8111-111111111111";
    for (const params of [
      { session: "not-a-uuid" },
      { session: unknown },
      { step: "time", session: "x" },
    ]) {
      expect(resolveBookView(params, two)).toMatchObject({
        kind: "choose",
        selectedId: undefined,
        error: "unavailable",
      });
    }
  });

  it("uses the first of a repeated session and treats other steps as step 1", () => {
    expect(resolveBookView({ session: [A, B] }, two)).toMatchObject({
      selectedId: A,
    });
    expect(resolveBookView({ step: "payment", session: B }, two)).toMatchObject(
      { kind: "choose", selectedId: B },
    );
    expect(resolveBookView({ step: ["time", "x"], session: B }, two)).toEqual({
      kind: "time",
      session: two[1],
    });
  });

  it("preselects a single bookable session (AC-2)", () => {
    expect(resolveBookView({}, [two[0]!])).toMatchObject({ selectedId: A });
  });

  it("selects nothing when a single session comes with an error (AC-4)", () => {
    expect(resolveBookView({ session: "not-a-uuid" }, [two[0]!])).toEqual({
      kind: "choose",
      selectedId: undefined,
      error: "unavailable",
    });
    expect(resolveBookView({ step: "time" }, [two[0]!])).toEqual({
      kind: "choose",
      selectedId: undefined,
      error: "choose",
    });
  });

  it("is closed when nothing is bookable (AC-10)", () => {
    expect(resolveBookView({ step: "time", session: A }, [])).toEqual({
      kind: "closed",
    });
  });
});
