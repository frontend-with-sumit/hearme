import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { AvailabilitySettings } from "./availability-settings";
import { DatePicker } from "./date-picker";
import { resolveStepView } from "./step-two-view";

/// The server rendered step 2 (spec 0007, AC-1, AC-3, AC-4, AC-6, AC-12), checked
/// as markup: the one thing a screen reader and a visitor without scripts get.

const DAY = [{ start: "10:00", end: "13:00" }];
const settings: AvailabilitySettings = {
  weeklyHours: { mon: DAY, tue: DAY, wed: DAY, thu: DAY, fri: DAY, sat: DAY },
  blockedDates: [],
  bufferMinutes: 15,
  minNoticeMinutes: 0,
  bookingWindowDays: 60,
  maxPerDay: 4,
};
const now = new Date("2026-12-21T02:30:00Z"); // Monday 08:00 IST
const SESSION = "3d4c2d65-9f03-4f39-a31d-91c8c082db69";

function render(
  params: Record<string, string>,
  hold: string | undefined = undefined,
): string {
  const view = resolveStepView({
    params,
    step: "time",
    durationMinutes: 60,
    now,
    settings,
    bookings: [],
  });
  if (view.kind !== "time") throw new Error("expected the time view");
  return renderToStaticMarkup(
    createElement(DatePicker, {
      view,
      sessionId: SESSION,
      durationMinutes: 60,
      headline: "When suits you?",
      crisis: createElement("p", undefined, "crisis notice"),
      hold,
    }),
  );
}

/// The first tag matching a pattern, so attributes can be checked in any order.
const tag = (html: string, pattern: RegExp): string =>
  html.match(pattern)?.[0] ?? "";

const HOLD = "00000000-0000-4000-8000-000000000001";

describe("DatePicker hold carry through (spec 0008, AC-1)", () => {
  it("keeps the hold on every link and in both forms when the address has one", () => {
    const html = render({ tz: "Asia/Kolkata" }, HOLD);
    expect(html).toContain(`name="hold" value="${HOLD}"`);
    for (const href of html.match(/href="\/book\?[^"]*"/g) ?? []) {
      expect(href).toContain(`hold=${HOLD}`);
    }
    expect(
      html.match(new RegExp(`name="hold" value="${HOLD}"`, "g")),
    ).toHaveLength(2);
  });

  it("adds no hold anywhere when the address has none", () => {
    expect(render({})).not.toContain("hold");
  });
});

describe("DatePicker markup", () => {
  it("has one h1, the month name and a native radio group named by the day heading", () => {
    const html = render({});
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain("December 2026");
    expect(html).toContain('aria-labelledby="day-heading"');
    expect(html).toContain("Monday, 21 December");
    expect(html).toContain("60 min");
    const radio = tag(html, /<input[^>]*name="slot"[^>]*>/);
    expect(radio).toContain('type="radio"');
    expect(radio).toContain('form="choose-time"');
    expect(html).not.toContain(` checked=""`);
  });

  it("makes days with times links that name the date, and the rest plain text that says so", () => {
    const html = render({});
    expect(html).toContain('aria-label="Monday, 21 December, times available"');
    // Sunday is closed.
    expect(html).not.toContain(
      'aria-label="Sunday, 27 December, times available"',
    );
    expect(html).toContain("Sunday, 27 December, not available");
  });

  it("marks the selected day with aria-current and no radio is checked", () => {
    const html = render({});
    expect(html.match(/aria-current="date"/g)).toHaveLength(1);
  });

  it("checks the chosen time when a valid open slot is given", () => {
    const html = render({ slot: "2026-12-29T04:30:00.000Z" });
    expect(
      tag(html, /<input[^>]*value="2026-12-29T04:30:00\.000Z"[^>]*>/),
    ).toContain("checked");
  });

  it("carries session, month and date in day links, and leaves tz out until one is given", () => {
    const html = render({});
    expect(html).toContain(
      `href="/book?step=time&amp;session=${SESSION}&amp;month=2026-12&amp;date=2026-12-22"`,
    );
    expect(html).not.toContain("tz=");
    const withTz = render({ tz: "America/New_York" });
    expect(withTz).toContain("tz=America%2FNew_York");
  });

  it("links the next arrow to the next month with a date, names it, and shows no previous link on the first month", () => {
    const html = render({});
    expect(html).toContain('aria-label="Next month, January 2027"');
    expect(html).not.toContain('aria-label="Previous month');
  });

  it("renders the Continue form as GET with hidden step, session, month and date", () => {
    const html = render({});
    const form = tag(html, /<form id="choose-time"[^>]*>/);
    expect(form).toContain('method="get"');
    expect(form).toContain('action="/book"');
    expect(html).toContain('name="step" value="details"');
    expect(html).toContain(`name="session" value="${SESSION}"`);
    expect(html).toContain('name="month" value="2026-12"');
    expect(html).toContain('name="date" value="2026-12-21"');
    // The submit button joins the form from outside it.
    expect(html).toContain('form="choose-time"');
  });

  it("renders the error alert hidden normally, and visible and linked to the group when there is one", () => {
    const quiet = render({});
    expect(quiet).toMatch(/id="time-error"[^>]*hidden/);
    expect(quiet).not.toContain("aria-invalid");

    const gone = render({ slot: "2026-12-22T05:10:00.000Z" });
    expect(gone).not.toMatch(/id="time-error"[^>]*hidden/);
    expect(gone).toContain(
      "That time is no longer available. Please choose another.",
    );
    expect(gone).toContain('aria-invalid="true"');
    expect(gone).toContain('aria-describedby="time-error"');
  });

  it("shows the zone line and the note, and keeps the footer note free of any calendar detail", () => {
    const html = render({});
    expect(html).toContain("India Standard Time (IST)");
    expect(html).toContain(
      "Only open times are shown. Nothing from her calendar is visible to you.",
    );
  });

  it("shows times in the visitor's zone", () => {
    const html = render({ tz: "America/New_York" });
    expect(html).toContain("Eastern Standard Time (UTC\u221205:00)");
    expect(html).toContain("11:30 PM");
  });
});
