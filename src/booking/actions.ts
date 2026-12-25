"use server";

import { redirect } from "next/navigation";
import { snippets } from "../legal/content/snippets";
import { getDb } from "../shared/db";
import { getPaymentProvider } from "../shared/payments/razorpay";
import { startBooking } from "./start-booking";
import type { BookingFormState } from "./booking-form-state";

const text = (formData: FormData, name: string): string => {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
};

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
      timeZone: text(formData, "timeZone"),
      // A ticked checkbox posts "on"; an unticked one posts nothing at all.
      consentAccepted: formData.get("consent") === "on",
      consentVersionSeen: text(formData, "consentVersion"),
    },
    { db: getDb(), payments: getPaymentProvider(), now: () => new Date() },
  );
  if (result.ok) {
    redirect(`/booking/${result.value.joinToken}?pay=1`);
  }
  switch (result.error.kind) {
    case "INVALID_INPUT":
      return { fieldErrors: result.error.fieldErrors };
    case "SLOT_TAKEN":
      return { message: snippets.slotTakenError };
    case "NOT_OPEN":
      return { message: snippets.bookingClosed };
    case "PAYMENT_UNAVAILABLE":
      return {
        message:
          "We could not start the payment. Please try again in a moment.",
      };
  }
}
