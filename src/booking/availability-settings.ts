import { z } from "zod";

import type { Result } from "../shared/result";

/// The shape of her availability settings and the one place that checks it
/// (spec 0007, AC-9). Item 22 (the admin editor) reuses these schemas. Every
/// date, weekday and clock time here is in IST (`Asia/Kolkata`).

export const WEEKDAY_KEYS = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const;
export type WeekdayKey = (typeof WEEKDAY_KEYS)[number];

export type HoursRange = { start: string; end: string };
export type WeeklyHours = Partial<Record<WeekdayKey, HoursRange[]>>;

const MAX_BOOKING_WINDOW_DAYS = 180;

/// Monday to Saturday 10:00 to 13:00 and 15:00 to 18:00 IST, Sunday closed.
/// `prisma/migrations/0004_fill_launch_weekly_hours` holds the same JSON in
/// SQL; `availability-settings.test.ts` fails if they drift apart.
const WORKING_DAY: HoursRange[] = [
  { start: "10:00", end: "13:00" },
  { start: "15:00", end: "18:00" },
];
export const LAUNCH_WEEKLY_HOURS: Required<Record<WeekdayKey, HoursRange[]>> = {
  mon: WORKING_DAY,
  tue: WORKING_DAY,
  wed: WORKING_DAY,
  thu: WORKING_DAY,
  fri: WORKING_DAY,
  sat: WORKING_DAY,
  sun: [],
};

/// Minutes after midnight for a valid 24 hour "HH:MM", else undefined.
export function minutesOfDay(value: string): number | undefined {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return undefined;
  return Number(match[1]) * 60 + Number(match[2]);
}

const timeSchema = z.string().refine((v) => minutesOfDay(v) !== undefined, {
  message: "Use a 24 hour time like 09:30",
});

const rangeSchema = z.object({ start: timeSchema, end: timeSchema }).refine(
  ({ start, end }) => {
    const s = minutesOfDay(start);
    const e = minutesOfDay(end);
    return s !== undefined && e !== undefined && s < e;
  },
  { message: "A range must start before it ends" },
);

const dayRangesSchema = z.array(rangeSchema).refine(
  (ranges) => {
    const sorted = ranges
      .map(({ start, end }) => [
        minutesOfDay(start) ?? 0,
        minutesOfDay(end) ?? 0,
      ])
      .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
    return sorted.every(
      (range, index) =>
        index === 0 || (sorted[index - 1]?.[1] ?? 0) <= (range[0] ?? 0),
    );
  },
  { message: "Ranges in one day must not overlap" },
);

/// `{ mon: [{ start, end }], ... }`; a missing key or an empty list is closed.
export const weeklyHoursSchema = z.strictObject({
  mon: dayRangesSchema.optional(),
  tue: dayRangesSchema.optional(),
  wed: dayRangesSchema.optional(),
  thu: dayRangesSchema.optional(),
  fri: dayRangesSchema.optional(),
  sat: dayRangesSchema.optional(),
  sun: dayRangesSchema.optional(),
});

/// True for a real calendar date written `YYYY-MM-DD` ("2026-02-30" is not).
export function isRealIstDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export const blockedDatesSchema = z.array(
  z.string().refine(isRealIstDate, { message: "Use a real date YYYY-MM-DD" }),
);

const wholeNumber = z.number().int().min(0);

export const availabilitySettingsSchema = z.object({
  weeklyHours: weeklyHoursSchema,
  blockedDates: blockedDatesSchema,
  bufferMinutes: wholeNumber,
  minNoticeMinutes: wholeNumber,
  bookingWindowDays: wholeNumber.max(MAX_BOOKING_WINDOW_DAYS),
  maxPerDay: wholeNumber,
});

/// The settings the open times function reads, once they pass the schema.
export type AvailabilitySettings = z.infer<typeof availabilitySettingsSchema>;

export type InvalidAvailabilitySettings = {
  kind: "INVALID_SETTINGS";
  /// Field paths only, never values, so a log line carries no personal data.
  fields: string[];
};

/// Checks one `AvailabilitySettings` row (or undefined when the singleton row
/// is missing). Never throws: a bad row is a calm "not open" result for the
/// caller to show, plus the failing field names for the owner's log.
export function parseAvailabilitySettings(
  row: unknown,
): Result<AvailabilitySettings, InvalidAvailabilitySettings> {
  const parsed = availabilitySettingsSchema.safeParse(row);
  if (parsed.success) return { ok: true, value: parsed.data };
  return {
    ok: false,
    error: {
      kind: "INVALID_SETTINGS",
      fields: [
        ...new Set(parsed.error.issues.map((issue) => issue.path.join("."))),
      ],
    },
  };
}
