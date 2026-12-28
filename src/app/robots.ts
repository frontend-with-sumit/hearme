import type { MetadataRoute } from "next";

import { getEnv } from "@/shared/env";

/// Allows crawling and points at the sitemap (spec 0005, AC-3). No admin host
/// exists yet, so there is no host rule; the admin feature adds one.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: `${getEnv().appBaseUrl}/sitemap.xml`,
  };
}
