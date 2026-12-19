import { createHmac, randomUUID } from "node:crypto";
import { join } from "node:path";
import { config } from "dotenv";
import { Pool } from "pg";

/// Local testing aid: sends the running app a correctly signed `payment.captured`
/// webhook for a held booking, exactly as Razorpay would, so the confirm, calendar
/// and email steps can be tried without a card or UPI step. It signs with
/// RAZORPAY_WEBHOOK_SECRET, so the app must be running with the same secret.
/// Usage: pnpm payment:simulate <joinToken or /booking/<token> URL> [app url]
/// It reads DATABASE_URL, the database the app itself writes to.
/// It needs Razorpay test keys, and refuses any app url that is not localhost
/// unless you pass --tunnel for an ngrok address. Each deployed environment must
/// use its own webhook secret, never the one in .env.development.local.

config({ path: join(__dirname, "../.env.development.local") });

const SAFE_HOST = /^(localhost|127\.0\.0\.1|.+\.ngrok-free\.(app|dev))$/;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const allowTunnel = args.includes("--tunnel");
  const [input, appUrl = "http://localhost:3000"] = args.filter(
    (arg) => !arg.startsWith("--"),
  );
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!input || !secret) {
    throw new Error(
      "Usage: pnpm payment:simulate <joinToken or booking URL> [app url]; RAZORPAY_WEBHOOK_SECRET must be set",
    );
  }
  if (!process.env.RAZORPAY_KEY_ID?.startsWith("rzp_test_")) {
    throw new Error("Refusing to run without Razorpay test mode keys");
  }
  const host = new URL(appUrl).hostname;
  const local = host === "localhost" || host === "127.0.0.1";
  if (!local && !(allowTunnel && SAFE_HOST.test(host))) {
    throw new Error(
      "Refusing a non local app. A tunnel to your own dev server needs the --tunnel flag.",
    );
  }
  const joinToken = input.split("/booking/").pop()!.split(/[?#]/)[0];

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  let payment: { razorpayOrderId: string; amountInPaise: number } | undefined;
  try {
    const found = await pool.query(
      `SELECT p."razorpayOrderId", p."amountInPaise"
       FROM "Payment" p JOIN "Booking" b ON b."id" = p."bookingId"
       WHERE b."joinToken" = $1 ORDER BY p."createdAt" DESC LIMIT 1`,
      [joinToken],
    );
    payment = found.rows[0];
  } finally {
    await pool.end();
  }
  if (!payment) {
    throw new Error("No booking with a payment found for that token");
  }

  const body = JSON.stringify({
    event: "payment.captured",
    payload: {
      payment: {
        entity: {
          id: `pay_sim_${randomUUID().slice(0, 12).replaceAll("-", "")}`,
          order_id: payment.razorpayOrderId,
          amount: payment.amountInPaise,
          currency: "INR",
          status: "captured",
        },
      },
    },
  });
  const response = await fetch(`${appUrl}/api/webhooks/razorpay`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-razorpay-signature": createHmac("sha256", secret)
        .update(body)
        .digest("hex"),
      "x-razorpay-event-id": `evt_sim_${randomUUID()}`,
    },
    body,
  });
  console.log(`Webhook answered HTTP ${response.status}`);
  if (response.status !== 200) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
