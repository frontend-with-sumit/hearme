import { describe, expect, it } from "vitest";

import { formatPrice, priceIncludingGst } from "./price";

const clean = (text: string) => text.replace(/\u00a0/g, " ");

describe("priceIncludingGst", () => {
  it("is the price itself at 0 percent GST", () => {
    expect(priceIncludingGst(90000, 0)).toBe(90000);
    expect(priceIncludingGst(160000, 0)).toBe(160000);
  });

  it("adds the GST share at a normal rate", () => {
    expect(priceIncludingGst(100000, 18)).toBe(118000);
    expect(priceIncludingGst(90000, 5)).toBe(94500);
  });

  it("rounds to the nearest paisa, half up", () => {
    // 1 paise at 50% is 0.5 paise of GST, which rounds up to 1.
    expect(priceIncludingGst(1, 50)).toBe(2);
    // 1 paise at 49% is 0.49, which rounds down to 0.
    expect(priceIncludingGst(1, 49)).toBe(1);
    // 999 at 18% is 179.82, which rounds to 180.
    expect(priceIncludingGst(999, 18)).toBe(999 + 180);
  });
});

describe("formatPrice", () => {
  it("shows the launch prices exactly", () => {
    expect(clean(formatPrice(90000))).toBe("₹900");
    expect(clean(formatPrice(160000))).toBe("₹1,600");
  });

  it("shows two decimals for an amount that is not whole rupees", () => {
    expect(clean(formatPrice(160050))).toBe("₹1,600.50");
  });

  it("groups lakhs the Indian way", () => {
    expect(clean(formatPrice(10000000))).toBe("₹1,00,000");
  });
});
