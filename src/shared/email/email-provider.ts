import type { ProviderError } from "../provider-error";
import type { Result } from "../result";

/// The email boundary (spec 0001, 0004). Typed retryable or terminal errors,
/// never a bare throw.

export type SendEmailInput = {
  from: string;
  to: string;
  subject: string;
  text: string;
};

export type EmailProvider = {
  /// Sends one email. The idempotency key makes a retry with the same payload
  /// send nothing twice, so the body must be rendered from stored columns only.
  send(
    input: SendEmailInput,
    idempotencyKey: string,
  ): Promise<Result<{ messageId: string }, ProviderError>>;
};
