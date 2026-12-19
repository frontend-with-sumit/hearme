import { REFUND_WINDOW_HOURS } from "./settings";
import { placeholder } from "./snippets";
import type { LegalDocument } from "./types";

/// The Refund policy (spec 0005). Structure only. The window is read from
/// settings.ts, the same number the CancellationPolicy row is built from.
export const refunds: LegalDocument = {
  slug: "refunds",
  title: "Refund policy",
  description:
    "When a booking is refunded, how much, and how long the money takes to return.",
  reviewed: false,
  lastUpdated: "2026-12-20",
  sections: [
    {
      id: "the-refund-window",
      heading: "The refund window",
      blocks: [
        placeholder(
          `State that a client who cancels at least ${REFUND_WINDOW_HOURS} hours before the session gets a full refund, and what happens after that.`,
        ),
      ],
    },
    {
      id: "automatic-refunds",
      heading: "Automatic refunds",
      blocks: [
        placeholder(
          "Explain that a payment is refunded automatically when the time could not be booked or the payment arrived after the hold ended.",
        ),
      ],
    },
    {
      id: "if-the-listener-cancels",
      heading: "If the listener cancels",
      blocks: [placeholder("Explain that the client is refunded in full.")],
    },
    {
      id: "help-resources",
      heading: "When we send help resources instead of a session",
      blocks: [
        placeholder(
          "Describe when a refund is given because help resources were sent instead of a session (refund reason HELP_RESOURCES_SENT), following the listener's rule.",
        ),
      ],
    },
    {
      id: "how-and-when-money-returns",
      heading: "How and when money returns",
      blocks: [
        placeholder(
          "Explain the method and how many days a refund takes to appear.",
        ),
      ],
    },
  ],
};
