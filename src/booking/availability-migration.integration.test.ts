import { readFileSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PrismaClient } from "../generated/prisma/client";
import { LAUNCH_WEEKLY_HOURS } from "./availability-settings";
import { ensureOpenHours } from "./availability-test-support";

/// Real Postgres check for migration 0004 (spec 0007, AC-9): it fills the empty
/// seed value `{}` and leaves edited hours alone. Runs the migration's own SQL
/// text against two rows. Runs only when TEST_DATABASE_URL is set (see
/// booking.integration.test.ts).

const url = process.env.TEST_DATABASE_URL;

const migration = readFileSync(
  new URL(
    "../../prisma/migrations/0004_fill_launch_weekly_hours/migration.sql",
    import.meta.url,
  ),
  "utf8",
);

const EDITED = { mon: [{ start: "08:00", end: "09:00" }] };

const rowData = (weeklyHours: object) => ({
  weeklyHours,
  blockedDates: [],
  bufferMinutes: 15,
  minNoticeMinutes: 60,
  bookingWindowDays: 30,
  maxPerDay: 4,
  holdLengthMinutes: 10,
  busyCalendarIds: [],
});

describe.skipIf(!url)("migration 0004 on real Postgres", () => {
  let db: PrismaClient;

  beforeAll(() => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  });
  afterAll(async () => {
    if (db) await db.$disconnect();
  });

  it("fills the empty seed value and leaves edited hours alone", async () => {
    // Start from known rows: remove every settings row, add one of each kind.
    await db.availabilitySettings.deleteMany();
    const empty = await db.availabilitySettings.create({
      data: rowData({}),
    });
    const edited = await db.availabilitySettings.create({
      data: rowData(EDITED),
    });
    try {
      await db.$executeRawUnsafe(migration);

      const afterEmpty = await db.availabilitySettings.findUniqueOrThrow({
        where: { id: empty.id },
      });
      const afterEdited = await db.availabilitySettings.findUniqueOrThrow({
        where: { id: edited.id },
      });
      expect(afterEmpty.weeklyHours).toEqual(LAUNCH_WEEKLY_HOURS);
      expect(afterEdited.weeklyHours).toEqual(EDITED);
      expect(afterEdited.updatedAt).toEqual(edited.updatedAt);
    } finally {
      await db.availabilitySettings.deleteMany();
      await ensureOpenHours(db);
    }
  });
});
