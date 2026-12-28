/// What the /book form shows after a submit that did not succeed.
export type BookingFormState =
  | {
      message?: string;
      fieldErrors?: Record<string, string>;
    }
  | undefined;
