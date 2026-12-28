import { HELPLINES } from "./content/helplines";
import { snippets } from "./content/snippets";
import { isPlaceholder, type Fillable, type Helpline } from "./content/types";

/// What to show for each helpline, with placeholders turned into plain words
/// (spec 0005, AC-12). Shared by the notice component and the email text, so
/// the two can never list different numbers.
export type HelplineView = {
  label: string;
  number: string;
  /// The `YYYY-MM-DD` date a person last checked it, or undefined while it is a
  /// placeholder.
  verifiedOn: string | undefined;
};

const shown = (value: Fillable): string =>
  isPlaceholder(value) ? snippets.helplinePlaceholder : value;

export function helplineViews(
  helplines: readonly Helpline[] = HELPLINES,
): HelplineView[] {
  return helplines.map((helpline) => ({
    label: shown(helpline.label),
    number: shown(helpline.number),
    verifiedOn: isPlaceholder(helpline.verifiedOn)
      ? undefined
      : helpline.verifiedOn,
  }));
}

/// The crisis notice as plain text for the confirmation email: the "not an
/// emergency service" sentence, the introduction, then one line per helpline.
/// Pure, so the same input gives the same email on a retry.
export function crisisText(helplines: readonly Helpline[] = HELPLINES): string {
  const lines = helplineViews(helplines).map(
    (h) =>
      `- ${h.label}: ${h.number}${h.verifiedOn ? ` (${snippets.helplineCheckedOn} ${h.verifiedOn})` : ""}`,
  );
  return [snippets.notEmergency, snippets.crisisHelpIntro, ...lines].join("\n");
}
