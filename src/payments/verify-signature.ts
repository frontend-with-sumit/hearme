import { createHmac, timingSafeEqual } from "node:crypto";

/// Checks a Razorpay webhook signature (spec 0004, AC-6): the hex HMAC SHA256 of
/// the raw request body, keyed with the webhook secret, compared in constant
/// time. Pure and total: a missing, malformed or wrong signature returns false,
/// it never throws. Always pass the body exactly as received, before any JSON
/// parsing, because re-serialising changes the bytes.
export function verifyRazorpaySignature(
  rawBody: string,
  signature: string | null | undefined,
  secret: string,
): boolean {
  if (!signature) {
    return false;
  }
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const received = Buffer.from(signature.trim(), "hex");
  // timingSafeEqual throws on unequal lengths, so a length mismatch is a plain false.
  return (
    received.length === expected.length && timingSafeEqual(received, expected)
  );
}
