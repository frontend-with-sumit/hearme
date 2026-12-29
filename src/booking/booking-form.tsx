"use client";

import { Plus } from "lucide-react";
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  type ReactNode,
} from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { NativeCheckbox } from "@/components/ui/native-checkbox";
import { Textarea } from "@/components/ui/textarea";
import { snippets } from "@/legal/content/snippets";

import { startBookingAction } from "./actions";
import { NOTE_MAX } from "./details-input";

const linkClass =
  "touch-target text-primary hover:text-primary-hover inline-flex min-h-11 items-center underline underline-offset-4";

/// Where each error lives, in the order the page shows them, so the summary can
/// name the first problem and link straight to it (spec 0008, AC-12).
const FIELD_ORDER = [
  ["preferredName", "details-name"],
  ["email", "details-email"],
  ["phone", "details-phone"],
  ["note", "details-note"],
  ["consentAge", "details-consent-age"],
  ["consentTerms", "details-consent-terms"],
  ["consent", "details-consent-terms"],
] as const;

/// The terms label with its two links (spec 0008, AC-3): the `{terms}` and
/// `{privacy}` tokens in the copy become links that open in a new tab.
function consentTermsLabel() {
  const link = (href: string, text: string) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-primary hover:text-primary-hover underline underline-offset-4"
      onClick={(event) => event.stopPropagation()}
    >
      {text}
      <span className="sr-only"> {snippets.opensInNewTab}</span>
    </a>
  );
  return snippets.consentTermsLabel
    .split(/(\{terms\}|\{privacy\})/)
    .map((part, index) =>
      part === "{terms}" ? (
        <span key={index}>{link("/terms", snippets.consentTermsLink)}</span>
      ) : part === "{privacy}" ? (
        <span key={index}>{link("/privacy", snippets.consentPrivacyLink)}</span>
      ) : (
        part
      ),
    );
}

/// Step 3 (spec 0008, AC-1 to AC-3, AC-9, AC-12): name, email, an optional phone
/// and note, two consent boxes and the footer button, built to the Figma frame.
/// It is a plain form post to the server action (`action`), the boxes are native
/// checkboxes and the errors render on the server first, so it works with
/// scripts off; what was typed comes back in the action result. With scripts it
/// submits through a transition instead (React resets an uncontrolled form after
/// an `action`, which would wipe what the visitor typed), moves focus to the
/// error message, and shows a pending button. `consentVersion` comes from the
/// server page so the browser never imports the legal documents.
export function BookingForm({
  slotStart,
  timeZone,
  consentVersion,
  sessionTypeId,
  holdToken,
  intro,
}: {
  slotStart: string;
  timeZone: string;
  consentVersion: string;
  /// The session chosen on step 1 (spec 0006); the server reads the length and
  /// price from this row, so only the id goes in the form.
  sessionTypeId: string;
  /// The visitor's own hold, when they came back to change their details.
  holdToken: string | undefined;
  /// The heading and the summary pill, which the server page builds.
  intro: ReactNode;
}) {
  const [state, formAction, pending] = useActionState(
    startBookingAction,
    undefined,
  );
  const alertRef = useRef<HTMLDivElement>(null);
  const errors = state?.fieldErrors ?? {};
  const values = state?.values;

  // Back to step 2 for the same session and zone, built from this form's own
  // hidden fields (spec 0007, AC-8).
  const chooseTimeHref = `/book?${new URLSearchParams({
    step: "time",
    session: sessionTypeId,
    tz: timeZone,
    slot: slotStart,
    ...(holdToken ? { hold: holdToken } : {}),
  }).toString()}`;
  const timeGone =
    state?.message === snippets.slotTakenError || errors.slotStart;
  const firstProblem = FIELD_ORDER.find(([name]) => errors[name]);
  const hasProblem =
    Boolean(state?.message) || Boolean(firstProblem) || Boolean(errors.session);

  // An invalid submit moves focus to the message that names the first problem.
  useEffect(() => {
    if (state && hasProblem) alertRef.current?.focus();
  }, [state, hasProblem]);

  const required = <span className="sr-only">, {snippets.requiredWord}</span>;

  return (
    <form
      action={formAction}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="flex flex-1 flex-col"
    >
      <div className="flex flex-col gap-[22px] px-5 pt-1.5">
        {hasProblem ? (
          <Alert tone="danger" tabIndex={-1} ref={alertRef}>
            <p>
              {state?.message ??
                (firstProblem ? snippets.detailsErrorSummary : undefined) ??
                errors.session}
            </p>
            {!state?.message && firstProblem ? (
              <a href={`#${firstProblem[1]}`} className={linkClass}>
                {errors[firstProblem[0]]}
              </a>
            ) : undefined}
            {timeGone ? (
              <a href={chooseTimeHref} className={linkClass}>
                {snippets.changeTimeLink}
              </a>
            ) : undefined}
            {errors.session ? (
              <a href="/book" className={linkClass}>
                {snippets.chooseAgainLink}
              </a>
            ) : undefined}
          </Alert>
        ) : undefined}

        {intro}

        <input
          type="hidden"
          name="sessionTypeId"
          value={sessionTypeId}
          readOnly
        />
        <input type="hidden" name="slotStart" value={slotStart} readOnly />
        <input type="hidden" name="timeZone" value={timeZone} readOnly />
        <input
          type="hidden"
          name="consentVersion"
          value={consentVersion}
          readOnly
        />
        {holdToken ? (
          <input type="hidden" name="holdToken" value={holdToken} readOnly />
        ) : undefined}

        <Field
          label={
            <>
              {snippets.nameLabel}
              {required}
            </>
          }
          helper={snippets.nameHelp}
          error={errors.preferredName}
        >
          <Input
            id="details-name"
            name="preferredName"
            autoComplete="given-name"
            aria-required="true"
            defaultValue={values?.preferredName}
          />
        </Field>

        <Field
          label={
            <>
              {snippets.emailLabel}
              {required}
            </>
          }
          helper={snippets.emailHelp}
          error={errors.email}
        >
          <Input
            id="details-email"
            name="email"
            type="email"
            autoComplete="email"
            aria-required="true"
            defaultValue={values?.email}
          />
        </Field>

        <details
          open={Boolean(values?.phone || errors.phone)}
          className="group flex flex-col gap-2"
        >
          <summary className="text-primary touch-target flex min-h-11 cursor-pointer list-none items-center justify-between text-[0.9375rem] font-semibold [&::-webkit-details-marker]:hidden">
            {snippets.phoneDisclosure}
            <Icon
              icon={Plus}
              size={18}
              className="transition-transform duration-150 group-open:rotate-45"
            />
          </summary>
          <Field label={snippets.phoneLabel} optional error={errors.phone}>
            <Input
              id="details-phone"
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              defaultValue={values?.phone}
            />
          </Field>
        </details>

        <div className="flex flex-col gap-2">
          <Field label={snippets.noteLabel} error={errors.note}>
            <Textarea
              id="details-note"
              name="note"
              showCount
              countLimit={NOTE_MAX}
              aria-describedby="details-note-warning"
              defaultValue={values?.note}
            />
          </Field>
          <Alert tone="warning" id="details-note-warning">
            <p>{snippets.noteWarning}</p>
          </Alert>
        </div>

        <div className="flex flex-col gap-1">
          <NativeCheckbox
            id="details-consent-age"
            name="consentAge"
            label={snippets.consentAgeLabel}
            defaultChecked={values?.consentAge}
            invalid={Boolean(errors.consentAge)}
            aria-describedby={
              errors.consentAge ? "consent-age-error" : undefined
            }
          />
          {errors.consentAge ? (
            <p id="consent-age-error" className="text-helper text-destructive">
              {errors.consentAge}
            </p>
          ) : undefined}
          <NativeCheckbox
            id="details-consent-terms"
            name="consentTerms"
            label={consentTermsLabel()}
            defaultChecked={values?.consentTerms}
            invalid={Boolean(errors.consentTerms || errors.consent)}
            aria-describedby={
              errors.consentTerms || errors.consent
                ? "consent-terms-error"
                : undefined
            }
          />
          {errors.consentTerms || errors.consent ? (
            <p
              id="consent-terms-error"
              className="text-helper text-destructive"
            >
              {errors.consentTerms ?? errors.consent}
            </p>
          ) : undefined}
        </div>
      </div>

      <div className="mt-auto px-5 pt-3.5 pb-6">
        <Button type="submit" size="lg" className="w-full" loading={pending}>
          {snippets.detailsSubmit}
        </Button>
      </div>
    </form>
  );
}
