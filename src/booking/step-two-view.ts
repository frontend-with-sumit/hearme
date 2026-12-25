import { computeOpenStarts } from "./availability";
import type { AvailabilitySettings } from "./availability-settings";
import type { BookingSchedule } from "./availability";
import {
  dateInZone,
  dayHeading,
  groupByDate,
  monthGrid,
  monthLabel,
  monthOf,
  neighbourMonths,
  timeLabels,
  type GridCell,
} from "./calendar-view";
import { parseStepTwoParams, type RawParams } from "./step-two-params";
import { IST_ZONE, timeZoneLabel } from "./time-zone";

/// Works out what step 2 and the placeholder step 3 show, from the address and
/// the loaded availability (spec 0007, AC-3 to AC-7). Pure: the page and its
/// `<title>` both call this, so they always agree. Nothing is stored.

export type TimeAlert = "chooseTime" | "slotGone";

export type TimeOption = { value: string; label: string };

export type StepView =
  | { kind: "notOpen" }
  | { kind: "noTimes"; days: number }
  | {
      kind: "details";
      slot: Date;
      zone: string;
    }
  | {
      kind: "time";
      zone: string;
      /// True when the address carried a valid `tz`. Zone detection runs only without it.
      tzGiven: boolean;
      month: string;
      monthLabel: string;
      previousMonth: string | undefined;
      nextMonth: string | undefined;
      grid: GridCell[][];
      date: string;
      heading: string;
      times: TimeOption[];
      selected: string | undefined;
      zoneLabel: string;
      alert: TimeAlert | undefined;
    };

export type StepTwoInput = {
  params: RawParams;
  step: "time" | "details";
  durationMinutes: number;
  now: Date;
  /// `undefined` when the settings are missing or fail their schema.
  settings: AvailabilitySettings | undefined;
  bookings: readonly BookingSchedule[];
};

export function resolveStepView(input: StepTwoInput): StepView {
  const { settings } = input;
  if (!settings) return { kind: "notOpen" };

  const p = parseStepTwoParams(input.params);
  const zone = p.tz ?? IST_ZONE;
  const starts = computeOpenStarts({
    now: input.now,
    durationMinutes: input.durationMinutes,
    settings,
    bookings: input.bookings,
    busyBlocks: [],
  });

  const openSlot =
    p.slot && starts.find((start) => start.getTime() === p.slot?.getTime());

  if (input.step === "details" && openSlot) {
    return { kind: "details", slot: openSlot, zone };
  }

  const groups = groupByDate(starts, zone);
  const dates = [...groups.keys()].sort();
  const firstDate = dates[0];
  if (firstDate === undefined) {
    return { kind: "noTimes", days: settings.bookingWindowDays };
  }

  // A valid open slot decides the date and month; else a usable date; else the
  // earliest date in a usable month; else the first month with an open date.
  const date = openSlot
    ? dateInZone(openSlot, zone)
    : p.date && groups.has(p.date)
      ? p.date
      : (dates.find(
          (candidate) =>
            monthOf(candidate) ===
            (p.month && dates.some((d) => monthOf(d) === p.month)
              ? p.month
              : monthOf(firstDate)),
        ) ?? firstDate);
  const month = monthOf(date);

  const dayStarts = groups.get(date) ?? [];
  const labels = timeLabels(dayStarts, zone);
  const times = dayStarts.map((start, index) => ({
    value: start.toISOString(),
    label: labels[index] ?? "",
  }));
  const selected = openSlot ? openSlot.toISOString() : undefined;
  const { previous, next } = neighbourMonths(month, dates.map(monthOf));
  const alert: TimeAlert | undefined =
    input.step === "details"
      ? p.slotGiven
        ? "slotGone"
        : "chooseTime"
      : p.slotGiven && !openSlot
        ? "slotGone"
        : undefined;

  return {
    kind: "time",
    zone,
    tzGiven: p.tz !== undefined,
    month,
    monthLabel: monthLabel(month),
    previousMonth: previous,
    nextMonth: next,
    grid: monthGrid(month, new Set(dates)),
    date,
    heading: dayHeading(date),
    times,
    selected,
    zoneLabel: timeZoneLabel(zone, openSlot ?? dayStarts[0] ?? input.now),
    alert,
  };
}

/// The visitor's place as an address. Undefined values are left out, so a link
/// without a `tz` keeps the zone detection able to run.
export function bookHref(values: Record<string, string | undefined>): string {
  const query = new URLSearchParams(
    Object.entries(values).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  return `/book?${query.toString()}`;
}
