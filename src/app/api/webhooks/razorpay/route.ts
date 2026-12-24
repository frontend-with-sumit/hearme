import { handleRazorpayWebhook } from "@/payments/handle-razorpay-webhook";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { sendBookingConfirmed } from "@/shared/inngest";
import { getPaymentProvider } from "@/shared/payments/razorpay";

/// POST /api/webhooks/razorpay (spec 0004, AC-6 to AC-10). The raw body is read
/// as text because the signature covers its exact bytes. POST handlers are
/// never cached, and Prisma needs the Node runtime (the default).
export async function POST(request: Request): Promise<Response> {
  const rawBody = await request.text();
  const { status } = await handleRazorpayWebhook(
    {
      rawBody,
      signature: request.headers.get("x-razorpay-signature"),
      eventId: request.headers.get("x-razorpay-event-id"),
    },
    {
      db: getDb(),
      payments: getPaymentProvider(),
      webhookSecret: getEnv().razorpayWebhookSecret,
      sendConfirmed: sendBookingConfirmed,
      now: () => new Date(),
    },
  );
  return new Response(null, { status });
}
