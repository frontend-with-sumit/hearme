/// Throwaway slot generator for the core booking thread (spec 0004, AC-1;
/// replaced by item 10's real slot rules). Pure: the same `now` always gives
/// the same slots. The next 5 IST calendar days starting tomorrow, at 10:00
/// and 15:00 IST. Tomorrow onward always clears the minimum notice, so notice
/// is not checked here.

const IST_OFFSET_MINUTES = 330; // UTC+5:30, no daylight saving
const MINUTE_MS = 60_000;
const SLOT_DAYS = 5;
const SLOT_HOURS_IST = [10, 15] as const;

export type Slot = { startsAt: Date; endsAt: Date };

/// The slots a visitor may pick, each `durationMinutes` long, in time order.
export function generateSlots(now: Date, durationMinutes: number): Slot[] {
  // Shifting by the IST offset makes the UTC calendar fields read as IST ones.
  const istNow = new Date(now.getTime() + IST_OFFSET_MINUTES * MINUTE_MS);
  const [year, month, day] = [
    istNow.getUTCFullYear(),
    istNow.getUTCMonth(),
    istNow.getUTCDate(),
  ];

  return Array.from({ length: SLOT_DAYS }, (_, index) => index + 1).flatMap(
    (dayOffset) =>
      SLOT_HOURS_IST.map((hour) => {
        const startMs =
          Date.UTC(year, month, day + dayOffset, hour) -
          IST_OFFSET_MINUTES * MINUTE_MS;
        return {
          startsAt: new Date(startMs),
          endsAt: new Date(startMs + durationMinutes * MINUTE_MS),
        };
      }),
  );
}

/// True when `startsAt` is exactly one of the generated slots; the server uses
/// this to revalidate what the browser submitted.
export function findSlot(
  slots: readonly Slot[],
  startsAt: Date,
): Slot | undefined {
  return slots.find((slot) => slot.startsAt.getTime() === startsAt.getTime());
}
