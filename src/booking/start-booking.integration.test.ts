import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "../generated/prisma/client";
import { CONSENT_VERSION, snippets } from "../legal/content";
import { ensureCancellationPolicy } from "../legal/policy";
import type { PaymentProvider } from "../shared/payments/payment-provider";
import { priceIncludingGst } from "./price";
import { generateSlots } from "./slots";
import { ensureSessionTypes } from "./session-types";
import { startBooking } from "./start-booking";
import type { StartBookingDeps } from "./start-booking";

/// Real Postgres tests for startBooking (spec 0004, AC-1 to AC-4), with a fake
/// payment provider. Runs only when TEST_DATABASE_URL is set (see
/// booking.integration.test.ts).

const url = process.env.TEST_DATABASE_URL;
const KEY = Buffer.alloc(32, 7).toString("base64");

describe.skipIf(!url)("startBooking on real Postgres", () => {
  let db: PrismaClient;
  let sessionTypeId30: string;
  let now: Date;
  const bookingIds: string[] = [];
  const extraSessionTypeIds: string[] = [];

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
    // Idempotent seed rows, as prisma/seed.ts does.
    await ensureSessionTypes(db);
    sessionTypeId30 = (
      await db.sessionType.findFirstOrThrow({ where: { durationMinutes: 30 } })
    ).id;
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
    await ensureCancellationPolicy(db, new Date());
    // A random "today" far ahead keeps runs apart from each other and from dev data.
    now = new Date(
      Date.UTC(2100, 0, 1) + Math.floor(Math.random() * 3000) * 86_400_000,
    );
  });

  afterAll(async () => {
    if (db) {
      await db.payment.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await db.booking.deleteMany({ where: { id: { in: bookingIds } } });
      await db.sessionType.deleteMany({
        where: { id: { in: extraSessionTypeIds } },
      });
      await db.$disconnect();
    }
  });

  const okPayments = (): PaymentProvider => ({
    createOrder: vi.fn(async (input) => ({
      ok: true as const,
      value: { orderId: `order_${input.receipt}` },
    })),
    refund: vi.fn(),
  });

  const deps = (payments: PaymentProvider): StartBookingDeps => ({
    db,
    payments,
    now: () => now,
  });

  const slot = (index: number) =>
    generateSlots(now, 30)[index].startsAt.toISOString();

  const form = (index: number) => ({
    sessionTypeId: sessionTypeId30,
    slotStart: slot(index),
    preferredName: "Asha Verma",
    email: "asha@example.com",
    timeZone: "Asia/Kolkata",
    consentAccepted: true,
    consentVersionSeen: CONSENT_VERSION,
  });

  it("holds the slot, stores encrypted contact details and creates the order and Payment row", async () => {
    const payments = okPayments();

    const result = await startBooking(form(0), deps(payments));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const booking = await db.booking.findUniqueOrThrow({
      where: { joinToken: result.value.joinToken },
      include: { payments: true },
    });
    bookingIds.push(booking.id);
    expect(booking.status).toBe("HELD");
    expect(booking.holdExpiresAt?.getTime()).toBe(now.getTime() + 10 * 60_000);
    expect(booking.emailLookupHmac).toBeTruthy();
    // The booking records the version of the terms it accepted (spec 0005, AC-7).
    expect(booking.consentVersion).toBe(CONSENT_VERSION);
    // No plaintext name or email in the row (AC-3).
    expect(JSON.stringify(booking)).not.toMatch(/Asha|asha@example/);
    expect(booking.payments).toMatchObject([
      {
        razorpayOrderId: `order_${booking.id}`,
        status: "CREATED",
        amountInPaise: booking.priceInPaise,
        idempotencyKey: `order-${booking.id}`,
      },
    ]);
    expect(payments.createOrder).toHaveBeenCalledWith(
      {
        amountInPaise: booking.priceInPaise,
        currency: "INR",
        receipt: booking.id,
      },
      `order-${booking.id}`,
    );
  });

  it("rejects a second attempt at a held slot as SLOT_TAKEN, writing no extra row and creating no order", async () => {
    const first = await startBooking(form(1), deps(okPayments()));
    expect(first.ok).toBe(true);
    const before = await db.booking.count();
    const payments = okPayments();

    const second = await startBooking(form(1), deps(payments));

    expect(second).toEqual({ ok: false, error: { kind: "SLOT_TAKEN" } });
    expect(await db.booking.count()).toBe(before);
    expect(payments.createOrder).not.toHaveBeenCalled();
    const held = await db.booking.findMany({ where: { status: "HELD" } });
    bookingIds.push(...held.map((b) => b.id));
  });

  it("cancels the hold at once when the order cannot be created, freeing the slot", async () => {
    const failing: PaymentProvider = {
      createOrder: vi.fn(async () => ({
        ok: false as const,
        error: { kind: "RETRYABLE" as const, message: "down" },
      })),
      refund: vi.fn(),
    };

    const result = await startBooking(form(2), deps(failing));

    expect(result).toEqual({
      ok: false,
      error: { kind: "PAYMENT_UNAVAILABLE" },
    });
    const cancelled = await db.booking.findFirstOrThrow({
      where: { status: "CANCELLED", cancelledBy: "SYSTEM" },
      orderBy: { createdAt: "desc" },
    });
    bookingIds.push(cancelled.id);
    expect(cancelled.cancelledAt).toBeInstanceOf(Date);
    // The slot is free again.
    const retry = await startBooking(form(2), deps(okPayments()));
    expect(retry.ok).toBe(true);
    const held = await db.booking.findMany({ where: { status: "HELD" } });
    bookingIds.push(...held.map((b) => b.id));
  });

  describe("consent (spec 0005, AC-6)", () => {
    /// Counts the rows a successful booking would have created.
    const countRows = async () => ({
      bookings: await db.booking.count(),
      payments: await db.payment.count(),
    });

    it.each([
      [
        "the box is not ticked",
        { consentAccepted: false },
        "consentRequiredError",
      ],
      [
        "the version is stale",
        { consentVersionSeen: "2020-01-01" },
        "consentOutdatedError",
      ],
      [
        "the version is missing",
        { consentVersionSeen: "" },
        "consentOutdatedError",
      ],
      [
        "both apply, so the unticked message wins",
        { consentAccepted: false, consentVersionSeen: "2020-01-01" },
        "consentRequiredError",
      ],
    ] as const)(
      "rejects when %s, creating no hold, order or payment",
      async (_name, change, message) => {
        const before = await countRows();
        const payments = okPayments();

        const result = await startBooking(
          { ...form(4), ...change },
          deps(payments),
        );

        expect(result).toEqual({
          ok: false,
          error: {
            kind: "INVALID_INPUT",
            fieldErrors: { consent: snippets[message] },
          },
        });
        expect(payments.createOrder).not.toHaveBeenCalled();
        expect(await countRows()).toEqual(before);
      },
    );

    it("reports the consent error beside the other field errors", async () => {
      const result = await startBooking(
        { ...form(4), email: "nope", consentAccepted: false },
        deps(okPayments()),
      );

      expect(result).toMatchObject({
        ok: false,
        error: {
          fieldErrors: {
            email: expect.any(String),
            consent: snippets.consentRequiredError,
          },
        },
      });
    });
  });

  it("rejects a time that is not a generated slot and bad fields, writing nothing", async () => {
    const before = await db.booking.count();

    const notASlot = await startBooking(
      { ...form(0), slotStart: "2100-01-01T04:45:00.000Z" },
      deps(okPayments()),
    );
    const badFields = await startBooking(
      { ...form(0), preferredName: "  ", email: "nope" },
      deps(okPayments()),
    );

    expect(notASlot).toMatchObject({
      ok: false,
      error: {
        kind: "INVALID_INPUT",
        fieldErrors: { slotStart: expect.any(String) },
      },
    });
    expect(badFields).toMatchObject({
      ok: false,
      error: {
        kind: "INVALID_INPUT",
        fieldErrors: {
          preferredName: expect.any(String),
          email: expect.any(String),
        },
      },
    });
    expect(await db.booking.count()).toBe(before);
  });

  it("rejects a missing, unknown or not bookable session with fieldErrors.session, creating no hold, order or payment (spec 0006, AC-5)", async () => {
    const retired = await db.sessionType.create({
      data: {
        name: "retired",
        durationMinutes: 45,
        priceInPaise: 1000,
        gstRatePercent: 0,
        isBookable: false,
      },
    });
    extraSessionTypeIds.push(retired.id);
    const bookings = await db.booking.count();
    const payments = await db.payment.count();
    const provider = okPayments();

    const outcomes = await Promise.all(
      ["", "not-a-uuid", crypto.randomUUID(), retired.id].map((id) =>
        startBooking({ ...form(4), sessionTypeId: id }, deps(provider)),
      ),
    );

    for (const outcome of outcomes) {
      expect(outcome).toEqual({
        ok: false,
        error: {
          kind: "INVALID_INPUT",
          fieldErrors: { session: snippets.sessionUnavailableError },
        },
      });
    }
    expect(provider.createOrder).not.toHaveBeenCalled();
    expect(await db.booking.count()).toBe(bookings);
    expect(await db.payment.count()).toBe(payments);
  });

  it("books the chosen 60 minute session: 60 minute slots, that row's snapshot and amount (spec 0006, AC-3, AC-5)", async () => {
    const sixty = await db.sessionType.findFirstOrThrow({
      where: { durationMinutes: 60 },
    });
    const first = generateSlots(now, 60)[9];

    const result = await startBooking(
      {
        ...form(9),
        sessionTypeId: sixty.id,
        slotStart: first.startsAt.toISOString(),
      },
      deps(okPayments()),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const booking = await db.booking.findUniqueOrThrow({
      where: { joinToken: result.value.joinToken },
      include: { payments: true },
    });
    bookingIds.push(booking.id);
    expect(booking.sessionTypeId).toBe(sixty.id);
    const [range] = await db.$queryRaw<{ seconds: number }[]>`
      SELECT EXTRACT(EPOCH FROM (upper("timeRange") - lower("timeRange")))::int AS seconds
      FROM "Booking" WHERE id = ${booking.id}`;
    expect(range?.seconds).toBe(60 * 60);
    expect(booking.priceInPaise).toBe(sixty.priceInPaise);
    expect(booking.payments[0]?.amountInPaise).toBe(
      priceIncludingGst(sixty.priceInPaise, sixty.gstRatePercent),
    );
  });

  it("charges the price including GST while storing the price before GST (spec 0006, AC-6)", async () => {
    const taxed = await db.sessionType.create({
      data: {
        name: "taxed",
        durationMinutes: 30,
        priceInPaise: 100000,
        gstRatePercent: 18,
        isBookable: true,
        sortOrder: 99,
      },
    });
    extraSessionTypeIds.push(taxed.id);
    const later = new Date(now.getTime() + 40 * 86_400_000);
    const payments = okPayments();

    const result = await startBooking(
      {
        ...form(0),
        sessionTypeId: taxed.id,
        slotStart: generateSlots(later, 30)[0].startsAt.toISOString(),
      },
      { db, payments, now: () => later },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const booking = await db.booking.findUniqueOrThrow({
      where: { joinToken: result.value.joinToken },
      include: { payments: true },
    });
    bookingIds.push(booking.id);
    expect(booking.priceInPaise).toBe(100000);
    expect(booking.gstRatePercent).toBe(18);
    expect(booking.payments[0]?.amountInPaise).toBe(118000);
    expect(payments.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ amountInPaise: 118000 }),
      `order-${booking.id}`,
    );
  });

  it("falls back to Asia/Kolkata for an unknown time zone", async () => {
    const result = await startBooking(
      { ...form(3), timeZone: "Mars/Olympus" },
      deps(okPayments()),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const booking = await db.booking.findUniqueOrThrow({
      where: { joinToken: result.value.joinToken },
    });
    bookingIds.push(booking.id);
    expect(booking.timeZone).toBe("Asia/Kolkata");
  });

  it("still answers PAYMENT_UNAVAILABLE instead of throwing when freeing the hold also fails after an order failure", async () => {
    const failing: PaymentProvider = {
      createOrder: vi.fn(async () => ({
        ok: false as const,
        error: { kind: "RETRYABLE" as const, message: "down" },
      })),
      refund: vi.fn(),
    };
    // A db whose booking updates fail, everything else real.
    const failingDb = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === "booking") {
          return new Proxy(target.booking, {
            get(bookingTarget, bookingProp, bookingReceiver) {
              if (bookingProp === "update") {
                return async () => {
                  throw new Error("db down");
                };
              }
              return Reflect.get(bookingTarget, bookingProp, bookingReceiver);
            },
          });
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    const outcome = await startBooking(form(8), {
      ...deps(failing),
      db: failingDb,
    }).then(
      (value) => ({ threw: false as const, value }),
      (error: unknown) => ({ threw: true as const, error }),
    );

    // Clean up whatever the run left held, so the slot does not stay blocked.
    const left = await db.booking.findMany({ where: { status: "HELD" } });
    bookingIds.push(...left.map((row) => row.id));

    expect(outcome).toEqual({
      threw: false,
      value: { ok: false, error: { kind: "PAYMENT_UNAVAILABLE" } },
    });
  });

  it("frees the slot when the Payment row cannot be saved after the order exists", async () => {
    const payments = okPayments();
    // A db whose Payment writes fail, everything else real.
    const failingDb = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === "payment") {
          return {
            create: async () => {
              throw new Error("db down");
            },
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    const result = await startBooking(form(7), {
      ...deps(payments),
      db: failingDb,
    });

    expect(result).toEqual({
      ok: false,
      error: { kind: "PAYMENT_UNAVAILABLE" },
    });
    const rows = await db.booking.findMany({
      where: { status: "CANCELLED", cancelledBy: "SYSTEM" },
      orderBy: { createdAt: "desc" },
      take: 1,
    });
    bookingIds.push(...rows.map((row) => row.id));
    expect(rows[0]?.cancelledAt).not.toBeNull();
  });
});
