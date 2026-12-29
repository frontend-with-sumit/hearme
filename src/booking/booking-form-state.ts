/// What the visitor typed, kept through a failed submit (spec 0008, AC-9).
export type FormValues = {
  preferredName: string;
  email: string;
  phone: string;
  note: string;
  consentAge: boolean;
  consentTerms: boolean;
};

/// What the /book form shows after a submit that did not succeed.
export type BookingFormState =
  | {
      message?: string;
      fieldErrors?: Record<string, string>;
      values?: FormValues;
    }
  | undefined;
