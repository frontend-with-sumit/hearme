"use client";

import { startTransition, useActionState, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { snippets } from "@/legal/content/snippets";

import { startBookingAction } from "./actions";

const linkClass =
  "touch-target text-primary hover:text-primary-hover inline-flex min-h-11 items-center underline underline-offset-4";

/// The terms label with its two links (spec 0008, AC-3): the `{terms}` and
/// `{privacy}` tokens in the copy become links that open in a new tab.
function consentTermsLabel() {
  const link = (href: string, text: string) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={linkClass}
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

/// The placeholder step 3 form (spec 0004, AC-1; spec 0007, AC-7): give a name
/// and email and accept the terms (spec 0005, AC-5). The time was chosen on step
/// 2 and arrives fixed as `slotStart` (a UTC instant) with the validated
/// `timeZone`; the browser guesses nothing. `consentVersion` comes from the
/// server page so the browser never imports the legal documents. Items 11 and 12
/// replace this form.
export function BookingForm({
  slotStart,
  timeZone,
  consentVersion,
  sessionTypeId,
  holdToken,
}: {
  slotStart: string;
  timeZone: string;
  consentVersion: string;
  /// The session chosen on step 1 (spec 0006); the server reads the length and
  /// price from this row, so only the id goes in the form.
  sessionTypeId: string;
  /// The visitor's own hold, when they came back to change their details (spec 0008, AC-6).
  holdToken: string | undefined;
}) {
  const [state, formAction, pending] = useActionState(
    startBookingAction,
    undefined,
  );
  // Controlled, so a failed submit (a taken slot, say) does not untick the box.
  const [consentAge, setConsentAge] = useState(false);
  const [consentTerms, setConsentTerms] = useState(false);

  const errors = state?.fieldErrors ?? {};
  // Back to step 2 for the same session and zone, built from this form's own
  // hidden fields (spec 0007, AC-8).
  const chooseTimeHref = `/book?${new URLSearchParams({
    step: "time",
    session: sessionTypeId,
    tz: timeZone,
    ...(holdToken ? { hold: holdToken } : {}),
  }).toString()}`;
  const timeGone =
    state?.message === snippets.slotTakenError || errors.slotStart;

  return (
    <form
      // Not `action={formAction}`: React 19 resets the form after every action,
      // and the checkbox (Radix) unticks itself on that reset, as do the name,
      // email and chosen time. Submitting through a transition runs the same
      // action without the reset, so a visitor who forgot the box does not
      // retype everything (spec 0005, AC-5).
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="flex w-full flex-col gap-6"
    >
      {state?.message ? (
        <Alert tone="danger">
          <p>{state.message}</p>
          {timeGone ? (
            <a href={chooseTimeHref} className={linkClass}>
              {snippets.changeTimeLink}
            </a>
          ) : undefined}
        </Alert>
      ) : undefined}
      {errors.session ? (
        <Alert tone="danger">
          <p>{errors.session}</p>
          <a href="/book" className={linkClass}>
            {snippets.chooseAgainLink}
          </a>
        </Alert>
      ) : undefined}
      <input
        type="hidden"
        name="sessionTypeId"
        value={sessionTypeId}
        readOnly
      />

      <input type="hidden" name="slotStart" value={slotStart} readOnly />
      <input type="hidden" name="timeZone" value={timeZone} readOnly />
      {errors.slotStart ? (
        <Alert tone="danger">
          <p>{errors.slotStart}</p>
          <a href={chooseTimeHref} className={linkClass}>
            {snippets.changeTimeLink}
          </a>
        </Alert>
      ) : undefined}

      <Field label="Preferred name" error={errors.preferredName}>
        <Input
          name="preferredName"
          autoComplete="given-name"
          required
          maxLength={80}
        />
      </Field>
      <Field label="Email" error={errors.email}>
        <Input
          name="email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
        />
      </Field>
      {holdToken ? (
        <input type="hidden" name="holdToken" value={holdToken} />
      ) : undefined}
      <input
        type="hidden"
        name="consentVersion"
        value={consentVersion}
        readOnly
      />

      <div className="flex flex-col gap-1">
        <Checkbox
          name="consentAge"
          checked={consentAge}
          onCheckedChange={(checked) => setConsentAge(checked === true)}
          label={snippets.consentAgeLabel}
          invalid={Boolean(errors.consentAge)}
          aria-describedby={errors.consentAge ? "consent-age-error" : undefined}
        />
        {errors.consentAge ? (
          <p
            id="consent-age-error"
            role="alert"
            className="text-helper text-destructive"
          >
            {errors.consentAge}
          </p>
        ) : undefined}
      </div>

      <div className="flex flex-col gap-1">
        <Checkbox
          name="consentTerms"
          checked={consentTerms}
          onCheckedChange={(checked) => setConsentTerms(checked === true)}
          label={consentTermsLabel()}
          invalid={Boolean(errors.consentTerms)}
          aria-describedby={
            errors.consentTerms ? "consent-terms-error" : undefined
          }
        />
        {errors.consentTerms ? (
          <p
            id="consent-terms-error"
            role="alert"
            className="text-helper text-destructive"
          >
            {errors.consentTerms}
          </p>
        ) : undefined}
        {errors.consent ? (
          <p role="alert" className="text-helper text-destructive">
            {errors.consent}
          </p>
        ) : undefined}
      </div>

      <Button type="submit" size="lg" loading={pending}>
        Continue to payment
      </Button>
    </form>
  );
}
