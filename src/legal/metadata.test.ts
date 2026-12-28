import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ reviewed: false }));

vi.mock("@/shared/env", () => ({
  getEnv: () => ({ appBaseUrl: "https://hearme.test" }),
}));
vi.mock("./content", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./content")>();
  return {
    ...actual,
    getDocument: (slug: Parameters<typeof actual.getDocument>[0]) => ({
      ...actual.getDocument(slug),
      reviewed: state.reviewed,
    }),
  };
});

import { legalMetadata } from "./metadata";

/// Page metadata for the legal pages (spec 0005, AC-3, AC-16).
describe("legalMetadata", () => {
  beforeEach(() => {
    state.reviewed = false;
  });

  it("uses the document's own title and description", () => {
    const meta = legalMetadata("terms");
    expect(meta.title).toBe("Service terms · HearMe");
    expect(meta.description).toMatch(/what HearMe is and is not/i);
  });

  it("builds the canonical link from APP_BASE_URL and the slug", () => {
    expect(legalMetadata("privacy").alternates?.canonical).toBe(
      "https://hearme.test/privacy",
    );
  });

  it("marks an unreviewed document noindex", () => {
    expect(legalMetadata("refunds").robots).toEqual({
      index: false,
      follow: true,
    });
  });

  it("lets a reviewed document be indexed", () => {
    state.reviewed = true;
    expect(legalMetadata("refunds").robots).toEqual({
      index: true,
      follow: true,
    });
  });
});
