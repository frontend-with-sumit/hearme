"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { snippets } from "../legal/content/snippets";
import { getDb } from "../shared/db";
import { getEnv } from "../shared/env";
import { getRateLimiter } from "../shared/rate-limit";
import { rateLimitKey } from "../shared/rate-limit/client-key";
import { getPaymentProvider } from "../shared/payments/razorpay";
import { startBooking } from "./start-booking";
import { startPayment } from "./start-payment";
import type { PaymentOrderView, StartPaymentError } from "./start-payment";
import type { BookingFormState, FormValues } from "./booking-form-state";

const text = (formData: FormData, name: string): string => {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
};

/// What the visitor typed, sent back with an error so the form shows it again
/// (spec 0008, AC-9). It lives only in that one response: never in the address,
/// a log or a cache.
const typedValues = (formData: FormData): FormValues => ({
  preferredName: text(formData, "preferredName"),
  email: text(formData, "email"),
  phone: text(formData, "phone"),
  note: text(formData, "note"),
  consentAge: formData.get("consentAge") === "on",
  consentTerms: formData.get("consentTerms") === "on",
});

/// The /book form's server action (spec 0004, AC-1): on success redirects to the
/// booking status page, otherwise returns the errors to show beside the form.
export async function startBookingAction(
  _previous: BookingFormState,
  formData: FormData,
): Promise<BookingFormState> {
  const result = await startBooking(
    {
      sessionTypeId: text(formData, "sessionTypeId"),
      slotStart: text(formData, "slotStart"),
      preferredName: text(formData, "preferredName"),
      email: text(formData, "email"),
      phone: text(formData, "phone"),
      note: text(formData, "note"),
      timeZone: text(formData, "timeZone"),
      // A ticked checkbox posts "on"; an unticked one posts nothing at all.
      consentAge: formData.get("consentAge") === "on",
      consentTerms: formData.get("consentTerms") === "on",
      consentVersionSeen: text(formData, "consentVersion"),
      holdToken: text(formData, "holdToken"),
    },
    {
      db: getDb(),
      limiter: getRateLimiter(),
      rateKey: rateLimitKey(await headers(), getEnv().onVercel),
      now: () => new Date(),
    },
  );
  if (result.ok) {
    redirect(`/booking/${result.value.joinToken}`);
  }
  const values = typedValues(formData);
  switch (result.error.kind) {
    case "ALREADY_BOOKED":
      // Paid or confirmed meanwhile: never "just taken", show its status.
      redirect(`/booking/${result.error.joinToken}`);
    case "INVALID_INPUT":
      return { fieldErrors: result.error.fieldErrors, values };
    case "SLOT_TAKEN":
      return { message: snippets.slotTakenError, values };
    case "NOT_OPEN":
      return { message: snippets.bookingClosed, values };
    case "RATE_LIMITED":
      return { message: snippets.rateLimitedError, values };
    case "HOLD_LIMIT":
      // One neutral message for both caps: a different one for the email cap
      // would tell anyone whether a given address has a live hold.
      return { message: snippets.holdLimitError, values };
  }
}

/// What the pay page's checkout launcher gets back (spec 0008, AC-7).
export type StartPaymentActionResult =
  | { ok: true; value: PaymentOrderView }
  | { ok: false; error: StartPaymentError };

/// The pay page's server action: gives back the Razorpay order for a live hold,
/// creating it the first time. The unguessable join token is the capability, as
/// on the status page. Never throws across the boundary: a failure is a value.
export async function startPaymentAction(
  joinToken: string,
): Promise<StartPaymentActionResult> {
  if (typeof joinToken !== "string" || joinToken === "") {
    return { ok: false, error: { kind: "NOT_PAYABLE" } };
  }
  // No clock is passed on purpose: the time left must come from the database
  // clock inside `startPayment` (spec 0009, AC-3, AC-4), never this server's own.
  return startPayment(joinToken, {
    db: getDb(),
    payments: getPaymentProvider(),
  });
}
