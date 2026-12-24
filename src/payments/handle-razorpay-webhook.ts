import { Prisma } from "../generated/prisma/client";
import type { PrismaClient } from "../generated/prisma/client";
import { redactWebhookPayload } from "../shared/encryption";
import { log } from "../shared/logger";
import type { PaymentProvider } from "../shared/payments/payment-provider";
import type { ProviderError } from "../shared/provider-error";
import type { Result } from "../shared/result";
import { verifyRazorpaySignature } from "./verify-signature";

/// The Razorpay webhook, as a function with injected dependencies (spec 0004,
/// AC-6 to AC-10). Order: verify the signature, dedup on the event id, handle
/// idempotently, set `processedAt` last. A booking becomes CONFIRMED only here,
/// only from HELD, only after the signature, the dedup row and the amount check.

export type WebhookDeps = {
  db: PrismaClient;
  payments: PaymentProvider;
  webhookSecret: string;
  /// Sends `booking/confirmed` with the deterministic event id.
  sendConfirmed: (bookingId: string) => Promise<Result<void, ProviderError>>;
  now: () => Date;
};

export type WebhookRequest = {
  rawBody: string;
  signature: string | null;
  eventId: string | null;
};

/// 200 = acknowledged, 400 = reject (nothing written), 500 = retry (Razorpay redelivers).
export type WebhookResponse = { status: 200 | 400 | 500 };

type CaptureEntity = {
  paymentId: string;
  orderId: string;
  amount: number;
  currency: string;
};

const HANDLED_EVENTS = new Set(["payment.captured", "order.paid"]);
const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

function parseCapture(
  payload: Record<string, unknown>,
): CaptureEntity | undefined {
  const entity = asRecord(asRecord(asRecord(payload.payload)?.payment)?.entity);
  if (
    typeof entity?.id === "string" &&
    typeof entity.order_id === "string" &&
    typeof entity.amount === "number" &&
    typeof entity.currency === "string"
  ) {
    return {
      paymentId: entity.id,
      orderId: entity.order_id,
      amount: entity.amount,
      currency: entity.currency,
    };
  }
  return undefined;
}

type Outcome =
  /// Send the Inngest event, then finish.
  | { kind: "SEND_EVENT"; bookingId: string }
  /// A refund row is waiting for its provider call.
  | { kind: "REFUND"; bookingId: string; refundId: string }
  /// Nothing more to do; mark processed.
  | { kind: "DONE" };

/// Locks the Payment row so concurrent deliveries queue, then branches by
/// payment identity first and booking status second (AC-8, AC-9).
async function decide(
  db: PrismaClient,
  capture: CaptureEntity,
  paymentRowId: string,
): Promise<Outcome> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${paymentRowId} FOR UPDATE`;
    const payment = await tx.payment.findUniqueOrThrow({
      where: { id: paymentRowId },
    });
    // Lock the booking too, so a concurrent hold that lazily expires it either
    // finishes before the status read below or waits until this commits. The
    // lock order (Payment, then Booking) never reverses elsewhere.
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${payment.bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUniqueOrThrow({
      where: { id: payment.bookingId },
      select: { id: true, status: true },
    });
    // One refund per captured Razorpay payment, so a third capture is refunded
    // too and a pending refund is never spent on another payment's money.
    const refundKey = `refund-${capture.paymentId}`;

    if (
      capture.amount !== payment.amountInPaise ||
      capture.currency !== "INR"
    ) {
      // Never confirm on a mismatch; ids and numbers only, no personal data.
      log.warn("captured amount or currency does not match the payment", {
        bookingId: booking.id,
        expectedAmount: payment.amountInPaise,
        receivedAmount: capture.amount,
        receivedCurrency: capture.currency,
      });
      return { kind: "DONE" };
    }

    // (a) Payment identity first: a re run of the same capture.
    if (payment.razorpayPaymentId === capture.paymentId) {
      if (booking.status === "CONFIRMED") {
        return { kind: "SEND_EVENT", bookingId: booking.id };
      }
      // Not confirmed by this payment: only finish a refund that is still waiting.
      const refund = await tx.refund.findUnique({
        where: { idempotencyKey: refundKey },
      });
      return refund?.status === "PENDING" &&
        refund.reason === "AUTO_EXPIRED_SLOT"
        ? { kind: "REFUND", bookingId: booking.id, refundId: refund.id }
        : { kind: "DONE" };
    }

    // (b) A HELD booking and a payment with no capture yet: confirm. The row
    // lock makes a zero row update impossible in theory; if it ever happens the
    // payment falls through to the refund path, never to "done".
    if (booking.status === "HELD" && payment.razorpayPaymentId === null) {
      const confirmed = await tx.booking.updateMany({
        where: { id: booking.id, status: "HELD" },
        data: { status: "CONFIRMED", holdExpiresAt: null },
      });
      if (confirmed.count === 1) {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: "CAPTURED", razorpayPaymentId: capture.paymentId },
        });
        return { kind: "SEND_EVENT", bookingId: booking.id };
      }
    }

    // (c) Late or duplicate payment: never change the booking, refund instead.
    if (payment.razorpayPaymentId === null) {
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: "CAPTURED", razorpayPaymentId: capture.paymentId },
      });
    }
    const refund =
      (await tx.refund.findUnique({ where: { idempotencyKey: refundKey } })) ??
      (await tx.refund.create({
        data: {
          paymentId: payment.id,
          amountInPaise: payment.amountInPaise,
          reason: "AUTO_EXPIRED_SLOT",
          status: "PENDING",
          idempotencyKey: refundKey,
        },
      }));
    return refund.status === "PENDING"
      ? { kind: "REFUND", bookingId: booking.id, refundId: refund.id }
      : { kind: "DONE" };
  }, TX_OPTIONS);
}

/// Runs the refund call under the Payment lock, so two deliveries never refund
/// twice. A retryable provider error leaves the row PENDING and returns false.
async function runRefund(
  deps: WebhookDeps,
  capture: CaptureEntity,
  paymentRowId: string,
  refundId: string,
  bookingId: string,
): Promise<boolean> {
  const { db, payments } = deps;
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${paymentRowId} FOR UPDATE`;
    const refund = await tx.refund.findUniqueOrThrow({
      where: { id: refundId },
    });
    if (
      refund.status !== "PENDING" ||
      refund.idempotencyKey !== `refund-${capture.paymentId}`
    ) {
      return true;
    }
    const result = await payments.refund(
      capture.paymentId,
      refund.amountInPaise,
      refund.idempotencyKey,
    );
    const now = deps.now();
    if (!result.ok) {
      if (result.error.kind === "RETRYABLE") {
        log.warn("refund failed, will retry on redelivery", {
          bookingId,
          code: result.error.code,
        });
        return false;
      }
      await tx.refund.update({
        where: { id: refund.id },
        data: {
          status: "FAILED",
          failureReason: result.error.message,
          processedAt: now,
        },
      });
      await tx.auditLog.create({
        data: {
          actorType: "SYSTEM",
          action: "REFUND_ISSUED",
          targetType: "Refund",
          targetId: refund.id,
          // Marked failed so a human can find the refunds that need attention.
          metadata: {
            bookingId,
            reason: "AUTO_EXPIRED_SLOT",
            outcome: "FAILED",
          },
        },
      });
      log.error("refund failed terminally", {
        bookingId,
        code: result.error.code,
      });
      return true;
    }
    await tx.refund.update({
      where: { id: refund.id },
      data: {
        razorpayRefundId: result.value.refundId,
        status: result.value.status,
        processedAt: result.value.status === "PENDING" ? null : now,
      },
    });
    const audited = await tx.auditLog.findFirst({
      where: { targetType: "Refund", targetId: refund.id },
    });
    if (!audited) {
      await tx.auditLog.create({
        data: {
          actorType: "SYSTEM",
          action: "REFUND_ISSUED",
          targetType: "Refund",
          targetId: refund.id,
          metadata: { bookingId, reason: "AUTO_EXPIRED_SLOT" },
        },
      });
    }
    return true;
  }, TX_OPTIONS);
}

/// Stores the delivery once. Returns the row's `processedAt` state: a processed
/// row means "already done", an unprocessed one means "run the steps again".
async function recordDelivery(
  db: PrismaClient,
  eventId: string,
  eventType: string,
  payload: Record<string, unknown>,
  now: Date,
): Promise<{ alreadyProcessed: boolean }> {
  try {
    await db.webhookEvent.create({
      data: {
        provider: "RAZORPAY",
        providerEventId: eventId,
        eventType,
        payload: redactWebhookPayload(payload) as Prisma.InputJsonObject,
        receivedAt: now,
      },
    });
    return { alreadyProcessed: false };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const existing = await db.webhookEvent.findUniqueOrThrow({
        where: {
          provider_providerEventId: {
            provider: "RAZORPAY",
            providerEventId: eventId,
          },
        },
      });
      return { alreadyProcessed: existing.processedAt !== null };
    }
    throw error;
  }
}

async function markProcessed(
  db: PrismaClient,
  eventId: string,
  now: Date,
): Promise<void> {
  await db.webhookEvent.update({
    where: {
      provider_providerEventId: {
        provider: "RAZORPAY",
        providerEventId: eventId,
      },
    },
    data: { processedAt: now },
  });
}

/// Handles one Razorpay delivery. Never throws: an unexpected failure is logged
/// without the body and answered 500 so Razorpay redelivers.
export async function handleRazorpayWebhook(
  request: WebhookRequest,
  deps: WebhookDeps,
): Promise<WebhookResponse> {
  const { rawBody, signature, eventId } = request;
  // 1. Verify before reading or writing anything.
  if (!verifyRazorpaySignature(rawBody, signature, deps.webhookSecret)) {
    return { status: 400 };
  }
  // 2. The event id is the dedup key.
  if (!eventId) {
    return { status: 400 };
  }
  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(rawBody);
    const record = asRecord(parsed);
    if (!record) {
      return { status: 400 };
    }
    payload = record;
  } catch {
    return { status: 400 };
  }

  const { db } = deps;
  const eventType =
    typeof payload.event === "string" ? payload.event : "unknown";
  try {
    // 3. Dedup.
    const { alreadyProcessed } = await recordDelivery(
      db,
      eventId,
      eventType,
      payload,
      deps.now(),
    );
    if (alreadyProcessed) {
      return { status: 200 };
    }

    // 4. Only captures matter; everything else is stored and acknowledged.
    const capture = HANDLED_EVENTS.has(eventType)
      ? parseCapture(payload)
      : undefined;
    if (!capture) {
      await markProcessed(db, eventId, deps.now());
      return { status: 200 };
    }

    // 5. Find the payment by order id.
    const payment = await db.payment.findUnique({
      where: { razorpayOrderId: capture.orderId },
      select: { id: true },
    });
    if (!payment) {
      log.warn("webhook for an unknown order", { eventId });
      await markProcessed(db, eventId, deps.now());
      return { status: 200 };
    }

    // 6 and 7. Decide under the Payment lock, then act.
    const outcome = await decide(db, capture, payment.id);
    if (outcome.kind === "REFUND") {
      const finished = await runRefund(
        deps,
        capture,
        payment.id,
        outcome.refundId,
        outcome.bookingId,
      );
      if (!finished) {
        return { status: 500 };
      }
    }
    if (outcome.kind === "SEND_EVENT") {
      const sent = await deps.sendConfirmed(outcome.bookingId);
      if (!sent.ok) {
        log.error("could not send booking/confirmed", {
          bookingId: outcome.bookingId,
          kind: sent.error.kind,
        });
        return { status: 500 };
      }
    }

    // 8. Last: only now is the delivery done.
    await markProcessed(db, eventId, deps.now());
    return { status: 200 };
  } catch (error) {
    log.error("webhook handling failed", { eventId, error });
    return { status: 500 };
  }
}
