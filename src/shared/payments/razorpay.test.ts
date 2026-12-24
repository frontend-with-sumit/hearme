import { describe, expect, it, vi } from "vitest";
import { createRazorpayProvider } from "./razorpay";
import type { RazorpayClient } from "./razorpay";

function fakeClient(overrides: Partial<RazorpayClient["payments"]> = {}) {
  const create = vi.fn().mockResolvedValue({ id: "order_1" });
  const refund = vi.fn().mockResolvedValue({ id: "rfnd_1", status: "pending" });
  const fetchMultipleRefund = vi.fn().mockResolvedValue({ items: [] });
  const client: RazorpayClient = {
    orders: { create },
    payments: { refund, fetchMultipleRefund, ...overrides },
  };
  return { client, create, refund, fetchMultipleRefund };
}

const ORDER = {
  amountInPaise: 150000,
  currency: "INR",
  receipt: "b1",
} as const;

describe("createOrder", () => {
  it("creates an order with the amount, currency and receipt, and notes only the idempotency key", async () => {
    const { client, create } = fakeClient();

    const result = await createRazorpayProvider(client).createOrder(
      ORDER,
      "order-b1",
    );

    expect(result).toEqual({ ok: true, value: { orderId: "order_1" } });
    expect(create).toHaveBeenCalledWith({
      amount: 150000,
      currency: "INR",
      receipt: "b1",
      notes: { idempotency_key: "order-b1" },
    });
  });

  it("marks a 5xx as retryable", async () => {
    const { client, create } = fakeClient();
    create.mockRejectedValue({
      statusCode: 502,
      error: { code: "SERVER_ERROR", description: "bad gateway" },
    });

    const result = await createRazorpayProvider(client).createOrder(ORDER, "k");

    expect(result).toEqual({
      ok: false,
      error: {
        kind: "RETRYABLE",
        message: "bad gateway",
        code: "SERVER_ERROR",
      },
    });
  });

  it("marks a 400 as terminal", async () => {
    const { client, create } = fakeClient();
    create.mockRejectedValue({
      statusCode: 400,
      error: { code: "BAD_REQUEST_ERROR", description: "amount invalid" },
    });

    const result = await createRazorpayProvider(client).createOrder(ORDER, "k");

    expect(result).toMatchObject({ ok: false, error: { kind: "TERMINAL" } });
  });

  it("treats a failure with no status (network) as retryable and never throws", async () => {
    const { client, create } = fakeClient();
    create.mockRejectedValue(new Error("socket hang up"));

    const result = await createRazorpayProvider(client).createOrder(ORDER, "k");

    expect(result).toMatchObject({ ok: false, error: { kind: "RETRYABLE" } });
  });
});

describe("refund", () => {
  it("refunds when none exists yet, tagging the refund with the idempotency key", async () => {
    const { client, refund } = fakeClient();

    const result = await createRazorpayProvider(client).refund(
      "pay_1",
      150000,
      "refund-p1",
    );

    expect(result).toEqual({
      ok: true,
      value: { refundId: "rfnd_1", status: "PENDING" },
    });
    expect(refund).toHaveBeenCalledWith("pay_1", {
      amount: 150000,
      notes: { idempotency_key: "refund-p1", payment_id: "pay_1" },
    });
  });

  it("does not refund again when a refund with the same key already exists", async () => {
    const { client, refund, fetchMultipleRefund } = fakeClient();
    fetchMultipleRefund.mockResolvedValue({
      items: [
        {
          id: "rfnd_old",
          status: "processed",
          notes: { idempotency_key: "refund-p1" },
        },
      ],
    });

    const result = await createRazorpayProvider(client).refund(
      "pay_1",
      150000,
      "refund-p1",
    );

    expect(result).toEqual({
      ok: true,
      value: { refundId: "rfnd_old", status: "PROCESSED" },
    });
    expect(refund).not.toHaveBeenCalled();
  });

  it("ignores a refund with a different key or empty array notes", async () => {
    const { client, refund, fetchMultipleRefund } = fakeClient();
    fetchMultipleRefund.mockResolvedValue({
      items: [
        { id: "r1", status: "processed", notes: [] },
        { id: "r2", status: "processed", notes: { idempotency_key: "other" } },
      ],
    });

    await createRazorpayProvider(client).refund("pay_1", 100, "refund-p1");

    expect(refund).toHaveBeenCalledTimes(1);
  });

  it("returns a retryable error when listing existing refunds fails", async () => {
    const { client, fetchMultipleRefund } = fakeClient();
    fetchMultipleRefund.mockRejectedValue({ statusCode: 503, error: {} });

    const result = await createRazorpayProvider(client).refund(
      "pay_1",
      100,
      "k",
    );

    expect(result).toMatchObject({ ok: false, error: { kind: "RETRYABLE" } });
  });
});
