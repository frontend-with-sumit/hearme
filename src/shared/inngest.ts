import { Inngest } from "inngest";
import { getEnv } from "./env";
import { providerErrorFromStatus } from "./provider-error";
import type { ProviderError } from "./provider-error";
import type { Result } from "./result";

/// The Inngest client and the one event the webhook sends (spec 0004, AC-10).
/// The payload is the booking id only, so nothing personal ever reaches Inngest.

export const BOOKING_CONFIRMED_EVENT = "booking/confirmed";

let cached: Inngest | undefined;

/// The app's Inngest client, built once from INNGEST_EVENT_KEY.
export function getInngest(): Inngest {
  if (!cached) {
    cached = new Inngest({ id: "hearme", eventKey: getEnv().inngestEventKey });
  }
  return cached;
}

/// Sends `booking/confirmed` with the deterministic event id
/// `booking-confirmed-<bookingId>`, so sending it twice makes one run. Returns
/// a typed error instead of throwing, so the webhook can answer 500 and let
/// Razorpay redeliver.
export async function sendBookingConfirmed(
  bookingId: string,
): Promise<Result<void, ProviderError>> {
  try {
    await getInngest().send({
      id: `booking-confirmed-${bookingId}`,
      name: BOOKING_CONFIRMED_EVENT,
      data: { bookingId },
    });
    return { ok: true, value: undefined };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Inngest send failed";
    // The SDK does not expose a status on every failure; treat all as retryable.
    return {
      ok: false,
      error: providerErrorFromStatus(undefined, message),
    };
  }
}
