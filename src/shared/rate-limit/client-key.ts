import { isIPv6 } from "node:net";

import { hmacLabelled } from "../encryption";

/// Builds the rate limit key from a request's headers (spec 0008, AC-8, AC-10).
/// The key is a keyed hash of the client address, so a raw address is never
/// stored or logged, and an IPv6 address is cut to its /64 first so one host
/// cannot rotate through addresses to dodge the limit.

type HeaderReader = { get(name: string): string | null | undefined };

/// The usable client address: `x-real-ip`, else the first `x-forwarded-for`
/// entry. Brackets and a zone id are stripped; an empty value is no address.
export function clientAddress(headers: HeaderReader): string | undefined {
  const real = headers.get("x-real-ip")?.trim();
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const raw = real || forwarded;
  if (!raw) return undefined;
  const cleaned = raw.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  return cleaned === "" ? undefined : cleaned;
}

/// Cuts an IPv6 address to its first 64 bits (four groups); anything that is
/// not IPv6 is returned unchanged. An IPv4 mapped address (`::ffff:1.2.3.4`) is returned
/// as the plain IPv4 address.
export function shortenAddress(address: string): string {
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  if (mapped?.[1]) return mapped[1];
  if (!isIPv6(address)) return address;
  const [head = "", tail] = address.split("::");
  const front = head === "" ? [] : head.split(":");
  const back = tail === undefined || tail === "" ? [] : tail.split(":");
  const fill = Array<string>(Math.max(0, 8 - front.length - back.length)).fill(
    "0",
  );
  const groups = (tail === undefined ? front : [...front, ...fill, ...back])
    .slice(0, 4)
    .map((group) => group.toLowerCase().padStart(4, "0"));
  return `${groups.join(":")}::/64`;
}

/// The key for this request, or undefined when it has no usable address and the
/// caller must fail closed. Off Vercel (local runs, CI) an address-less request
/// shares the fixed key `unknown`, so local development still works.
export function rateLimitKey(
  headers: HeaderReader,
  onVercel: boolean,
): string | undefined {
  const address = clientAddress(headers);
  if (!address)
    return onVercel ? undefined : hmacLabelled("book-ip", "unknown");
  return hmacLabelled("book-ip", shortenAddress(address));
}
