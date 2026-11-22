/// The one error shape every provider adapter returns (spec 0001): marked
/// retryable (a retry may succeed: network, 5xx, rate limit) or terminal (a
/// retry cannot help: bad input, auth, not found). Adapters return this inside
/// a Result and never throw across the provider boundary.
export type ProviderError = {
  kind: "RETRYABLE" | "TERMINAL";
  /// Safe to log: never carries personal data or secrets.
  message: string;
  /// The provider's own error code, when it gave one.
  code?: string;
};

/// Classifies an HTTP status: 408, 429 and 5xx are worth retrying, every other
/// status (400, 401, 403, 404, 409 ...) is terminal. No status at all means the
/// request never got an answer (network failure), which is retryable.
export function providerErrorFromStatus(
  status: number | undefined,
  message: string,
  code?: string,
): ProviderError {
  const retryable =
    status === undefined || status === 408 || status === 429 || status >= 500;
  return { kind: retryable ? "RETRYABLE" : "TERMINAL", message, code };
}
