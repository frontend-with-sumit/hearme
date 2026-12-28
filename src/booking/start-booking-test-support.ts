import { randomUUID } from "node:crypto";

import type { RateLimiter } from "../shared/rate-limit/rate-limiter";

/// Helpers for tests that call startBooking against a real database. The caps
/// (one live hold per email, 30 in total, spec 0008 AC-8) mean every test hold
/// needs its own email, and the rate limiter is out of the way unless a test
/// is about it.

export const allowAll: RateLimiter = {
  check: async () => ({ kind: "ALLOWED" }),
};

/// The guard dependencies for a test that is not about the guards.
export const noGuards = {
  limiter: allowAll,
  rateKey: "test",
  // Shared test databases hold many live bookings at once.
  holdCaps: { perEmail: 1_000, total: 100_000 },
};

/// A fresh address, so no two test holds share an email.
export const uniqueEmail = (): string => `asha+${randomUUID()}@example.com`;
