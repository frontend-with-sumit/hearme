import { createHash } from "node:crypto";

import { HELPLINES } from "./helplines";
import { DOCUMENTS } from "./index";
import { OPERATOR } from "./operator";
import {
  CONTACT_RETENTION_DAYS,
  NOTE_RETENTION_DAYS,
  REFUND_WINDOW_HOURS,
} from "./settings";
import { snippets } from "./snippets";

/// JSON with every object's keys sorted, so the same content always gives the
/// same text whatever order its keys were written in. Arrays keep their order,
/// because the order of sections and list items is part of what a visitor reads.
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

/// Everything a visitor reads, as sorted key JSON (spec 0005, AC-8): all
/// documents (including `reviewed`, `lastUpdated` and `description`), the
/// snippets, the operator details, the helplines and the settings numbers.
/// `CONSENT_VERSION` is left out on purpose: a new version must not change the
/// fingerprint that decides whether a new version is needed.
export function canonicalContent(): string {
  return stableStringify({
    documents: DOCUMENTS,
    snippets,
    operator: OPERATOR,
    helplines: HELPLINES,
    settings: {
      REFUND_WINDOW_HOURS,
      CONTACT_RETENTION_DAYS,
      NOTE_RETENTION_DAYS,
    },
  });
}

/// The SHA 256 of the canonical content, as hex.
export function contentFingerprint(): string {
  return createHash("sha256").update(canonicalContent()).digest("hex");
}
