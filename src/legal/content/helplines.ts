import type { Helpline } from "./types";
import { placeholder } from "./snippets";

/// The emergency and helpline numbers shown on the crisis page, the booking
/// page and the confirmation email (spec 0005, AC-12). The numbers and the
/// "verified on" dates stay placeholders until a person checks each one, and
/// the launch guard blocks live payments until they do.
export const HELPLINES: readonly Helpline[] = [
  {
    label: "Emergency services",
    number: placeholder("The national emergency number"),
    verifiedOn: placeholder("The date this number was last checked"),
  },
  {
    label: "Mental health helpline",
    number: placeholder("A free mental health helpline number"),
    verifiedOn: placeholder("The date this number was last checked"),
  },
];
