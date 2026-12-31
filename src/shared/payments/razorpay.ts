import Razorpay from "razorpay";
import { getEnv } from "../env";
import { providerErrorFromStatus } from "../provider-error";
import { createFakeProvider } from "./fake";
import type { ProviderError } from "../provider-error";
import type { Result } from "../result";
import type {
  PaymentOrder,
  PaymentProvider,
  RefundOutcome,
} from "./payment-provider";

/// Razorpay implementation of PaymentProvider (spec 0004, AC-4, AC-9). Takes
/// the SDK client as a parameter so tests can pass a fake; getPaymentProvider
/// builds the real one from the typed env module.

/// The slice of the Razorpay SDK this adapter uses.
export type RazorpayClient = {
  orders: {
    create: (params: Record<string, unknown>) => Promise<{ id: string }>;
  };
  payments: {
    refund: (
      paymentId: string,
      params: Record<string, unknown>,
    ) => Promise<{ id: string; status: string }>;
    fetchMultipleRefund: (paymentId: string) => Promise<{
      items: Array<{
        id: string;
        status: string;
        notes?: Record<string, unknown> | unknown[];
      }>;
    }>;
  };
};

const IDEMPOTENCY_NOTE = "idempotency_key";

/// The SDK rejects with `{ statusCode, error: { code, description } }`, or with
/// a plain Error when the request never got an answer.
function toProviderError(error: unknown): ProviderError {
  const shaped = error as {
    statusCode?: unknown;
    error?: { code?: unknown; description?: unknown };
  };
  const status =
    typeof shaped?.statusCode === "number" ? shaped.statusCode : undefined;
  const code =
    typeof shaped?.error?.code === "string" ? shaped.error.code : undefined;
  const description =
    typeof shaped?.error?.description === "string"
      ? shaped.error.description
      : "Razorpay request failed";
  return providerErrorFromStatus(status, description, code);
}

function refundStatus(status: string): RefundOutcome["status"] {
  if (status === "processed") {
    return "PROCESSED";
  }
  return status === "failed" ? "FAILED" : "PENDING";
}

function hasNote(
  notes: Record<string, unknown> | unknown[] | undefined,
  key: string,
  value: string,
): boolean {
  // Razorpay returns an empty array, not an object, when there are no notes.
  return !Array.isArray(notes) && notes?.[key] === value;
}

/// Builds the PaymentProvider on top of a Razorpay client.
export function createRazorpayProvider(
  client: RazorpayClient,
): PaymentProvider {
  return {
    async createOrder(
      input,
      idempotencyKey,
    ): Promise<Result<PaymentOrder, ProviderError>> {
      try {
        const order = await client.orders.create({
          amount: input.amountInPaise,
          currency: input.currency,
          receipt: input.receipt,
          notes: { [IDEMPOTENCY_NOTE]: idempotencyKey },
        });
        return { ok: true, value: { orderId: order.id } };
      } catch (error) {
        return { ok: false, error: toProviderError(error) };
      }
    },

    async refund(
      paymentId,
      amountInPaise,
      idempotencyKey,
    ): Promise<Result<RefundOutcome, ProviderError>> {
      try {
        const existing = await client.payments.fetchMultipleRefund(paymentId);
        const match = existing.items.find((item) =>
          hasNote(item.notes, IDEMPOTENCY_NOTE, idempotencyKey),
        );
        if (match) {
          return {
            ok: true,
            value: { refundId: match.id, status: refundStatus(match.status) },
          };
        }
        const refund = await client.payments.refund(paymentId, {
          amount: amountInPaise,
          // Our own id, never a name or email, so nothing personal reaches Razorpay.
          notes: { [IDEMPOTENCY_NOTE]: idempotencyKey, payment_id: paymentId },
        });
        return {
          ok: true,
          value: { refundId: refund.id, status: refundStatus(refund.status) },
        };
      } catch (error) {
        return { ok: false, error: toProviderError(error) };
      }
    },
  };
}

let cached: PaymentProvider | undefined;

/// The app's PaymentProvider, built once: Razorpay from RAZORPAY_KEY_ID and
/// RAZORPAY_KEY_SECRET, or the fake one when PAYMENT_PROVIDER=fake (CI and local
/// runs only; the env module refuses it on Vercel).
export function getPaymentProvider(): PaymentProvider {
  if (!cached) {
    const env = getEnv();
    cached =
      env.paymentProvider === "fake"
        ? createFakeProvider()
        : createRazorpayProvider(
            new Razorpay({
              key_id: env.razorpayKeyId,
              key_secret: env.razorpayKeySecret,
            }) as unknown as RazorpayClient,
          );
  }
  return cached;
}
