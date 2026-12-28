/// Reading and comparing consent versions (spec 0005, AC-8). Versions look like
/// `2026-12-20` or `2026-12-20-2`, and must be compared as numbers, never as
/// text: as text `2026-12-20-10` would sort before `2026-12-20-2`.

export type ParsedVersion = {
  year: number;
  month: number;
  day: number;
  /// 0 for a plain date, otherwise the number after the date.
  revision: number;
};

const PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:-(\d+))?$/;

/// Reads a version string. Returns `undefined` when it is not a real calendar
/// date in one of the two formats.
export function parseVersion(value: string): ParsedVersion | undefined {
  const match = PATTERN.exec(value);
  if (!match) return undefined;
  const [, y, m, d, n] = match;
  const year = Number(y);
  const month = Number(m);
  const day = Number(d);
  // Date rolls an impossible day (31 February) into the next month, which
  // shows up as a different month or day when read back.
  const check = new Date(Date.UTC(year, month - 1, day));
  const real =
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day;
  if (!real) return undefined;
  return { year, month, day, revision: n === undefined ? 0 : Number(n) };
}

/// Negative when `a` is older than `b`, positive when newer, 0 when equal.
export function compareVersions(a: ParsedVersion, b: ParsedVersion): number {
  return (
    a.year - b.year ||
    a.month - b.month ||
    a.day - b.day ||
    a.revision - b.revision
  );
}
