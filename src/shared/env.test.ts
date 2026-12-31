import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/// Unit tests for the typed env module (spec 0002): validates that a
/// missing/malformed secret fails loudly at boot (AGENTS.md's env rule),
/// and that the keyring lookup keys line up with CURRENT_KEK_VERSION /
/// CURRENT_HMAC_KEY_VERSION.

const KEY_A = Buffer.alloc(32, 1).toString("base64");
const KEY_B = Buffer.alloc(32, 2).toString("base64");
const KEY_C = Buffer.alloc(32, 3).toString("base64");

// The provider variables the core booking thread added (spec 0004, AC-16).
const SPEC_0004_ENV = {
  RAZORPAY_KEY_ID: "rzp_test_key",
  RAZORPAY_KEY_SECRET: "rzp_secret",
  RAZORPAY_WEBHOOK_SECRET: "whsec",
  GOOGLE_CLIENT_ID: "google-id",
  GOOGLE_CLIENT_SECRET: "google-secret",
  INNGEST_EVENT_KEY: "inngest-event",
  INNGEST_SIGNING_KEY: "inngest-signing",
  RESEND_API_KEY: "re_key",
  RESEND_FROM_EMAIL: "onboarding@resend.dev",
  APP_BASE_URL: "https://hearme.example.com/",
};

const ORIGINAL_ENV = { ...process.env };
const TRACKED_KEYS = [
  "DATABASE_URL",
  "DIRECT_URL",
  "CURRENT_KEK_VERSION",
  "CURRENT_HMAC_KEY_VERSION",
  ...Object.keys(SPEC_0004_ENV),
  "VERCEL_AUTOMATION_BYPASS_SECRET",
  "E2E_EMAIL_RECIPIENT",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "KV_REST_API_URL",
  "KV_REST_API_TOKEN",
  "VERCEL_ENV",
  "PAYMENT_PROVIDER",
];

function clearTrackedEnv() {
  for (const key of TRACKED_KEYS) {
    delete process.env[key];
  }
  for (const key of Object.keys(process.env)) {
    if (/^KEK_V\d+$/.test(key) || /^HMAC_KEY_V\d+$/.test(key)) {
      delete process.env[key];
    }
  }
}

function setValidEnv() {
  process.env.DATABASE_URL = "postgres://user:pass@localhost:5432/db";
  process.env.DIRECT_URL = "postgres://user:pass@localhost:5432/db";
  process.env.CURRENT_KEK_VERSION = "v1";
  process.env.CURRENT_HMAC_KEY_VERSION = "v1";
  process.env.KEK_V1 = KEY_A;
  process.env.HMAC_KEY_V1 = KEY_B;
  Object.assign(process.env, SPEC_0004_ENV);
}

async function importFreshEnv() {
  vi.resetModules();
  return import("./env");
}

describe("getEnv", () => {
  beforeEach(() => {
    clearTrackedEnv();
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it("parses a valid env and builds keyrings keyed by lowercase version", async () => {
    setValidEnv();
    const { getEnv } = await importFreshEnv();

    const env = getEnv();

    expect(env.databaseUrl).toBe(process.env.DATABASE_URL);
    expect(env.directUrl).toBe(process.env.DIRECT_URL);
    expect(env.currentKekVersion).toBe("v1");
    expect(env.currentHmacKeyVersion).toBe("v1");
    expect(env.kekKeyring.v1).toBe(process.env.KEK_V1);
    expect(env.hmacKeyring.v1).toBe(process.env.HMAC_KEY_V1);
  });

  it("rejects a KEK that does not decode to 32 bytes, naming the variable but not the value", async () => {
    setValidEnv();
    process.env.KEK_V1 = Buffer.alloc(16, 1).toString("base64");
    const { getEnv } = await importFreshEnv();

    expect(() => getEnv()).toThrow(
      /KEK_V1 must be base64 that decodes to 32 bytes/,
    );
    expect(() => getEnv()).not.toThrow(new RegExp(process.env.KEK_V1 ?? "x"));
  });

  it("rejects an HMAC key that is not base64", async () => {
    setValidEnv();
    process.env.HMAC_KEY_V1 = "not base64 !!";
    const { getEnv } = await importFreshEnv();

    expect(() => getEnv()).toThrow(/HMAC_KEY_V1 must be base64/);
  });

  it("accepts an uppercase CURRENT_KEK_VERSION and matches it to the lowercase keyring", async () => {
    setValidEnv();
    process.env.CURRENT_KEK_VERSION = "V1";
    const { getEnv } = await importFreshEnv();

    expect(getEnv().currentKekVersion).toBe("v1");
  });

  it("throws when DATABASE_URL is missing", async () => {
    setValidEnv();
    delete process.env.DATABASE_URL;
    const { getEnv } = await importFreshEnv();

    expect(() => getEnv()).toThrow();
  });

  it("throws when DIRECT_URL is empty", async () => {
    setValidEnv();
    process.env.DIRECT_URL = "";
    const { getEnv } = await importFreshEnv();

    expect(() => getEnv()).toThrow();
  });

  it("throws when CURRENT_KEK_VERSION has no matching KEK_<V> env var", async () => {
    setValidEnv();
    delete process.env.KEK_V1;
    const { getEnv } = await importFreshEnv();

    expect(() => getEnv()).toThrow(/CURRENT_KEK_VERSION.*KEK_V1/);
  });

  it("throws when CURRENT_HMAC_KEY_VERSION has no matching HMAC_KEY_<V> env var", async () => {
    setValidEnv();
    delete process.env.HMAC_KEY_V1;
    const { getEnv } = await importFreshEnv();

    expect(() => getEnv()).toThrow(/CURRENT_HMAC_KEY_VERSION.*HMAC_KEY_V1/);
  });

  it("collects multiple KEK versions into one keyring, each keyed by its own lowercase version", async () => {
    setValidEnv();
    process.env.KEK_V2 = KEY_C;
    const { getEnv } = await importFreshEnv();

    const env = getEnv();

    expect(env.kekKeyring.v1).toBe(process.env.KEK_V1);
    expect(env.kekKeyring.v2).toBe(process.env.KEK_V2);
  });

  it("caches the parsed env: a later process.env change is not picked up by a second call", async () => {
    setValidEnv();
    const { getEnv } = await importFreshEnv();

    const first = getEnv();
    delete process.env.KEK_V1; // would make a fresh parse throw
    const second = getEnv();

    expect(second).toBe(first);
  });

  it.each(Object.keys(SPEC_0004_ENV))(
    "stops the boot when %s is missing",
    async (name) => {
      setValidEnv();
      delete process.env[name];
      const { getEnv } = await importFreshEnv();

      expect(() => getEnv()).toThrow(new RegExp(name));
    },
  );

  it("rejects an APP_BASE_URL that is not an absolute URL", async () => {
    setValidEnv();
    process.env.APP_BASE_URL = "not a url";
    const { getEnv } = await importFreshEnv();

    expect(() => getEnv()).toThrow(/APP_BASE_URL/);
  });

  it("strips a trailing slash from APP_BASE_URL and exposes the new variables", async () => {
    setValidEnv();
    const { getEnv } = await importFreshEnv();

    const env = getEnv();

    expect(env.appBaseUrl).toBe("https://hearme.example.com");
    expect(env.razorpayKeyId).toBe("rzp_test_key");
    expect(env.razorpayWebhookSecret).toBe("whsec");
    expect(env.vercelAutomationBypassSecret).toBeUndefined();
    expect(env.e2eEmailRecipient).toBeUndefined();
  });
});

/// The rate limit store settings (spec 0008, AC-8).
describe("getEnv rate limit store", () => {
  beforeEach(() => {
    clearTrackedEnv();
    setValidEnv();
  });
  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it("has no store locally, so the in memory limiter is used", async () => {
    const { getEnv } = await importFreshEnv();

    expect(getEnv().upstash).toBeUndefined();
    expect(getEnv().onVercel).toBe(false);
  });

  it("reads the Upstash names", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://u.example";
    process.env.UPSTASH_REDIS_REST_TOKEN = "tok";
    const { getEnv } = await importFreshEnv();

    expect(getEnv().upstash).toEqual({
      url: "https://u.example",
      token: "tok",
    });
  });

  it("maps the Marketplace KV names to the same value", async () => {
    process.env.KV_REST_API_URL = "https://kv.example";
    process.env.KV_REST_API_TOKEN = "kvtok";
    const { getEnv } = await importFreshEnv();

    expect(getEnv().upstash).toEqual({
      url: "https://kv.example",
      token: "kvtok",
    });
  });

  it.each(["preview", "production"])(
    "fails loudly on Vercel %s without a store",
    async (vercelEnv) => {
      process.env.VERCEL_ENV = vercelEnv;
      const { getEnv } = await importFreshEnv();

      expect(() => getEnv()).toThrow(/UPSTASH_REDIS_REST_URL/);
    },
  );

  it("boots on Vercel preview with the store set, and flags it as deployed", async () => {
    process.env.VERCEL_ENV = "preview";
    process.env.KV_REST_API_URL = "https://kv.example";
    process.env.KV_REST_API_TOKEN = "kvtok";
    const { getEnv } = await importFreshEnv();

    expect(getEnv().onVercel).toBe(true);
  });

  it("does not require a store for Vercel development", async () => {
    process.env.VERCEL_ENV = "development";
    const { getEnv } = await importFreshEnv();

    expect(getEnv().onVercel).toBe(false);
  });

  describe("PAYMENT_PROVIDER", () => {
    it("is razorpay when it is not set", async () => {
      setValidEnv();
      const { getEnv } = await importFreshEnv();

      expect(getEnv().paymentProvider).toBe("razorpay");
    });

    it("accepts fake for a local run or CI", async () => {
      setValidEnv();
      process.env.PAYMENT_PROVIDER = "fake";
      const { getEnv } = await importFreshEnv();

      expect(getEnv().paymentProvider).toBe("fake");
    });

    it.each(["preview", "production"])(
      "refuses fake on Vercel %s",
      async (vercelEnv) => {
        setValidEnv();
        process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.com";
        process.env.UPSTASH_REDIS_REST_TOKEN = "token";
        process.env.VERCEL_ENV = vercelEnv;
        process.env.PAYMENT_PROVIDER = "fake";
        const { getEnv } = await importFreshEnv();

        expect(() => getEnv()).toThrow(/PAYMENT_PROVIDER=fake is only for/);
      },
    );

    it("rejects a value that is neither razorpay nor fake", async () => {
      setValidEnv();
      process.env.PAYMENT_PROVIDER = "stripe";
      const { getEnv } = await importFreshEnv();

      expect(() => getEnv()).toThrow();
    });
  });
});
