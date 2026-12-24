import { describe, expect, it } from "vitest";

import { HELPLINES, snippets } from "./content";
import { placeholder } from "./content/snippets";
import type { Helpline } from "./content/types";
import { crisisText, helplineViews } from "./crisis-text";

/// The crisis notice text (spec 0005, AC-12), shared by the page and the email.
const verified: Helpline = {
  label: "Test helpline",
  number: "1234",
  verifiedOn: "2027-01-02",
};

describe("crisisText", () => {
  it("starts with the not an emergency service sentence and the introduction", () => {
    const [first, second] = crisisText().split("\n");
    expect(first).toBe(snippets.notEmergency);
    expect(second).toBe(snippets.crisisHelpIntro);
  });

  it("lists one line per helpline, with placeholders shown as plain words", () => {
    const lines = crisisText().split("\n").slice(2);
    expect(lines).toHaveLength(HELPLINES.length);
    for (const line of lines) {
      expect(line).toContain(snippets.helplinePlaceholder);
      expect(line).not.toContain("checked on");
    }
  });

  it("shows the number and the date it was checked once a person fills them in", () => {
    expect(crisisText([verified])).toContain(
      "- Test helpline: 1234 (checked on 2027-01-02)",
    );
  });

  it("is deterministic, so a retried email has the same body", () => {
    expect(crisisText([verified])).toBe(crisisText([verified]));
  });
});

describe("helplineViews", () => {
  it("turns each placeholder part into plain words and leaves values alone", () => {
    expect(
      helplineViews([
        {
          label: placeholder("x"),
          number: "999",
          verifiedOn: placeholder("y"),
        },
      ]),
    ).toEqual([
      {
        label: snippets.helplinePlaceholder,
        number: "999",
        verifiedOn: undefined,
      },
    ]);
  });
});
