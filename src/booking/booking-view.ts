import { serverPhase } from "./pay-window";

/// Pure mapping from a stored booking to what the status page shows (spec 0004,
/// AC-13). The page never writes state: it only reads these columns.

export type BookingViewInput = {
  status: "HELD" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "EXPIRED";
  /// Milliseconds left on the hold by the database clock (spec 0009, AC-3, AC-5),
  /// or undefined when the booking has no hold time.
  remainingMs: number | undefined;
  calendarSyncStatus: "PENDING" | "SYNCED" | "FAILED";
  /// The `?paid=1` flag set by the checkout success callback.
  paidFlag: boolean;
};

export type BookingView =
  | { state: "AWAITING_PAYMENT"; final: false }
  /// 60 seconds or fewer left: the Pay button is closed (spec 0009, AC-4).
  | { state: "PAY_CLOSED"; final: false }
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
      // The view follows the time left, never `status`: a hold that ran out
      // stays HELD until a sweep exists (spec 0009, AC-5).
      switch (
        input.remainingMs === undefined
          ? "ENDED"
          : serverPhase(input.remainingMs)
      ) {
        case "WAITING":
          return { state: "AWAITING_PAYMENT", final: false };
        case "PAY_CLOSED":
          return { state: "PAY_CLOSED", final: false };
        case "ENDED":
          return { state: "HOLD_ENDED", final: false };
      }
  }
}
