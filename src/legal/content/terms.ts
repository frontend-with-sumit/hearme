import { placeholder } from "./snippets";
import type { LegalDocument } from "./types";

/// The Service terms (spec 0005). Structure only: every body block says what a
/// person must write, and none of it is legal text yet.
export const terms: LegalDocument = {
  slug: "terms",
  title: "Service terms",
  description:
    "What HearMe is and is not, who can book, and how booking and sessions work.",
  reviewed: false,
  lastUpdated: "2026-12-20",
  sections: [
    {
      id: "what-hearme-is",
      heading: "What HearMe is and is not",
      blocks: [
        placeholder(
          "Say what HearMe is: a private, supportive conversation with a listener. Say clearly what it is not, and that it is not for emergencies.",
        ),
      ],
    },
    {
      id: "who-may-book",
      heading: "Who may book",
      blocks: [placeholder("State that clients must be 18 or over.")],
    },
    {
      id: "booking-and-payment",
      heading: "Booking and payment",
      blocks: [
        placeholder(
          "Explain how a time is held, how payment works, and what happens if the payment does not arrive in time.",
        ),
      ],
    },
    {
      id: "the-session",
      heading: "The session",
      blocks: [
        placeholder(
          "Explain that sessions happen on Google Meet and are never recorded, and what to do if the video link does not work.",
        ),
      ],
    },
    {
      id: "cancellations-and-refunds",
      heading: "Cancellations and refunds",
      blocks: [
        placeholder("Summarise the rules and point to the Refund policy."),
      ],
    },
    {
      id: "help-resources",
      heading: "When we send help resources instead of a session",
      blocks: [
        placeholder(
          "Describe the listener's rule for sending help resources instead of holding a session, and how it relates to the refund reason HELP_RESOURCES_SENT.",
        ),
      ],
    },
    {
      id: "your-information",
      heading: "Your information",
      blocks: [
        placeholder("Summarise what is kept and point to the Privacy notice."),
      ],
    },
    {
      id: "limits-of-responsibility",
      heading: "Limits of responsibility",
      blocks: [
        placeholder("Set out what HearMe is and is not responsible for."),
      ],
    },
    {
      id: "changes-to-these-terms",
      heading: "Changes to these terms",
      blocks: [
        placeholder(
          "Explain how changes are announced and that a new version must be accepted again.",
        ),
      ],
    },
    {
      id: "governing-law-and-contact",
      heading: "Governing law and contact",
      blocks: [
        placeholder(
          "Name the governing law and say how to contact the operator.",
        ),
      ],
    },
  ],
};
