import { describe, expect, it } from "vitest";
import { deriveBookingView } from "./booking-view";
import type { BookingViewInput } from "./booking-view";

const now = new Date("2030-01-01T10:00:00Z");
const future = new Date("2030-01-01T10:05:00Z");
const past = new Date("2030-01-01T09:55:00Z");
const base: BookingViewInput = {
  status: "HELD",
  holdExpiresAt: future,
  calendarSyncStatus: "PENDING",
  paidFlag: false,
  now,
};

describe("deriveBookingView", () => {
  it("shows awaiting payment while the hold is live", () => {
    expect(deriveBookingView(base)).toEqual({
      state: "AWAITING_PAYMENT",
      final: false,
    });
  });
  it("shows hold ended after the hold passes without ?paid=1, and keeps refreshing", () => {
    expect(deriveBookingView({ ...base, holdExpiresAt: past })).toEqual({
      state: "HOLD_ENDED",
      final: false,
    });
  });
  it("shows processing when paid=1 and still HELD, even past the hold", () => {
    expect(
      deriveBookingView({ ...base, paidFlag: true, holdExpiresAt: past }).state,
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
