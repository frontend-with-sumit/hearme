import { z } from "zod";

/// Every env var the app needs, validated on the first getEnv() call (made at
/// server start by src/instrumentation.ts) so a missing or malformed secret
/// fails loudly at boot, never mid-request. Per spec 0001 (stack &
/// architecture): one typed env module, no raw `process.env` reads elsewhere.

// Captures the version suffix (e.g. "v1") so the keyring can be looked up
// by the same value CURRENT_KEK_VERSION/CURRENT_HMAC_KEY_VERSION holds.
const kekVersionPattern = /^KEK_(V\d+)$/;
const hmacKeyVersionPattern = /^HMAC_KEY_(V\d+)$/;

const baseSchema = z.object({
  DATABASE_URL: z.string().min(1),
  DIRECT_URL: z.string().min(1),
  // Keyring ids are lowercased below, so normalize the selectors the same way.
  CURRENT_KEK_VERSION: z
    .string()
    .min(1)
    .transform((v) => v.toLowerCase()),
  CURRENT_HMAC_KEY_VERSION: z
    .string()
    .min(1)
    .transform((v) => v.toLowerCase()),
  // Spec 0004 (core booking thread): the four providers the first real booking needs.
  RAZORPAY_KEY_ID: z.string().min(1),
  RAZORPAY_KEY_SECRET: z.string().min(1),
  RAZORPAY_WEBHOOK_SECRET: z.string().min(1),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  INNGEST_EVENT_KEY: z.string().min(1),
  INNGEST_SIGNING_KEY: z.string().min(1),
  RESEND_API_KEY: z.string().min(1),
  RESEND_FROM_EMAIL: z.string().min(1),
  // Absolute origin used in email links, with no trailing slash.
  APP_BASE_URL: z.url().transform((v) => v.replace(/\/+$/, "")),
  // Rate limit store (spec 0008, AC-8). The Vercel Marketplace integration
  // injects the KV_REST_API_* names, so either pair is accepted; the mapping
  // happens once, in parseEnv below.
  UPSTASH_REDIS_REST_URL: z.string().min(1).optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().min(1).optional(),
  KV_REST_API_URL: z.string().min(1).optional(),
  KV_REST_API_TOKEN: z.string().min(1).optional(),
  // Which PaymentProvider the app builds. Only local runs and CI use "fake"
  // (no call to Razorpay); parseEnv refuses it on Vercel.
  PAYMENT_PROVIDER: z.enum(["razorpay", "fake"]).optional(),
  // Set by Vercel itself: "production", "preview" or "development".
  VERCEL_ENV: z.string().optional(),
  // Preview and CI only, so they are optional everywhere else.
  VERCEL_AUTOMATION_BYPASS_SECRET: z.string().min(1).optional(),
  E2E_EMAIL_RECIPIENT: z.string().min(1).optional(),
});

const KEY_LENGTH_BYTES = 32;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function assertKeyMaterial(name: string, value: string): void {
  if (
    !BASE64.test(value) ||
    Buffer.from(value, "base64").length !== KEY_LENGTH_BYTES
  ) {
    throw new Error(`${name} must be base64 that decodes to 32 bytes`);
  }
}

function collectKeyring(
  env: NodeJS.ProcessEnv,
  pattern: RegExp,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).flatMap(([name, value]) => {
      const match = pattern.exec(name);
      if (!match || typeof value !== "string" || value.length === 0) {
        return [];
      }
      assertKeyMaterial(name, value);
      return [[match[1].toLowerCase(), value] as const];
    }),
  );
}

function parseEnv(env: NodeJS.ProcessEnv) {
  const base = baseSchema.parse(env);

  const kekKeyring = collectKeyring(env, kekVersionPattern);
  const hmacKeyring = collectKeyring(env, hmacKeyVersionPattern);

  if (!(base.CURRENT_KEK_VERSION in kekKeyring)) {
    throw new Error(
      `CURRENT_KEK_VERSION "${base.CURRENT_KEK_VERSION}" has no matching KEK_${base.CURRENT_KEK_VERSION.toUpperCase()} env var`,
    );
  }
  if (!(base.CURRENT_HMAC_KEY_VERSION in hmacKeyring)) {
    throw new Error(
      `CURRENT_HMAC_KEY_VERSION "${base.CURRENT_HMAC_KEY_VERSION}" has no matching HMAC_KEY_${base.CURRENT_HMAC_KEY_VERSION.toUpperCase()} env var`,
    );
  }

  const upstashUrl = base.UPSTASH_REDIS_REST_URL ?? base.KV_REST_API_URL;
  const upstashToken = base.UPSTASH_REDIS_REST_TOKEN ?? base.KV_REST_API_TOKEN;
  const upstash =
    upstashUrl && upstashToken
      ? { url: upstashUrl, token: upstashToken }
      : undefined;
  const onVercel =
    base.VERCEL_ENV === "preview" || base.VERCEL_ENV === "production";
  // Local runs and CI use the in memory limiter; a deployed app must have the
  // real store or it would fail closed on every booking.
  if (onVercel && !upstash) {
    throw new Error(
      "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_URL and KV_REST_API_TOKEN) are required on Vercel preview and production",
    );
  }

  const paymentProvider = base.PAYMENT_PROVIDER ?? "razorpay";
  // A fake provider confirms nothing real, so a deployed app must never use it.
  if (paymentProvider === "fake" && onVercel) {
    throw new Error(
      "PAYMENT_PROVIDER=fake is only for local runs and CI, never on Vercel",
    );
  }

  return {
    databaseUrl: base.DATABASE_URL,
    directUrl: base.DIRECT_URL,
    currentKekVersion: base.CURRENT_KEK_VERSION,
    currentHmacKeyVersion: base.CURRENT_HMAC_KEY_VERSION,
    paymentProvider,
    razorpayKeyId: base.RAZORPAY_KEY_ID,
    razorpayKeySecret: base.RAZORPAY_KEY_SECRET,
    razorpayWebhookSecret: base.RAZORPAY_WEBHOOK_SECRET,
    googleClientId: base.GOOGLE_CLIENT_ID,
    googleClientSecret: base.GOOGLE_CLIENT_SECRET,
    inngestEventKey: base.INNGEST_EVENT_KEY,
    inngestSigningKey: base.INNGEST_SIGNING_KEY,
    resendApiKey: base.RESEND_API_KEY,
    resendFromEmail: base.RESEND_FROM_EMAIL,
    appBaseUrl: base.APP_BASE_URL,
    upstash,
    onVercel,
    vercelAutomationBypassSecret: base.VERCEL_AUTOMATION_BYPASS_SECRET,
    e2eEmailRecipient: base.E2E_EMAIL_RECIPIENT,
    kekKeyring,
    hmacKeyring,
  };
}

export type Env = ReturnType<typeof parseEnv>;

// Parsed once and reused: process.env cannot change after boot, and re-parsing
// on every encrypt/decrypt would re-run the key checks per field.
let cached: Env | undefined;

/// The one place the app reads process.env; throws at first use if
/// anything required is missing or malformed.
export function getEnv(): Env {
  if (!cached) {
    cached = parseEnv(process.env);
  }
  return cached;
}
