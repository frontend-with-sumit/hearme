import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { snippets } from "@/legal/content/snippets";

/// The /book page when nothing can be booked (spec 0006, AC-10): a calm message
/// and the crisis notice, an error in the log for the owner, and no 500. The
/// page is an async server component, so the test calls it and renders what it
/// returns. Only the two true boundaries are stubbed: the database and the log.

const { findMany, logError } = vi.hoisted(() => ({
  findMany: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/server", () => ({ connection: () => Promise.resolve() }));
vi.mock("@/shared/db", () => ({
  getDb: () => ({ sessionType: { findMany } }),
}));
vi.mock("@/shared/logger", () => ({
  log: { error: logError, info: vi.fn(), warn: vi.fn() },
}));

import BookPage from "./page";

type Component = (props: Record<string, unknown>) => Promise<ReactElement>;

/// `BookPage` returns the async `BookContent` element; run it, then render.
async function renderBook(
  searchParams: Record<string, string | string[] | undefined>,
): Promise<string> {
  const outer = BookPage({
    searchParams: Promise.resolve(searchParams),
  } as never) as ReactElement<Record<string, unknown>>;
  const inner = await (outer.type as Component)(outer.props);
  return renderToStaticMarkup(inner);
}

describe("/book with no bookable session (AC-10)", () => {
  beforeEach(() => {
    findMany.mockReset();
    logError.mockReset();
    findMany.mockResolvedValue([]);
  });

  it("shows the calm closed message under the page heading instead of failing", async () => {
    const html = await renderBook({});

    expect(html).toContain(snippets.bookStepTimeHeading);
    expect(html).toContain(snippets.bookingClosed);
  });

  it("still shows the crisis notice", async () => {
    const html = await renderBook({});

    expect(html).toContain(snippets.crisisNoticeTitle);
    expect(html).toContain(snippets.notEmergency);
  });

  it("logs one error so the owner finds out", async () => {
    await renderBook({});

    expect(logError).toHaveBeenCalledTimes(1);
  });

  it("offers no choice and no way forward, whatever the address says", async () => {
    for (const params of [
      {},
      { step: "time", session: "11111111-1111-4111-8111-111111111111" },
      { session: "not-a-uuid" },
    ]) {
      const html = await renderBook(params);

      expect(html, JSON.stringify(params)).not.toContain('type="radio"');
      expect(html, JSON.stringify(params)).not.toContain("<form");
      expect(html, JSON.stringify(params)).toContain(snippets.bookingClosed);
    }
  });

  it("asks the database only for bookable sessions", async () => {
    await renderBook({});

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isBookable: true } }),
    );
  });
});
