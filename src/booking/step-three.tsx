import { CalendarDays } from "lucide-react";

import { Icon } from "@/components/ui/icon";
import { snippets } from "@/legal/content/snippets";
import { CrisisNotice } from "@/legal/crisis-notice";

import { BookingForm } from "./booking-form";
import { BookingShell } from "./booking-shell";
import type { BookableSession } from "./book-view";
import { fillTokens } from "./fill-tokens";
import { bookHref, type StepView } from "./step-two-view";
import { summaryLines } from "./summary-line";

/// Step 3 (spec 0008, AC-1): the shell, the heading, the summary pill with the
/// chosen time and the details form. Server rendered; the form is the one client part.
export function StepThree({
  step,
  session,
  hold,
  consentVersion,
}: {
  step: Extract<StepView, { kind: "details" }>;
  session: BookableSession;
  hold: string | undefined;
  /// Read on the server by the page, so the browser never imports the legal text.
  consentVersion: string;
}) {
  const slot = step.slot.toISOString();
  const lines = summaryLines(step.slot, session.durationMinutes, step.zone);
  const minutes = session.durationMinutes;
  return (
    <BookingShell
      step={3}
      backHref={bookHref({
        step: "time",
        session: session.id,
        tz: step.zone,
        slot,
        hold,
      })}
    >
      <BookingForm
        slotStart={slot}
        timeZone={step.zone}
        consentVersion={consentVersion}
        sessionTypeId={session.id}
        holdToken={hold}
        intro={
          <div className="flex flex-col gap-2.5">
            <h1 className="text-heading-1 font-serif text-[2rem] leading-[1.1]">
              {snippets.detailsStepHeading}
            </h1>
            <p className="bg-secondary text-secondary-foreground rounded-card flex items-start gap-2.5 px-3.5 py-3 text-[0.875rem] font-medium">
              <Icon icon={CalendarDays} size={18} className="mt-px" />
              <span className="flex flex-col gap-0.5">
                <span>
                  {fillTokens(snippets.detailsSummary, {
                    when: lines.primary,
                    minutes,
                  })}
                </span>
                {lines.ist ? (
                  <span className="text-muted-foreground">
                    {fillTokens(snippets.detailsSummaryIst, {
                      when: lines.ist.replace(/ IST$/, ""),
                    })}
                  </span>
                ) : undefined}
              </span>
            </p>
          </div>
        }
      />
      <div className="px-5 pb-6">
        <CrisisNotice />
      </div>
    </BookingShell>
  );
}
