import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "../generated/prisma/client";
import { CONSENT_VERSION } from "../legal/content";
import type { CalendarProvider } from "../shared/calendar/calendar-provider";
import type { EmailProvider } from "../shared/email/email-provider";
import type { PaymentProvider } from "../shared/payments/payment-provider";
import { calendarStep, emailStep } from "./confirm-flow";
import type { ConfirmDeps } from "./confirm-flow";
import { generateSlots } from "./slots";
import { startBooking } from "./start-booking";

/// Real Postgres tests for the booking/confirmed steps with stubbed adapters
/// (spec 0004, AC-10 to AC-12). Runs only when TEST_DATABASE_URL is set.

const url = process.env.TEST_DATABASE_URL;
const KEY = Buffer.alloc(32, 7).toString("base64");

describe.skipIf(!url)("booking/confirmed steps on real Postgres", () => {
  let db: PrismaClient;
  const bookingIds: string[] = [];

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
    await db.emailLog.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await db.payment.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await db.booking.deleteMany({ where: { id: { in: bookingIds } } });
    await db.$disconnect();
  });

  async function confirmedBooking() {
    const now = new Date(
      Date.UTC(2100, 0, 1) + Math.floor(Math.random() * 3000) * 86_400_000,
    );
    const payments: PaymentProvider = {
      createOrder: async (i) => ({
        ok: true,
        value: { orderId: `order_${i.receipt}` },
      }),
      refund: vi.fn(),
    };
    const started = await startBooking(
      {
        slotStart: generateSlots(now, 30)[0].startsAt.toISOString(),
        preferredName: "Asha Verma",
        email: "asha@example.com",
        timeZone: "Asia/Kolkata",
        consentAccepted: true,
        consentVersionSeen: CONSENT_VERSION,
      },
      { db, payments, now: () => now },
    );
    if (!started.ok) throw new Error("hold failed");
    const booking = await db.booking.update({
      where: { joinToken: started.value.joinToken },
      data: { status: "CONFIRMED", holdExpiresAt: null },
    });
    bookingIds.push(booking.id);
    return booking;
  }

  const calendarOk = (): CalendarProvider => ({
    createEvent: vi.fn(async (i) => ({
      ok: true as const,
      value: { eventId: i.eventId, meetLink: "https://meet.google.com/abc" },
    })),
  });
  const emailOk = (): EmailProvider => ({
    send: vi.fn(async () => ({
      ok: true as const,
      value: { messageId: "msg_1" },
    })),
  });
  const deps = (
    calendar: CalendarProvider,
    email: EmailProvider,
  ): ConfirmDeps => ({
    db,
    calendar,
    email,
    fromEmail: "from@hearme.test",
    appBaseUrl: "https://hearme.test",
    now: () => new Date(),
  });

  it("creates the event with derived ids and a decrypted title, stores the link, then emails with it", async () => {
    const booking = await confirmedBooking();
    const calendar = calendarOk();
    const email = emailOk();
    const d = deps(calendar, email);

    expect(await calendarStep(booking.id, d, false)).toEqual({
      kind: "SYNCED",
      meetLink: "https://meet.google.com/abc",
    });
    expect(calendar.createEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: booking.id.replaceAll("-", ""),
        meetRequestId: booking.id,
        title: "HearMe session with Asha Verma",
      }),
    );
    const synced = await db.booking.findUniqueOrThrow({
      where: { id: booking.id },
    });
    expect(synced).toMatchObject({
      calendarSyncStatus: "SYNCED",
      meetLink: "https://meet.google.com/abc",
      status: "CONFIRMED",
    });

    expect(await emailStep(booking.id, d)).toEqual({ kind: "SENT" });
    const key = `CONFIRMATION:${booking.id}:0`;
    expect(email.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "asha@example.com",
        from: "from@hearme.test",
        text: expect.stringContaining("https://meet.google.com/abc"),
      }),
      key,
    );
    expect(
      await db.emailLog.findUniqueOrThrow({ where: { idempotencyKey: key } }),
    ).toMatchObject({ status: "SENT", providerMessageId: "msg_1" });

    // A second run does nothing new.
    expect(await calendarStep(booking.id, d, false)).toMatchObject({
      kind: "SYNCED",
    });
    expect(calendar.createEvent).toHaveBeenCalledTimes(1);
  });

  it("a terminal calendar error leaves the booking CONFIRMED with FAILED sync and the email still goes, without a link", async () => {
    const booking = await confirmedBooking();
    const calendar: CalendarProvider = {
      createEvent: vi.fn(async () => ({
        ok: false as const,
        error: {
          kind: "TERMINAL" as const,
          message: "not connected",
          code: "not_connected",
        },
      })),
    };
    const email = emailOk();
    const d = deps(calendar, email);

    expect(await calendarStep(booking.id, d, false)).toEqual({
      kind: "FAILED",
    });
    expect(await emailStep(booking.id, d)).toEqual({ kind: "SENT" });

    const row = await db.booking.findUniqueOrThrow({
      where: { id: booking.id },
    });
    expect(row).toMatchObject({
      status: "CONFIRMED",
      calendarSyncStatus: "FAILED",
      meetLink: null,
    });
    expect(row.calendarSyncError).toContain("not_connected");
    const sent = vi.mocked(email.send).mock.calls[0][0];
    expect(sent.text).toContain("not ready yet");
    expect(sent.text).not.toContain("meet.google.com");
  });

  it("a retryable calendar error asks for a retry, then counts as terminal on the last attempt", async () => {
    const booking = await confirmedBooking();
    const calendar: CalendarProvider = {
      createEvent: vi.fn(async () => ({
        ok: false as const,
        error: { kind: "RETRYABLE" as const, message: "meet pending" },
      })),
    };
    const d = deps(calendar, emailOk());

    expect(await calendarStep(booking.id, d, false)).toEqual({
      kind: "RETRY",
      message: "meet pending",
    });
    expect(
      (await db.booking.findUniqueOrThrow({ where: { id: booking.id } }))
        .calendarSyncStatus,
    ).toBe("PENDING");
    expect(await calendarStep(booking.id, d, true)).toEqual({ kind: "FAILED" });
    expect(
      (await db.booking.findUniqueOrThrow({ where: { id: booking.id } }))
        .calendarSyncStatus,
    ).toBe("FAILED");
  });

  it("an Inngest retry after the email was sent sends no second email", async () => {
    const booking = await confirmedBooking();
    const email = emailOk();
    const d = deps(calendarOk(), email);
    await calendarStep(booking.id, d, false);

    expect(await emailStep(booking.id, d)).toEqual({ kind: "SENT" });
    expect(await emailStep(booking.id, d)).toEqual({ kind: "SKIPPED" });
    expect(email.send).toHaveBeenCalledTimes(1);
    expect(await db.emailLog.count({ where: { bookingId: booking.id } })).toBe(
      1,
    );
  });

  it("a retryable email failure keeps the row QUEUED and the retry reuses the same key and payload", async () => {
    const booking = await confirmedBooking();
    const send = vi
      .fn<EmailProvider["send"]>()
      .mockResolvedValueOnce({
        ok: false,
        error: { kind: "RETRYABLE", message: "429" },
      })
      .mockResolvedValue({ ok: true, value: { messageId: "m2" } });
    const d = deps(calendarOk(), { send });
    await calendarStep(booking.id, d, false);

    expect(await emailStep(booking.id, d)).toEqual({
      kind: "RETRY",
      message: "429",
    });
    expect(await emailStep(booking.id, d)).toEqual({ kind: "SENT" });
    expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
  });

  it("an unexpected throw on the last calendar attempt is recorded and the email still goes", async () => {
    const booking = await confirmedBooking();
    const calendar: CalendarProvider = {
      createEvent: vi.fn(async () => {
        throw new Error("boom");
      }),
    };
    const email = emailOk();
    const d = deps(calendar, email);

    await expect(calendarStep(booking.id, d, false)).rejects.toThrow("boom");
    expect(await calendarStep(booking.id, d, true)).toEqual({ kind: "FAILED" });
    expect(await emailStep(booking.id, d, true)).toEqual({ kind: "SENT" });
    expect(
      (await db.booking.findUniqueOrThrow({ where: { id: booking.id } }))
        .calendarSyncStatus,
    ).toBe("FAILED");
  });

  it("a retryable email failure on the last attempt marks the EmailLog FAILED instead of retrying", async () => {
    const booking = await confirmedBooking();
    const send = vi.fn<EmailProvider["send"]>(async () => ({
      ok: false,
      error: { kind: "RETRYABLE", message: "429" },
    }));
    const d = deps(calendarOk(), { send });
    await calendarStep(booking.id, d, false);

    expect(await emailStep(booking.id, d, true)).toEqual({ kind: "FAILED" });
    expect(
      await db.emailLog.findUniqueOrThrow({
        where: { idempotencyKey: `CONFIRMATION:${booking.id}:0` },
      }),
    ).toMatchObject({ status: "FAILED" });
  });

  it("an unexpected throw in the email step is retried, then on the last attempt recorded as FAILED, never left QUEUED", async () => {
    const booking = await confirmedBooking();
    const send = vi.fn<EmailProvider["send"]>(async () => {
      throw new Error("provider client blew up");
    });
    const d = deps(calendarOk(), { send });
    await calendarStep(booking.id, d, false);

    await expect(emailStep(booking.id, d, false)).rejects.toThrow(
      "provider client blew up",
    );
    expect(
      await db.emailLog.findUniqueOrThrow({
        where: { idempotencyKey: `CONFIRMATION:${booking.id}:0` },
      }),
    ).toMatchObject({ status: "QUEUED" });

    expect(await emailStep(booking.id, d, true)).toEqual({ kind: "FAILED" });
    expect(
      await db.emailLog.findUniqueOrThrow({
        where: { idempotencyKey: `CONFIRMATION:${booking.id}:0` },
      }),
    ).toMatchObject({ status: "FAILED" });
  });

  it("sends nothing for a booking that is not CONFIRMED", async () => {
    const booking = await confirmedBooking();
    await db.booking.update({
      where: { id: booking.id },
      data: { status: "CANCELLED" },
    });
    const email = emailOk();
    expect(await emailStep(booking.id, deps(calendarOk(), email))).toEqual({
      kind: "SKIPPED",
    });
    expect(email.send).not.toHaveBeenCalled();
  });
});
