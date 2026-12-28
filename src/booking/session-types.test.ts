import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { PrismaClient } from "../generated/prisma/client";
import {
  ensureSessionTypes,
  LAUNCH_SESSION_TYPES,
  parseSessionParam,
} from "./session-types";

const migration = readFileSync(
  new URL(
    "../../prisma/migrations/0003_session_type_tagline/migration.sql",
    import.meta.url,
  ),
  "utf8",
);

type Row = {
  durationMinutes: number;
  isBookable: boolean;
  priceInPaise: number;
};

/// A tiny stand in for the two Prisma calls `ensureSessionTypes` makes, so the
/// empty database and retired row cases can run without touching shared data.
function fakeDb(rows: Row[]) {
  const created: unknown[] = [];
  const db = {
    sessionType: {
      findFirst: async ({ where }: { where: { durationMinutes: number } }) =>
        rows.find((row) => row.durationMinutes === where.durationMinutes) && {
          id: "existing",
        },
      create: async ({ data }: { data: unknown }) => {
        created.push(data);
      },
    },
  } as unknown as PrismaClient;
  return { db, created };
}

describe("migration literals", () => {
  it("equal the launch values in code", () => {
    const sixty = LAUNCH_SESSION_TYPES.find((s) => s.durationMinutes === 60);
    const thirty = LAUNCH_SESSION_TYPES.find((s) => s.durationMinutes === 30);
    expect(sixty && thirty).toBeTruthy();
    if (!sixty || !thirty) return;
    // The fix of the old row.
    expect(migration).toContain(`SET "name" = '${thirty.name}'`);
    expect(migration).toContain(`"tagline" = '${thirty.tagline}'`);
    expect(migration).toContain(`"priceInPaise" = ${thirty.priceInPaise}`);
    expect(migration).toContain(`"gstRatePercent" = ${thirty.gstRatePercent}`);
    expect(migration).toContain(`"sortOrder" = ${thirty.sortOrder}`);
    // The insert of the 60 minute row.
    const insert = `'${sixty.name}', '${sixty.tagline}', ${sixty.durationMinutes}, ${sixty.priceInPaise}, ${sixty.gstRatePercent}, true, ${sixty.sortOrder}`;
    expect(migration).toContain(insert);
  });
});

describe("ensureSessionTypes", () => {
  it("creates both launch rows on an empty database", async () => {
    const { db, created } = fakeDb([]);
    expect(await ensureSessionTypes(db)).toEqual([30, 60]);
    expect(created).toHaveLength(2);
  });

  it("leaves an existing row alone, even an edited or retired one", async () => {
    const { db, created } = fakeDb([
      { durationMinutes: 30, isBookable: true, priceInPaise: 12345 },
      { durationMinutes: 60, isBookable: false, priceInPaise: 1 },
    ]);
    expect(await ensureSessionTypes(db)).toEqual([]);
    expect(created).toEqual([]);
  });

  it("creates only the missing length", async () => {
    const { db, created } = fakeDb([
      { durationMinutes: 30, isBookable: true, priceInPaise: 1 },
    ]);
    expect(await ensureSessionTypes(db)).toEqual([60]);
    expect(created).toHaveLength(1);
  });
});

describe("parseSessionParam", () => {
  const id = "c3617395-57b4-4185-aec2-e63790412ff5";

  it("accepts a uuid and takes the first of a repeated value", () => {
    expect(parseSessionParam(id)).toBe(id);
    expect(parseSessionParam([id, "other"])).toBe(id);
  });

  it("returns undefined for missing, empty or malformed values", () => {
    expect(parseSessionParam(undefined)).toBeUndefined();
    expect(parseSessionParam("")).toBeUndefined();
    expect(parseSessionParam("not-a-uuid")).toBeUndefined();
    expect(parseSessionParam(["bad", id])).toBeUndefined();
    expect(parseSessionParam([])).toBeUndefined();
  });
});
