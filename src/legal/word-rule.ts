import ts from "typescript";

import { WORDS_TO_AVOID } from "./content/snippets";

/// The "words to avoid" rule (spec 0005, AC-10). HearMe is a supportive
/// conversation, never therapy, so certain words must not appear in anything a
/// visitor reads. This reads source code as a syntax tree and looks only at
/// text a visitor can see: string literals, template literal text and JSX text.
/// Code comments and identifiers are never checked. It matches whole words,
/// ignoring case, so "secure" and "patiently" are fine.
///
/// A line that says what the service is NOT can opt out with a
/// `legal-copy-allow: <reason>` comment on the same line or the line before.
///
/// It is a net, not a proof: it cannot see a word split across two strings or
/// built from pieces.

export const ALLOW_MARKER = "legal-copy-allow:";

export type WordRuleHit = { word: string; line: number };

const pattern = new RegExp(`\\b(${WORDS_TO_AVOID.join("|")})\\b`, "gi");

/// Finds every avoided word in the visitor facing text of one source file.
export function findAvoidedWords(
  sourceText: string,
  fileName = "file.tsx",
): WordRuleHit[] {
  const source = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const lines = sourceText.split("\n");
  const allowed = (line: number) =>
    lines[line - 1]?.includes(ALLOW_MARKER) ||
    lines[line - 2]?.includes(ALLOW_MARKER);

  const hits: WordRuleHit[] = [];

  /// Checks `text`, which starts at `offset` in the file.
  const check = (text: string, offset: number) => {
    for (const match of text.matchAll(pattern)) {
      const position = offset + (match.index ?? 0);
      const line = source.getLineAndCharacterOfPosition(position).line + 1;
      if (!allowed(line)) hits.push({ word: match[0], line });
    }
  };

  const visit = (node: ts.Node) => {
    // `text` is the decoded value, so an escape like \u0074 is read as the
    // letter it stands for; the offset is only used to find the line.
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      check(node.text, node.getStart() + 1);
    } else if (ts.isJsxText(node)) {
      check(node.text, node.getStart());
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}
