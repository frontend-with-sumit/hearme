import { join } from "node:path";
import { config } from "dotenv";

/// Build time launch guard (spec 0005, AC-11), run by `prebuild`. A build with
/// live Razorpay keys fails here, before anything is deployed, while any legal
/// document, operator detail or helpline is still a draft. With test keys it
/// prints a warning and the build goes on.
///
/// tsx does not load Next's env files, so they are read here in Next's own
/// order for a production build (the first file to set a value wins). On Vercel
/// and in CI the values already come from the environment.
const root = join(__dirname, "..");
for (const file of [
  ".env.production.local",
  ".env.local",
  ".env.production",
  ".env",
]) {
  config({ path: join(root, file), quiet: true });
}

async function main() {
  const { getEnv } = await import("../src/shared/env");
  const { DOCUMENTS, HELPLINES, OPERATOR } =
    await import("../src/legal/content");
  const { NOTE_ERASURE_JOB_REGISTERED } =
    await import("../src/legal/retention-jobs");
  const { enforceLaunchGuard, legalLaunchBlockers } =
    await import("../src/legal/launch-guard");

  const check = legalLaunchBlockers(
    getEnv().razorpayKeyId,
    DOCUMENTS,
    OPERATOR,
    HELPLINES,
    NOTE_ERASURE_JOB_REGISTERED,
  );
  enforceLaunchGuard(check, "build", (message, blockers) => {
    console.warn(`warning: ${message}`);
    for (const blocker of blockers) console.warn(`  - ${blocker}`);
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
