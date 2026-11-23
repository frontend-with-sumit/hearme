import { createHmac } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "../generated/prisma/client";
import { generateSlots } from "../booking/slots";
import { startBooking } from "../booking/start-booking";
import type { PaymentProvider } from "../shared/payments/payment-provider";
import { handleRazorpayWebhook } from "./handle-razorpay-webhook";
import type { WebhookDeps } from "./handle-razorpay-webhook";

/// Real Postgres tests for the Razorpay webhook with synthetic signed payloads
/// (spec 0004, AC-6 to AC-9). Runs only when TEST_DATABASE_URL is set.

const url = process.env.TEST_DATABASE_URL;
const KEY = Buffer.alloc(32, 7).toString("base64");
const SECRET = "whsec_test";

const sign = (body: string) =>
  createHmac("sha256", SECRET).update(body).digest("hex");

describe.skipIf(!url)("Razorpay webhook on real Postgres", () => {
  let db: PrismaClient;
  const bookingIds: string[] = [];
  const eventIds: string[] = [];
  let counter = 0;

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: url,
      DIRECT_URL: url,
      CURRENT_KEK_VERSION: "v1",
      CURRENT_HMAC_KEY_VERSION: "v1",
      KEK_V1: KEY,
      HMAC_KEY_V1: KEY,
      RAZORPAY_KEY_ID: "k",
      RAZORPAY_KEY_SECRET: "k",
      RAZORPAY_WEBHOOK_SECRET: "k",
      GOOGLE_CLIENT_ID: "k",
      GOOGLE_CLIENT_SECRET: "k",
      INNGEST_EVENT_KEY: "k",
      INNGEST_SIGNING_KEY: "k",
      RESEND_API_KEY: "k",
      RESEND_FROM_EMAIL: "a@b.co",
      APP_BASE_URL: "http://localhost:3000",
    });
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
    if ((await db.sessionType.count()) === 0) {
      await db.sessionType.create({
        data: {
          name: "30 minute session",
          durationMinutes: 30,
          priceInPaise: 150000,
          gstRatePercent: 18,
        },
      });
    }
    if ((await db.availabilitySettings.count()) === 0) {
      await db.availabilitySettings.create({
        data: {
          weeklyHours: {},
          blockedDates: [],
          bufferMinutes: 15,
          minNoticeMinutes: 60,
          bookingWindowDays: 30,
          maxPerDay: 4,
          holdLengthMinutes: 10,
          busyCalendarIds: [],
        },
      });
    }
    if ((await db.cancellationPolicy.count()) === 0) {
      await db.cancellationPolicy.create({
        data: { effectiveFrom: new Date(0), rules: {} },
      });
    }
  });

  afterAll(async () => {
    if (!db) return;
    const payments = await db.payment.findMany({
      where: { bookingId: { in: bookingIds } },
      select: { id: true },
    });
    await db.refund.deleteMany({
      where: { paymentId: { in: payments.map((p) => p.id) } },
    });
    await db.payment.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await db.booking.deleteMany({ where: { id: { in: bookingIds } } });
    await db.webhookEvent.deleteMany({
      where: { providerEventId: { in: eventIds } },
    });
    await db.$disconnect();
  });

  const fakePayments = (
    refund?: PaymentProvider["refund"],
  ): PaymentProvider => ({
    createOrder: vi.fn(async (input) => ({
      ok: true as const,
      value: { orderId: `order_${input.receipt}` },
    })),
    refund:
      refund ??
      vi.fn(async () => ({
        ok: true as const,
        value: { refundId: `rfnd_${++counter}`, status: "PROCESSED" as const },
      })),
  });

  /// A fresh HELD booking with its Payment row, in its own far future week.
  async function heldBooking(payments: PaymentProvider) {
    const now = new Date(
      Date.UTC(2100, 0, 1) + Math.floor(Math.random() * 3000) * 86_400_000,
    );
    const result = await startBooking(
      {
        slotStart: generateSlots(now, 30)[0].startsAt.toISOString(),
        preferredName: "Asha Verma",
        email: "asha@example.com",
        timeZone: "Asia/Kolkata",
      },
      { db, payments, now: () => now },
    );
    if (!result.ok) throw new Error("could not hold a slot");
    const booking = await db.booking.findUniqueOrThrow({
      where: { joinToken: result.value.joinToken },
      include: { payments: true },
    });
    bookingIds.push(booking.id);
    return { booking, payment: booking.payments[0] };
  }

  const captureBody = (
    orderId: string,
    amount: number,
    paymentId: string,
    event = "payment.captured",
    currency = "INR",
  ) =>
    JSON.stringify({
      event,
      payload: {
        payment: {
          entity: {
            id: paymentId,
            order_id: orderId,
            amount,
            currency,
            status: "captured",
            email: "asha@example.com",
            contact: "+919999999999",
            card: { name: "Asha Verma", last4: "1111" },
            notes: [],
          },
        },
      },
    });

  function deps(
    payments: PaymentProvider,
    sendConfirmed: WebhookDeps["sendConfirmed"] = vi.fn(async () => ({
      ok: true as const,
      value: undefined,
    })),
  ): WebhookDeps {
    return {
      db,
      payments,
      webhookSecret: SECRET,
      sendConfirmed,
      now: () => new Date(),
    };
  }

  const deliver = (
    body: string,
    eventId: string,
    d: WebhookDeps,
    signature: string | null = sign(body),
  ) => {
    eventIds.push(eventId);
    return handleRazorpayWebhook({ rawBody: body, signature, eventId }, d);
  };

  const uid = (prefix: string) =>
    `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2)}`;

  it("rejects a bad or missing signature and writes nothing", async () => {
    const payments = fakePayments();
    const { payment } = await heldBooking(payments);
    const body = captureBody(
      payment.razorpayOrderId,
      payment.amountInPaise,
      uid("pay"),
    );
    const eventId = uid("evt");

    expect(
      (await deliver(body, eventId, deps(payments), "deadbeef")).status,
    ).toBe(400);
    expect((await deliver(body, eventId, deps(payments), null)).status).toBe(
      400,
    );
    expect(
      await db.webhookEvent.count({ where: { providerEventId: eventId } }),
    ).toBe(0);
    expect(
      (await db.payment.findUniqueOrThrow({ where: { id: payment.id } }))
        .status,
    ).toBe("CREATED");
  });

  it("rejects a signed delivery with no event id", async () => {
    const payments = fakePayments();
    const body = "{}";
    const res = await handleRazorpayWebhook(
      { rawBody: body, signature: sign(body), eventId: null },
      deps(payments),
    );
    expect(res.status).toBe(400);
  });

  it("confirms the booking once, even when the same event arrives twice at the same moment", async () => {
    const payments = fakePayments();
    const { booking, payment } = await heldBooking(payments);
    const body = captureBody(
      payment.razorpayOrderId,
      payment.amountInPaise,
      uid("pay"),
    );
    const eventId = uid("evt");
    const sendConfirmed = vi.fn(async () => ({
      ok: true as const,
      value: undefined,
    }));

    const results = await Promise.all([
      deliver(body, eventId, deps(payments, sendConfirmed)),
      deliver(body, eventId, deps(payments, sendConfirmed)),
    ]);
    // The loser either sees the processed row or queues behind the lock; both are 200.
    expect(results.map((r) => r.status)).toEqual([200, 200]);

    const confirmed = await db.booking.findUniqueOrThrow({
      where: { id: booking.id },
    });
    expect(confirmed.status).toBe("CONFIRMED");
    expect(confirmed.holdExpiresAt).toBeNull();
    const paid = await db.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(paid.status).toBe("CAPTURED");
    expect(sendConfirmed).toHaveBeenCalledWith(booking.id);
    expect(
      await db.webhookEvent.count({ where: { providerEventId: eventId } }),
    ).toBe(1);
    expect(payments.refund).not.toHaveBeenCalled();

    // A later redelivery of a processed row does nothing.
    sendConfirmed.mockClear();
    expect(
      (await deliver(body, eventId, deps(payments, sendConfirmed))).status,
    ).toBe(200);
    expect(sendConfirmed).not.toHaveBeenCalled();
  });

  it("re runs a delivery whose processedAt is still null and does not refund a confirmed booking", async () => {
    const payments = fakePayments();
    const { booking, payment } = await heldBooking(payments);
    const body = captureBody(
      payment.razorpayOrderId,
      payment.amountInPaise,
      uid("pay"),
    );
    const eventId = uid("evt");
    const failing = vi.fn(async () => ({
      ok: false as const,
      error: { kind: "RETRYABLE" as const, message: "down" },
    }));

    // The commit lands, then the event send fails: 500 and the row stays unprocessed.
    expect((await deliver(body, eventId, deps(payments, failing))).status).toBe(
      500,
    );
    expect(
      (await db.booking.findUniqueOrThrow({ where: { id: booking.id } }))
        .status,
    ).toBe("CONFIRMED");
    const row = await db.webhookEvent.findFirstOrThrow({
      where: { providerEventId: eventId },
    });
    expect(row.processedAt).toBeNull();

    const sendConfirmed = vi.fn(async () => ({
      ok: true as const,
      value: undefined,
    }));
    expect(
      (await deliver(body, eventId, deps(payments, sendConfirmed))).status,
    ).toBe(200);
    expect(sendConfirmed).toHaveBeenCalledTimes(1);
    expect(payments.refund).not.toHaveBeenCalled();
    expect(
      (
        await db.webhookEvent.findFirstOrThrow({
          where: { providerEventId: eventId },
        })
      ).processedAt,
    ).not.toBeNull();
  });

  it("treats order.paid after payment.captured as a no op for the booking", async () => {
    const payments = fakePayments();
    const { booking, payment } = await heldBooking(payments);
    const paymentId = uid("pay");
    await deliver(
      captureBody(payment.razorpayOrderId, payment.amountInPaise, paymentId),
      uid("evt"),
      deps(payments),
    );
    const res = await deliver(
      captureBody(
        payment.razorpayOrderId,
        payment.amountInPaise,
        paymentId,
        "order.paid",
      ),
      uid("evt"),
      deps(payments),
    );
    expect(res.status).toBe(200);
    expect(
      (await db.booking.findUniqueOrThrow({ where: { id: booking.id } }))
        .status,
    ).toBe("CONFIRMED");
    expect(payments.refund).not.toHaveBeenCalled();
  });

  it("refunds a payment for an EXPIRED booking once, never confirms it, and audits the refund", async () => {
    const payments = fakePayments();
    const { booking, payment } = await heldBooking(payments);
    await db.booking.update({
      where: { id: booking.id },
      data: { status: "EXPIRED" },
    });
    const paymentId = uid("pay");
    const body = captureBody(
      payment.razorpayOrderId,
      payment.amountInPaise,
      paymentId,
    );
    const sendConfirmed = vi.fn(async () => ({
      ok: true as const,
      value: undefined,
    }));

    // Two different events for the same capture, at the same moment.
    const results = await Promise.all([
      deliver(body, uid("evt"), deps(payments, sendConfirmed)),
      deliver(
        captureBody(
          payment.razorpayOrderId,
          payment.amountInPaise,
          paymentId,
          "order.paid",
        ),
        uid("evt"),
        deps(payments, sendConfirmed),
      ),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    // And a plain redelivery afterwards.
    await deliver(body, uid("evt"), deps(payments, sendConfirmed));

    expect(
      (await db.booking.findUniqueOrThrow({ where: { id: booking.id } }))
        .status,
    ).toBe("EXPIRED");
    expect(sendConfirmed).not.toHaveBeenCalled();
    expect(payments.refund).toHaveBeenCalledTimes(1);
    expect(payments.refund).toHaveBeenCalledWith(
      paymentId,
      payment.amountInPaise,
      `refund-${payment.id}`,
    );
    const refunds = await db.refund.findMany({
      where: { paymentId: payment.id },
    });
    expect(refunds).toMatchObject([
      {
        status: "PROCESSED",
        reason: "AUTO_EXPIRED_SLOT",
        idempotencyKey: `refund-${payment.id}`,
      },
    ]);
    const audits = await db.auditLog.findMany({
      where: { targetType: "Refund", targetId: refunds[0].id },
    });
    expect(audits).toMatchObject([
      { action: "REFUND_ISSUED", actorType: "SYSTEM" },
    ]);
    expect(
      (await db.payment.findUniqueOrThrow({ where: { id: payment.id } }))
        .razorpayPaymentId,
    ).toBe(paymentId);
  });

  it("leaves a retryable refund failure unprocessed so redelivery retries it", async () => {
    const refund = vi
      .fn<PaymentProvider["refund"]>()
      .mockResolvedValueOnce({
        ok: false,
        error: { kind: "RETRYABLE", message: "down" },
      })
      .mockResolvedValue({
        ok: true,
        value: { refundId: "rfnd_ok", status: "PROCESSED" },
      });
    const payments = fakePayments(refund);
    const { booking, payment } = await heldBooking(payments);
    await db.booking.update({
      where: { id: booking.id },
      data: { status: "CANCELLED" },
    });
    const body = captureBody(
      payment.razorpayOrderId,
      payment.amountInPaise,
      uid("pay"),
    );
    const eventId = uid("evt");

    expect((await deliver(body, eventId, deps(payments))).status).toBe(500);
    expect(
      (await db.refund.findFirstOrThrow({ where: { paymentId: payment.id } }))
        .status,
    ).toBe("PENDING");
    expect((await deliver(body, eventId, deps(payments))).status).toBe(200);
    expect(
      (await db.refund.findFirstOrThrow({ where: { paymentId: payment.id } }))
        .status,
    ).toBe("PROCESSED");
    expect(refund).toHaveBeenCalledTimes(2);
  });

  it("refunds a second capture by a different payment id on a confirmed booking and keeps the booking", async () => {
    const payments = fakePayments();
    const { booking, payment } = await heldBooking(payments);
    const first = uid("pay");
    const second = uid("pay");
    await deliver(
      captureBody(payment.razorpayOrderId, payment.amountInPaise, first),
      uid("evt"),
      deps(payments),
    );
    await deliver(
      captureBody(payment.razorpayOrderId, payment.amountInPaise, second),
      uid("evt"),
      deps(payments),
    );

    expect(
      (await db.booking.findUniqueOrThrow({ where: { id: booking.id } }))
        .status,
    ).toBe("CONFIRMED");
    expect(
      (await db.payment.findUniqueOrThrow({ where: { id: payment.id } }))
        .razorpayPaymentId,
    ).toBe(first);
    expect(payments.refund).toHaveBeenCalledTimes(1);
    expect(payments.refund).toHaveBeenCalledWith(
      second,
      payment.amountInPaise,
      `refund-${payment.id}`,
    );

    // A redelivery of the first payment must not refund the valid payment.
    await deliver(
      captureBody(
        payment.razorpayOrderId,
        payment.amountInPaise,
        first,
        "order.paid",
      ),
      uid("evt"),
      deps(payments),
    );
    expect(payments.refund).toHaveBeenCalledTimes(1);
  });

  it("never confirms on an amount or currency mismatch, and acknowledges it", async () => {
    const payments = fakePayments();
    const { booking, payment } = await heldBooking(payments);
    const sendConfirmed = vi.fn(async () => ({
      ok: true as const,
      value: undefined,
    }));
    const wrongAmount = uid("evt");
    const wrongCurrency = uid("evt");

    expect(
      (
        await deliver(
          captureBody(
            payment.razorpayOrderId,
            payment.amountInPaise - 1,
            uid("pay"),
          ),
          wrongAmount,
          deps(payments, sendConfirmed),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await deliver(
          captureBody(
            payment.razorpayOrderId,
            payment.amountInPaise,
            uid("pay"),
            "payment.captured",
            "USD",
          ),
          wrongCurrency,
          deps(payments, sendConfirmed),
        )
      ).status,
    ).toBe(200);

    expect(
      (await db.booking.findUniqueOrThrow({ where: { id: booking.id } }))
        .status,
    ).toBe("HELD");
    expect(
      (await db.payment.findUniqueOrThrow({ where: { id: payment.id } }))
        .status,
    ).toBe("CREATED");
    expect(sendConfirmed).not.toHaveBeenCalled();
    const rows = await db.webhookEvent.findMany({
      where: { providerEventId: { in: [wrongAmount, wrongCurrency] } },
    });
    expect(rows.every((row) => row.processedAt !== null)).toBe(true);
  });

  it("acknowledges unknown orders and unhandled event types without changing anything", async () => {
    const payments = fakePayments();
    const unknown = captureBody("order_does_not_exist", 100, uid("pay"));
    expect((await deliver(unknown, uid("evt"), deps(payments))).status).toBe(
      200,
    );
    const failed = JSON.stringify({ event: "payment.failed", payload: {} });
    const failedId = uid("evt");
    expect((await deliver(failed, failedId, deps(payments))).status).toBe(200);
    expect(
      (
        await db.webhookEvent.findFirstOrThrow({
          where: { providerEventId: failedId },
        })
      ).processedAt,
    ).not.toBeNull();
  });

  it("stores a redacted payload with no personal fields", async () => {
    const payments = fakePayments();
    const { payment } = await heldBooking(payments);
    const eventId = uid("evt");
    await deliver(
      captureBody(payment.razorpayOrderId, payment.amountInPaise, uid("pay")),
      eventId,
      deps(payments),
    );
    const row = await db.webhookEvent.findFirstOrThrow({
      where: { providerEventId: eventId },
    });
    const stored = JSON.stringify(row.payload);
    expect(stored).not.toMatch(/asha|Verma|9999999999|1111/i);
    expect(stored).toContain(payment.razorpayOrderId);
  });
});
