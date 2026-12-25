import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PrismaClient } from "../generated/prisma/client";
import { ensureOpenHours } from "./availability-test-support";
import { loadAvailability } from "./load-availability";

/// Real Postgres checks for the availability read (spec 0007, AC-10). Runs only
/// when TEST_DATABASE_URL is set (see booking.integration.test.ts).

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("loadAvailability on real Postgres", () => {
  let db: PrismaClient;

  beforeAll(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
    await ensureOpenHours(db);
  });
  afterAll(async () => {
    if (db) await db.$disconnect();
  });

  it("returns usable settings and the hold length", async () => {
    const loaded = await loadAvailability(db, new Date(), 60);
    expect(loaded.settings.ok).toBe(true);
    expect(loaded.holdLengthMinutes).toBe(10);
  });

  it("reports bad settings by field name and reads no bookings", async () => {
    const row = await db.availabilitySettings.findFirstOrThrow();
    await db.availabilitySettings.update({
      where: { id: row.id },
      data: { bookingWindowDays: 999 },
    });
    try {
      const loaded = await loadAvailability(db, new Date(), 60);
      expect(loaded.settings).toEqual({
        ok: false,
        error: { kind: "INVALID_SETTINGS", fields: ["bookingWindowDays"] },
      });
      expect(loaded.bookings).toEqual([]);
    } finally {
      await ensureOpenHours(db);
    }
  });

  it("selects schedule columns only, never a personal column", async () => {
    const queries: string[] = [];
    const spying = db.$extends({
      query: {
        $allOperations({ args, operation, query }) {
          if (operation === "$queryRaw") queries.push(JSON.stringify(args));
          return query(args);
        },
      },
    }) as unknown as PrismaClient;

    await loadAvailability(spying, new Date(), 60);

    const sql = queries.join(" ");
    expect(sql).toContain("blockedRange");
    for (const personal of [
      "clientName",
      "clientEmail",
      "clientPhone",
      "note",
      "emailLookupHmac",
      "joinToken",
    ]) {
      expect(sql, personal).not.toContain(personal);
    }
  });
});
