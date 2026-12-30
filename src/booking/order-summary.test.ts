import { describe, expect, it } from "vitest";

import { formatMoneyLines, moneyLines } from "./order-summary";
import { priceIncludingGst } from "./price";

/// The money lines (spec 0009, AC-2, AC-14).

describe("moneyLines", () => {
  it("adds GST with the one price function", () => {
    const lines = moneyLines({
      priceInPaise: 135_600,
      gstRatePercent: 18,
      orderAmountInPaise: undefined,
    });
    expect(lines.totalInPaise).toBe(priceIncludingGst(135_600, 18));
    expect(lines.priceInPaise + lines.gstInPaise).toBe(lines.totalInPaise);
  });
  it("takes the total from the order when one exists", () => {
    const lines = moneyLines({
      priceInPaise: 100_000,
      gstRatePercent: 18,
      orderAmountInPaise: 118_000,
    });
    expect(lines).toEqual({
      priceInPaise: 100_000,
      gstInPaise: 18_000,
      totalInPaise: 118_000,
    });
  });
  it("handles a rounding case: 999 paise at 18%", () => {
    const lines = moneyLines({
      priceInPaise: 999,
      gstRatePercent: 18,
      orderAmountInPaise: undefined,
    });
    expect(lines.totalInPaise).toBe(1_179);
    expect(lines.gstInPaise).toBe(180);
  });
});

describe("formatMoneyLines", () => {
  it("shows whole rupees without decimals", () => {
    expect(
      formatMoneyLines({
        priceInPaise: 100_000,
        gstInPaise: 18_000,
        totalInPaise: 118_000,
      }),
    ).toEqual({ price: "₹1,000", gst: "₹180", total: "₹1,180" });
  });
  it("shows two decimals on all three when any has paise", () => {
    expect(
      formatMoneyLines({
        priceInPaise: 999,
        gstInPaise: 180,
        totalInPaise: 1_179,
      }),
    ).toEqual({ price: "₹9.99", gst: "₹1.80", total: "₹11.79" });
  });
  it("groups the Indian way", () => {
    expect(
      formatMoneyLines({
        priceInPaise: 10_000_000,
        gstInPaise: 0,
        totalInPaise: 10_000_000,
      }).total,
    ).toBe("₹1,00,000");
  });
});
