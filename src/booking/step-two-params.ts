import { isRealIstDate } from "./availability-settings";
import { parseHoldToken } from "./own-hold";
import { canonicalTimeZone } from "./time-zone";

/// Reads and checks the step 2 address values (spec 0007, AC-5). Anything
/// unusable comes back `undefined`, never an error. Repeated parameters use the
/// first value.

export type RawParams = Record<string, string | string[] | undefined>;

export type StepTwoParams = {
  month: string | undefined;
  date: string | undefined;
  /// A chosen start, as an instant. Compared by epoch milliseconds.
  slot: Date | undefined;
  /// True when a `slot` value was in the address, usable or not, so the page
  /// can say "no longer available" for a bad or stale one.
  slotGiven: boolean;
  tz: string | undefined;
  /// The visitor's own hold token, when the address carries one shaped like a token.
  hold: string | undefined;
};

const first = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const ISO_DATETIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const parseSlot = (value: string | undefined): Date | undefined => {
  if (value === undefined || !ISO_DATETIME.test(value)) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
};

export function parseStepTwoParams(params: RawParams): StepTwoParams {
  const month = first(params.month);
  const date = first(params.date);
  const rawSlot = first(params.slot);
  const tz = first(params.tz);
  return {
    month: month !== undefined && MONTH.test(month) ? month : undefined,
    date: date !== undefined && isRealIstDate(date) ? date : undefined,
    slot: parseSlot(rawSlot),
    slotGiven: rawSlot !== undefined && rawSlot !== "",
    tz: tz === undefined || tz === "" ? undefined : canonicalTimeZone(tz),
    hold: parseHoldToken(params.hold),
  };
}
