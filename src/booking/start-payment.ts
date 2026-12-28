import type { PrismaClient } from "../generated/prisma/client";
import { log } from "../shared/logger";
import type { PaymentProvider } from "../shared/payments/payment-provider";
import type { Result } from "../shared/result";
import { priceIncludingGst } from "./price";

/// The pay page's order step (spec 0008, AC-7). Step 3 only takes the hold; the
/// Razorpay order is created here, the first time the visitor reaches the pay
/// page. It reads the `Payment` row first, so a repeat call, a second tab or a
/// refresh gives back the same order and never creates a second one.

export type StartPaymentError =
  /// The booking is not `HELD`, the hold has run out, or there is no such booking.
  | { kind: "NOT_PAYABLE" }
  /// Razorpay could not be reached. The hold is kept so the visitor can retry.
  | { kind: "PAYMENT_UNAVAILABLE" };

export type StartPaymentDeps = {
  db: PrismaClient;
  payments: PaymentProvider;
  now: () => Date;
};

export type PaymentOrderView = { orderId: string; amountInPaise: number };

const bookingSelect = {
  id: true,
  status: true,
  holdExpiresAt: true,
  priceInPaise: true,
  gstRatePercent: true,
  payments: {
    select: { razorpayOrderId: true, amountInPaise: true },
    orderBy: { createdAt: "desc" as const },
    take: 1,
  },
};

/// Returns the order for a live hold, creating it only when none exists. The
/// amount comes from the price snapshot on the booking row, never the browser.
export async function startPayment(
  joinToken: string,
  deps: StartPaymentDeps,
): Promise<Result<PaymentOrderView, StartPaymentError>> {
  const { db, payments } = deps;
  const now = deps.now();
  const booking = await db.booking.findUnique({
    where: { joinToken },
    select: bookingSelect,
  });
  if (
    !booking ||
    booking.status !== "HELD" ||
    !booking.holdExpiresAt ||
    booking.holdExpiresAt <= now
  ) {
    return { ok: false, error: { kind: "NOT_PAYABLE" } };
  }
  const existing = booking.payments[0];
  if (existing) {
    return {
      ok: true,
      value: {
        orderId: existing.razorpayOrderId,
        amountInPaise: existing.amountInPaise,
      },
    };
  }

  const amountInPaise = priceIncludingGst(
    booking.priceInPaise,
    booking.gstRatePercent,
  );
  const idempotencyKey = `order-${booking.id}`;
  const order = await payments.createOrder(
    { amountInPaise, currency: "INR", receipt: booking.id },
    idempotencyKey,
  );
  if (!order.ok) {
    // The hold stays until it expires, so the visitor can try again (AC-7).
    log.warn("order creation failed", {
      bookingId: booking.id,
      kind: order.error.kind,
      code: order.error.code,
    });
    return { ok: false, error: { kind: "PAYMENT_UNAVAILABLE" } };
  }

  try {
    await db.payment.create({
      data: {
        bookingId: booking.id,
        razorpayOrderId: order.value.orderId,
        amountInPaise,
        status: "CREATED",
        idempotencyKey,
      },
    });
  } catch {
    // A concurrent call may have won the unique key: use its order, never ours.
    const winner = await db.payment
      .findUnique({
        where: { idempotencyKey },
        select: { razorpayOrderId: true, amountInPaise: true },
      })
      .catch(() => undefined);
    if (winner) {
      log.warn("orphan order, a concurrent call created the payment first", {
        bookingId: booking.id,
        orderId: order.value.orderId,
      });
      return {
        ok: true,
        value: {
          orderId: winner.razorpayOrderId,
          amountInPaise: winner.amountInPaise,
        },
      };
    }
    log.error("payment row not saved", { bookingId: booking.id });
    return { ok: false, error: { kind: "PAYMENT_UNAVAILABLE" } };
  }
  log.info("payment order created", { bookingId: booking.id });
  return {
    ok: true,
    value: { orderId: order.value.orderId, amountInPaise },
  };
}
