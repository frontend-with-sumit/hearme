import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/env", () => ({
  getEnv: () => ({ appBaseUrl: "https://hearme.test" }),
}));
vi.mock("@/legal/content", () => ({
  DOCUMENTS: [
    { slug: "terms", reviewed: true, lastUpdated: "2027-01-05" },
    { slug: "privacy", reviewed: false, lastUpdated: "2027-01-06" },
    { slug: "refunds", reviewed: true, lastUpdated: "2027-01-07" },
  ],
}));

import robots from "./robots";
import sitemap from "./sitemap";

/// The sitemap and robots files (spec 0005, AC-3).
describe("sitemap", () => {
  it("lists only reviewed documents, with their own last updated date", () => {
    expect(sitemap()).toEqual([
      { url: "https://hearme.test/terms", lastModified: "2027-01-05" },
      { url: "https://hearme.test/refunds", lastModified: "2027-01-07" },
    ]);
  });
});

describe("robots", () => {
  it("allows crawling and points at the sitemap", () => {
    expect(robots()).toEqual({
      rules: { userAgent: "*", allow: "/" },
      sitemap: "https://hearme.test/sitemap.xml",
    });
  });
});
