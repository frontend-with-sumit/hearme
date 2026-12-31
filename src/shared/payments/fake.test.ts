import { describe, expect, it, vi } from "vitest";
import { createFakeProvider } from "./fake";

/// The fake provider for CI and local runs (PAYMENT_PROVIDER=fake).

describe("createFakeProvider", () => {
  it("makes an order from the receipt, with no network", async () => {
    const result = await createFakeProvider().createOrder(
      { amountInPaise: 118000, currency: "INR", receipt: "b1" },
      "order-b1",
    );

    expect(result).toEqual({ ok: true, value: { orderId: "order_fake_b1" } });
  });

  it("gives the same order for the same booking, like an idempotent provider", async () => {
    const provider = createFakeProvider();
    const input = {
      amountInPaise: 100,
      currency: "INR",
      receipt: "b2",
    } as const;

    expect(await provider.createOrder(input, "k")).toEqual(
      await provider.createOrder(input, "k"),
    );
  });

  it("gives different orders to different bookings", async () => {
    const provider = createFakeProvider();
    const order = (receipt: string) =>
      provider.createOrder(
        { amountInPaise: 100, currency: "INR", receipt },
        "k",
      );

    expect(await order("b1")).not.toEqual(await order("b2"));
  });

  it("refunds as processed, keyed by the idempotency key", async () => {
    const result = await createFakeProvider().refund("pay_1", 5000, "refund-1");

    expect(result).toEqual({
      ok: true,
      value: { refundId: "rfnd_fake_refund-1", status: "PROCESSED" },
    });
  });
});

describe("getPaymentProvider", () => {
  const baseEnv = { razorpayKeyId: "k", razorpayKeySecret: "s" };

  async function providerFor(paymentProvider: "fake" | "razorpay") {
    vi.resetModules();
    vi.doMock("../env", () => ({
      getEnv: () => ({ ...baseEnv, paymentProvider }),
    }));
    const { getPaymentProvider } = await import("./razorpay");
    return getPaymentProvider();
  }

  it("builds the fake provider when PAYMENT_PROVIDER is fake, so no Razorpay call is made", async () => {
    const provider = await providerFor("fake");

    expect(
      await provider.createOrder(
        { amountInPaise: 100, currency: "INR", receipt: "b3" },
        "k",
      ),
    ).toEqual({ ok: true, value: { orderId: "order_fake_b3" } });
  });

  it("builds the Razorpay provider otherwise", async () => {
    const provider = await providerFor("razorpay");

    // The real client is built; nothing is called, so only its shape is checked.
    expect(typeof provider.createOrder).toBe("function");
    expect(
      await provider.createOrder(
        { amountInPaise: 100, currency: "INR", receipt: "b3" },
        "k",
      ),
    ).not.toEqual({ ok: true, value: { orderId: "order_fake_b3" } });
  });
});
