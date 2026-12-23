"use client";

import { startTransition, useActionState, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useMounted } from "@/hooks/use-mounted";
import { snippets } from "@/legal/content/snippets";
import { RadioCard, RadioCardGroup } from "@/components/ui/radio-card-group";

import { startBookingAction } from "./actions";

/// `endsAt` is the slot's end as an ISO time. It is shown nowhere; it goes on the
/// card as `data-ends-at` so the e2e run can check the length follows the chosen
/// session (spec 0006, AC-12).
export type SlotOption = { value: string; label: string; endsAt: string };

const linkClass =
  "touch-target text-primary hover:text-primary-hover inline-flex min-h-11 items-center underline underline-offset-4";

/// The single /book form (spec 0004, AC-1): pick a slot, give a name and email,
/// and accept the terms (spec 0005, AC-5). The time zone is read from the
/// browser; the server validates it. `consentVersion` comes from the server page
/// so the browser never imports the legal documents.
export function BookingForm({
  slots,
  consentVersion,
  sessionTypeId,
}: {
  slots: SlotOption[];
  consentVersion: string;
  /// The session chosen on step 1 (spec 0006); the server reads the length and
  /// price from this row, so only the id goes in the form.
  sessionTypeId: string;
}) {
  const [state, formAction, pending] = useActionState(
    startBookingAction,
    undefined,
  );
  // Rendered as the input's value, not set into the DOM, because the browser
  // zone is only known once hydrated.
  const mounted = useMounted();
  // Controlled, so a failed submit (a taken slot, say) does not untick the box.
  const [consent, setConsent] = useState(false);
  const timeZone = mounted
    ? Intl.DateTimeFormat().resolvedOptions().timeZone
    : "Asia/Kolkata";

  const errors = state?.fieldErrors ?? {};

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
        <Alert tone="danger">{state.message}</Alert>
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

      <fieldset className="flex flex-col gap-3">
        <legend className="text-label mb-3">Choose a time (IST)</legend>
        <RadioCardGroup name="slotStart" required aria-label="Available times">
          {slots.map((slot) => (
            <RadioCard
              key={slot.value}
              value={slot.value}
              title={slot.label}
              data-ends-at={slot.endsAt}
              aria-invalid={errors.slotStart ? true : undefined}
            />
          ))}
        </RadioCardGroup>
        {errors.slotStart ? (
          <p role="alert" className="text-helper text-destructive">
            {errors.slotStart}
          </p>
        ) : undefined}
      </fieldset>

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
      <input type="hidden" name="timeZone" value={timeZone} readOnly />
      <input
        type="hidden"
        name="consentVersion"
        value={consentVersion}
        readOnly
      />

      <div className="flex flex-col gap-1">
        <Checkbox
          name="consent"
          checked={consent}
          onCheckedChange={(checked) => setConsent(checked === true)}
          label={snippets.consentLabel}
          invalid={Boolean(errors.consent)}
          aria-describedby={errors.consent ? "consent-error" : undefined}
        />
        {errors.consent ? (
          <p
            id="consent-error"
            role="alert"
            className="text-helper text-destructive"
          >
            {errors.consent}
          </p>
        ) : undefined}
        <p className="text-helper text-muted-foreground flex flex-wrap items-center gap-x-4">
          <span>{snippets.consentReadIntro}</span>
          <a
            href="/terms"
            target="_blank"
            rel="noopener noreferrer"
            className={linkClass}
          >
            {snippets.consentTermsLink} {snippets.opensInNewTab}
          </a>
          <a
            href="/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className={linkClass}
          >
            {snippets.consentPrivacyLink} {snippets.opensInNewTab}
          </a>
        </p>
      </div>

      <Button type="submit" size="lg" loading={pending}>
        Continue to payment
      </Button>
    </form>
  );
}
