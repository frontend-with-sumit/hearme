import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "../generated/prisma/client";
import { CONSENT_VERSION, snippets } from "../legal/content";
import { decryptField } from "../shared/encryption";
import type { Envelope } from "../shared/encryption";
import { ensureCancellationPolicy } from "../legal/policy";
import { ensureOpenHours, openStart } from "./availability-test-support";
import { ensureSessionTypes } from "./session-types";
import { noGuards, uniqueEmail } from "./start-booking-test-support";
import { startBooking } from "./start-booking";
import type { StartBookingDeps } from "./start-booking";

/// Real Postgres tests for startBooking (spec 0008, AC-4): the hold only, no
/// order. Runs only when TEST_DATABASE_URL is set (see
/// booking.integration.test.ts).

const url = process.env.TEST_DATABASE_URL;
const KEY = Buffer.alloc(32, 7).toString("base64");

describe.skipIf(!url)("startBooking on real Postgres", () => {
  let db: PrismaClient;
  let sessionTypeId30: string;
  let now: Date;
  const bookingIds: string[] = [];
  const extraSessionTypeIds: string[] = [];

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: url,
      DIRECT_URL: url,
      CURRENT_KEK_VERSION: "v1",
      CURRENT_HMAC_KEY_VERSION: "v1",
      KEK_V1: KEY,
      HMAC_KEY_V1: KEY,
      RAZORPAY_KEY_ID: "k",
      RAZORPAY_KEY_SECRET: "k",
      RAZORPAY_WEBHOOK_SECRET: "k",
      GOOGLE_CLIENT_ID: "k",
      GOOGLE_CLIENT_SECRET: "k",
      INNGEST_EVENT_KEY: "k",
      INNGEST_SIGNING_KEY: "k",
      RESEND_API_KEY: "k",
      RESEND_FROM_EMAIL: "a@b.co",
      APP_BASE_URL: "http://localhost:3000",
    });
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
    // Idempotent seed rows, as prisma/seed.ts does.
    await ensureSessionTypes(db);
    sessionTypeId30 = (
      await db.sessionType.findFirstOrThrow({ where: { durationMinutes: 30 } })
    ).id;
    await ensureOpenHours(db);
    await ensureCancellationPolicy(db, new Date());
    // A random "today" far ahead keeps runs apart from each other and from dev data.
    now = new Date(
      Date.UTC(2100, 0, 1) + Math.floor(Math.random() * 3000) * 86_400_000,
    );
  });

  afterAll(async () => {
    if (db) {
      await db.payment.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await db.booking.deleteMany({ where: { id: { in: bookingIds } } });
      await db.sessionType.deleteMany({
        where: { id: { in: extraSessionTypeIds } },
      });
      await db.$disconnect();
    }
  });

  const deps = (): StartBookingDeps => ({ db, ...noGuards, now: () => now });

  const slot = async (index: number) =>
    (await openStart(db, now, 30, index)).toISOString();

  const form = async (index: number) => ({
    sessionTypeId: sessionTypeId30,
    slotStart: await slot(index),
    preferredName: "Asha Verma",
    email: uniqueEmail(),
    timeZone: "Asia/Kolkata",
    consentAge: true,
    consentTerms: true,
    consentVersionSeen: CONSENT_VERSION,
  });

  it("holds the slot and stores encrypted contact details, making no order and no Payment row (spec 0008, AC-4)", async () => {
    const result = await startBooking(await form(0), deps());

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const booking = await db.booking.findUniqueOrThrow({
      where: { joinToken: result.value.joinToken },
      include: { payments: true },
    });
    bookingIds.push(booking.id);
    expect(booking.status).toBe("HELD");
    expect(booking.holdExpiresAt?.getTime()).toBe(now.getTime() + 10 * 60_000);
    expect(booking.emailLookupHmac).toBeTruthy();
    // The booking records the version of the terms it accepted (spec 0005, AC-7).
    expect(booking.consentVersion).toBe(CONSENT_VERSION);
    // No plaintext name or email in the row (AC-3).
    expect(JSON.stringify(booking)).not.toMatch(/Asha|asha@example/);
    expect(booking.payments).toEqual([]);
  });

  it("stores a cleaned phone and a note encrypted, and nothing when they are empty (spec 0008, AC-2, AC-4)", async () => {
    const given = await startBooking(
      {
        ...(await form(10)),
        phone: "+91 98765-43210",
        note: "Hello \u{1F600}\r\nthere",
      },
      deps(),
    );
    const empty = await startBooking(
      { ...(await form(11)), phone: "  ", note: "" },
      deps(),
    );
    if (!given.ok || !empty.ok) throw new Error("hold failed");
    const withValues = await db.booking.findUniqueOrThrow({
      where: { joinToken: given.value.joinToken },
    });
    const without = await db.booking.findUniqueOrThrow({
      where: { joinToken: empty.value.joinToken },
    });
    bookingIds.push(withValues.id, without.id);

    expect(
      decryptField(
        withValues.clientPhone as Envelope,
        withValues.id,
        "clientPhone",
      ),
    ).toBe("+919876543210");
    expect(
      decryptField(withValues.note as Envelope, withValues.id, "note"),
    ).toBe("Hello \u{1F600}\nthere");
    expect(JSON.stringify(withValues)).not.toMatch(/9876|Hello/);
    expect(without.clientPhone).toBeNull();
    expect(without.note).toBeNull();
  });

  it("rejects a bad phone and a 281 character note, writing nothing (spec 0008, AC-2)", async () => {
    const before = await db.booking.count();

    const result = await startBooking(
      { ...(await form(12)), phone: "12", note: "x".repeat(281) },
      deps(),
    );

    expect(result).toMatchObject({
      ok: false,
      error: {
        kind: "INVALID_INPUT",
        fieldErrors: { phone: expect.any(String), note: expect.any(String) },
      },
    });
    expect(await db.booking.count()).toBe(before);
  });

  describe("update in place (spec 0008, AC-5, AC-6)", () => {
    /// The same open time for the same index every time. Plain `form(n)` looks the
    /// n th open time up again, and a hold already made shifts that list by one,
    /// so a second `form(n)` would name a different time than the first.
    const starts = new Map<number, string>();
    const formAt = async (index: number) => {
      const base = await form(index);
      const kept = starts.get(index) ?? base.slotStart;
      starts.set(index, kept);
      return { ...base, slotStart: kept };
    };

    /// Holds a time with a fixed email and returns the booking row.
    const holdAt = async (index: number, email: string) => {
      const result = await startBooking(
        { ...(await formAt(index)), email },
        deps(),
      );
      if (!result.ok) throw new Error("hold failed");
      const row = await db.booking.findUniqueOrThrow({
        where: { joinToken: result.value.joinToken },
      });
      bookingIds.push(row.id);
      return row;
    };
    const nameOf = (row: { id: string; clientName: unknown }) =>
      decryptField(row.clientName as Envelope, row.id, "clientName");

    it("rewrites the same hold: same token, same expiry, one booking, details re encrypted", async () => {
      const email = uniqueEmail();
      const first = await holdAt(30, email);
      const before = await db.booking.count();

      const again = await startBooking(
        {
          ...(await formAt(30)),
          email,
          preferredName: "Meera",
          phone: "+91 98765 43210",
          holdToken: first.joinToken,
        },
        // Later, so a (wrongly) extended hold would show.
        { ...deps(), now: () => new Date(now.getTime() + 60_000) },
      );

      expect(again).toEqual({
        ok: true,
        value: { joinToken: first.joinToken },
      });
      expect(await db.booking.count()).toBe(before);
      const row = await db.booking.findUniqueOrThrow({
        where: { id: first.id },
      });
      expect(nameOf(row)).toBe("Meera");
      expect(
        decryptField(row.clientPhone as Envelope, row.id, "clientPhone"),
      ).toBe("+919876543210");
      expect(row.holdExpiresAt?.getTime()).toBe(first.holdExpiresAt?.getTime());
      expect(row.joinToken).toBe(first.joinToken);
      expect(row.status).toBe("HELD");
    });

    it("sets a removed phone and note back to nothing", async () => {
      const email = uniqueEmail();
      const first = await startBooking(
        { ...(await formAt(31)), email, phone: "1234567", note: "hi" },
        deps(),
      );
      if (!first.ok) throw new Error("hold failed");
      const row = await db.booking.findUniqueOrThrow({
        where: { joinToken: first.value.joinToken },
      });
      bookingIds.push(row.id);

      await startBooking(
        { ...(await formAt(31)), email, holdToken: row.joinToken },
        deps(),
      );

      const after = await db.booking.findUniqueOrThrow({
        where: { id: row.id },
      });
      expect(after.clientPhone).toBeNull();
      expect(after.note).toBeNull();
    });

    it("takes a fresh hold when the old one has expired", async () => {
      const email = uniqueEmail();
      const old = await holdAt(32, email);
      await db.booking.update({
        where: { id: old.id },
        // In the real past: the database clears stale holds by its own clock.
        data: { holdExpiresAt: new Date(Date.now() - 60_000) },
      });

      const again = await startBooking(
        { ...(await formAt(32)), email, holdToken: old.joinToken },
        deps(),
      );

      expect(again.ok).toBe(true);
      if (!again.ok) return;
      expect(again.value.joinToken).not.toBe(old.joinToken);
      const fresh = await db.booking.findUniqueOrThrow({
        where: { joinToken: again.value.joinToken },
      });
      bookingIds.push(fresh.id);
      expect(fresh.status).toBe("HELD");
    });

    it("moves to another time: the old hold is cancelled and the new one created", async () => {
      const email = uniqueEmail();
      const old = await holdAt(33, email);

      const moved = await startBooking(
        { ...(await formAt(34)), email, holdToken: old.joinToken },
        deps(),
      );

      expect(moved.ok).toBe(true);
      if (!moved.ok) return;
      expect(moved.value.joinToken).not.toBe(old.joinToken);
      const fresh = await db.booking.findUniqueOrThrow({
        where: { joinToken: moved.value.joinToken },
      });
      bookingIds.push(fresh.id);
      const cancelled = await db.booking.findUniqueOrThrow({
        where: { id: old.id },
      });
      expect(cancelled.status).toBe("CANCELLED");
      expect(cancelled.cancelledBy).toBe("SYSTEM");
      expect(fresh.status).toBe("HELD");
    });

    it("ignores a token that is not a known booking", async () => {
      const result = await startBooking(
        {
          ...(await formAt(35)),
          holdToken: "00000000-0000-4000-8000-000000000001",
        },
        deps(),
      );

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const row = await db.booking.findUniqueOrThrow({
        where: { joinToken: result.value.joinToken },
      });
      bookingIds.push(row.id);
    });

    it("sends a confirmed booking to its status page instead of writing or saying just taken", async () => {
      const email = uniqueEmail();
      const paid = await holdAt(36, email);
      await db.booking.update({
        where: { id: paid.id },
        data: { status: "CONFIRMED", holdExpiresAt: null },
      });
      const before = await db.booking.count();

      const result = await startBooking(
        { ...(await formAt(36)), email, holdToken: paid.joinToken },
        deps(),
      );

      expect(result).toEqual({
        ok: false,
        error: { kind: "ALREADY_BOOKED", joinToken: paid.joinToken },
      });
      expect(await db.booking.count()).toBe(before);
    });

    it("does not count the visitor's own hold against the one hold per email cap", async () => {
      const email = uniqueEmail();
      const first = await holdAt(37, email);
      const real = {
        db,
        limiter: noGuards.limiter,
        rateKey: "t",
        now: () => now,
      };

      const again = await startBooking(
        { ...(await formAt(37)), email, holdToken: first.joinToken },
        real,
      );

      expect(again).toEqual({
        ok: true,
        value: { joinToken: first.joinToken },
      });
    });
  });

  describe("abuse guards (spec 0008, AC-8)", () => {
    it("refuses when the limiter says limited, an unavailable limiter, and a missing key, writing nothing", async () => {
      const before = await db.booking.count();
      const limited = { check: async () => ({ kind: "LIMITED" as const }) };
      const down = {
        check: async () => ({
          kind: "UNAVAILABLE" as const,
          reason: "timeout",
        }),
      };

      for (const guards of [
        { ...noGuards, limiter: limited },
        { ...noGuards, limiter: down },
        { ...noGuards, rateKey: undefined },
      ]) {
        expect(
          await startBooking(await form(13), { db, ...guards, now: () => now }),
        ).toEqual({
          ok: false,
          error: { kind: "RATE_LIMITED" },
        });
      }
      expect(await db.booking.count()).toBe(before);
    });

    it("does not spend the allowance on an invalid submit", async () => {
      const check = vi.fn(async () => ({ kind: "ALLOWED" as const }));

      await startBooking(
        { ...(await form(13)), email: "nope" },
        { db, ...noGuards, limiter: { check }, now: () => now },
      );

      expect(check).not.toHaveBeenCalled();
    });

    it("refuses a second live hold for the same email, but not the first, with the real cap", async () => {
      const email = uniqueEmail();
      const real = {
        db,
        limiter: noGuards.limiter,
        rateKey: "t",
        now: () => now,
      };
      const first = await startBooking({ ...(await form(14)), email }, real);
      expect(first.ok).toBe(true);
      if (first.ok) {
        const row = await db.booking.findUniqueOrThrow({
          where: { joinToken: first.value.joinToken },
        });
        bookingIds.push(row.id);
      }
      const before = await db.booking.count();

      const second = await startBooking({ ...(await form(15)), email }, real);

      expect(second).toEqual({
        ok: false,
        error: { kind: "HOLD_LIMIT", cap: "EMAIL" },
      });
      expect(await db.booking.count()).toBe(before);
    });

    it("counts only live holds against the total cap", async () => {
      const hold = async (index: number) => {
        const result = await startBooking(await form(index), deps());
        if (!result.ok) throw new Error("hold failed");
        const row = await db.booking.findUniqueOrThrow({
          where: { joinToken: result.value.joinToken },
        });
        bookingIds.push(row.id);
        return row;
      };
      // One hold that ran out and one that was cancelled must not count.
      const ranOut = await hold(16);
      await db.booking.update({
        where: { id: ranOut.id },
        data: { holdExpiresAt: new Date(now.getTime() - 1_000) },
      });
      const cancelled = await hold(17);
      await db.booking.update({
        where: { id: cancelled.id },
        data: { status: "CANCELLED" },
      });
      await hold(18);
      const live = await db.booking.count({
        where: { status: "HELD", holdExpiresAt: { gt: now } },
      });
      expect(live).toBeGreaterThanOrEqual(1);

      // At exactly the live count the next hold is refused.
      const atCap = await startBooking(await form(19), {
        db,
        ...noGuards,
        holdCaps: { perEmail: 1_000, total: live },
        now: () => now,
      });
      expect(atCap).toEqual({
        ok: false,
        error: { kind: "HOLD_LIMIT", cap: "TOTAL" },
      });

      // One above it the hold goes through, so the two stale rows were not counted.
      const aboveCap = await startBooking(await form(19), {
        db,
        ...noGuards,
        holdCaps: { perEmail: 1_000, total: live + 1 },
        now: () => now,
      });
      expect(aboveCap.ok).toBe(true);
      if (aboveCap.ok) {
        const row = await db.booking.findUniqueOrThrow({
          where: { joinToken: aboveCap.value.joinToken },
        });
        bookingIds.push(row.id);
      }
    });
  });

  it("rejects a second attempt at a held slot as SLOT_TAKEN, writing no extra row", async () => {
    const chosen = await form(1);
    const first = await startBooking(chosen, deps());
    expect(first.ok).toBe(true);
    const before = await db.booking.count();

    const second = await startBooking(chosen, deps());

    expect(second).toEqual({ ok: false, error: { kind: "SLOT_TAKEN" } });
    expect(await db.booking.count()).toBe(before);
    const held = await db.booking.findMany({ where: { status: "HELD" } });
    bookingIds.push(...held.map((b) => b.id));
  });

  it("returns SLOT_TAKEN when a time crosses the minimum notice before submit, writing nothing (spec 0007, AC-8)", async () => {
    const chosen = await form(0);
    const startMs = new Date(chosen.slotStart).getTime();
    // 30 minutes before the start is inside the 60 minute notice.
    const late = new Date(startMs - 30 * 60_000);
    const before = await db.booking.count();

    const result = await startBooking(chosen, {
      db,
      ...noGuards,
      now: () => late,
    });

    expect(result).toEqual({ ok: false, error: { kind: "SLOT_TAKEN" } });
    expect(await db.booking.count()).toBe(before);
  });

  it("returns a calm NOT_OPEN, not a throw, when the hours data is unusable (spec 0007, AC-8, AC-9)", async () => {
    const row = await db.availabilitySettings.findFirstOrThrow();
    const chosen = await form(0);
    const before = await db.booking.count();
    await db.availabilitySettings.update({
      where: { id: row.id },
      data: { weeklyHours: [] },
    });
    try {
      const result = await startBooking(chosen, deps());
      expect(result).toEqual({ ok: false, error: { kind: "NOT_OPEN" } });
    } finally {
      await ensureOpenHours(db);
    }
    expect(await db.booking.count()).toBe(before);
  });

  describe("consent (spec 0008, AC-3)", () => {
    /// Counts the rows a successful booking would have created.
    const countRows = async () => ({
      bookings: await db.booking.count(),
      payments: await db.payment.count(),
    });

    it.each([
      [
        "the age box is not ticked",
        { consentAge: false },
        { consentAge: snippets.consentAgeRequiredError },
      ],
      [
        "the terms box is not ticked",
        { consentTerms: false },
        { consentTerms: snippets.consentTermsRequiredError },
      ],
      [
        "neither box is ticked",
        { consentAge: false, consentTerms: false },
        {
          consentAge: snippets.consentAgeRequiredError,
          consentTerms: snippets.consentTermsRequiredError,
        },
      ],
      [
        "the version is stale",
        { consentVersionSeen: "2020-01-01" },
        { consent: snippets.consentOutdatedError },
      ],
      [
        "the version is missing",
        { consentVersionSeen: "" },
        { consent: snippets.consentOutdatedError },
      ],
      [
        "a box is unticked and the version is stale, so the box errors win",
        { consentTerms: false, consentVersionSeen: "2020-01-01" },
        { consentTerms: snippets.consentTermsRequiredError },
      ],
    ] as const)(
      "rejects when %s, creating no hold",
      async (_name, change, fieldErrors) => {
        const before = await countRows();

        const result = await startBooking(
          { ...(await form(4)), ...change },
          deps(),
        );

        expect(result).toEqual({
          ok: false,
          error: { kind: "INVALID_INPUT", fieldErrors },
        });
        expect(await countRows()).toEqual(before);
      },
    );

    it("reports the consent errors beside the other field errors", async () => {
      const result = await startBooking(
        { ...(await form(4)), email: "nope", consentAge: false },
        deps(),
      );

      expect(result).toMatchObject({
        ok: false,
        error: {
          fieldErrors: {
            email: expect.any(String),
            consentAge: snippets.consentAgeRequiredError,
          },
        },
      });
    });
  });

  it("rejects a time that is not open and bad fields, writing nothing", async () => {
    const before = await db.booking.count();

    const notASlot = await startBooking(
      { ...(await form(0)), slotStart: "2100-01-01T04:45:00.000Z" },
      deps(),
    );
    const badFields = await startBooking(
      { ...(await form(0)), preferredName: "  ", email: "nope" },
      deps(),
    );

    expect(notASlot).toEqual({ ok: false, error: { kind: "SLOT_TAKEN" } });
    expect(badFields).toMatchObject({
      ok: false,
      error: {
        kind: "INVALID_INPUT",
        fieldErrors: {
          preferredName: expect.any(String),
          email: expect.any(String),
        },
      },
    });
    expect(await db.booking.count()).toBe(before);
  });

  it("rejects a missing, unknown or not bookable session with fieldErrors.session, creating no hold (spec 0006, AC-5)", async () => {
    const retired = await db.sessionType.create({
      data: {
        name: "retired",
        durationMinutes: 45,
        priceInPaise: 1000,
        gstRatePercent: 0,
        isBookable: false,
      },
    });
    extraSessionTypeIds.push(retired.id);
    const bookings = await db.booking.count();
    const payments = await db.payment.count();

    const base = await form(4);
    const outcomes = await Promise.all(
      ["", "not-a-uuid", crypto.randomUUID(), retired.id].map((id) =>
        startBooking({ ...base, sessionTypeId: id }, deps()),
      ),
    );

    for (const outcome of outcomes) {
      expect(outcome).toEqual({
        ok: false,
        error: {
          kind: "INVALID_INPUT",
          fieldErrors: { session: snippets.sessionUnavailableError },
        },
      });
    }
    expect(await db.booking.count()).toBe(bookings);
    expect(await db.payment.count()).toBe(payments);
  });

  it("books the chosen 60 minute session: 60 minute slots, that row's price snapshot (spec 0006, AC-3, AC-5)", async () => {
    const sixty = await db.sessionType.findFirstOrThrow({
      where: { durationMinutes: 60 },
    });
    const first = await openStart(db, now, 60, 9);

    const result = await startBooking(
      {
        ...(await form(9)),
        sessionTypeId: sixty.id,
        slotStart: first.toISOString(),
      },
      deps(),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const booking = await db.booking.findUniqueOrThrow({
      where: { joinToken: result.value.joinToken },
    });
    bookingIds.push(booking.id);
    expect(booking.sessionTypeId).toBe(sixty.id);
    const [range] = await db.$queryRaw<{ seconds: number }[]>`
      SELECT EXTRACT(EPOCH FROM (upper("timeRange") - lower("timeRange")))::int AS seconds
      FROM "Booking" WHERE id = ${booking.id}`;
    expect(range?.seconds).toBe(60 * 60);
    expect(booking.priceInPaise).toBe(sixty.priceInPaise);
  });

  it("snapshots the price before GST and the GST rate on the hold (spec 0006, AC-6)", async () => {
    const taxed = await db.sessionType.create({
      data: {
        name: "taxed",
        durationMinutes: 30,
        priceInPaise: 100000,
        gstRatePercent: 18,
        isBookable: true,
        sortOrder: 99,
      },
    });
    extraSessionTypeIds.push(taxed.id);
    const later = new Date(now.getTime() + 40 * 86_400_000);

    const result = await startBooking(
      {
        ...(await form(0)),
        sessionTypeId: taxed.id,
        slotStart: (await openStart(db, later, 30, 0)).toISOString(),
      },
      { db, ...noGuards, now: () => later },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const booking = await db.booking.findUniqueOrThrow({
      where: { joinToken: result.value.joinToken },
    });
    bookingIds.push(booking.id);
    expect(booking.priceInPaise).toBe(100000);
    expect(booking.gstRatePercent).toBe(18);
  });

  it("falls back to Asia/Kolkata for an unknown time zone", async () => {
    const result = await startBooking(
      { ...(await form(3)), timeZone: "Mars/Olympus" },
      deps(),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const booking = await db.booking.findUniqueOrThrow({
      where: { joinToken: result.value.joinToken },
    });
    bookingIds.push(booking.id);
    expect(booking.timeZone).toBe("Asia/Kolkata");
  });
});
