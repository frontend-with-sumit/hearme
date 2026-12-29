/// Runs once when the Next.js server starts, so a missing or malformed secret
/// stops the boot instead of failing the first request that needs it. Node
/// only: env validation uses Buffer, which the Edge runtime lacks, and
/// NEXT_RUNTIME is the framework's own switch, not an app secret.
///
/// It also runs the legal launch guard a second time (spec 0005, AC-11): with
/// live Razorpay keys and any unfinished legal text the server refuses to
/// start. On Vercel this runs at each cold start.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getEnv } = await import("./shared/env");
    const env = getEnv();

    const { DOCUMENTS, HELPLINES, OPERATOR } = await import("./legal/content");
    const { enforceLaunchGuard, legalLaunchBlockers } =
      await import("./legal/launch-guard");
    const { NOTE_ERASURE_JOB_REGISTERED } =
      await import("./legal/retention-jobs");
    const { log } = await import("./shared/logger");
    enforceLaunchGuard(
      legalLaunchBlockers(
        env.razorpayKeyId,
        DOCUMENTS,
        OPERATOR,
        HELPLINES,
        NOTE_ERASURE_JOB_REGISTERED,
      ),
      "start",
      (message, blockers) => log.warn(message, { blockers }),
    );
  }
}
