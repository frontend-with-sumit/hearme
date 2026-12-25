import { snippets } from "../legal/content/snippets";

/// Time zone helpers for step 2 (spec 0007, AC-4, AC-5). Everything here is
/// pure and works on IANA zone names such as `Asia/Kolkata`.

export const IST_ZONE = "Asia/Kolkata";

/// True when `Intl` knows the zone. An unknown value is never an error for the
/// visitor: the caller treats it as absent.
export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const isIst = (zone: string): boolean =>
  zone === "Asia/Kolkata" || zone === "Asia/Calcutta";

const partOf = (
  parts: Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): string => parts.find((part) => part.type === type)?.value ?? "";

/// "India Standard Time (IST)" for IST, otherwise the long zone name and its
/// offset at `at`, for example "Eastern Standard Time (UTC−05:00)". The offset
/// comes from `Intl` `longOffset`: "GMT" becomes "UTC", "-" becomes a true
/// minus sign, and a bare "GMT" becomes "UTC+00:00".
export function timeZoneLabel(zone: string, at: Date): string {
  if (isIst(zone)) return snippets.zoneIst;
  const parts = (name: "long" | "longOffset") =>
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      timeZoneName: name,
    }).formatToParts(at);
  const longName = partOf(parts("long"), "timeZoneName");
  const rawOffset = partOf(parts("longOffset"), "timeZoneName");
  const offset =
    rawOffset === "GMT"
      ? "UTC+00:00"
      : rawOffset.replace("GMT", "UTC").replace("-", "\u2212");
  return `${longName} (${offset})`;
}

/// Every zone the select offers, plus the current one if the list lacks it
/// (a browser may report an older name than the canonical list holds).
export function timeZoneList(current: string): string[] {
  const all = Intl.supportedValuesOf("timeZone");
  return all.includes(current) ? all : [...all, current].sort();
}
