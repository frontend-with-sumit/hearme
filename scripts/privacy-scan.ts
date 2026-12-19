import { join } from "node:path";
import { config } from "dotenv";
import { Pool } from "pg";

/// Privacy scan (spec 0004, AC-3, task 17): looks for a person's plaintext name
/// or email anywhere in the database. Every table is dumped row by row as JSON
/// text and searched, so a new table or column is covered without edits.
/// Encrypted envelopes are base64, so a plaintext hit means a real leak.
/// Usage: pnpm privacy:check "Asha Verma" asha@example.com
/// It reads DATABASE_URL (the database the app writes to); set it to check another.

/// Returns "<table>" for every table whose rows contain any needle (case
/// insensitive). Table names come from the catalog, never from input.
export async function findPlaintext(
  pool: Pool,
  needles: string[],
): Promise<string[]> {
  const tables = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       AND table_name <> '_prisma_migrations'`,
  );
  const leaks: string[] = [];
  for (const { table_name } of tables.rows) {
    const quoted = `"${table_name.replaceAll('"', '""')}"`;
    for (const needle of needles) {
      const hit = await pool.query(
        `SELECT 1 FROM ${quoted} t WHERE row_to_json(t)::text ILIKE $1 LIMIT 1`,
        [`%${needle.replace(/[\\%_]/g, "\\$&")}%`],
      );
      if (hit.rowCount) {
        leaks.push(`${table_name} contains "${needle}"`);
      }
    }
  }
  return leaks;
}

async function main(): Promise<void> {
  config({ path: join(__dirname, "../.env.development.local") });
  const needles = process.argv.slice(2).filter(Boolean);
  if (needles.length === 0) {
    throw new Error('Pass at least one value to look for, e.g. "Asha Verma"');
  }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const leaks = await findPlaintext(pool, needles);
    if (leaks.length > 0) {
      console.error(`Privacy scan FAILED:\n${leaks.join("\n")}`);
      process.exitCode = 1;
      return;
    }
    console.log("Privacy scan passed: no plaintext found in any table.");
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
