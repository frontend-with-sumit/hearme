import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { snippets } from "@/legal/content/snippets";
import { cn } from "@/lib/utils";

import { dayHeading, monthLabel, weekdayLetters } from "./calendar-view";
import { fillTokens } from "./fill-tokens";
import { bookHref, type StepView } from "./step-two-view";
import { TimeZoneLine } from "./time-zone-line";

export const TIME_FORM_ID = "choose-time";
export const TIME_ERROR_ID = "time-error";
export const TIME_FIELDSET_ID = "time-choice";
const DAY_HEADING_ID = "day-heading";

type TimeView = Extract<StepView, { kind: "time" }>;

export const alertText = (alert: TimeView["alert"]): string =>
  alert === "slotGone" ? snippets.slotGoneAlert : snippets.chooseTimeAlert;

const arrowClass =
  "bg-background text-foreground flex size-11 items-center justify-center rounded-full";

/// A month arrow: a link to the nearest month with an open date, or nothing
/// (not a link, hidden from screen readers) when there is none (spec 0007, AC-3).
function MonthArrow({
  direction,
  month,
  href,
}: {
  direction: "previous" | "next";
  month: string | undefined;
  href: string | undefined;
}) {
  const icon = direction === "previous" ? ChevronLeft : ChevronRight;
  if (!month || !href) {
    return (
      <span aria-hidden="true" className={cn(arrowClass, "opacity-40")}>
        <Icon icon={icon} size={18} />
      </span>
    );
  }
  const label =
    direction === "previous"
      ? snippets.monthPreviousLabel
      : snippets.monthNextLabel;
  return (
    <a
      href={href}
      aria-label={`${label}, ${monthLabel(month)}`}
      className={cn(arrowClass, "hover:bg-secondary")}
    >
      <Icon icon={icon} size={18} />
    </a>
  );
}

const dayBase =
  "flex min-h-11 min-w-11 flex-col items-center justify-center rounded-full text-[0.9375rem]";

/// Step 2 (spec 0007, AC-1, AC-3, AC-4, AC-6, AC-12): a month calendar of real
/// links, the chosen day's times as one native radio group, the zone line and the
/// footer. Server rendered from the address, so it works without scripts. The
/// radios and the Continue button sit outside the small hidden-field form and
/// join it with `form=`, so the zone form can be its own form.
export function DatePicker({
  view,
  sessionId,
  durationMinutes,
  headline,
  crisis,
  hold,
}: {
  view: TimeView;
  sessionId: string;
  durationMinutes: number;
  headline: string;
  crisis: ReactNode;
  /// The visitor's own hold token, carried through every link (spec 0008, AC-1).
  hold: string | undefined;
}) {
  const tz = view.tzGiven ? view.zone : undefined;
  const base = { step: "time", session: sessionId, tz, hold };
  const weekdays = weekdayLetters();
  const invalid = view.alert !== undefined;

  return (
    <>
      <form
        id={TIME_FORM_ID}
        method="get"
        action="/book"
        className="flex flex-1 flex-col"
      >
        <input type="hidden" name="step" value="details" />
        <input type="hidden" name="session" value={sessionId} />
        {tz ? <input type="hidden" name="tz" value={tz} /> : undefined}
        {hold ? <input type="hidden" name="hold" value={hold} /> : undefined}
        <input type="hidden" name="month" value={view.month} />
        <input type="hidden" name="date" value={view.date} />
      </form>
      <div className="flex flex-col gap-[18px] px-5 pt-1.5">
        {/* Always rendered, hidden until needed, so the script can show it. */}
        <Alert id={TIME_ERROR_ID} tone="danger" tabIndex={-1} hidden={!invalid}>
          <p data-choice-error-text>
            {view.alert ? alertText(view.alert) : snippets.chooseTimeAlert}
          </p>
        </Alert>
        <h1 className="text-heading-1 font-serif text-[2rem] leading-[1.1]">
          {headline}
        </h1>
        {crisis}

        <section
          aria-label={view.monthLabel}
          className="bg-card rounded-calendar flex flex-col gap-2.5 px-3 py-4 sm:p-4"
        >
          <div className="flex items-center justify-between">
            <MonthArrow
              direction="previous"
              month={view.previousMonth}
              href={
                view.previousMonth
                  ? bookHref({ ...base, month: view.previousMonth })
                  : undefined
              }
            />
            <h2 className="text-[1rem] font-semibold" aria-live="polite">
              {view.monthLabel}
            </h2>
            <MonthArrow
              direction="next"
              month={view.nextMonth}
              href={
                view.nextMonth
                  ? bookHref({ ...base, month: view.nextMonth })
                  : undefined
              }
            />
          </div>
          <div
            aria-hidden="true"
            className="text-muted-foreground grid grid-cols-7 text-center text-xs font-semibold"
          >
            {weekdays.map((letter, index) => (
              <span key={index}>{letter}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 justify-items-center gap-y-1">
            {view.grid.flat().map((cell) => {
              if (!cell.inMonth) {
                return (
                  <span
                    key={cell.date}
                    aria-hidden="true"
                    className={cn(dayBase, "text-inactive")}
                  >
                    {cell.day}
                  </span>
                );
              }
              const full = dayHeading(cell.date);
              if (!cell.available) {
                return (
                  <span
                    key={cell.date}
                    className={cn(
                      dayBase,
                      "text-inactive line-through decoration-1",
                    )}
                  >
                    <span aria-hidden="true">{cell.day}</span>
                    <span className="sr-only">
                      {fillTokens(snippets.dayUnavailableLabel, { date: full })}
                    </span>
                  </span>
                );
              }
              const selected = cell.date === view.date;
              return (
                <a
                  key={cell.date}
                  href={bookHref({
                    ...base,
                    month: view.month,
                    date: cell.date,
                  })}
                  aria-current={selected ? "date" : undefined}
                  aria-label={fillTokens(snippets.dayAvailableLabel, {
                    date: full,
                  })}
                  className={cn(
                    dayBase,
                    "gap-0.5 font-semibold",
                    selected
                      ? "bg-primary text-primary-foreground ring-primary ring-offset-card ring-2 ring-offset-2"
                      : "bg-card text-card-foreground hover:bg-secondary",
                  )}
                >
                  <span aria-hidden="true">{cell.day}</span>
                  {selected ? undefined : (
                    <span
                      aria-hidden="true"
                      className="bg-primary size-1 rounded-sm"
                    />
                  )}
                </a>
              );
            })}
          </div>
        </section>

        <div className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <h2 id={DAY_HEADING_ID} className="text-[1rem] font-semibold">
              {view.heading}
            </h2>
            <p className="text-muted-foreground text-[0.8125rem]">
              {fillTokens(snippets.sessionLengthShort, {
                minutes: durationMinutes,
              })}
            </p>
          </div>
          <fieldset
            id={TIME_FIELDSET_ID}
            aria-labelledby={DAY_HEADING_ID}
            aria-invalid={invalid ? true : undefined}
            aria-describedby={invalid ? TIME_ERROR_ID : undefined}
            className="grid min-w-0 grid-cols-3 gap-2"
          >
            {view.times.map((time) => (
              <label
                key={time.value}
                className="bg-card border-input rounded-control has-checked:border-primary has-checked:bg-secondary has-focus-visible:outline-ring flex min-h-12 cursor-pointer items-center justify-center border-[1.5px] px-1 text-center text-[0.9375rem] font-medium transition-colors duration-150 has-checked:border-2 has-checked:font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2"
              >
                <input
                  type="radio"
                  name="slot"
                  form={TIME_FORM_ID}
                  value={time.value}
                  defaultChecked={time.value === view.selected}
                  className="peer sr-only"
                />
                {time.label}
              </label>
            ))}
          </fieldset>
          <TimeZoneLine
            sessionId={sessionId}
            hold={hold}
            zone={view.zone}
            label={view.zoneLabel}
          />
        </div>
      </div>
      <div className="mt-auto flex flex-col gap-2.5 px-5 pt-3.5 pb-6">
        <Button type="submit" form={TIME_FORM_ID} size="lg" className="w-full">
          {snippets.continueButton}
        </Button>
        <p className="text-muted-foreground text-center text-[0.8125rem] leading-[1.45]">
          {snippets.stepTwoNote}
        </p>
      </div>
    </>
  );
}
