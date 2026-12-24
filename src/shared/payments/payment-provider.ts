import type { Result } from "../result";
import type { ProviderError } from "../provider-error";

/// The payment boundary (spec 0001, 0004): the rest of the app talks to this
/// interface, never to Razorpay directly, so the provider can be stubbed in
/// tests and swapped later. Every method returns a Result with a typed
/// retryable or terminal error; nothing throws across this boundary.

export type CreateOrderInput = {
  amountInPaise: number;
  currency: "INR";
  /// Our booking id, so an order can always be traced back to its booking.
  receipt: string;
};

export type PaymentOrder = { orderId: string };

export type RefundOutcome = {
  refundId: string;
  status: "PENDING" | "PROCESSED" | "FAILED";
};

export type PaymentProvider = {
  /// Creates a payment order. Razorpay takes no idempotency key on Orders, so
  /// `idempotencyKey` is only recorded in the order notes; HearMe's own unique
  /// columns prevent duplicates, and the worst case is an unpaid orphan order.
  createOrder(
    input: CreateOrderInput,
    idempotencyKey: string,
  ): Promise<Result<PaymentOrder, ProviderError>>;

  /// Refunds a captured payment in full or in part. Razorpay takes no
  /// idempotency key on refunds either, so this lists the payment's existing
  /// refunds first and returns the matching one instead of refunding twice.
  refund(
    paymentId: string,
    amountInPaise: number,
    idempotencyKey: string,
  ): Promise<Result<RefundOutcome, ProviderError>>;
};
