import { IST_ZONE } from "./time-zone";

/// The chosen time as the step 3 summary pill reads it (spec 0008, AC-1), from
/// the slot instant, the session length and the zones. Pure, so it is easy to
/// test. "Thu 8 Oct · 4:30–5:30 PM IST", and the same time in IST on a second
/// line when the visitor's zone is not IST (a deliberate addition to Figma).

const MINUTE_MS = 60_000;

const dayFormat = (zone: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    weekday: "short",
    day: "numeric",
    month: "short",
  });

const timeFormat = (zone: string) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hour: "numeric",
    minute: "2-digit",
  });

const zoneAbbreviation = (zone: string, at: Date): string =>
  zone === IST_ZONE
    ? "IST"
    : (new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        timeZoneName: "short",
      })
        .formatToParts(at)
        .find((part) => part.type === "timeZoneName")?.value ?? zone);

/// "4:30–5:30 PM", or "11:30 AM–12:30 PM" when the two ends differ in AM or PM.
function timeRange(start: Date, end: Date, zone: string): string {
  const format = timeFormat(zone);
  const [from, to] = [format.format(start), format.format(end)];
  const meridiem = (text: string) => text.slice(-2);
  return meridiem(from) === meridiem(to)
    ? `${from.slice(0, -3)}–${to}`
    : `${from}–${to}`;
}

/// "Thu 8 Oct · 4:30–5:30 PM IST" for the slot in one zone.
export function whenIn(slot: Date, minutes: number, zone: string): string {
  const end = new Date(slot.getTime() + minutes * MINUTE_MS);
  return `${dayFormat(zone).format(slot).replace(",", "")} · ${timeRange(slot, end, zone)} ${zoneAbbreviation(zone, slot)}`;
}

export type SummaryLines = {
  /// In the visitor's zone.
  primary: string;
  /// The same time in IST, only when the visitor's zone is not IST.
  ist: string | undefined;
};

export function summaryLines(
  slot: Date,
  minutes: number,
  zone: string,
): SummaryLines {
  return {
    primary: whenIn(slot, minutes, zone),
    ist: zone === IST_ZONE ? undefined : whenIn(slot, minutes, IST_ZONE),
  };
}

/// The start of a time on one line, as the pay screen's "When" row reads it
/// (spec 0009, AC-2): "Thu 8 Oct, 4:30 PM IST".
export function startIn(slot: Date, zone: string): string {
  return `${dayFormat(zone).format(slot).replace(",", "")}, ${timeFormat(zone).format(slot)} ${zoneAbbreviation(zone, slot)}`;
}

/// Just the clock time of a moment in one zone, "4:30 PM".
export function clockIn(moment: Date, zone: string): string {
  return timeFormat(zone).format(moment);
}

/// The clock time in 24 hour form, "16:32", for the no script timer card.
export function clock24In(moment: Date, zone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(moment);
}
