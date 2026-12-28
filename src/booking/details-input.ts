import { z } from "zod";

/// The pure rules for the step 3 details (spec 0008, AC-2). One place counts
/// characters, cleans the phone and normalises the note, so the server schema,
/// the live counter and the tests can never disagree.

export const NAME_MAX = 80;
export const EMAIL_MAX = 254;
export const NOTE_MAX = 280;

/// Counts Unicode characters (code points), not UTF-16 units, so an emoji is one.
export const countCharacters = (value: string): number =>
  Array.from(value).length;

/// A form post sends line breaks as CRLF; count and store every one as a single LF.
export const normalizeText = (value: string): string =>
  value.replace(/\r\n?/g, "\n").trim();

const PHONE_SEPARATORS = /[\s\-.()]/g;
const PHONE_SHAPE = /^\+?[0-9]{7,15}$/;

/// Strips spaces, dashes, dots and brackets, then accepts an optional leading
/// plus and 7 to 15 ASCII digits. Returns the cleaned value, or undefined when
/// it is not a phone number. An empty input is "nothing given", not an error.
export function cleanPhone(value: string): string | undefined {
  const cleaned = value.replace(PHONE_SEPARATORS, "");
  return PHONE_SHAPE.test(cleaned) ? cleaned : undefined;
}

/// Draft copy, moved into src/legal/content/snippets.ts with the consent version
/// bump in build slice 3 (spec 0008, AC-11).
const messages = {
  nameRequired: "Enter the name you would like to be called",
  nameTooLong: `Use ${NAME_MAX} characters or fewer`,
  emailTooLong: `Use ${EMAIL_MAX} characters or fewer`,
  emailInvalid: "Enter a valid email address",
  phoneInvalid:
    "Enter a phone number with 7 to 15 digits, like +91 98765 43210",
  noteTooLong: `Use ${NOTE_MAX} characters or fewer`,
} as const;

/// The name, email, phone and note fields of the step 3 form. The phone and note
/// come out as the value to store, or undefined when left empty (stored as null).
export const detailsFields = {
  preferredName: z
    .string()
    .transform(normalizeText)
    .pipe(
      z
        .string()
        .refine((value) => value !== "", messages.nameRequired)
        .refine((value) => countCharacters(value) <= NAME_MAX, {
          message: messages.nameTooLong,
        }),
    ),
  email: z
    .string()
    .trim()
    .refine((value) => value.length <= EMAIL_MAX, messages.emailTooLong)
    .pipe(z.email(messages.emailInvalid)),
  phone: z
    .string()
    .default("")
    .transform((value) => value.trim())
    .pipe(
      z
        .string()
        .refine((value) => value === "" || cleanPhone(value) !== undefined, {
          message: messages.phoneInvalid,
        }),
    )
    .transform((value) => (value === "" ? undefined : cleanPhone(value))),
  note: z
    .string()
    .default("")
    .transform(normalizeText)
    .pipe(
      z.string().refine((value) => countCharacters(value) <= NOTE_MAX, {
        message: messages.noteTooLong,
      }),
    )
    .transform((value) => (value === "" ? undefined : value)),
};
