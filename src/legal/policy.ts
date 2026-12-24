import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

import type { PrismaClient } from "../generated/prisma/client";
import { REFUND_WINDOW_HOURS } from "./content/settings";

/// Keeps the CancellationPolicy table in step with the number the refund page
/// shows (spec 0005, AC-9), so a visitor is told what the system will enforce.

/// The one key this spec defines for `CancellationPolicy.rules`. Scope item 23
/// owns the full shape and may add more.
export const cancellationRulesSchema = z.object({
  fullRefundUntilHoursBefore: z.number(),
});
export type CancellationRules = z.infer<typeof cancellationRulesSchema>;

/// The rules the settings call for right now.
export const desiredCancellationRules = (): CancellationRules => ({
  fullRefundUntilHoursBefore: REFUND_WINDOW_HOURS,
});

/// Makes the policy in force at `now` match the settings. The active row is the
/// one with the latest `effectiveFrom` not after `now`. When its `rules` differ
/// from the settings (or there is no row yet) a new effective dated row is
/// added, never an edit of the old one, because bookings point at the policy
/// that applied when they were made. The change is recorded in the AuditLog,
/// with no personal data. Safe to run again: a matching row means nothing is
/// written.
export async function ensureCancellationPolicy(
  db: PrismaClient,
  now: Date,
): Promise<{ policyId: string; created: boolean }> {
  const desired = desiredCancellationRules();
  const active = await db.cancellationPolicy.findFirst({
    where: { effectiveFrom: { lte: now } },
    orderBy: { effectiveFrom: "desc" },
  });

  const parsed = cancellationRulesSchema.safeParse(active?.rules);
  if (active && parsed.success && isDeepStrictEqual(parsed.data, desired)) {
    return { policyId: active.id, created: false };
  }

  return db.$transaction(async (tx) => {
    const policy = await tx.cancellationPolicy.create({
      data: { effectiveFrom: now, rules: desired },
    });
    await tx.auditLog.create({
      data: {
        actorType: "SYSTEM",
        action: "POLICY_CHANGED",
        targetType: "CancellationPolicy",
        targetId: policy.id,
        metadata: {
          previousPolicyId: active?.id ?? null,
          rules: desired,
        },
      },
    });
    return { policyId: policy.id, created: true };
  });
}
