/// The rate limit port (spec 0008, AC-8). The booking code talks to this small
/// interface, never to Redis, so tests use a fake or the in memory version and
/// deployed runs use Upstash. `check` never throws: a store that is down or slow
/// is a value (`UNAVAILABLE`), and the caller decides to fail closed.

export type RateLimitDecision =
  | { kind: "ALLOWED" }
  | { kind: "LIMITED" }
  /// The store failed, timed out or answered in a way we cannot trust.
  | { kind: "UNAVAILABLE"; reason: string };

export type RateLimiter = {
  /// Counts one attempt for `key` and says whether it may go ahead. The key is
  /// already a keyed hash: a limiter never sees a raw address.
  check(key: string): Promise<RateLimitDecision>;
};

/// 5 submits per 10 minutes, sliding (spec 0008, AC-8).
export const SUBMIT_LIMIT = 5;
export const SUBMIT_WINDOW_MS = 10 * 60_000;
