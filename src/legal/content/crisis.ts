import { placeholder } from "./snippets";
import type { LegalDocument } from "./types";

/// The urgent help page (spec 0005). Structure only. The helpline list itself
/// lives in helplines.ts, so the page, the booking page and the email share it.
export const crisis: LegalDocument = {
  slug: "crisis",
  title: "Urgent help",
  description:
    "HearMe is not an emergency service. Where to turn if you need help right now.",
  reviewed: false,
  lastUpdated: "2026-12-20",
  sections: [
    {
      id: "not-an-emergency-service",
      heading: "HearMe is not an emergency service",
      blocks: [
        placeholder(
          "Say plainly that sessions are booked ahead and cannot respond to an emergency.",
        ),
      ],
    },
    {
      id: "helplines",
      heading: "Who to call right now",
      blocks: [
        placeholder(
          "Introduce the helpline list. The numbers come from helplines.ts and must each be checked by a person.",
        ),
      ],
    },
    {
      id: "if-a-client-may-be-at-risk",
      heading: "If a client may be at risk",
      blocks: [
        placeholder(
          "Describe what the listener does if a client may be at risk, including the rule for sending help resources and the refund reason HELP_RESOURCES_SENT.",
        ),
      ],
    },
  ],
};
