import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TimeZoneLine } from "./time-zone-line";

/// The zone line's native `<details>` form (spec 0007, AC-4): works without
/// scripts, keeps the session, and offers every zone.

const SESSION = "3d4c2d65-9f03-4f39-a31d-91c8c082db69";
const render = (zone: string) =>
  renderToStaticMarkup(
    createElement(TimeZoneLine, {
      sessionId: SESSION,
      hold: undefined,
      zone,
      label: "India Standard Time (IST)",
    }),
  );

describe("TimeZoneLine", () => {
  it("shows the label and a Change summary inside a native details element", () => {
    const html = render("Asia/Kolkata");
    expect(html).toContain("<details");
    expect(html).toContain("<summary");
    expect(html).toContain("India Standard Time (IST)");
    expect(html).toContain("Change");
  });

  it("submits with GET to /book carrying step and session only, so month, date and slot drop", () => {
    const html = render("Asia/Kolkata");
    expect(html).toContain('method="get"');
    expect(html).toContain('action="/book"');
    expect(html).toContain('name="step" value="time"');
    expect(html).toContain(`name="session" value="${SESSION}"`);
    expect(html).not.toContain('name="month"');
    expect(html).not.toContain('name="date"');
    expect(html).not.toContain('name="slot"');
    expect(html).toContain("Update");
  });

  it("names the select for screen readers and preselects the current zone", () => {
    const html = render("Pacific/Auckland");
    expect(html).toContain('for="zone-select"');
    expect(html).toContain("Your time zone");
    expect(html).toMatch(/<option value="Pacific\/Auckland" selected/);
  });

  it("still lists a zone the canonical list lacks, such as an older name", () => {
    expect(render("Asia/Calcutta")).toContain('value="Asia/Calcutta"');
  });
});
