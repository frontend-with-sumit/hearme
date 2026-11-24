import { z } from "zod";

import { getDb } from "../shared/db";
import { getEnv } from "../shared/env";
import { BOOKING_CONFIRMED_EVENT, getInngest } from "../shared/inngest";
import { getCalendarProvider } from "../shared/calendar/google";
import { getEmailProvider } from "../shared/email/resend";
import { CALENDAR_RETRIES, calendarStep, emailStep } from "./confirm-flow";
import type { ConfirmDeps } from "./confirm-flow";

/// The Inngest function behind `booking/confirmed` (spec 0004, AC-10 to AC-12).
/// Step 1 creates the calendar event, step 2 sends the email. A terminal
/// calendar failure is returned as a value, not thrown, so the email still goes.

const eventDataSchema = z.object({ bookingId: z.string().min(1) });

function liveDeps(): ConfirmDeps {
  const env = getEnv();
  return {
    db: getDb(),
    calendar: getCalendarProvider(),
    email: getEmailProvider(),
    fromEmail: env.resendFromEmail,
    appBaseUrl: env.appBaseUrl,
    now: () => new Date(),
  };
}

export const confirmBooking = getInngest().createFunction(
  {
    id: "booking-confirmed",
    retries: CALENDAR_RETRIES,
    triggers: [{ event: BOOKING_CONFIRMED_EVENT }],
  },
  async ({ event, step, attempt }) => {
    const { bookingId } = eventDataSchema.parse(event.data);

    const calendar = await step.run("create-calendar-event", async () => {
      const result = await calendarStep(
        bookingId,
        liveDeps(),
        attempt >= CALENDAR_RETRIES,
      );
      if (result.kind === "RETRY") {
        throw new Error(result.message);
      }
      return result.kind;
    });

    const email = await step.run("send-confirmation-email", async () => {
      const result = await emailStep(
        bookingId,
        liveDeps(),
        attempt >= CALENDAR_RETRIES,
      );
      if (result.kind === "RETRY") {
        throw new Error(result.message);
      }
      return result.kind;
    });

    return { calendar, email };
  },
);
