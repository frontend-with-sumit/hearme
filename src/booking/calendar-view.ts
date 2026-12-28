/// Pure helpers behind the step 2 calendar (spec 0007, AC-3, AC-4, AC-5). They
/// group open starts by the visitor's calendar day, build the month grid and
/// format times. No request, no database, no clock.

const DAY_MS = 86_400_000;

const partsOf = (
  formatter: Intl.DateTimeFormat,
  instant: Date,
): Record<string, string> =>
  Object.fromEntries(
    formatter.formatToParts(instant).map((part) => [part.type, part.value]),
  );

/// A function giving the calendar date (`YYYY-MM-DD`) of an instant in a zone.
/// The formatter is built once per call here, never cached at module level, so
/// no shared state grows with the zones a visitor sends.
const dateKeyIn = (zone: string): ((instant: Date) => string) => {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return (instant) => {
    const { year, month, day } = partsOf(formatter, instant);
    return `${year}-${month}-${day}`;
  };
};

/// The calendar date (`YYYY-MM-DD`) of an instant in a zone.
export const dateInZone = (instant: Date, zone: string): string =>
  dateKeyIn(zone)(instant);

/// Open starts grouped by the visitor's date, each group in time order.
export function groupByDate(
  starts: readonly Date[],
  zone: string,
): ReadonlyMap<string, Date[]> {
  const dateKey = dateKeyIn(zone);
  return starts.reduce((groups, start) => {
    const key = dateKey(start);
    return groups.set(key, [...(groups.get(key) ?? []), start]);
  }, new Map<string, Date[]>());
}

export const monthOf = (date: string): string => date.slice(0, 7);

export type GridCell = {
  date: string;
  day: number;
  inMonth: boolean;
  available: boolean;
};

/// The weeks of a month, Monday first, with the neighbouring days filling the
/// first and last week. `available` is only ever true inside the month.
export function monthGrid(
  month: string,
  availableDates: ReadonlySet<string>,
): GridCell[][] {
  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  const firstMs = Date.UTC(year, monthNumber - 1, 1);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const leading = (new Date(firstMs).getUTCDay() + 6) % 7;
  const total = Math.ceil((leading + daysInMonth) / 7) * 7;
  const cells = Array.from({ length: total }, (_, index): GridCell => {
    const day = new Date(firstMs + (index - leading) * DAY_MS);
    const date = day.toISOString().slice(0, 10);
    const inMonth = monthOf(date) === month;
    return {
      date,
      day: day.getUTCDate(),
      inMonth,
      available: inMonth && availableDates.has(date),
    };
  });
  return Array.from({ length: total / 7 }, (_, week) =>
    cells.slice(week * 7, week * 7 + 7),
  );
}

/// "October 2026".
export function monthLabel(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  const parts = partsOf(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      month: "long",
      year: "numeric",
    }),
    new Date(Date.UTC(year, monthNumber - 1, 1)),
  );
  return `${parts.month} ${parts.year}`;
}

/// The seven narrow weekday letters, Monday first ("M T W T F S S").
export function weekdayLetters(): string[] {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "narrow",
  });
  // 5 January 2026 is a Monday.
  return Array.from({ length: 7 }, (_, index) =>
    formatter.format(new Date(Date.UTC(2026, 0, 5 + index))),
  );
}

/// "Thursday, 8 October", built from parts so the comma is always there.
export function dayHeading(date: string): string {
  const [year, month, day] = date.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const parts = partsOf(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      weekday: "long",
      day: "numeric",
      month: "long",
    }),
    new Date(Date.UTC(year, month - 1, day)),
  );
  return `${parts.weekday}, ${parts.day} ${parts.month}`;
}

/// "4:30 PM" with a plain space and capital AM or PM, and the short zone name
/// added when `withZone` is set (for example "1:30 AM EDT").
export function timeLabel(
  instant: Date,
  zone: string,
  withZone: boolean,
): string {
  const parts = partsOf(
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      ...(withZone ? { timeZoneName: "short" } : {}),
    }),
    instant,
  );
  const clock = `${parts.hour}:${parts.minute} ${(parts.dayPeriod ?? "").toUpperCase()}`;
  return withZone ? `${clock} ${parts.timeZoneName}` : clock;
}

/// Labels for one day's starts. When two labels would read the same (a clock
/// change repeats an hour) every label in that clash gets the short zone name.
export function timeLabels(starts: readonly Date[], zone: string): string[] {
  const plain = starts.map((start) => timeLabel(start, zone, false));
  return starts.map((start, index) =>
    plain.filter((label) => label === plain[index]).length > 1
      ? timeLabel(start, zone, true)
      : (plain[index] ?? ""),
  );
}

/// The nearest month before and after `month` that has an available date.
export function neighbourMonths(
  month: string,
  monthsWithDates: readonly string[],
): { previous: string | undefined; next: string | undefined } {
  const sorted = [...new Set(monthsWithDates)].sort();
  return {
    previous: sorted.filter((candidate) => candidate < month).at(-1),
    next: sorted.find((candidate) => candidate > month),
  };
}
