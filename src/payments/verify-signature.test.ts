import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyRazorpaySignature } from "./verify-signature";

const secret = "whsec_test";
const body = '{"event":"payment.captured"}';
const sign = (text: string, key = secret) =>
  createHmac("sha256", key).update(text).digest("hex");

describe("verifyRazorpaySignature", () => {
  it("accepts the HMAC SHA256 of the exact raw body", () => {
    expect(verifyRazorpaySignature(body, sign(body), secret)).toBe(true);
  });
  it("rejects a body changed by one byte", () => {
    expect(verifyRazorpaySignature(`${body} `, sign(body), secret)).toBe(false);
  });
  it("rejects a signature made with another secret", () => {
    expect(verifyRazorpaySignature(body, sign(body, "other"), secret)).toBe(
      false,
    );
  });
  it("rejects missing, empty, non-hex and wrong length signatures without throwing", () => {
    expect(verifyRazorpaySignature(body, null, secret)).toBe(false);
    expect(verifyRazorpaySignature(body, undefined, secret)).toBe(false);
    expect(verifyRazorpaySignature(body, "", secret)).toBe(false);
    expect(verifyRazorpaySignature(body, "zz-not-hex", secret)).toBe(false);
    expect(verifyRazorpaySignature(body, "abcd", secret)).toBe(false);
  });
});
