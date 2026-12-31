import type { PrismaClient } from "../generated/prisma/client";
import { log } from "../shared/logger";
import type { PaymentProvider } from "../shared/payments/payment-provider";
import type { Result } from "../shared/result";
import { PAY_CUTOFF_MS, secondsLeft } from "./pay-window";
import { priceIncludingGst } from "./price";

/// The pay screen's order step (spec 0008 AC-7, spec 0009 AC-4, AC-6). Step 3
/// only takes the hold; the Razorpay order is created here, on a press of Pay.
/// Every press comes through here, even when an order exists, because this is
/// where the real cutoff is enforced. The booking row is locked first, so two
/// tabs or a double press create one order, never two.

export type StartPaymentError =
  /// The booking is not `HELD`, the hold has run out, or there is no such booking.
  | { kind: "NOT_PAYABLE" }
  /// 60 seconds or fewer are left: too late to start a payment safely.
  | { kind: "PAY_CUTOFF" }
  /// Razorpay could not be reached. The hold is kept so the visitor can retry.
  | { kind: "PAYMENT_UNAVAILABLE" };

export type StartPaymentDeps = {
  db: PrismaClient;
  payments: PaymentProvider;
  /// A test seam. In production leave it out: the time left then comes from the
  /// database clock (spec 0009, AC-3), never from this server's own clock.
  now?: () => Date;
};

export type PaymentOrderView = {
  orderId: string;
  amountInPaise: number;
  /// Whole seconds left on the hold at the press, by the database clock. The
  /// launcher uses it for the Razorpay `timeout` and to reset the countdown.
  secondsLeft: number;
};

type LockedBooking = {
  id: string;
  status: string;
  priceInPaise: number;
  gstRatePercent: number;
  holdExpiresAt: Date | null;
  remainingMs: number | null;
};

/// Orders can take a moment to create at Razorpay while the row is locked, and a
/// second press waits for the first one's lock, so both limits are generous.
const TRANSACTION_TIMEOUT_MS = 15_000;
const TRANSACTION_MAX_WAIT_MS = 10_000;

/// Returns the order for a live hold with enough time left, creating it only
/// when none exists. The amount comes from the price snapshot on the booking
/// row, never the browser.
export async function startPayment(
  joinToken: string,
  deps: StartPaymentDeps,
): Promise<Result<PaymentOrderView, StartPaymentError>> {
  const { db, payments } = deps;
  return db.$transaction(
    async (tx) => {
      // Lock first, then look for a payment. `clock_timestamp()` is read after
      // the lock is won, so a wait for a second tab never overstates the time left.
      const [booking] = await tx.$queryRaw<LockedBooking[]>`
        SELECT "id", "status"::text AS "status", "priceInPaise", "gstRatePercent",
               "holdExpiresAt",
               (EXTRACT(EPOCH FROM ("holdExpiresAt" - clock_timestamp())) * 1000)::float8 AS "remainingMs"
        FROM "Booking" WHERE "joinToken" = ${joinToken} FOR UPDATE
      `;
      const remainingMs =
        booking?.holdExpiresAt && deps.now
          ? booking.holdExpiresAt.getTime() - deps.now().getTime()
          : (booking?.remainingMs ?? undefined);
      if (!booking || booking.status !== "HELD" || remainingMs === undefined) {
        return { ok: false, error: { kind: "NOT_PAYABLE" } } as const;
      }
      if (remainingMs <= 0) {
        return { ok: false, error: { kind: "NOT_PAYABLE" } } as const;
      }
      if (remainingMs <= PAY_CUTOFF_MS) {
        return { ok: false, error: { kind: "PAY_CUTOFF" } } as const;
      }
      const left = secondsLeft(remainingMs);

      const existing = await tx.payment.findFirst({
        where: { bookingId: booking.id },
        orderBy: { createdAt: "desc" },
        select: { razorpayOrderId: true, amountInPaise: true },
      });
      if (existing) {
        return {
          ok: true,
          value: {
            orderId: existing.razorpayOrderId,
            amountInPaise: existing.amountInPaise,
            secondsLeft: left,
          },
        } as const;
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
        // The hold stays until it expires, so the visitor can try again.
        log.warn("order creation failed", {
          bookingId: booking.id,
          kind: order.error.kind,
          code: order.error.code,
        });
        return { ok: false, error: { kind: "PAYMENT_UNAVAILABLE" } } as const;
      }
      try {
        await tx.payment.create({
          data: {
            bookingId: booking.id,
            razorpayOrderId: order.value.orderId,
            amountInPaise,
            status: "CREATED",
            idempotencyKey,
          },
        });
      } catch {
        log.error("payment row not saved", { bookingId: booking.id });
        return { ok: false, error: { kind: "PAYMENT_UNAVAILABLE" } } as const;
      }
      log.info("payment order created", { bookingId: booking.id });
      return {
        ok: true,
        value: {
          orderId: order.value.orderId,
          amountInPaise,
          secondsLeft: left,
        },
      } as const;
    },
    { timeout: TRANSACTION_TIMEOUT_MS, maxWait: TRANSACTION_MAX_WAIT_MS },
  );
}
