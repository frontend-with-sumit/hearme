import { describe, expect, it, vi } from "vitest";

vi.mock("../encryption", () => ({
  hmacLabelled: (label: string, value: string) => `${label}|${value}`,
}));

import { clientAddress, rateLimitKey, shortenAddress } from "./client-key";

const headers = (values: Record<string, string>) => ({
  get: (name: string) => values[name] ?? null,
});

/// The rate limit key (spec 0008, AC-8, AC-10).
describe("clientAddress", () => {
  it("prefers x-real-ip, else the first x-forwarded-for entry", () => {
    expect(
      clientAddress(
        headers({ "x-real-ip": "1.2.3.4", "x-forwarded-for": "9.9.9.9" }),
      ),
    ).toBe("1.2.3.4");
    expect(
      clientAddress(headers({ "x-forwarded-for": " 5.6.7.8 , 10.0.0.1" })),
    ).toBe("5.6.7.8");
  });

  it("strips brackets and a zone id, and treats blanks as no address", () => {
    expect(clientAddress(headers({ "x-real-ip": "[fe80::1%eth0]" }))).toBe(
      "fe80::1",
    );
    expect(clientAddress(headers({ "x-real-ip": "  " }))).toBeUndefined();
    expect(clientAddress(headers({}))).toBeUndefined();
  });
});

describe("shortenAddress", () => {
  it("leaves IPv4 alone and unwraps an IPv4 mapped address", () => {
    expect(shortenAddress("1.2.3.4")).toBe("1.2.3.4");
    expect(shortenAddress("::ffff:1.2.3.4")).toBe("1.2.3.4");
  });

  it("cuts IPv6 to the first 64 bits, so hosts on one /64 share a key", () => {
    const a = shortenAddress("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
    const b = shortenAddress("2001:0db8:0001:0002::1");
    expect(a).toBe("2001:0db8:0001:0002::/64");
    expect(b).toBe(a);
    expect(shortenAddress("2001:db8::1")).toBe("2001:0db8:0000:0000::/64");
    expect(shortenAddress("::1")).toBe("0000:0000:0000:0000::/64");
  });
});

describe("rateLimitKey", () => {
  it("hashes the shortened address under a fixed label", () => {
    expect(rateLimitKey(headers({ "x-real-ip": "1.2.3.4" }), true)).toBe(
      "book-ip|1.2.3.4",
    );
  });

  it("uses the fixed key `unknown` off Vercel and refuses on Vercel", () => {
    expect(rateLimitKey(headers({}), false)).toBe("book-ip|unknown");
    expect(rateLimitKey(headers({}), true)).toBeUndefined();
  });
});
