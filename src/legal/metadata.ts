import type { Metadata } from "next";

import { getEnv } from "@/shared/env";

import { getDocument } from "./content";
import type { DocumentSlug } from "./content/types";

/// Page metadata for a legal document (spec 0005, AC-3): its own title and
/// description, a canonical link built from APP_BASE_URL, and noindex until a
/// person has marked the document reviewed.
export function legalMetadata(slug: DocumentSlug): Metadata {
  const document = getDocument(slug);
  return {
    title: `${document.title} · HearMe`,
    description: document.description,
    alternates: { canonical: `${getEnv().appBaseUrl}/${slug}` },
    robots: document.reviewed
      ? { index: true, follow: true }
      : { index: false, follow: true },
  };
}
