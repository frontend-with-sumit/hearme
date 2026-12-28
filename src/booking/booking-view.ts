/// Pure mapping from a stored booking to what the status page shows (spec 0004,
/// AC-13). The page never writes state: it only reads these columns.

export type BookingViewInput = {
  status: "HELD" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "EXPIRED";
  holdExpiresAt: Date | undefined;
  calendarSyncStatus: "PENDING" | "SYNCED" | "FAILED";
  /// The `?paid=1` flag set by the checkout success callback.
  paidFlag: boolean;
  now: Date;
};

export type BookingView =
  | { state: "AWAITING_PAYMENT"; final: false }
  | { state: "PROCESSING"; final: false }
  | { state: "CONFIRMED"; final: boolean }
  | { state: "NOT_BOOKED"; final: true }
  | { state: "HOLD_ENDED"; final: false };

/// Decides which view to show. `final` means the page can stop refreshing.
/// HOLD_ENDED keeps refreshing: someone who paid on another device, or just
/// before the hold ran out, still sees their confirmation land.
export function deriveBookingView(input: BookingViewInput): BookingView {
  switch (input.status) {
    case "CONFIRMED":
    case "COMPLETED":
      // Still waiting for the calendar link: keep refreshing until it lands or fails.
      return {
        state: "CONFIRMED",
        final: input.calendarSyncStatus !== "PENDING",
      };
    case "EXPIRED":
    case "CANCELLED":
      return { state: "NOT_BOOKED", final: true };
    case "HELD":
      if (input.paidFlag) {
        return { state: "PROCESSING", final: false };
      }
      return input.holdExpiresAt && input.holdExpiresAt > input.now
        ? { state: "AWAITING_PAYMENT", final: false }
        : { state: "HOLD_ENDED", final: false };
  }
}
