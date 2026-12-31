/// The pay window rules for step 4 (spec 0009, AC-3, AC-4, AC-5, AC-12). Pure
/// functions of "milliseconds left on the hold", so the page, the launcher and
/// the server action all agree and each rule can be tested on its own. The
/// number itself always comes from the database clock, never the browser's.

/// The server refuses a press with this much time left or less (AC-4).
export const PAY_CUTOFF_MS = 60_000;
/// The browser closes Pay a little earlier, so a press that lands near the
/// server cutoff is rarely refused (AC-4).
export const BROWSER_CUTOFF_MS = PAY_CUTOFF_MS + 2_000;
/// How often the browser asks the server for a fresh number while waiting (AC-3).
export const RESYNC_EVERY_MS = 30_000;

/// How the step 4 screen looks, by time left. It only moves forward (AC-5).
export type PayPhase = "WAITING" | "PAY_CLOSED" | "ENDED";

/// The phase by the server's rule: closed at 60 seconds or fewer, ended at zero.
export function serverPhase(remainingMs: number): PayPhase {
  if (remainingMs <= 0) return "ENDED";
  return remainingMs <= PAY_CUTOFF_MS ? "PAY_CLOSED" : "WAITING";
}

/// The phase the browser shows while counting: Pay closes at 62 seconds.
export function browserPhase(remainingMs: number): PayPhase {
  if (remainingMs <= 0) return "ENDED";
  return remainingMs <= BROWSER_CUTOFF_MS ? "PAY_CLOSED" : "WAITING";
}

const ORDER: Record<PayPhase, number> = { WAITING: 0, PAY_CLOSED: 1, ENDED: 2 };

/// The later of two phases: a view never goes back (AC-5).
export function laterPhase(a: PayPhase, b: PayPhase): PayPhase {
  return ORDER[a] >= ORDER[b] ? a : b;
}

/// Whole seconds left, rounded up so it never reads 0 before the hold ends.
export function secondsLeft(remainingMs: number): number {
  return Math.max(0, Math.ceil(remainingMs / 1000));
}

/// "9:42", rounded up (AC-3).
export function formatClock(remainingMs: number): string {
  const total = secondsLeft(remainingMs);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export type Announcement = "TWO_MINUTES" | "CUTOFF" | "ENDED";

/// The moments a screen reader is told about, newest first (AC-12).
const MOMENTS: readonly { at: number; kind: Announcement }[] = [
  { at: 0, kind: "ENDED" },
  { at: PAY_CUTOFF_MS, kind: "CUTOFF" },
  { at: 120_000, kind: "TWO_MINUTES" },
];

/// What to announce when the time left goes from `previousMs` to `currentMs`:
/// only a moment that was crossed, and when a sleep skipped several, only the
/// latest one passed. A page that loads past a moment announces nothing for it.
export function announcementFor(
  previousMs: number,
  currentMs: number,
): Announcement | undefined {
  return MOMENTS.find(
    (moment) => previousMs > moment.at && currentMs <= moment.at,
  )?.kind;
}
