/// The one place a session price is worked out and written for a visitor
/// (spec 0006, AC-6). The price on a card and the amount of the Razorpay Order
/// come from `priceIncludingGst`, so the price shown is the amount charged.

/// The total in paise for a price before GST and a whole number GST rate:
/// `p + floor((p * r + 50) / 100)`, which rounds to the nearest paisa, half up.
export function priceIncludingGst(
  priceInPaise: number,
  gstRatePercent: number,
): number {
  return priceInPaise + Math.floor((priceInPaise * gstRatePercent + 50) / 100);
}

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
const wholeRupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

/// A price for a visitor, grouped the Indian way (₹1,00,000). Whole rupees show
/// without decimals ("₹1,600"); any other amount shows two ("₹1,600.50").
export function formatPrice(paise: number): string {
  return paise % 100 === 0
    ? wholeRupees.format(paise / 100)
    : rupees.format(paise / 100);
}
