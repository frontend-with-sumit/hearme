import { serve } from "inngest/next";

import { confirmBooking } from "@/booking/confirmed-function";
import { getInngest } from "@/shared/inngest";

/// Inngest's serve endpoint (spec 0004, AC-10). Trusts only Inngest's signing key.
export const { GET, POST, PUT } = serve({
  client: getInngest(),
  functions: [confirmBooking],
});
