import { readFileSync } from "node:fs";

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

  // The data statements of migration 0003 (spec 0006, AC-7), run for real. They
  // run against a temporary copy of the table that shadows the real one for one
  // transaction, so no real row is touched and nothing is left behind.
  describe("migration 0003 data statements", () => {
    type OldRow = {
      name: string;
      durationMinutes: number;
      priceInPaise: number;
      gstRatePercent: number;
      isBookable: boolean;
    };
    type After = {
      name: string;
      tagline: string;
      durationMinutes: number;
      priceInPaise: number;
      gstRatePercent: number;
      isBookable: boolean;
      sortOrder: number;
    };

    const dataStatements = readFileSync(
      new URL(
        "../../prisma/migrations/0003_session_type_tagline/migration.sql",
        import.meta.url,
      ),
      "utf8",
    )
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("--"))
      .join("\n")
      .split(";")
      .map((statement) => statement.trim())
      .filter(
        (statement) => statement !== "" && !/^ALTER TABLE/i.test(statement),
      );

    const seededOldRow: OldRow = {
      name: "30 minute session",
      durationMinutes: 30,
      priceInPaise: 150000,
      gstRatePercent: 18,
      isBookable: true,
    };

    /// Seeds the stand in table with `before`, runs the migration's data
    /// statements, and returns every row by sortOrder then length.
    const runMigration = (before: OldRow[]): Promise<After[]> =>
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(
          `CREATE TEMP TABLE "SessionType" (LIKE public."SessionType" INCLUDING DEFAULTS) ON COMMIT DROP`,
        );
        for (const row of before) {
          await tx.$executeRawUnsafe(
            `INSERT INTO "SessionType" ("id","name","durationMinutes","priceInPaise","gstRatePercent","isBookable","updatedAt")
             VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5, CURRENT_TIMESTAMP)`,
            row.name,
            row.durationMinutes,
            row.priceInPaise,
            row.gstRatePercent,
            row.isBookable,
          );
        }
        for (const statement of dataStatements) {
          await tx.$executeRawUnsafe(statement);
        }
        return tx.$queryRawUnsafe<After[]>(
          `SELECT "name","tagline","durationMinutes","priceInPaise","gstRatePercent","isBookable","sortOrder"
           FROM "SessionType" ORDER BY "durationMinutes"`,
        );
      });

    const launch = (minutes: number) =>
      LAUNCH_SESSION_TYPES.find((type) => type.durationMinutes === minutes);

    it("turns the untouched old seed row into the launch 30 minute row and adds the 60 minute row", async () => {
      const rows = await runMigration([seededOldRow]);

      expect(rows).toEqual([
        { ...launch(30), isBookable: true },
        { ...launch(60), isBookable: true },
      ]);
    });

    it("leaves an old row alone once its price has been edited, and still adds the 60 minute row", async () => {
      const edited = { ...seededOldRow, priceInPaise: 200000 };

      const rows = await runMigration([edited]);

      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        name: "30 minute session",
        priceInPaise: 200000,
        gstRatePercent: 18,
        tagline: "",
      });
      expect(rows[1]).toMatchObject({ durationMinutes: 60 });
    });

    it("does not add a second 60 minute row when one exists, even a retired one", async () => {
      const retired60: OldRow = {
        name: "Retired hour",
        durationMinutes: 60,
        priceInPaise: 123400,
        gstRatePercent: 0,
        isBookable: false,
      };

      const rows = await runMigration([seededOldRow, retired60]);

      const sixty = rows.filter((row) => row.durationMinutes === 60);
      expect(sixty).toHaveLength(1);
      expect(sixty[0]).toMatchObject({
        name: "Retired hour",
        isBookable: false,
      });
    });

    it("adds only the 60 minute row to an empty table, because the 30 minute fix needs an old row", async () => {
      const rows = await runMigration([]);

      expect(rows).toEqual([{ ...launch(60), isBookable: true }]);
    });
  });
});
