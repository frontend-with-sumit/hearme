import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "../generated/prisma/client";
import { CONSENT_VERSION } from "../legal/content";
import { ensureCancellationPolicy } from "../legal/policy";
import type { PaymentProvider } from "../shared/payments/payment-provider";
import { ensureOpenHours, openStart } from "./availability-test-support";
import { ensureSessionTypes } from "./session-types";
import { noGuards, uniqueEmail } from "./start-booking-test-support";
import { startBooking } from "./start-booking";
import { startPayment } from "./start-payment";

/// Real Postgres tests for startPayment (spec 0008, AC-7): one order and one
/// Payment row however often it is called. Runs only when TEST_DATABASE_URL is set.

const url = process.env.TEST_DATABASE_URL;
const KEY = Buffer.alloc(32, 7).toString("base64");

describe.skipIf(!url)("startPayment on real Postgres", () => {
  let db: PrismaClient;
  let sessionTypeId: string;
  let now: Date;
  const bookingIds: string[] = [];

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: url,
      DIRECT_URL: url,
      CURRENT_KEK_VERSION: "v1",
      CURRENT_HMAC_KEY_VERSION: "v1",
      KEK_V1: KEY,
      HMAC_KEY_V1: KEY,
      RAZORPAY_KEY_ID: "k",
      RAZORPAY_KEY_SECRET: "k",
      RAZORPAY_WEBHOOK_SECRET: "k",
      GOOGLE_CLIENT_ID: "k",
      GOOGLE_CLIENT_SECRET: "k",
      INNGEST_EVENT_KEY: "k",
      INNGEST_SIGNING_KEY: "k",
      RESEND_API_KEY: "k",
      RESEND_FROM_EMAIL: "a@b.co",
      APP_BASE_URL: "http://localhost:3000",
    });
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
    await ensureSessionTypes(db);
    sessionTypeId = (
      await db.sessionType.findFirstOrThrow({ where: { durationMinutes: 30 } })
    ).id;
    await ensureOpenHours(db);
    await ensureCancellationPolicy(db, new Date());
    now = new Date(
      Date.UTC(2100, 0, 1) + Math.floor(Math.random() * 3000) * 86_400_000,
    );
  });

  afterAll(async () => {
    if (db) {
      await db.payment.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await db.booking.deleteMany({ where: { id: { in: bookingIds } } });
      await db.$disconnect();
    }
  });

  const provider = (): PaymentProvider => ({
    createOrder: vi.fn(async (input) => ({
      ok: true as const,
      // Each call gets its own order id, like Razorpay: only one may be kept.
      value: { orderId: `order_${input.receipt}_${Math.random()}` },
    })),
    refund: vi.fn(),
  });

  async function held(index: number) {
    const result = await startBooking(
      {
        sessionTypeId,
        slotStart: (await openStart(db, now, 30, index)).toISOString(),
        preferredName: "Asha Verma",
        email: uniqueEmail(),
        timeZone: "Asia/Kolkata",
        consentAge: true,
        consentTerms: true,
        consentVersionSeen: CONSENT_VERSION,
      },
      { db, ...noGuards, now: () => now },
    );
    if (!result.ok) throw new Error("could not hold a slot");
    const booking = await db.booking.findUniqueOrThrow({
      where: { joinToken: result.value.joinToken },
    });
    bookingIds.push(booking.id);
    return booking;
  }

  it("creates one order and one Payment row for repeated calls", async () => {
    const booking = await held(20);
    const payments = provider();
    const deps = { db, payments, now: () => now };

    const first = await startPayment(booking.joinToken, deps);
    const second = await startPayment(booking.joinToken, deps);

    expect(first.ok && second.ok).toBe(true);
    expect(second.ok && second.value.orderId).toBe(
      first.ok && first.value.orderId,
    );
    expect(payments.createOrder).toHaveBeenCalledTimes(1);
    expect(await db.payment.count({ where: { bookingId: booking.id } })).toBe(
      1,
    );
  });

  it("gives every concurrent caller the same winning order", async () => {
    const booking = await held(21);
    const payments = provider();
    const deps = { db, payments, now: () => now };

    const results = await Promise.all(
      Array.from({ length: 4 }, () => startPayment(booking.joinToken, deps)),
    );

    const orderIds = results.map((r) => (r.ok ? r.value.orderId : undefined));
    expect(new Set(orderIds).size).toBe(1);
    expect(orderIds[0]).toBeDefined();
    expect(await db.payment.count({ where: { bookingId: booking.id } })).toBe(
      1,
    );
  });

  it("refuses a hold with 60 seconds or fewer left as PAY_CUTOFF, even with an order, and gives the seconds left otherwise (spec 0009, AC-4)", async () => {
    const booking = await held(23);
    const payments = provider();
    const early = new Date(now.getTime() + 4 * 60_000);

    const first = await startPayment(booking.joinToken, {
      db,
      payments,
      now: () => early,
    });
    expect(first).toMatchObject({ ok: true, value: { secondsLeft: 360 } });

    // 60 seconds left (hold is 10 minutes): refused, and no second order.
    expect(
      await startPayment(booking.joinToken, {
        db,
        payments,
        now: () => new Date(now.getTime() + 9 * 60_000),
      }),
    ).toEqual({ ok: false, error: { kind: "PAY_CUTOFF" } });
    expect(payments.createOrder).toHaveBeenCalledTimes(1);
  });

  it("refuses an expired hold and a booking that is not held", async () => {
    const booking = await held(22);
    const payments = provider();
    const later = new Date(now.getTime() + 11 * 60_000);

    expect(
      await startPayment(booking.joinToken, {
        db,
        payments,
        now: () => later,
      }),
    ).toEqual({ ok: false, error: { kind: "NOT_PAYABLE" } });

    await db.booking.update({
      where: { id: booking.id },
      data: { status: "CANCELLED", cancelledBy: "SYSTEM", cancelledAt: now },
    });
    expect(
      await startPayment(booking.joinToken, { db, payments, now: () => now }),
    ).toEqual({ ok: false, error: { kind: "NOT_PAYABLE" } });
    expect(payments.createOrder).not.toHaveBeenCalled();
  });

  it("with no test clock, the database clock decides the cutoff and the seconds left (spec 0009, AC-3, AC-4)", async () => {
    const booking = await held(24);
    const payments = provider();
    const moveHold = (seconds: number) =>
      db.$executeRaw`UPDATE "Booking" SET "holdExpiresAt" = now() + make_interval(secs => ${seconds}) WHERE "id" = ${booking.id}`;

    await moveHold(30);
    expect(await startPayment(booking.joinToken, { db, payments })).toEqual({
      ok: false,
      error: { kind: "PAY_CUTOFF" },
    });
    expect(payments.createOrder).not.toHaveBeenCalled();

    await moveHold(300);
    const open = await startPayment(booking.joinToken, { db, payments });
    expect(open.ok).toBe(true);
    expect(open.ok && open.value.secondsLeft).toBeGreaterThanOrEqual(298);
    expect(open.ok && open.value.secondsLeft).toBeLessThanOrEqual(300);
  });
});
