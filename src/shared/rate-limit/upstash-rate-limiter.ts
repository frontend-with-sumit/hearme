import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

import {
  SUBMIT_LIMIT,
  SUBMIT_WINDOW_MS,
  type RateLimitDecision,
  type RateLimiter,
} from "./rate-limiter";

/// The Upstash Redis limiter (spec 0008, AC-8). Two traps in the library are
/// handled here. It lets a request through when its own timeout fires
/// (`reason: "timeout"`), so its timeout is switched off and this module races
/// the call against its own timer, and any answer carrying a reason other than
/// a cache or deny list block is treated as unavailable. A store that is down or
/// slow therefore fails closed, as the engineer chose.

/// What the library's `limit` call gives back, as far as this module reads it.
export type LimitCall = (
  key: string,
) => Promise<{ success: boolean; reason?: string }>;

export const UPSTASH_TIMEOUT_MS = 1000;

/// Wraps a `limit` call with the timeout and the explicit reason check. Exported
/// so tests can drive it with a slow or failing fake.
export function createLimiterFromCall(
  limit: LimitCall,
  timeoutMs: number = UPSTASH_TIMEOUT_MS,
): RateLimiter {
  return {
    async check(key): Promise<RateLimitDecision> {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => resolve("timeout"), timeoutMs);
      });
      try {
        const outcome = await Promise.race([limit(key), timedOut]);
        if (outcome === "timeout") {
          return { kind: "UNAVAILABLE", reason: "timeout" };
        }
        if (outcome.reason === "cacheBlock" || outcome.reason === "denyList") {
          return { kind: "LIMITED" };
        }
        if (outcome.reason !== undefined) {
          // "timeout" from the library, or a reason we do not know: not trusted.
          return { kind: "UNAVAILABLE", reason: outcome.reason };
        }
        return outcome.success ? { kind: "ALLOWED" } : { kind: "LIMITED" };
      } catch (error) {
        return {
          kind: "UNAVAILABLE",
          reason: error instanceof Error ? error.name : "error",
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/// Builds the real limiter from the Redis REST address and token.
export function createUpstashRateLimiter(connection: {
  url: string;
  token: string;
}): RateLimiter {
  const limiter = new Ratelimit({
    redis: new Redis(connection),
    limiter: Ratelimit.slidingWindow(SUBMIT_LIMIT, `${SUBMIT_WINDOW_MS} ms`),
    prefix: "hearme:book",
    // Off: this module owns the timeout (see the note at the top).
    timeout: 0,
    ephemeralCache: false,
    analytics: false,
  });
  return createLimiterFromCall((key) => limiter.limit(key));
}
