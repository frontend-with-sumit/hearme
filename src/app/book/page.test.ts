import { renderToStaticMarkup } from "react-dom/server";
import { createElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { snippets } from "@/legal/content/snippets";

/// The /book page when nothing can be booked (spec 0006, AC-10): a calm message
/// and the crisis notice, an error in the log for the owner, and no 500. The
/// page is an async server component, so the test calls it and renders what it
/// returns. Only the two true boundaries are stubbed: the database and the log.

const { findMany, logError, findSettings, queryRaw } = vi.hoisted(() => ({
  findMany: vi.fn(),
  logError: vi.fn(),
  findSettings: vi.fn(),
  queryRaw: vi.fn(),
}));

// The zone suggestion script reads the router; it never runs in a server render.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
}));
// A marker stands in for the zone script, which renders nothing, so a test can
// tell whether the page asked for it.
vi.mock("@/booking/zone-detect", () => ({
  ZoneDetect: () => createElement("i", { "data-zone-detect": "" }),
}));
vi.mock("next/server", () => ({ connection: () => Promise.resolve() }));
vi.mock("@/shared/db", () => ({
  getDb: () => ({
    sessionType: { findMany },
    availabilitySettings: { findFirst: findSettings },
    $queryRaw: queryRaw,
  }),
}));
// The step 3 form posts to a server action that needs the payment provider.
vi.mock("@/booking/actions", () => ({ startBookingAction: vi.fn() }));
vi.mock("@/shared/logger", () => ({
  log: { error: logError, info: vi.fn(), warn: vi.fn() },
}));

import BookPage, { generateMetadata } from "./page";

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

/// Steps 2 and 3 (spec 0007, AC-3, AC-5, AC-7, AC-9, AC-10): the page reads the
/// sessions, the settings and the bookings, then renders what the pure view
/// resolver says. The clock is fixed to Monday 21 December 2026, 08:00 IST.

const SIXTY = "3d4c2d65-9f03-4f39-a31d-91c8c082db69";
const DAY = [{ start: "10:00", end: "13:00" }];
const settingsRow = (over: Record<string, unknown> = {}) => ({
  weeklyHours: { mon: DAY, tue: DAY, wed: DAY, thu: DAY, fri: DAY, sat: DAY },
  blockedDates: [],
  bufferMinutes: 15,
  minNoticeMinutes: 0,
  bookingWindowDays: 30,
  maxPerDay: 4,
  holdLengthMinutes: 10,
  ...over,
});

describe("/book steps 2 and 3", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-21T02:30:00Z"));
    findMany.mockReset();
    logError.mockReset();
    findSettings.mockReset();
    queryRaw.mockReset();
    findMany.mockResolvedValue([
      {
        id: SIXTY,
        name: "A longer conversation",
        tagline: "",
        durationMinutes: 60,
        priceInPaise: 160000,
        gstRatePercent: 0,
      },
    ]);
    findSettings.mockResolvedValue(settingsRow());
    queryRaw.mockResolvedValue([]);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const params = (extra: Record<string, string> = {}) => ({
    step: "time",
    session: SIXTY,
    ...extra,
  });

  it("renders the calendar and the first open day's times", async () => {
    const html = await renderBook(params());

    expect(html).toContain(snippets.stepTwoHeading);
    expect(html).toContain("December 2026");
    expect(html).toContain("Monday, 21 December");
    expect(html).toContain("10:00 AM");
    expect(logError).not.toHaveBeenCalled();
  });

  it("makes at most three database reads for one render (AC-10)", async () => {
    await renderBook(params());

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findSettings).toHaveBeenCalledTimes(1);
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it("shows the calm not open message and logs field names only when the hours are unusable (AC-9)", async () => {
    findSettings.mockResolvedValue(
      settingsRow({ weeklyHours: [], blockedDates: ["secret-value"] }),
    );

    const html = await renderBook(params());

    expect(html).toContain(snippets.bookingClosed);
    expect(html).toContain(snippets.crisisNoticeTitle);
    expect(html).not.toContain('type="radio"');
    expect(logError).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(logError.mock.calls);
    expect(logged).toContain("weeklyHours");
    expect(logged).not.toContain("secret-value");
    // Bad settings stop before the bookings are read.
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("shows the not open message when the settings row is missing", async () => {
    findSettings.mockResolvedValue(null);

    expect(await renderBook(params())).toContain(snippets.bookingClosed);
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it("shows the no times message with the window length, and logs no error (AC-3)", async () => {
    findSettings.mockResolvedValue(settingsRow({ maxPerDay: 0 }));

    const html = await renderBook(params());

    expect(html).toContain(
      "No times are open in the next 30 days. Please check back soon.",
    );
    expect(logError).not.toHaveBeenCalled();
  });

  it("uses a booking from the database to take a time away", async () => {
    // 10:00 to 11:00 IST on Monday 21 December is taken.
    queryRaw.mockResolvedValue([
      {
        startsAt: new Date("2026-12-21T04:30:00Z"),
        blockedStart: new Date("2026-12-21T04:22:30Z"),
        blockedEnd: new Date("2026-12-21T05:37:30Z"),
        status: "CONFIRMED",
        holdExpiresAt: null,
      },
    ]);

    const html = await renderBook(params());

    expect(html).not.toContain(">10:00 AM<");
    expect(html).toContain(">12:00 PM<");
  });

  it("goes to step 3 for a valid open time, with the time and zone fixed (AC-7)", async () => {
    const slot = "2026-12-22T04:30:00.000Z"; // Tuesday 10:00 IST

    const html = await renderBook(
      params({ step: "details", slot, tz: "Asia/Kolkata" }),
    );

    expect(html).toContain(snippets.detailsStepHeading);
    expect(html).toContain("3/4");
    expect(html).toContain(`name="slotStart" value="${slot}"`);
    expect(html).toContain('name="timeZone" value="Asia/Kolkata"');
    expect(html).toContain("Tue 22 Dec · 10:00–11:00 AM IST · 60 min");
    expect(html).not.toContain('name="slot"');
    expect(html).toContain(
      `href="/book?step=time&amp;session=${SIXTY}&amp;tz=Asia%2FKolkata&amp;slot=2026-12-22T04%3A30%3A00.000Z"`,
    );
  });

  it("shows the paid booking link and title for a paid hold even when its own time is taken (spec 0008, AC-6)", async () => {
    const slot = "2026-12-22T04:30:00.000Z"; // Tuesday 10:00 IST
    const token = "00000000-0000-4000-8000-0000000000aa";
    const address = params({
      step: "details",
      slot,
      tz: "Asia/Kolkata",
      hold: token,
    });
    // Each render reads the availability first, which sees the confirmed
    // booking holding that very time, then looks the hold up: the same booking.
    const paidReads = () => {
      queryRaw.mockResolvedValueOnce([
        {
          startsAt: new Date(slot),
          blockedStart: new Date("2026-12-22T04:22:30Z"),
          blockedEnd: new Date("2026-12-22T05:37:30Z"),
          status: "CONFIRMED",
          holdExpiresAt: null,
        },
      ]);
      queryRaw.mockResolvedValueOnce([
        {
          id: "00000000-0000-4000-8000-0000000000bb",
          joinToken: token,
          status: "CONFIRMED",
          holdExpiresAt: null,
          sessionTypeId: SIXTY,
          startsAt: new Date(slot),
          paid: true,
        },
      ]);
    };

    paidReads();
    const html = await renderBook(address);
    expect(html).toContain(snippets.paidBookingHeading);
    expect(html).toContain(`href="/booking/${token}"`);
    expect(html).not.toContain(snippets.slotGoneAlert);
    expect(html).not.toContain('name="slotStart"');

    paidReads();
    const meta = await generateMetadata({
      searchParams: Promise.resolve(address),
    } as never);
    expect(String(meta.title)).toBe(`${snippets.paidBookingHeading} · HearMe`);
  });

  it("leaves the visitor's own hold out of availability for a nearby time, on step 2 and step 3 (spec 0008, AC-5, AC-6)", async () => {
    const own = "00000000-0000-4000-8000-0000000000cc";
    const ownId = "00000000-0000-4000-8000-0000000000dd";
    const held = new Date("2026-12-22T04:30:00Z"); // Tuesday 10:00 IST, 60 min
    const ownReads = () => {
      // The availability read sees the visitor's own live hold on 10:00 to 11:00.
      queryRaw.mockResolvedValueOnce([
        {
          id: ownId,
          startsAt: held,
          blockedStart: new Date("2026-12-22T04:22:30Z"),
          blockedEnd: new Date("2026-12-22T05:37:30Z"),
          status: "HELD",
          holdExpiresAt: new Date("2026-12-22T04:40:00Z"),
        },
      ]);
      // The hold lookup finds that same editable hold.
      queryRaw.mockResolvedValueOnce([
        {
          id: ownId,
          joinToken: own,
          status: "HELD",
          holdExpiresAt: new Date("2026-12-22T04:40:00Z"),
          sessionTypeId: SIXTY,
          startsAt: held,
          paid: false,
        },
      ]);
    };
    vi.setSystemTime(new Date("2026-12-22T04:20:00Z"));

    // Step 3 for 10:30 IST overlaps the hold: it shows the form, not the alert.
    ownReads();
    const form = await renderBook(
      params({
        step: "details",
        slot: "2026-12-22T05:00:00.000Z",
        tz: "Asia/Kolkata",
        hold: own,
      }),
    );
    expect(form).toContain(snippets.detailsStepHeading);
    expect(form).toContain('name="slotStart" value="2026-12-22T05:00:00.000Z"');
    expect(form).not.toContain(snippets.slotGoneAlert);

    // Step 2 shows the hold's own time as open too.
    ownReads();
    const times = await renderBook(
      params({ slot: held.toISOString(), tz: "Asia/Kolkata", hold: own }),
    );
    expect(times).toContain(">10:00 AM<");
  });

  it("falls back to step 2 with the right alert when step 3 has no usable time (AC-5, AC-7)", async () => {
    const none = await renderBook(params({ step: "details" }));
    expect(none).toContain(snippets.chooseTimeAlert);
    expect(none).not.toContain('name="slotStart"');

    const stale = await renderBook(
      params({ step: "details", slot: "2026-12-22T04:45:00.000Z" }),
    );
    expect(stale).toContain(snippets.slotGoneAlert);
    expect(stale).not.toContain('name="slotStart"');
  });

  it("carries a bad session on step 2 back to step 1 with its message (spec 0006, AC-4)", async () => {
    const html = await renderBook({ step: "time", session: "not-a-uuid" });

    expect(html).toContain("1/4");
    expect(html).toContain(snippets.sessionUnavailableError);
    expect(findSettings).not.toHaveBeenCalled();
  });

  it("runs the zone script on step 2 only, never on the step 3 fallback (AC-4)", async () => {
    const marker = "data-zone-detect";

    expect(await renderBook(params())).toContain(marker);
    expect(await renderBook(params({ tz: "Asia/Kolkata" }))).not.toContain(
      marker,
    );
    // step=details with no usable time falls back to a time view, with its alert.
    const fallback = await renderBook(params({ step: "details" }));
    expect(fallback).toContain(snippets.chooseTimeAlert);
    expect(fallback).not.toContain(marker);
  });

  it("puts the first message in the page title (AC-6)", async () => {
    const title = async (extra: Record<string, string>) =>
      String(
        (
          await generateMetadata({
            searchParams: Promise.resolve(params(extra)),
          } as never)
        ).title,
      );

    expect(await title({})).toBe(`${snippets.stepTwoTitle} · HearMe`);
    expect(await title({ step: "details" })).toBe(
      `${snippets.chooseTimeAlert} · ${snippets.stepTwoTitle} · HearMe`,
    );
    expect(await title({ slot: "2026-12-22T04:45:00.000Z" })).toBe(
      `${snippets.slotGoneAlert} · ${snippets.stepTwoTitle} · HearMe`,
    );
  });

  it("titles step 3 and the calm messages for what they show (WCAG 2.4.2)", async () => {
    const title = async (extra: Record<string, string>) =>
      String(
        (
          await generateMetadata({
            searchParams: Promise.resolve(params(extra)),
          } as never)
        ).title,
      );

    const slot = "2026-12-22T04:30:00.000Z";
    expect(await title({ step: "details", slot, tz: "Asia/Kolkata" })).toBe(
      `${snippets.detailsStepHeading} · HearMe`,
    );

    findSettings.mockResolvedValue(settingsRow({ maxPerDay: 0 }));
    expect(await title({})).toBe(
      "No times are open in the next 30 days. Please check back soon. · HearMe",
    );

    findSettings.mockResolvedValue(null);
    expect(await title({})).toBe(`${snippets.bookingClosed} · HearMe`);
  });
});
