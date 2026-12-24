import { Alert, AlertTitle } from "@/components/ui/alert";

import { helplineViews } from "./crisis-text";
import { snippets } from "./content/snippets";

/// The crisis notice (spec 0005, AC-12): HearMe is not an emergency service,
/// and who to call instead. One server component, shown on /crisis, above the
/// /book form and beside the booking status. The same words go into the
/// confirmation email through `crisisText()`.
export function CrisisNotice() {
  return (
    <section aria-labelledby="crisis-notice-title">
      <Alert tone="info">
        <AlertTitle id="crisis-notice-title">
          {snippets.crisisNoticeTitle}
        </AlertTitle>
        <p>
          {snippets.notEmergency} {snippets.crisisHelpIntro}
        </p>
        <ul className="mt-1 flex flex-col gap-1">
          {helplineViews().map((helpline) => (
            <li key={helpline.label}>
              <span className="font-semibold">{helpline.label}:</span>{" "}
              {helpline.number}
              {helpline.verifiedOn
                ? ` (${snippets.helplineCheckedOn} ${helpline.verifiedOn})`
                : undefined}
            </li>
          ))}
        </ul>
      </Alert>
    </section>
  );
}
