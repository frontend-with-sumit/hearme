/// The one place every legal and positioning word lives (spec 0005, AC-1).
/// Kept free of Node only code so server components and the booking action can
/// both import it. The fingerprint code that needs Node's crypto is in
/// canonical.ts.

import { crisis } from "./crisis";
import { privacy } from "./privacy";
import { refunds } from "./refunds";
import { terms } from "./terms";
import type { DocumentSlug, LegalDocument } from "./types";

export { HELPLINES } from "./helplines";
export { OPERATOR } from "./operator";
export {
  CONSENT_VERSION,
  CONTACT_RETENTION_DAYS,
  NOTE_RETENTION_DAYS,
  REFUND_WINDOW_HOURS,
} from "./settings";
export { snippets } from "./snippets";
export * from "./types";

/// All four documents, in the order the footer and the sitemap list them.
export const DOCUMENTS: readonly LegalDocument[] = [
  terms,
  privacy,
  refunds,
  crisis,
];

/// The document for a slug. The slugs are a closed set, so this always finds one.
export function getDocument(slug: DocumentSlug): LegalDocument {
  const found = DOCUMENTS.find((document) => document.slug === slug);
  if (!found) {
    throw new Error(`No legal document with slug ${slug}`);
  }
  return found;
}
