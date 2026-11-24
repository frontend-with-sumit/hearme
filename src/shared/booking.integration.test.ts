import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../generated/prisma/client";
import { createBookingHold } from "./booking";
import type { CreateBookingHoldInput } from "./booking";

/// Real Postgres tests for the hold path (spec 0004, AC-2): the stale hold
/// expiry and the parallel holds scenario need the real exclusion constraint,
/// which a mocked client cannot prove. Runs only when TEST_DATABASE_URL points
/// at a throwaway Postgres (never the shared Neon branch); CI sets it to its
/// service container and docker compose provides one locally (port 5434).

const url = process.env.TEST_DATABASE_URL;
const HOUR_MS = 3_600_000;
const ENVELOPE = {
  v: 1,
  kekVersion: "v1",
  wrappedDek: "d",
  iv: "i",
  authTag: "t",
  ciphertext: "c",
};

describe.skipIf(!url)("createBookingHold on real Postgres", () => {
  let db: PrismaClient;
  let sessionTypeId: string;
  let policyId: string;
  const createdIds: string[] = [];
  // Far in the future and unique per run, so reruns never collide.
  const baseMs =
    Date.UTC(2090, 0, 1) + Math.floor(Math.random() * 3000) * 24 * HOUR_MS;

  beforeAll(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
    const sessionType =
      (await db.sessionType.findFirst()) ??
      (await db.sessionType.create({
        data: {
          name: "test session",
          durationMinutes: 30,
          priceInPaise: 150000,
          gstRatePercent: 18,
        },
      }));
    sessionTypeId = sessionType.id;
    if ((await db.availabilitySettings.count()) === 0) {
      await db.availabilitySettings.create({
        data: {
          weeklyHours: {},
          blockedDates: [],
          bufferMinutes: 15,
          minNoticeMinutes: 60,
          bookingWindowDays: 30,
          maxPerDay: 4,
          holdLengthMinutes: 10,
          busyCalendarIds: [],
        },
      });
    }
    const policy =
      (await db.cancellationPolicy.findFirst()) ??
      (await db.cancellationPolicy.create({
        data: { effectiveFrom: new Date(), rules: {} },
      }));
    policyId = policy.id;
  });

  afterAll(async () => {
    if (db) {
      await db.booking.deleteMany({ where: { id: { in: createdIds } } });
      await db.$disconnect();
    }
  });

  function holdAt(slotIndex: number, holdExpiresAt: Date) {
    const id = randomUUID();
    createdIds.push(id);
    const startsAt = new Date(baseMs + slotIndex * 2 * HOUR_MS);
    const input: CreateBookingHoldInput = {
      id,
      clientName: ENVELOPE,
      clientEmail: ENVELOPE,
      emailLookupHmac: "hmac",
      sessionTypeId,
      cancellationPolicyId: policyId,
      priceInPaise: 150000,
      gstRatePercent: 18,
      timeZone: "Asia/Kolkata",
      consentVersion: "test",
      startsAt,
      endsAt: new Date(startsAt.getTime() + 30 * 60_000),
      holdExpiresAt,
    };
    return { id, input };
  }

  const inTenMinutes = () => new Date(Date.now() + 10 * 60_000);

  it("rejects a second hold on a slot that is held and not yet expired, writing no extra row", async () => {
    const first = holdAt(0, inTenMinutes());
    const second = holdAt(0, inTenMinutes());

    expect((await createBookingHold(first.input, db)).ok).toBe(true);
    expect(await createBookingHold(second.input, db)).toEqual({
      ok: false,
      error: { kind: "SLOT_TAKEN" },
    });
    expect(await db.booking.count({ where: { id: second.id } })).toBe(0);
  });

  it("expires an elapsed overlapping hold and lets the new hold in", async () => {
    const stale = holdAt(1, new Date(Date.now() - 60_000));
    const fresh = holdAt(1, inTenMinutes());

    expect((await createBookingHold(stale.input, db)).ok).toBe(true);
    expect((await createBookingHold(fresh.input, db)).ok).toBe(true);

    const rows = await db.booking.findMany({
      where: { id: { in: [stale.id, fresh.id] } },
      select: { id: true, status: true },
    });
    expect(Object.fromEntries(rows.map((r) => [r.id, r.status]))).toEqual({
      [stale.id]: "EXPIRED",
      [fresh.id]: "HELD",
    });
  });

  it("stores the encrypted envelopes and the email lookup HMAC in the same insert", async () => {
    const { id, input } = holdAt(2, inTenMinutes());

    await createBookingHold(input, db);

    const row = await db.booking.findUniqueOrThrow({ where: { id } });
    expect(row.clientName).toEqual(ENVELOPE);
    expect(row.clientEmail).toEqual(ENVELOPE);
    expect(row.emailLookupHmac).toBe("hmac");
  });

  it("with parallel attempts, exactly one wins each slot and no free slot is reported taken", async () => {
    const slots = [10, 11, 12, 13, 14, 15];
    const attempts = slots.flatMap((slot) =>
      [0, 1, 2].map(() => holdAt(slot, inTenMinutes())),
    );

    const results = await Promise.all(
      attempts.map(async ({ id, input }) => ({
        id,
        slot: input.startsAt.getTime(),
        result: await createBookingHold(input, db),
      })),
    );

    const winnersPerSlot = new Map<number, number>();
    results
      .filter((r) => r.result.ok)
      .forEach((r) =>
        winnersPerSlot.set(r.slot, (winnersPerSlot.get(r.slot) ?? 0) + 1),
      );
    expect([...winnersPerSlot.values()]).toEqual(slots.map(() => 1));

    const rows = await db.booking.count({
      where: {
        id: { in: attempts.map((a) => a.id) },
        status: "HELD",
      },
    });
    expect(rows).toBe(slots.length);
    // A deadlock is only detected after about a second and is then retried, so
    // 18 parallel holds can legitimately take longer than Vitest's 5 second default.
  }, 30_000);
});
