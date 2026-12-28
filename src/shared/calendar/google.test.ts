import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client";
import { encryptField } from "../encryption";
import { createGoogleCalendarProvider } from "./google";
import type { CalendarApi } from "./google";

const KEY = Buffer.alloc(32, 7).toString("base64");
const input = {
  eventId: "abc123",
  meetRequestId: "req-1",
  title: "HearMe session with Asha",
  startsAt: new Date("2030-01-01T04:30:00Z"),
  endsAt: new Date("2030-01-01T05:00:00Z"),
};

describe("createGoogleCalendarProvider", () => {
  let connection: Record<string, unknown>;
  beforeAll(() => {
    Object.assign(process.env, {
      DATABASE_URL: "x",
      DIRECT_URL: "x",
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
    connection = {
      id: "conn-1",
      status: "CONNECTED",
      calendarId: "cal@group",
      refreshToken: encryptField("refresh-secret", "conn-1", "refreshToken"),
    };
  });

  function build(api: CalendarApi, status = "CONNECTED") {
    const update = vi.fn(async () => ({}));
    const db = {
      googleConnection: {
        findFirst: vi.fn(async () => ({ ...connection, status })),
        update,
      },
    } as unknown as PrismaClient;
    const calendarFor = vi.fn(() => api);
    return {
      provider: createGoogleCalendarProvider({
        db,
        calendarFor,
        now: () => new Date(),
      }),
      update,
      calendarFor,
    };
  }
  const apiWith = (
    insert: CalendarApi["events"]["insert"],
    get: CalendarApi["events"]["get"] = vi.fn(),
  ): CalendarApi => ({ events: { insert, get } });

  it("inserts with conferenceDataVersion 1, no attendees, and returns the Meet link", async () => {
    const insert = vi.fn<CalendarApi["events"]["insert"]>(async () => ({
      data: { id: "abc123", hangoutLink: "https://meet.google.com/x" },
    }));
    const { provider, calendarFor } = build(apiWith(insert));
    const result = await provider.createEvent(input);
    expect(result).toEqual({
      ok: true,
      value: { eventId: "abc123", meetLink: "https://meet.google.com/x" },
    });
    expect(calendarFor).toHaveBeenCalledWith("refresh-secret");
    const call = insert.mock.calls[0][0];
    expect(call).toMatchObject({
      calendarId: "cal@group",
      conferenceDataVersion: 1,
    });
    expect(call.requestBody).toMatchObject({
      id: "abc123",
      conferenceData: { createRequest: { requestId: "req-1" } },
    });
    expect(call.requestBody).not.toHaveProperty("attendees");
  });
  it("treats a pending Meet with no link as retryable", async () => {
    const insert = vi.fn(async () => ({
      data: {
        id: "abc123",
        conferenceData: {
          createRequest: { status: { statusCode: "pending" } },
        },
      },
    }));
    expect(
      await build(apiWith(insert)).provider.createEvent(input),
    ).toMatchObject({ ok: false, error: { kind: "RETRYABLE" } });
  });
  it("fetches the existing event on a 409, and rejects a cancelled one as terminal", async () => {
    const insert = vi
      .fn()
      .mockRejectedValue({ response: { status: 409 }, message: "exists" });
    const live = vi.fn(async () => ({
      data: {
        id: "abc123",
        status: "confirmed",
        hangoutLink: "https://meet.google.com/y",
      },
    }));
    expect(
      await build(apiWith(insert, live)).provider.createEvent(input),
    ).toMatchObject({
      ok: true,
      value: { meetLink: "https://meet.google.com/y" },
    });
    const cancelled = vi.fn(async () => ({
      data: {
        id: "abc123",
        status: "cancelled",
        hangoutLink: "https://meet.google.com/y",
      },
    }));
    expect(
      await build(apiWith(insert, cancelled)).provider.createEvent(input),
    ).toMatchObject({ ok: false, error: { kind: "TERMINAL" } });
  });
  it("marks the connection NEEDS_RECONNECT on invalid_grant", async () => {
    const insert = vi.fn().mockRejectedValue({
      message: "invalid_grant",
      response: { status: 400, data: { error: "invalid_grant" } },
    });
    const { provider, update } = build(apiWith(insert));
    expect(await provider.createEvent(input)).toMatchObject({
      ok: false,
      error: { kind: "TERMINAL", code: "invalid_grant" },
    });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "NEEDS_RECONNECT" }),
      }),
    );
  });
  it("treats a 403 rate limit as retryable and a plain 403 as terminal", async () => {
    const throttled = vi.fn().mockRejectedValue({
      response: {
        status: 403,
        data: { error: { errors: [{ reason: "rateLimitExceeded" }] } },
      },
      message: "Rate limit exceeded",
    });
    expect(
      await build(apiWith(throttled)).provider.createEvent(input),
    ).toMatchObject({ ok: false, error: { kind: "RETRYABLE" } });
    const forbidden = vi.fn().mockRejectedValue({
      response: {
        status: 403,
        data: { error: { errors: [{ reason: "forbidden" }] } },
      },
      message: "Forbidden",
    });
    expect(
      await build(apiWith(forbidden)).provider.createEvent(input),
    ).toMatchObject({ ok: false, error: { kind: "TERMINAL" } });
  });

  it("classifies 5xx as retryable and refuses to run when not connected", async () => {
    const insert = vi
      .fn()
      .mockRejectedValue({ response: { status: 503 }, message: "down" });
    expect(
      await build(apiWith(insert)).provider.createEvent(input),
    ).toMatchObject({ ok: false, error: { kind: "RETRYABLE" } });
    const { provider, calendarFor } = build(
      apiWith(vi.fn()),
      "NEEDS_RECONNECT",
    );
    expect(await provider.createEvent(input)).toMatchObject({
      ok: false,
      error: { kind: "TERMINAL" },
    });
    expect(calendarFor).not.toHaveBeenCalled();
  });

  it("returns an error value, never a throw, when the connection read or the client build fails", async () => {
    const failingDb = {
      googleConnection: {
        findFirst: vi.fn(async () => {
          throw new Error("database down");
        }),
      },
    } as unknown as PrismaClient;
    const readFails = createGoogleCalendarProvider({
      db: failingDb,
      calendarFor: vi.fn(() => apiWith(vi.fn())),
      now: () => new Date(),
    });
    expect(await readFails.createEvent(input)).toMatchObject({
      ok: false,
      error: { kind: "RETRYABLE", code: "connection_read_failed" },
    });

    const okDb = {
      googleConnection: { findFirst: vi.fn(async () => connection) },
    } as unknown as PrismaClient;
    const buildFails = createGoogleCalendarProvider({
      db: okDb,
      calendarFor: vi.fn(() => {
        throw new Error("bad client");
      }),
      now: () => new Date(),
    });
    expect(await buildFails.createEvent(input)).toMatchObject({
      ok: false,
      error: { kind: "TERMINAL", code: "client_build_failed" },
    });
  });
});
