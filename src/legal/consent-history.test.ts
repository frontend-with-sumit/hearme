import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { canonicalContent, contentFingerprint } from "./content/canonical";
import { CONSENT_VERSION } from "./content/settings";
import { compareVersions, parseVersion } from "./content/version";

/// The consent version guard (spec 0005, AC-8). The text a visitor accepts and
/// the version stored on their booking must not drift apart: a change to any
/// word needs a new dated version and a new entry in consent-history.json.

type HistoryEntry = { version: string; fingerprint: string };

const history = JSON.parse(
  readFileSync(new URL("./consent-history.json", import.meta.url), "utf8"),
) as HistoryEntry[];

describe("consent history", () => {
  it("is a non empty list of version and fingerprint entries", () => {
    expect(history.length).toBeGreaterThan(0);
    for (const entry of history) {
      expect(
        parseVersion(entry.version),
        `bad version ${entry.version}`,
      ).toBeDefined();
      expect(entry.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("ends with the current version and the current fingerprint", () => {
    const last = history[history.length - 1];
    const current = contentFingerprint();
    expect(
      last,
      `The legal text changed. Set CONSENT_VERSION in src/legal/content/settings.ts to a new, later version, then append { "version": "<new version>", "fingerprint": "${current}" } to src/legal/consent-history.json.`,
    ).toEqual({ version: CONSENT_VERSION, fingerprint: current });
  });

  it("only moves forward: each version is later than the one before", () => {
    const parsed = history.map((entry) => parseVersion(entry.version));
    parsed.forEach((version, index) => {
      const previous = parsed[index - 1];
      if (index === 0 || !version || !previous) return;
      expect(
        compareVersions(version, previous),
        `${history[index]?.version} is not later than ${history[index - 1]?.version}`,
      ).toBeGreaterThan(0);
    });
  });

  it("gives every new version a different fingerprint from the one before", () => {
    history.forEach((entry, index) => {
      const previous = history[index - 1];
      if (!previous) return;
      expect(
        entry.fingerprint,
        `${entry.version} repeats the fingerprint of ${previous.version}`,
      ).not.toBe(previous.fingerprint);
    });
  });
});

describe("content fingerprint", () => {
  it("is stable for the same content", () => {
    expect(contentFingerprint()).toBe(contentFingerprint());
  });

  it("covers the words a visitor reads, the numbers and the draft flag", () => {
    const text = canonicalContent();
    expect(text).toContain("Service terms");
    expect(text).toContain("I am 18 or over");
    expect(text).toContain('"REFUND_WINDOW_HOURS":24');
    expect(text).toContain('"reviewed":false');
    expect(text).toContain('"lastUpdated":"2026-12-20"');
  });

  it("does not depend on the version itself", () => {
    expect(canonicalContent()).not.toContain(`"CONSENT_VERSION"`);
  });

  it("writes object keys in sorted order", () => {
    const text = canonicalContent();
    expect(text.indexOf('"documents"')).toBeLessThan(
      text.indexOf('"helplines"'),
    );
    expect(text.indexOf('"helplines"')).toBeLessThan(
      text.indexOf('"operator"'),
    );
    expect(text.indexOf('"operator"')).toBeLessThan(text.indexOf('"settings"'));
    expect(text.indexOf('"settings"')).toBeLessThan(text.indexOf('"snippets"'));
  });
});
