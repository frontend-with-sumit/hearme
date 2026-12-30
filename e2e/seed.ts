import { existsSync } from "node:fs";
import pg from "pg";

/// Test only helpers for the step 4 specs (spec 0009, AC-14). A real 10 minute
/// hold cannot be waited out, so a spec moves one booking's hold end to a chosen
/// number of seconds ahead of the DATABASE clock. They touch only the booking
/// named by its join token, and they read the same env the app under test reads.
// The built app reads these files in this order; a variable already set wins.
for (const file of [".env.production.local", ".env.local", ".env"]) {
  if (existsSync(file)) process.loadEnvFile(file);
}

async function query<T extends pg.QueryResultRow>(
  text: string,
  values: unknown[],
): Promise<T[]> {
  const client = new pg.Client({
    connectionString:
      process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL,
  });
  await client.connect();
  try {
    return (await client.query<T>(text, values)).rows;
  } finally {
    await client.end();
  }
}

/// Sets the hold to end `seconds` from now by the database clock.
export async function setHoldSecondsLeft(
  joinToken: string,
  seconds: number,
): Promise<void> {
  await query(
    `UPDATE "Booking" SET "holdExpiresAt" = now() + make_interval(secs => $2) WHERE "joinToken" = $1`,
    [joinToken, seconds],
  );
}

/// How many Payment rows (Razorpay orders) the booking has.
export async function paymentCount(joinToken: string): Promise<number> {
  const [row] = await query<{ count: string }>(
    `SELECT count(*)::text AS count FROM "Payment" p JOIN "Booking" b ON b."id" = p."bookingId" WHERE b."joinToken" = $1`,
    [joinToken],
  );
  return Number(row?.count ?? 0);
}

/// Frees the slot a test held, so the next test can use it.
export async function releaseHold(joinToken: string): Promise<void> {
  await query(
    `UPDATE "Booking" SET "status" = 'CANCELLED', "cancelledBy" = 'SYSTEM', "cancelledAt" = now() WHERE "joinToken" = $1 AND "status" = 'HELD'`,
    [joinToken],
  );
}
