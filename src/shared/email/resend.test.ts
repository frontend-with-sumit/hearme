import { describe, expect, it, vi } from "vitest";
import { createResendProvider } from "./resend";
import type { ResendClient } from "./resend";

const input = { from: "a@b.co", to: "c@d.co", subject: "s", text: "t" };
const clientWith = (
  result: Awaited<ReturnType<ResendClient["emails"]["send"]>>,
) => {
  const send = vi.fn(async () => result);
  return { client: { emails: { send } } as ResendClient, send };
};

describe("createResendProvider", () => {
  it("sends with the idempotency key and returns the message id", async () => {
    const { client, send } = clientWith({ data: { id: "m1" }, error: null });
    const result = await createResendProvider(client).send(input, "KEY");
    expect(result).toEqual({ ok: true, value: { messageId: "m1" } });
    expect(send).toHaveBeenCalledWith(
      { from: "a@b.co", to: ["c@d.co"], subject: "s", text: "t" },
      { idempotencyKey: "KEY" },
    );
  });
  it("marks 5xx and 429 retryable and 4xx terminal", async () => {
    for (const [statusCode, kind] of [
      [500, "RETRYABLE"],
      [429, "RETRYABLE"],
      [422, "TERMINAL"],
    ] as const) {
      const { client } = clientWith({
        data: null,
        error: { message: "x", statusCode },
      });
      const result = await createResendProvider(client).send(input, "K");
      expect(result).toMatchObject({ ok: false, error: { kind } });
    }
  });
  it("retries a 409 for a request still in flight but not a reused key", async () => {
    const inFlight = clientWith({
      data: null,
      error: {
        message: "x",
        statusCode: 409,
        name: "concurrent_idempotent_requests",
      },
    });
    expect(
      await createResendProvider(inFlight.client).send(input, "K"),
    ).toMatchObject({
      ok: false,
      error: { kind: "RETRYABLE" },
    });
    const reused = clientWith({
      data: null,
      error: {
        message: "x",
        statusCode: 409,
        name: "invalid_idempotent_request",
      },
    });
    expect(
      await createResendProvider(reused.client).send(input, "K"),
    ).toMatchObject({
      ok: false,
      error: { kind: "TERMINAL" },
    });
  });
  it("returns a retryable error when the SDK throws", async () => {
    const client = {
      emails: { send: vi.fn().mockRejectedValue(new Error("offline")) },
    } as unknown as ResendClient;
    expect(await createResendProvider(client).send(input, "K")).toMatchObject({
      ok: false,
      error: { kind: "RETRYABLE" },
    });
  });
});
