import { describe, expect, it } from "vitest";
import { deriveBookingView } from "./booking-view";
import type { BookingViewInput } from "./booking-view";

const future = 5 * 60_000;
const past = -5 * 60_000;
const base: BookingViewInput = {
  status: "HELD",
  remainingMs: future,
  calendarSyncStatus: "PENDING",
  paidFlag: false,
};

describe("deriveBookingView", () => {
  it("shows awaiting payment while the hold is live", () => {
    expect(deriveBookingView(base)).toEqual({
      state: "AWAITING_PAYMENT",
      final: false,
    });
  });
  it("is awaiting at 61 seconds, pay closed at exactly 60, ended at zero (AC-4, AC-5)", () => {
    expect(deriveBookingView({ ...base, remainingMs: 61_000 }).state).toBe(
      "AWAITING_PAYMENT",
    );
    expect(deriveBookingView({ ...base, remainingMs: 60_000 })).toEqual({
      state: "PAY_CLOSED",
      final: false,
    });
    expect(deriveBookingView({ ...base, remainingMs: 0 }).state).toBe(
      "HOLD_ENDED",
    );
  });
  it("treats a HELD booking with no hold time as ended", () => {
    expect(deriveBookingView({ ...base, remainingMs: undefined }).state).toBe(
      "HOLD_ENDED",
    );
  });
  it("shows hold ended after the hold passes without ?paid=1, and keeps refreshing", () => {
    expect(deriveBookingView({ ...base, remainingMs: past })).toEqual({
      state: "HOLD_ENDED",
      final: false,
    });
  });
  it("shows processing when paid=1 and still HELD, even past the hold", () => {
    expect(
      deriveBookingView({ ...base, paidFlag: true, remainingMs: past }).state,
    ).toBe("PROCESSING");
  });
  it("keeps refreshing a confirmed booking until the calendar settles", () => {
    expect(deriveBookingView({ ...base, status: "CONFIRMED" })).toEqual({
      state: "CONFIRMED",
      final: false,
    });
    expect(
      deriveBookingView({
        ...base,
        status: "CONFIRMED",
        calendarSyncStatus: "SYNCED",
      }).final,
    ).toBe(true);
    expect(
      deriveBookingView({
        ...base,
        status: "CONFIRMED",
        calendarSyncStatus: "FAILED",
      }).final,
    ).toBe(true);
  });
  it("shows not booked for expired and cancelled", () => {
    expect(deriveBookingView({ ...base, status: "EXPIRED" }).state).toBe(
      "NOT_BOOKED",
    );
    expect(deriveBookingView({ ...base, status: "CANCELLED" }).state).toBe(
      "NOT_BOOKED",
    );
  });
});
