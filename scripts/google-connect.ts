import { config } from "dotenv";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { OAuth2Client } from "google-auth-library";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { encryptField } from "../src/shared/encryption";
import { getEnv } from "../src/shared/env";
import { CALENDAR_SCOPE } from "../src/shared/calendar/google";

config({ path: join(__dirname, "../.env.development.local") });

/// `pnpm google:connect` (spec 0004, AC-14): runs the Google OAuth consent once
/// on the engineer's machine with the single scope calendar.events, then stores
/// the encrypted refresh token, the scope and the dedicated calendar id in the
/// GoogleConnection singleton. Exits non zero and writes nothing on failure.
/// Use an OAuth client of type "Desktop app" (loopback redirects need no
/// registration) and set the consent screen to "In production", or the refresh
/// token expires after 7 days.

const PORT = 53682;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;

function waitForCode(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const params = new URL(req.url ?? "/", REDIRECT).searchParams;
      const code = params.get("code");
      res.end(
        code ? "Connected. You can close this tab." : "No code received.",
      );
      server.close();
      if (code) {
        resolve(code);
      } else {
        reject(new Error(params.get("error") ?? "No code"));
      }
    });
    server.listen(PORT, "127.0.0.1", () => {
      console.log(`Open this URL in your browser:\n\n${url}\n`);
    });
  });
}

async function main(): Promise<void> {
  const env = getEnv();
  const client = new OAuth2Client(
    env.googleClientId,
    env.googleClientSecret,
    REDIRECT,
  );
  const code = await waitForCode(
    client.generateAuthUrl({
      access_type: "offline",
      prompt: "consent",
      scope: [CALENDAR_SCOPE],
    }),
  );
  const { tokens } = await client.getToken(code);
  if (!tokens.refresh_token) {
    throw new Error(
      "Google returned no refresh token; remove the app's access and retry",
    );
  }

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const calendarId = (await rl.question("Dedicated calendar id: ")).trim();
  rl.close();
  if (!calendarId) {
    throw new Error("A calendar id is required");
  }

  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.directUrl }),
  });
  try {
    const existing = await db.googleConnection.findFirst();
    const id = existing?.id ?? randomUUID();
    const data = {
      refreshToken: encryptField(tokens.refresh_token, id, "refreshToken"),
      scopes: [CALENDAR_SCOPE],
      calendarId,
      status: "CONNECTED" as const,
      lastErrorAt: null,
      lastErrorMessage: null,
    };
    await db.googleConnection.upsert({
      where: { id },
      create: { id, ...data },
      update: data,
    });
    console.log("Google Calendar connected.");
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Connect failed");
  process.exit(1);
});
