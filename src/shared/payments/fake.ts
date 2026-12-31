import type {
  PaymentOrder,
  PaymentProvider,
  RefundOutcome,
} from "./payment-provider";

/// A PaymentProvider that never calls Razorpay, for CI and local runs
/// (`PAYMENT_PROVIDER=fake`). The browser tests fake Razorpay's script, but the
/// server still has to make an order when Pay is pressed; this makes one with no
/// network and no credentials. The env module refuses it on Vercel, so it can
/// never take part in a real payment. Ids are built from the inputs, so the same
/// call gives the same answer, like a provider that honours the idempotency key.
export function createFakeProvider(): PaymentProvider {
  return {
    async createOrder(input) {
      const value: PaymentOrder = { orderId: `order_fake_${input.receipt}` };
      return { ok: true, value };
    },
    async refund(_paymentId, _amountInPaise, idempotencyKey) {
      const value: RefundOutcome = {
        refundId: `rfnd_fake_${idempotencyKey}`,
        status: "PROCESSED",
      };
      return { ok: true, value };
    },
  };
}
