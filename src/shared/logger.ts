/// Small structured logger with a redaction list (spec 0004, AC-3; spec 0001).
/// Writes one JSON line per call. Any field whose name looks personal or secret
/// is replaced with "[redacted]" at every depth, so a careless
/// `log.info("x", { email })` can never put a client's details in a log.

type Level = "debug" | "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

const REDACTED_TOKENS = new Set([
  "name",
  "email",
  "phone",
  "contact",
  "note",
  "notes",
  "vpa",
  "card",
  "token",
  "secret",
  "password",
  "authorization",
  "signature",
  "cookie",
]);

function isRedactedKey(key: string): boolean {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((token) => REDACTED_TOKENS.has(token));
}

function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) {
    return "[truncated]";
  }
  if (Array.isArray(value)) {
    return value.map((item) => redact(item, depth + 1));
  }
  if (value instanceof Error) {
    // Messages from our own code are safe; stacks can embed values, so drop them.
    return { name: value.name, message: value.message };
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, nested]) => [
        key,
        isRedactedKey(key) ? "[redacted]" : redact(nested, depth + 1),
      ]),
    );
  }
  return value;
}

/// Returns a copy of the fields with every personal or secret looking key redacted.
export function redactFields(fields: LogFields): LogFields {
  return redact(fields) as LogFields;
}

function write(level: Level, message: string, fields: LogFields = {}): void {
  const line = JSON.stringify({
    level,
    message,
    time: new Date().toISOString(),
    ...redactFields(fields),
  });
  (level === "error" || level === "warn" ? console.error : console.log)(line);
}

/// The app's logger. Prefer ids (booking id, event id) over any personal value.
export const log = {
  debug: (message: string, fields?: LogFields) =>
    write("debug", message, fields),
  info: (message: string, fields?: LogFields) => write("info", message, fields),
  warn: (message: string, fields?: LogFields) => write("warn", message, fields),
  error: (message: string, fields?: LogFields) =>
    write("error", message, fields),
};
