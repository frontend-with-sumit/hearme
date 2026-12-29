import { describe, expect, it } from "vitest";
import { createMemoryRateLimiter } from "./memory-rate-limiter";

/// The in memory sliding window limiter (spec 0008, AC-8).
describe("createMemoryRateLimiter", () => {
  const make = () => {
    let now = 0;
    const limiter = createMemoryRateLimiter({
      limit: 5,
      windowMs: 600_000,
      now: () => now,
    });
    return { limiter, advance: (ms: number) => (now += ms) };
  };

  it("allows 5 and refuses the 6th inside the window", async () => {
    const { limiter } = make();
    for (let i = 0; i < 5; i++) {
      expect(await limiter.check("k")).toEqual({ kind: "ALLOWED" });
    }
    expect(await limiter.check("k")).toEqual({ kind: "LIMITED" });
  });

  it("slides: an attempt frees up once it is older than the window", async () => {
    const { limiter, advance } = make();
    for (let i = 0; i < 5; i++) await limiter.check("k");
    advance(600_001);
    expect(await limiter.check("k")).toEqual({ kind: "ALLOWED" });
  });

  it("keeps keys apart and does not count a refused attempt", async () => {
    const { limiter, advance } = make();
    for (let i = 0; i < 5; i++) await limiter.check("a");
    await limiter.check("a");
    expect(await limiter.check("b")).toEqual({ kind: "ALLOWED" });
    advance(600_001);
    expect(await limiter.check("a")).toEqual({ kind: "ALLOWED" });
  });
});
