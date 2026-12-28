import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../generated/prisma/client";
import type { PaymentProvider } from "../shared/payments/payment-provider";
import { startPayment } from "./start-payment";

/// startPayment (spec 0008, AC-7) against a small fake database: the order is
/// created once, a concurrent loser re-reads the winner, and a hold that is not
/// alive is never payable. The Postgres version is start-payment.integration.test.ts.

const NOW = new Date("2030-01-01T10:00:00.000Z");
const ALIVE = new Date("2030-01-01T10:05:00.000Z");

type FakeBooking = {
  id: string;
  status: string;
  holdExpiresAt: Date | undefined;
  priceInPaise: number;
  gstRatePercent: number;
  payments: { razorpayOrderId: string; amountInPaise: number }[];
};

const booking = (change: Partial<FakeBooking> = {}): FakeBooking => ({
  id: "b1",
  status: "HELD",
  holdExpiresAt: ALIVE,
  priceInPaise: 100000,
  gstRatePercent: 18,
  payments: [],
  ...change,
});

const fakeDb = (
  found: FakeBooking | undefined,
  payment: {
    create?: () => Promise<unknown>;
    findUnique?: () => Promise<unknown>;
  } = {},
) =>
  ({
    booking: { findUnique: vi.fn(async () => found) },
    payment: {
      create: vi.fn(payment.create ?? (async () => ({}))),
      findUnique: vi.fn(payment.findUnique ?? (async () => undefined)),
    },
  }) as unknown as PrismaClient;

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
  it("creates the order from the price snapshot including GST, once", async () => {
    const db = fakeDb(booking());
    const payments = provider();

    const result = await run(db, payments);

    expect(result).toEqual({
      ok: true,
      value: { orderId: "order_b1", amountInPaise: 118000 },
    });
    expect(payments.createOrder).toHaveBeenCalledWith(
      { amountInPaise: 118000, currency: "INR", receipt: "b1" },
      "order-b1",
    );
    expect(db.payment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        bookingId: "b1",
        razorpayOrderId: "order_b1",
        idempotencyKey: "order-b1",
        status: "CREATED",
      }),
    });
  });

  it("returns the existing order without calling the provider again", async () => {
    const db = fakeDb(
      booking({
        payments: [{ razorpayOrderId: "order_old", amountInPaise: 5 }],
      }),
    );
    const payments = provider();

    expect(await run(db, payments)).toEqual({
      ok: true,
      value: { orderId: "order_old", amountInPaise: 5 },
    });
    expect(payments.createOrder).not.toHaveBeenCalled();
  });

  it("gives the winner's order when a concurrent call saved its row first", async () => {
    const db = fakeDb(booking(), {
      create: async () => {
        throw new Error("Unique constraint failed");
      },
      findUnique: async () => ({
        razorpayOrderId: "order_winner",
        amountInPaise: 118000,
      }),
    });

    expect(await run(db, provider())).toEqual({
      ok: true,
      value: { orderId: "order_winner", amountInPaise: 118000 },
    });
  });

  it("answers PAYMENT_UNAVAILABLE and keeps the hold when Razorpay is down", async () => {
    const db = fakeDb(booking());

    expect(await run(db, provider(false))).toEqual({
      ok: false,
      error: { kind: "PAYMENT_UNAVAILABLE" },
    });
    expect(db.payment.create).not.toHaveBeenCalled();
  });

  it("answers PAYMENT_UNAVAILABLE when the row cannot be saved and no winner exists", async () => {
    const db = fakeDb(booking(), {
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
    ["an expired hold", booking({ holdExpiresAt: NOW })],
    ["no hold time", booking({ holdExpiresAt: undefined })],
  ])("refuses %s as NOT_PAYABLE and creates no order", async (_name, found) => {
    const payments = provider();

    expect(await run(fakeDb(found), payments)).toEqual({
      ok: false,
      error: { kind: "NOT_PAYABLE" },
    });
    expect(payments.createOrder).not.toHaveBeenCalled();
  });
});
