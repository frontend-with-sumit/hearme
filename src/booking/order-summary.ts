import { priceIncludingGst } from "./price";

/// The money lines of the step 4 order summary (spec 0009, AC-2). The total is
/// always the amount of the Razorpay order: the stored payment amount when an
/// order exists, else the one price function, so the two can never differ.

export type MoneyLines = {
  priceInPaise: number;
  gstInPaise: number;
  totalInPaise: number;
};

export function moneyLines(input: {
  priceInPaise: number;
  gstRatePercent: number;
  /// `Payment.amountInPaise` of the row that carries the order id, if any.
  orderAmountInPaise: number | undefined;
}): MoneyLines {
  const totalInPaise =
    input.orderAmountInPaise ??
    priceIncludingGst(input.priceInPaise, input.gstRatePercent);
  return {
    priceInPaise: input.priceInPaise,
    gstInPaise: totalInPaise - input.priceInPaise,
    totalInPaise,
  };
}

const format = (decimals: 0 | 2) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
const whole = format(0);
const withPaise = format(2);

export type MoneyText = { price: string; gst: string; total: string };

/// `en-IN` text for the three lines. When any of them has paise, all three show
/// two decimals so the column lines up and nothing looks rounded.
export function formatMoneyLines(lines: MoneyLines): MoneyText {
  const anyPaise = [
    lines.priceInPaise,
    lines.gstInPaise,
    lines.totalInPaise,
  ].some((paise) => paise % 100 !== 0);
  const formatter = anyPaise ? withPaise : whole;
  const text = (paise: number) => formatter.format(paise / 100);
  return {
    price: text(lines.priceInPaise),
    gst: text(lines.gstInPaise),
    total: text(lines.totalInPaise),
  };
}
