import { describe, expect, it } from "vitest";
import { createLimiterFromCall } from "./upstash-rate-limiter";

/// The Upstash wrapper's own timeout and reason check (spec 0008, AC-8), driven
/// by fakes: the library would let a slow or timed out call through.
describe("createLimiterFromCall", () => {
  it("allows a successful answer and limits a refused one", async () => {
    expect(
      await createLimiterFromCall(async () => ({ success: true })).check("k"),
    ).toEqual({ kind: "ALLOWED" });
    expect(
      await createLimiterFromCall(async () => ({ success: false })).check("k"),
    ).toEqual({ kind: "LIMITED" });
  });

  it("treats a cache or deny list block as limited", async () => {
    for (const reason of ["cacheBlock", "denyList"]) {
      expect(
        await createLimiterFromCall(async () => ({
          success: false,
          reason,
        })).check("k"),
      ).toEqual({ kind: "LIMITED" });
    }
  });

  it("fails closed on a slow store, even though the library would let it through", async () => {
    const slow = createLimiterFromCall(
      () =>
        new Promise((resolve) =>
          setTimeout(() => resolve({ success: true }), 200),
        ),
      20,
    );

    expect(await slow.check("k")).toEqual({
      kind: "UNAVAILABLE",
      reason: "timeout",
    });
  });

  it("fails closed when the library itself reports a timeout (success true, reason timeout)", async () => {
    const limiter = createLimiterFromCall(async () => ({
      success: true,
      reason: "timeout",
    }));

    expect(await limiter.check("k")).toEqual({
      kind: "UNAVAILABLE",
      reason: "timeout",
    });
  });

  it("fails closed on an unknown reason and on a thrown error, never throwing", async () => {
    expect(
      await createLimiterFromCall(async () => ({
        success: true,
        reason: "mystery",
      })).check("k"),
    ).toEqual({ kind: "UNAVAILABLE", reason: "mystery" });
    expect(
      await createLimiterFromCall(async () => {
        throw new Error("connection refused: 10.0.0.1");
      }).check("k"),
    ).toEqual({ kind: "UNAVAILABLE", reason: "Error" });
  });
});
