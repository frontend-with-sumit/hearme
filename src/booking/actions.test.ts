import { beforeEach, describe, expect, it, vi } from "vitest";

const startBooking = vi.hoisted(() => vi.fn());
const startPayment = vi.hoisted(() => vi.fn());
const redirect = vi.hoisted(() =>
  vi.fn((url: string) => {
    // Next's redirect() never returns: it throws.
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
);

vi.mock("next/navigation", () => ({ redirect }));
vi.mock("./start-booking", () => ({ startBooking }));
vi.mock("./start-payment", () => ({ startPayment }));
vi.mock("../shared/db", () => ({ getDb: () => ({}) }));
vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
}));
vi.mock("../shared/env", () => ({ getEnv: () => ({ onVercel: false }) }));
vi.mock("../shared/rate-limit", () => ({ getRateLimiter: () => ({}) }));
vi.mock("../shared/rate-limit/client-key", () => ({
  rateLimitKey: () => "key",
}));
vi.mock("../shared/payments/razorpay", () => ({
  getPaymentProvider: () => ({}),
}));

import { startBookingAction, startPaymentAction } from "./actions";

const formWith = (fields: Record<string, string | File>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

/// The /book form's server action (spec 0004, AC-1): maps each startBooking
/// outcome to what the visitor sees. startBooking itself is tested on Postgres.
describe("startBookingAction", () => {
  beforeEach(() => {
    startBooking.mockReset();
    redirect.mockClear();
  });

  it("sends the visitor to the booking page with no auto open flag on success (spec 0009, AC-6)", async () => {
    startBooking.mockResolvedValue({ ok: true, value: { joinToken: "tok-1" } });

    await expect(
      startBookingAction(undefined, formWith({ slotStart: "s" })),
    ).rejects.toThrow("NEXT_REDIRECT:/booking/tok-1");
    expect(redirect).toHaveBeenCalledWith("/booking/tok-1");
  });

  it("reads the form fields as text and treats missing or file values as empty", async () => {
    startBooking.mockResolvedValue({
      ok: false,
      error: { kind: "SLOT_TAKEN" },
    });

    await startBookingAction(
      undefined,
      formWith({
        slotStart: "2030-01-01T04:30:00.000Z",
        preferredName: "Asha",
        email: new File(["x"], "evil.txt"),
      }),
    );

    expect(startBooking.mock.calls[0][0]).toEqual({
      sessionTypeId: "",
      slotStart: "2030-01-01T04:30:00.000Z",
      preferredName: "Asha",
      email: "",
      phone: "",
      note: "",
      timeZone: "",
      consentAge: false,
      consentTerms: false,
      consentVersionSeen: "",
      holdToken: "",
    });
  });

  it("reads each consent box as ticked only when it posts exactly on (spec 0008, AC-3)", async () => {
    startBooking.mockResolvedValue({
      ok: false,
      error: { kind: "SLOT_TAKEN" },
    });

    const sent = (fields: Record<string, string>) =>
      startBookingAction(undefined, formWith(fields)).then(
        () => startBooking.mock.lastCall?.[0],
      );

    expect(
      await sent({
        consentAge: "on",
        consentTerms: "on",
        consentVersion: "v",
      }),
    ).toMatchObject({
      consentAge: true,
      consentTerms: true,
      consentVersionSeen: "v",
    });
    expect(await sent({ consentAge: "on" })).toMatchObject({
      consentAge: true,
      consentTerms: false,
    });
    // Anything but the checkbox's own value does not count.
    expect(
      await sent({ consentAge: "true", consentTerms: "yes" }),
    ).toMatchObject({ consentAge: false, consentTerms: false });
  });

  it("shows the calm messages for the two guards (spec 0008, AC-8)", async () => {
    const run = async (error: unknown) => {
      startBooking.mockResolvedValue({ ok: false, error });
      return startBookingAction(undefined, formWith({}));
    };

    expect(await run({ kind: "RATE_LIMITED" })).toMatchObject({
      message:
        "We're getting a lot of requests. Please wait a few minutes and try again.",
    });
    // Both caps share one message so it never reveals whether an email has a hold.
    const neutral = {
      message:
        "We can't hold a time for you right now. Please try again in a few minutes.",
    };
    expect(await run({ kind: "HOLD_LIMIT", cap: "EMAIL" })).toMatchObject(
      neutral,
    );
    expect(await run({ kind: "HOLD_LIMIT", cap: "TOTAL" })).toMatchObject(
      neutral,
    );
  });

  it("hands startBooking the limiter and the rate key built from the request", async () => {
    startBooking.mockResolvedValue({
      ok: false,
      error: { kind: "SLOT_TAKEN" },
    });

    await startBookingAction(undefined, formWith({}));

    expect(startBooking.mock.calls[0][1]).toMatchObject({ rateKey: "key" });
  });

  it("returns the field errors beside the form for invalid input", async () => {
    startBooking.mockResolvedValue({
      ok: false,
      error: {
        kind: "INVALID_INPUT",
        fieldErrors: { email: "Enter a valid email address" },
      },
    });

    expect(await startBookingAction(undefined, formWith({}))).toMatchObject({
      fieldErrors: { email: "Enter a valid email address" },
    });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("sends back what the visitor typed with an error, so nothing is retyped (spec 0008, AC-9)", async () => {
    startBooking.mockResolvedValue({
      ok: false,
      error: { kind: "INVALID_INPUT", fieldErrors: { phone: "bad" } },
    });

    const state = await startBookingAction(
      undefined,
      formWith({
        preferredName: "Asha",
        email: "a@b.co",
        phone: "12",
        note: "hello",
        consentAge: "on",
      }),
    );

    expect(state?.values).toEqual({
      preferredName: "Asha",
      email: "a@b.co",
      phone: "12",
      note: "hello",
      consentAge: true,
      consentTerms: false,
    });
  });

  it("tells the visitor the time was just taken", async () => {
    startBooking.mockResolvedValue({
      ok: false,
      error: { kind: "SLOT_TAKEN" },
    });

    expect(await startBookingAction(undefined, formWith({}))).toMatchObject({
      message: "That time was just taken. Please choose another.",
    });
  });

  it("tells the visitor booking is not open when the hours are unusable, with no field errors (spec 0007, AC-8)", async () => {
    startBooking.mockResolvedValue({
      ok: false,
      error: { kind: "NOT_OPEN" },
    });

    expect(await startBookingAction(undefined, formWith({}))).toMatchObject({
      message: "Booking is not open right now. Please check back soon.",
    });
    expect(redirect).not.toHaveBeenCalled();
  });
});

/// The pay page's server action (spec 0008, AC-7): a thin, safe wrapper.
describe("startPaymentAction", () => {
  beforeEach(() => startPayment.mockReset());

  it("hands the join token to startPayment and returns its answer", async () => {
    const answer = { ok: true, value: { orderId: "o1", amountInPaise: 100 } };
    startPayment.mockResolvedValue(answer);

    expect(await startPaymentAction("tok-1")).toEqual(answer);
    expect(startPayment.mock.calls[0][0]).toBe("tok-1");
  });

  it("gives startPayment no clock of its own, so the database clock decides the cutoff (spec 0009, AC-3, AC-4)", async () => {
    startPayment.mockResolvedValue({ ok: true, value: {} });

    await startPaymentAction("tok-1");

    expect(startPayment.mock.calls[0][1]).not.toHaveProperty("now");
  });

  it("answers NOT_PAYABLE for an empty token without touching the database", async () => {
    expect(await startPaymentAction("")).toEqual({
      ok: false,
      error: { kind: "NOT_PAYABLE" },
    });
    expect(startPayment).not.toHaveBeenCalled();
  });
});
