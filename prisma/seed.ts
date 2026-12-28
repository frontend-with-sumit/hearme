import { join } from "node:path";
import { config } from "dotenv";

// Resolve relative to this file, not process.cwd(): the Prisma CLI may
// spawn the seed command from a different working directory.
config({ path: join(__dirname, "../.env.development.local") });
config({ path: join(__dirname, "../.env") });

import { LAUNCH_WEEKLY_HOURS } from "../src/booking/availability-settings";
import { ensureSessionTypes } from "../src/booking/session-types";
import { ensureCancellationPolicy } from "../src/legal/policy";
import { getDb } from "../src/shared/db";

/// Seeds the three singleton/default rows later features need from day one
/// (spec 0002, Build plan task 6): the launch SessionTypes (spec 0006), AvailabilitySettings,
/// and the CancellationPolicy in force as of now (its rules come from the legal
/// settings, spec 0005). Idempotent: safe to re-run.

async function main() {
  const db = getDb();

  // The two launch sessions, matched by length; existing rows are never changed.
  await ensureSessionTypes(db);

  const availabilityCount = await db.availabilitySettings.count();
  if (availabilityCount === 0) {
    await db.availabilitySettings.create({
      data: {
        weeklyHours: LAUNCH_WEEKLY_HOURS,
        blockedDates: [],
        bufferMinutes: 15,
        minNoticeMinutes: 60,
        bookingWindowDays: 30,
        maxPerDay: 4,
        holdLengthMinutes: 10,
        busyCalendarIds: [],
      },
    });
  }

  // The refund window comes from the legal settings, so the page and the
  // policy row cannot disagree (spec 0005, AC-9).
  await ensureCancellationPolicy(db, new Date());
}

main()
  .then(() => {
    console.log("Seed complete.");
  })
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
