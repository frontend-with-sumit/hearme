import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

import { findAvoidedWords } from "./word-rule";

/// The word rule (spec 0005, AC-10): first how the scanner behaves on sample
/// code, then the real scan of the user facing source.

describe("findAvoidedWords", () => {
  const scan = (code: string) => findAvoidedWords(code, "sample.tsx");

  it("finds a word in a string literal, with its line", () => {
    expect(scan('const a = 1;\nconst b = "We offer therapy";')).toEqual([
      { word: "therapy", line: 2 },
    ]);
  });

  it("finds a word in a template literal, including between substitutions", () => {
    expect(scan("const a = `hello ${name} your Treatment ${n} plan`;")).toEqual(
      [{ word: "Treatment", line: 1 }],
    );
  });

  it("finds a word in JSX text and in a JSX attribute", () => {
    const hits = scan('<div title="counselling">A patient\n  story</div>;');
    expect(hits.map((hit) => hit.word).sort()).toEqual([
      "counselling",
      "patient",
    ]);
  });

  it("matches whole words only, ignoring case", () => {
    expect(
      scan('const a = "secure and patiently cured";').map((h) => h.word),
    ).toEqual(["cured"]);
    expect(scan('const a = "THERAPIST";')).toHaveLength(1);
  });

  it("covers the listed forms", () => {
    for (const word of [
      "therapist",
      "therapeutic",
      "counseling",
      "counsellor",
      "diagnosis",
      "diagnose",
      "clinical",
      "cure",
    ]) {
      expect(scan(`const a = "x ${word} y";`), word).toHaveLength(1);
    }
  });

  it("ignores comments and identifiers", () => {
    expect(
      scan(
        "// therapy is not offered\n/* patient */\nconst therapy = 1;\nfunction cure() {}",
      ),
    ).toEqual([]);
  });

  it("lets a line opt out with a marker on the same line", () => {
    expect(
      scan('const a = "It is not therapy"; // legal-copy-allow: a negation'),
    ).toEqual([]);
  });

  it("lets a line opt out with a marker on the line before", () => {
    expect(
      scan(
        '// legal-copy-allow: says what the service is not\nconst a = "It is not therapy";',
      ),
    ).toEqual([]);
    expect(
      scan("{/* legal-copy-allow: a negation */}\n<p>Not therapy.</p>;"),
    ).toEqual([]);
  });

  it("does not let a marker two lines up exempt a line", () => {
    expect(
      scan('// legal-copy-allow: x\nconst ok = 1;\nconst a = "therapy";'),
    ).toHaveLength(1);
  });
});

/// The user facing source: pages, booking, payments, legal and components.
const ROOTS = [
  "src/app",
  "src/booking",
  "src/payments",
  "src/legal",
  "src/components",
];
const EXEMPT_FILES = ["src/legal/content/snippets.ts"];
const isTestOrStory = (file: string) =>
  /\.(test|stories|type-test)\.(ts|tsx)$/.test(file);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) && !isTestOrStory(entry.name)
      ? [path]
      : [];
  });
}

describe("user facing source", () => {
  const root = process.cwd();
  const files = ROOTS.flatMap((dir) => sourceFiles(join(root, dir)))
    .map((file) => relative(root, file))
    .filter((file) => !EXEMPT_FILES.includes(file));

  it("reads a real set of files", () => {
    expect(files.length).toBeGreaterThan(20);
    expect(files).toContain("src/legal/content/terms.ts");
    expect(files).not.toContain("src/legal/content/snippets.ts");
  });

  it("never uses a word the service avoids", () => {
    const found = files.flatMap((file) =>
      findAvoidedWords(readFileSync(join(root, file), "utf8"), file).map(
        (hit) => `${file}:${hit.line} uses "${hit.word}"`,
      ),
    );
    expect(
      found,
      "Reword it, or mark a negation with legal-copy-allow",
    ).toEqual([]);
  });
});
