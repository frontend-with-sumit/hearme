/// The shapes of everything a visitor reads on a legal page, in a form, in the
/// footer or in an email (spec 0005, AC-1). Plain data, no behaviour, so the
/// module can be fingerprinted and checked by tests.

/// Something a person must still write or verify. The launch guard looks for
/// this shape, so a placeholder can never go live by accident.
export type Placeholder = { kind: "placeholder"; note: string };

/// A value a person has filled in, or a placeholder that says what is missing.
export type Fillable = string | Placeholder;

export type Block =
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: readonly string[] }
  | Placeholder;

export type Section = {
  /// The anchor id for the heading, unique within its document.
  id: string;
  heading: string;
  blocks: readonly Block[];
};

export const DOCUMENT_SLUGS = [
  "terms",
  "privacy",
  "refunds",
  "crisis",
] as const;
export type DocumentSlug = (typeof DOCUMENT_SLUGS)[number];

export type LegalDocument = {
  slug: DocumentSlug;
  title: string;
  /// The page description for search results and sharing.
  description: string;
  /// True only after a person has read and approved the whole document.
  reviewed: boolean;
  /// `YYYY-MM-DD`, shown on the page and used as the sitemap's `lastModified`.
  lastUpdated: string;
  sections: readonly Section[];
};

/// Who runs the service, as the privacy notice and terms must name them.
export type OperatorDetails = {
  legalName: Fillable;
  address: Fillable;
  contactEmail: Fillable;
  grievanceContact: Fillable;
};

/// One emergency or helpline entry, each part a value or a placeholder.
export type Helpline = {
  label: Fillable;
  number: Fillable;
  /// The date a person last checked that the number still works.
  verifiedOn: Fillable;
};

export const isPlaceholder = (value: unknown): value is Placeholder =>
  typeof value === "object" &&
  value !== null &&
  (value as { kind?: unknown }).kind === "placeholder";
