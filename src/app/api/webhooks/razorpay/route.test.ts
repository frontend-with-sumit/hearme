import { beforeEach, describe, expect, it, vi } from "vitest";

const handle = vi.hoisted(() => vi.fn());

vi.mock("@/payments/handle-razorpay-webhook", () => ({
  handleRazorpayWebhook: handle,
}));
vi.mock("@/shared/db", () => ({ getDb: () => ({}) }));
vi.mock("@/shared/env", () => ({
  getEnv: () => ({ razorpayWebhookSecret: "whsec_test" }),
}));
vi.mock("@/shared/inngest", () => ({ sendBookingConfirmed: vi.fn() }));
vi.mock("@/shared/payments/razorpay", () => ({
  getPaymentProvider: () => ({}),
}));

import { POST } from "./route";

/// The route is a thin edge over handleRazorpayWebhook (spec 0004, AC-6, AC-7):
/// it must hand over the exact raw body and the two Razorpay headers, and turn
/// the handler's status into an empty response. The handler's own rules are
/// covered by its Postgres tests.
describe("POST /api/webhooks/razorpay", () => {
  beforeEach(() => {
    handle.mockReset();
    handle.mockResolvedValue({ status: 200 });
  });

  it("passes the raw body bytes untouched, with the signature and event id headers", async () => {
    // Odd spacing and key order: parsing and re-serialising would change it.
    const raw = '{ "event" :"payment.captured",  "payload":{} }\n';

    const response = await POST(
      new Request("http://localhost/api/webhooks/razorpay", {
        method: "POST",
        body: raw,
        headers: {
          "x-razorpay-signature": "sig_abc",
          "x-razorpay-event-id": "evt_123",
        },
      }),
    );

    expect(handle).toHaveBeenCalledTimes(1);
    const [request, deps] = handle.mock.calls[0];
    expect(request).toEqual({
      rawBody: raw,
      signature: "sig_abc",
      eventId: "evt_123",
    });
    expect(deps.webhookSecret).toBe("whsec_test");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
  });

  it("hands over missing headers as absent values so the handler can reject them", async () => {
    handle.mockResolvedValue({ status: 400 });

    const response = await POST(
      new Request("http://localhost/api/webhooks/razorpay", {
        method: "POST",
        body: "{}",
      }),
    );

    const [request] = handle.mock.calls[0];
    expect(request.signature ?? undefined).toBeUndefined();
    expect(request.eventId ?? undefined).toBeUndefined();
    expect(response.status).toBe(400);
  });

  it("answers with whatever status the handler chose, so a failed delivery is retried by Razorpay", async () => {
    handle.mockResolvedValue({ status: 500 });

    const response = await POST(
      new Request("http://localhost/api/webhooks/razorpay", {
        method: "POST",
        body: "{}",
        headers: {
          "x-razorpay-signature": "s",
          "x-razorpay-event-id": "e",
        },
      }),
    );

    expect(response.status).toBe(500);
    expect(response.body).toBeNull();
  });
});
