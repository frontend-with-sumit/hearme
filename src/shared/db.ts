import { neonConfig } from "@neondatabase/serverless";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaPg } from "@prisma/adapter-pg";
import ws from "ws";
import { PrismaClient } from "../generated/prisma/client";
import { getEnv } from "./env";

/// Shared Prisma client for the whole app. Uses @prisma/adapter-neon in its
/// WebSocket pool mode (per spec 0001 — Neon's plain HTTP driver mode does
/// not support interactive transactions, which the hold/exclusion logic needs).
/// When DATABASE_URL points at this machine (a Docker Postgres for local runs
/// and the CI Postgres service, which cannot answer Neon's WebSocket protocol)
/// it uses @prisma/adapter-pg instead; every other host stays on Neon.
/// Never import this into middleware: the Edge runtime can't run Prisma.

neonConfig.webSocketConstructor = ws;

/// True when the connection string's host is this machine. Neon and every other
/// hosted database have a real hostname, so they never match.
export function isLocalDatabaseUrl(connectionString: string): boolean {
  try {
    const { hostname } = new URL(connectionString);
    return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname);
  } catch {
    return false;
  }
}

// Kept on globalThis so Next dev hot reloads reuse one Neon pool instead of
// opening a new one on every module reload.
const globalForDb = globalThis as { hearmeDb?: PrismaClient };

/// Returns the one shared Prisma client, creating it on first use from the
/// validated env. Pass a different client to the shared-layer functions in tests.
export function getDb(): PrismaClient {
  if (!globalForDb.hearmeDb) {
    const env = getEnv();
    const adapter = isLocalDatabaseUrl(env.databaseUrl)
      ? new PrismaPg({ connectionString: env.databaseUrl })
      : new PrismaNeon({ connectionString: env.databaseUrl });
    globalForDb.hearmeDb = new PrismaClient({ adapter });
  }
  return globalForDb.hearmeDb;
}
