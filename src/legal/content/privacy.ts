import { CONTACT_RETENTION_DAYS, NOTE_RETENTION_DAYS } from "./settings";
import { placeholder } from "./snippets";
import type { LegalDocument } from "./types";

/// The Privacy notice (spec 0005). Structure only. The retention days are read
/// from settings.ts so the notice and the deletion jobs share one number.
export const privacy: LegalDocument = {
  slug: "privacy",
  title: "Privacy notice",
  description:
    "What HearMe collects, why, how long it is kept, who handles it, and your rights.",
  reviewed: false,
  lastUpdated: "2026-12-20",
  sections: [
    {
      id: "who-we-are",
      heading: "Who we are",
      blocks: [
        placeholder(
          "Name the operator as the data fiduciary, using the operator details.",
        ),
      ],
    },
    {
      id: "what-we-collect",
      heading: "What we collect and why",
      blocks: [
        placeholder(
          "List the preferred name, email address, optional note and payment reference, and the reason for each.",
        ),
      ],
    },
    {
      id: "how-long-we-keep-it",
      heading: "How long we keep it",
      blocks: [
        placeholder(
          `State that contact details are kept for ${CONTACT_RETENTION_DAYS} days and an optional note for ${NOTE_RETENTION_DAYS} days.`,
        ),
      ],
    },
    {
      id: "who-handles-it",
      heading: "Who handles it for us",
      blocks: [
        placeholder(
          "Name Razorpay, Google, Resend, Neon and Vercel, what each one handles, and that some process data outside India.",
        ),
      ],
    },
    {
      id: "your-rights",
      heading: "Your rights",
      blocks: [
        placeholder(
          "Explain the right to see, correct and delete your data, and give the grievance contact.",
        ),
      ],
    },
    {
      id: "cookies-and-tracking",
      heading: "Cookies and tracking",
      blocks: [
        placeholder(
          "State what is and is not used. The legal pages set no cookie and load no third party script.",
        ),
      ],
    },
    {
      id: "people-under-18",
      heading: "People under 18",
      blocks: [
        placeholder("Explain that HearMe is for people aged 18 and over."),
      ],
    },
    {
      id: "changes-to-this-notice",
      heading: "Changes to this notice",
      blocks: [placeholder("Explain how changes are announced.")],
    },
  ],
};
