import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../generated/prisma/client";
import type { PaymentProvider } from "../shared/payments/payment-provider";
import { startPayment } from "./start-payment";

/// startPayment (spec 0008 AC-7, spec 0009 AC-4, AC-6) against a small fake
/// database: the row is locked, the order is created once and reused, and a
/// hold with 60 seconds or fewer left, or ended, is refused. The Postgres
/// version is start-payment.integration.test.ts.

const NOW = new Date("2030-01-01T10:00:00.000Z");
const at = (ms: number) => new Date(NOW.getTime() + ms);

type FakeBooking = {
  id: string;
  status: string;
  holdExpiresAt: Date | null;
  priceInPaise: number;
  gstRatePercent: number;
  remainingMs: number | null;
};

const booking = (change: Partial<FakeBooking> = {}): FakeBooking => ({
  id: "b1",
  status: "HELD",
  holdExpiresAt: at(5 * 60_000),
  priceInPaise: 100000,
  gstRatePercent: 18,
  remainingMs: 5 * 60_000,
  ...change,
});

const fakeDb = (
  found: FakeBooking | undefined,
  options: {
    existing?: { razorpayOrderId: string; amountInPaise: number };
    create?: () => Promise<unknown>;
  } = {},
) => {
  const tx = {
    $queryRaw: vi.fn(async () => (found ? [found] : [])),
    payment: {
      findFirst: vi.fn(async () => options.existing),
      create: vi.fn(options.create ?? (async () => ({}))),
    },
  };
  const db = {
    $transaction: vi.fn(async (run: (t: typeof tx) => unknown) => run(tx)),
  } as unknown as PrismaClient;
  return { db, tx };
};

const provider = (ok = true): PaymentProvider => ({
  createOrder: vi.fn(async (input) =>
    ok
      ? { ok: true as const, value: { orderId: `order_${input.receipt}` } }
      : {
          ok: false as const,
          error: { kind: "RETRYABLE" as const, message: "down" },
        },
  ),
  refund: vi.fn(),
});

const run = (db: PrismaClient, payments: PaymentProvider) =>
  startPayment("tok", { db, payments, now: () => NOW });

describe("startPayment", () => {
  describe("without a test clock (production, spec 0009, AC-3, AC-4)", () => {
    // The row's own `holdExpiresAt` says 5 minutes, as if this server's clock were
    // far behind. Only the database number `remainingMs` may decide.
    const runOnDatabaseClock = (db: PrismaClient, payments: PaymentProvider) =>
      startPayment("tok", { db, payments });

    it("refuses at exactly 60 seconds by the database number, whatever holdExpiresAt says", async () => {
      const { db, tx } = fakeDb(booking({ remainingMs: 60_000 }));
      const payments = provider();

      expect(await runOnDatabaseClock(db, payments)).toEqual({
        ok: false,
        error: { kind: "PAY_CUTOFF" },
      });
      expect(payments.createOrder).not.toHaveBeenCalled();
      expect(tx.payment.create).not.toHaveBeenCalled();
    });

    it("takes the seconds left from the database number, not holdExpiresAt", async () => {
      const { db } = fakeDb(booking({ remainingMs: 61_000 }));

      expect(await runOnDatabaseClock(db, provider())).toEqual({
        ok: true,
        value: { orderId: "order_b1", amountInPaise: 118000, secondsLeft: 61 },
      });
    });

    it("treats a hold the database says has ended as not payable", async () => {
      const { db } = fakeDb(booking({ remainingMs: -1 }));

      expect(await runOnDatabaseClock(db, provider())).toEqual({
        ok: false,
        error: { kind: "NOT_PAYABLE" },
      });
    });
  });

  it("creates the order from the price snapshot including GST, once, and returns the seconds left", async () => {
    const { db, tx } = fakeDb(booking());
    const payments = provider();

    expect(await run(db, payments)).toEqual({
      ok: true,
      value: { orderId: "order_b1", amountInPaise: 118000, secondsLeft: 300 },
    });
    expect(payments.createOrder).toHaveBeenCalledWith(
      { amountInPaise: 118000, currency: "INR", receipt: "b1" },
      "order-b1",
    );
    expect(tx.payment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        bookingId: "b1",
        razorpayOrderId: "order_b1",
        idempotencyKey: "order-b1",
        status: "CREATED",
      }),
    });
  });

  it("locks the booking row before it looks for a payment", async () => {
    const { db, tx } = fakeDb(booking());
    await run(db, provider());

    const sql = (tx.$queryRaw.mock.calls[0] as unknown as [string[]])[0].join(
      "?",
    );
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("clock_timestamp()");
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.payment.findFirst.mock.invocationCallOrder[0] ?? Infinity,
    );
  });

  it("reuses the existing order and still returns the seconds left", async () => {
    const { db } = fakeDb(booking(), {
      existing: { razorpayOrderId: "order_old", amountInPaise: 5 },
    });
    const payments = provider();

    expect(await run(db, payments)).toEqual({
      ok: true,
      value: { orderId: "order_old", amountInPaise: 5, secondsLeft: 300 },
    });
    expect(payments.createOrder).not.toHaveBeenCalled();
  });

  it("refuses at exactly 60 seconds left with PAY_CUTOFF and creates no order", async () => {
    const { db } = fakeDb(booking({ holdExpiresAt: at(60_000) }));
    const payments = provider();

    expect(await run(db, payments)).toEqual({
      ok: false,
      error: { kind: "PAY_CUTOFF" },
    });
    expect(payments.createOrder).not.toHaveBeenCalled();
  });

  it("refuses at the cutoff even when an order already exists", async () => {
    const { db } = fakeDb(booking({ holdExpiresAt: at(30_000) }), {
      existing: { razorpayOrderId: "order_old", amountInPaise: 5 },
    });

    expect(await run(db, provider())).toEqual({
      ok: false,
      error: { kind: "PAY_CUTOFF" },
    });
  });

  it("allows 61 seconds left", async () => {
    const { db } = fakeDb(booking({ holdExpiresAt: at(61_000) }));
    const result = await run(db, provider());
    expect(result).toMatchObject({ ok: true, value: { secondsLeft: 61 } });
  });

  it("reads the time left from the database clock when no test clock is given", async () => {
    const { db } = fakeDb(booking({ remainingMs: 45_000 }));
    const result = await startPayment("tok", { db, payments: provider() });
    expect(result).toEqual({ ok: false, error: { kind: "PAY_CUTOFF" } });
  });

  it("answers PAYMENT_UNAVAILABLE and keeps the hold when Razorpay is down", async () => {
    const { db, tx } = fakeDb(booking());

    expect(await run(db, provider(false))).toEqual({
      ok: false,
      error: { kind: "PAYMENT_UNAVAILABLE" },
    });
    expect(tx.payment.create).not.toHaveBeenCalled();
  });

  it("answers PAYMENT_UNAVAILABLE when the row cannot be saved", async () => {
    const { db } = fakeDb(booking(), {
      create: async () => {
        throw new Error("db down");
      },
    });

    expect(await run(db, provider())).toEqual({
      ok: false,
      error: { kind: "PAYMENT_UNAVAILABLE" },
    });
  });

  it.each([
    ["unknown token", undefined],
    ["a confirmed booking", booking({ status: "CONFIRMED" })],
    ["a cancelled booking", booking({ status: "CANCELLED" })],
    ["an ended hold", booking({ holdExpiresAt: NOW })],
    ["a hold that ended before", booking({ holdExpiresAt: at(-1) })],
    ["no hold time", booking({ holdExpiresAt: null, remainingMs: null })],
  ])("refuses %s as NOT_PAYABLE and creates no order", async (_name, found) => {
    const payments = provider();

    expect(await run(fakeDb(found).db, payments)).toEqual({
      ok: false,
      error: { kind: "NOT_PAYABLE" },
    });
    expect(payments.createOrder).not.toHaveBeenCalled();
  });
});
