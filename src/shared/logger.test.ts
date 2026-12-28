import { afterEach, describe, expect, it, vi } from "vitest";
import { log, redactFields } from "./logger";

describe("redactFields", () => {
  it("redacts personal and secret keys at every depth, including camelCase", () => {
    const result = redactFields({
      bookingId: "b1",
      email: "a@b.com",
      clientName: "Asha",
      nested: { phone: "123", razorpaySignature: "sig", ok: 1 },
      list: [{ authToken: "t", keep: "x" }],
    });

    expect(result).toEqual({
      bookingId: "b1",
      email: "[redacted]",
      clientName: "[redacted]",
      nested: { phone: "[redacted]", razorpaySignature: "[redacted]", ok: 1 },
      list: [{ authToken: "[redacted]", keep: "x" }],
    });
  });

  it("keeps keys that only contain a token as part of a longer word", () => {
    expect(redactFields({ username: "u", filename: "f" })).toEqual({
      username: "u",
      filename: "f",
    });
  });
});

describe("log", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes one JSON line with the level, message and redacted fields", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => undefined);

    log.info("booking held", { bookingId: "b1", email: "a@b.com" });

    const line = JSON.parse(String(spy.mock.calls[0]?.[0])) as Record<
      string,
      unknown
    >;
    expect(line).toMatchObject({
      level: "info",
      message: "booking held",
      bookingId: "b1",
      email: "[redacted]",
    });
    expect(JSON.stringify(line)).not.toContain("a@b.com");
  });

  it("sends errors to stderr and drops stack traces", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    log.error("failed", { cause: new Error("boom") });

    const line = String(spy.mock.calls[0]?.[0]);
    expect(line).toContain("boom");
    expect(line).not.toContain("stack");
  });
});
