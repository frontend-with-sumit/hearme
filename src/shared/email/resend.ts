import { Resend } from "resend";
import { getEnv } from "../env";
import { providerErrorFromStatus } from "../provider-error";
import type { EmailProvider } from "./email-provider";

/// Resend implementation of EmailProvider (spec 0004, AC-12).

/// The slice of the Resend SDK this adapter uses.
export type ResendClient = {
  emails: {
    send: (
      payload: { from: string; to: string[]; subject: string; text: string },
      options: { idempotencyKey: string },
    ) => Promise<{
      data: { id: string } | null;
      error: {
        message: string;
        name?: string;
        statusCode?: number | null;
      } | null;
    }>;
  };
};

/// Builds the EmailProvider on top of a Resend client.
export function createResendProvider(client: ResendClient): EmailProvider {
  return {
    async send(input, idempotencyKey) {
      try {
        const { data, error } = await client.emails.send(
          {
            from: input.from,
            to: [input.to],
            subject: input.subject,
            text: input.text,
          },
          { idempotencyKey },
        );
        if (error || !data) {
          return {
            ok: false,
            error: providerErrorFromStatus(
              // Same key still in flight: retry. A key reused with a different
              // payload is a real conflict and stays terminal.
              error?.name === "concurrent_idempotent_requests"
                ? 429
                : (error?.statusCode ?? undefined),
              error?.message ?? "Resend returned no data",
              error?.name,
            ),
          };
        }
        return { ok: true, value: { messageId: data.id } };
      } catch (error) {
        // A throw means the request never got an answer: retryable.
        return {
          ok: false,
          error: providerErrorFromStatus(
            undefined,
            error instanceof Error ? error.message : "Resend request failed",
          ),
        };
      }
    },
  };
}

let cached: EmailProvider | undefined;

/// The app's EmailProvider, built once from RESEND_API_KEY.
export function getEmailProvider(): EmailProvider {
  if (!cached) {
    cached = createResendProvider(
      new Resend(getEnv().resendApiKey) as unknown as ResendClient,
    );
  }
  return cached;
}
