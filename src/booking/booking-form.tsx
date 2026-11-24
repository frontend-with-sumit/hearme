"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useMounted } from "@/hooks/use-mounted";
import { RadioCard, RadioCardGroup } from "@/components/ui/radio-card-group";

import { startBookingAction } from "./actions";

export type SlotOption = { value: string; label: string };

/// The single /book form (spec 0004, AC-1): pick a slot, give a name and email.
/// The time zone is read from the browser; the server validates it.
export function BookingForm({ slots }: { slots: SlotOption[] }) {
  const [state, formAction, pending] = useActionState(
    startBookingAction,
    undefined,
  );
  // Rendered as the input's value, not set into the DOM: React 19 resets
  // uncontrolled fields after every form action, which would put IST back after
  // a failed submit. The browser zone is only known once hydrated.
  const mounted = useMounted();
  const timeZone = mounted
    ? Intl.DateTimeFormat().resolvedOptions().timeZone
    : "Asia/Kolkata";

  const errors = state?.fieldErrors ?? {};

  return (
    <form action={formAction} className="flex w-full flex-col gap-6">
      {state?.message ? (
        <Alert tone="danger">{state.message}</Alert>
      ) : undefined}

      <fieldset className="flex flex-col gap-3">
        <legend className="text-label mb-3">Choose a time (IST)</legend>
        <RadioCardGroup name="slotStart" required aria-label="Available times">
          {slots.map((slot) => (
            <RadioCard
              key={slot.value}
              value={slot.value}
              title={slot.label}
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

      <Button type="submit" size="lg" loading={pending}>
        Continue to payment
      </Button>
    </form>
  );
}
