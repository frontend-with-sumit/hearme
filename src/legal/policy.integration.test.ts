import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PrismaClient } from "../generated/prisma/client";
import { REFUND_WINDOW_HOURS } from "./content/settings";
import { cancellationRulesSchema, ensureCancellationPolicy } from "./policy";

/// Real Postgres tests for the cancellation policy (spec 0005, AC-9). Runs only
/// when TEST_DATABASE_URL is set (see booking.integration.test.ts).

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("ensureCancellationPolicy on real Postgres", () => {
  let db: PrismaClient;
  const createdPolicyIds: string[] = [];

  beforeAll(() => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  });

  afterAll(async () => {
    if (!db) return;
    // The AuditLog rows stay (append only); the policy rows made here go.
    await db.cancellationPolicy.deleteMany({
      where: { id: { in: createdPolicyIds }, bookings: { none: {} } },
    });
    await db.$disconnect();
  });

  const activeAt = (now: Date) =>
    db.cancellationPolicy.findFirst({
      where: { effectiveFrom: { lte: now } },
      orderBy: { effectiveFrom: "desc" },
    });

  it("leaves the active policy matching the settings", async () => {
    const now = new Date();
    const result = await ensureCancellationPolicy(db, now);
    if (result.created) createdPolicyIds.push(result.policyId);

    const active = await activeAt(now);
    expect(cancellationRulesSchema.parse(active?.rules)).toEqual({
      fullRefundUntilHoursBefore: REFUND_WINDOW_HOURS,
    });
  });

  it("writes nothing when the active policy already matches", async () => {
    const now = new Date();
    const first = await ensureCancellationPolicy(db, now);
    if (first.created) createdPolicyIds.push(first.policyId);
    const policies = await db.cancellationPolicy.count();
    const audits = await db.auditLog.count({
      where: { action: "POLICY_CHANGED" },
    });

    const again = await ensureCancellationPolicy(db, new Date());

    expect(again).toEqual({ policyId: first.policyId, created: false });
    expect(await db.cancellationPolicy.count()).toBe(policies);
    expect(
      await db.auditLog.count({ where: { action: "POLICY_CHANGED" } }),
    ).toBe(audits);
  });

  it("adds a new effective dated row and an audit entry when the rules differ, keeping the old row", async () => {
    // A stale row with the old empty rules, dated now so it is the newest one
    // in force; the function runs a moment later.
    const stale = await db.cancellationPolicy.create({
      data: { effectiveFrom: new Date(), rules: {} },
    });
    createdPolicyIds.push(stale.id);
    const now = new Date(Date.now() + 10);

    const result = await ensureCancellationPolicy(db, now);
    createdPolicyIds.push(result.policyId);

    expect(result.created).toBe(true);
    expect(result.policyId).not.toBe(stale.id);
    // The old row is untouched, because bookings may point at it.
    expect(
      (
        await db.cancellationPolicy.findUniqueOrThrow({
          where: { id: stale.id },
        })
      ).rules,
    ).toEqual({});
    expect((await activeAt(now))?.id).toBe(result.policyId);
    const audit = await db.auditLog.findFirstOrThrow({
      where: {
        action: "POLICY_CHANGED",
        targetType: "CancellationPolicy",
        targetId: result.policyId,
      },
    });
    expect(audit).toMatchObject({
      actorType: "SYSTEM",
      metadata: {
        previousPolicyId: stale.id,
        rules: { fullRefundUntilHoursBefore: REFUND_WINDOW_HOURS },
      },
    });
  });

  it("treats a row with a wrong or missing key as different", async () => {
    const wrong = await db.cancellationPolicy.create({
      data: {
        effectiveFrom: new Date(),
        rules: { fullRefundUntilHoursBefore: REFUND_WINDOW_HOURS + 1 },
      },
    });
    createdPolicyIds.push(wrong.id);

    const result = await ensureCancellationPolicy(
      db,
      new Date(Date.now() + 10),
    );
    createdPolicyIds.push(result.policyId);

    expect(result.created).toBe(true);
  });
});
