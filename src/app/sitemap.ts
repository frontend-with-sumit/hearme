import type { MetadataRoute } from "next";

import { DOCUMENTS } from "@/legal/content";
import { getEnv } from "@/shared/env";

/// Lists only reviewed legal documents (spec 0005, AC-3): a page that carries
/// noindex must never appear here. `lastModified` is the document's own date.
export default function sitemap(): MetadataRoute.Sitemap {
  const base = getEnv().appBaseUrl;
  return DOCUMENTS.filter((document) => document.reviewed).map((document) => ({
    url: `${base}/${document.slug}`,
    lastModified: document.lastUpdated,
  }));
}
