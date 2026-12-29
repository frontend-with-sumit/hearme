import type { RateLimiter } from "./rate-limiter";

/// A sliding window limiter held in this process's memory, for local runs and CI
/// where there is no Redis (spec 0008, AC-8). It is per process, so it is not a
/// real guard on Vercel; the env module requires Upstash there. The clock is
/// passed in so tests do not wait.
export function createMemoryRateLimiter(options: {
  limit: number;
  windowMs: number;
  now: () => number;
}): RateLimiter {
  const hits = new Map<string, readonly number[]>();
  return {
    async check(key) {
      const now = options.now();
      const recent = (hits.get(key) ?? []).filter(
        (at) => at > now - options.windowMs,
      );
      if (recent.length >= options.limit) {
        hits.set(key, recent);
        return { kind: "LIMITED" };
      }
      hits.set(key, [...recent, now]);
      return { kind: "ALLOWED" };
    },
  };
}
