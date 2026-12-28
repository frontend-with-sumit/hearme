import { z } from "zod";

import type { PrismaClient } from "../generated/prisma/client";

/// The session types HearMe launches with, and the helpers that read and seed
/// them (spec 0006, AC-5 and AC-7). Names, taglines and prices live in the
/// database so admin can edit them later; these values only fill in a missing
/// row. Prices are before GST, in paise.

export type LaunchSessionType = {
  name: string;
  tagline: string;
  durationMinutes: number;
  priceInPaise: number;
  gstRatePercent: number;
  sortOrder: number;
};

/// The two launch sessions. `prisma/migrations/0003_session_type_tagline` holds
/// the same literals in SQL; `session-types.test.ts` fails if they drift apart.
export const LAUNCH_SESSION_TYPES: readonly LaunchSessionType[] = [
  {
    name: "A conversation",
    tagline: "one thing off your chest",
    durationMinutes: 30,
    priceInPaise: 90000,
    gstRatePercent: 0,
    sortOrder: 0,
  },
  {
    name: "A longer conversation",
    tagline: "room to go deeper",
    durationMinutes: 60,
    priceInPaise: 160000,
    gstRatePercent: 0,
    sortOrder: 1,
  },
];

/// Creates any launch session whose length has no row yet, and returns the
/// lengths it created. An existing row for a length counts as present even when
/// it is not bookable, so a retired session is never brought back, and a row
/// that already exists is never changed (an edited price stays as edited).
export async function ensureSessionTypes(db: PrismaClient): Promise<number[]> {
  const created = await Promise.all(
    LAUNCH_SESSION_TYPES.map(async (launch) => {
      const existing = await db.sessionType.findFirst({
        where: { durationMinutes: launch.durationMinutes },
        select: { id: true },
      });
      if (existing) return undefined;
      await db.sessionType.create({ data: { ...launch, isBookable: true } });
      return launch.durationMinutes;
    }),
  );
  return created.filter((minutes): minutes is number => minutes !== undefined);
}

const sessionIdSchema = z.uuid();

/// Reads the `session` value from the address. Takes the first value when it is
/// repeated, and returns `undefined` for a missing, empty or malformed one, so
/// nothing that is not a uuid ever reaches a query.
export function parseSessionParam(
  value: string | string[] | undefined,
): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  const parsed = sessionIdSchema.safeParse(first);
  return parsed.success ? parsed.data : undefined;
}
