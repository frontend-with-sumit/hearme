import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PrismaClient } from "../generated/prisma/client";
import { ensureSessionTypes, LAUNCH_SESSION_TYPES } from "./session-types";

/// Real Postgres check for ensureSessionTypes (spec 0006, AC-7). Runs only when
/// TEST_DATABASE_URL is set (see booking.integration.test.ts).

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("ensureSessionTypes on real Postgres", () => {
  let db: PrismaClient;

  beforeAll(() => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  });
  afterAll(async () => {
    if (db) await db.$disconnect();
  });

  it("leaves a database that has both lengths exactly as it is", async () => {
    await ensureSessionTypes(db);
    const before = await db.sessionType.findMany({ orderBy: { id: "asc" } });

    expect(await ensureSessionTypes(db)).toEqual([]);

    expect(await db.sessionType.findMany({ orderBy: { id: "asc" } })).toEqual(
      before,
    );
    for (const launch of LAUNCH_SESSION_TYPES) {
      expect(
        before.some((row) => row.durationMinutes === launch.durationMinutes),
      ).toBe(true);
    }
  });
});
