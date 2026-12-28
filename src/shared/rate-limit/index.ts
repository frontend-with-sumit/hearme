import { getEnv } from "../env";
import { createMemoryRateLimiter } from "./memory-rate-limiter";
import {
  SUBMIT_LIMIT,
  SUBMIT_WINDOW_MS,
  type RateLimiter,
} from "./rate-limiter";
import { createUpstashRateLimiter } from "./upstash-rate-limiter";

/// The limiter for this process: Upstash when its address and token are set
/// (always, on Vercel preview and production), otherwise the in memory one for
/// local runs and CI (spec 0008, AC-8). Built once and reused.
let cached: RateLimiter | undefined;

export function getRateLimiter(): RateLimiter {
  if (!cached) {
    const { upstash } = getEnv();
    cached = upstash
      ? createUpstashRateLimiter(upstash)
      : createMemoryRateLimiter({
          limit: SUBMIT_LIMIT,
          windowMs: SUBMIT_WINDOW_MS,
          now: Date.now,
        });
  }
  return cached;
}
