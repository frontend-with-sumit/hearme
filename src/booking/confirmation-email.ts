/// The plain confirmation email (spec 0004, AC-12). A pure string template over
/// stored values: same input, same output, which Resend's idempotency needs on a
/// retry. Never includes a note, a name or any other personal field. It carries
/// the crisis notice and a link to the Service terms (spec 0005, AC-12).

import { snippets } from "../legal/content/snippets";
import { crisisText } from "../legal/crisis-text";

export type ConfirmationEmailInput = {
  startsAt: Date;
  /// The booking's own IANA zone.
  timeZone: string;
  meetLink: string | undefined;
  statusUrl: string;
  /// The absolute link to the Service terms page.
  termsUrl: string;
};

const format = (timeZone: string, date: Date) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);

/// Renders the subject and text body.
export function renderConfirmationEmail(input: ConfirmationEmailInput): {
  subject: string;
  text: string;
} {
  const lines = [
    "Your HearMe session is booked.",
    "",
    `When (IST): ${format("Asia/Kolkata", input.startsAt)}`,
    ...(input.timeZone === "Asia/Kolkata"
      ? []
      : [`When (your time): ${format(input.timeZone, input.startsAt)}`]),
    "",
    input.meetLink
      ? `Join on Google Meet: ${input.meetLink}`
      : "Your video link is not ready yet. We will send it before your session.",
    `Booking status: ${input.statusUrl}`,
    "",
    crisisText(),
    "",
    `${snippets.termsLinkIntro} ${input.termsUrl}`,
  ];
  return {
    subject: "Your HearMe session is confirmed",
    text: lines.join("\n"),
  };
}
