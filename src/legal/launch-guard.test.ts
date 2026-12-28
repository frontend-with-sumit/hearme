import { describe, expect, it, vi } from "vitest";

import { HELPLINES, OPERATOR, DOCUMENTS } from "./content";
import { placeholder } from "./content/snippets";
import type { Helpline, LegalDocument, OperatorDetails } from "./content/types";
import { enforceLaunchGuard, legalLaunchBlockers } from "./launch-guard";

/// The launch guard (spec 0005, AC-11).

const LIVE = "rzp_live_abc123";
const TEST = "rzp_test_abc123";

const readyDocument: LegalDocument = {
  slug: "terms",
  title: "Service terms",
  description: "d",
  reviewed: true,
  lastUpdated: "2027-01-01",
  sections: [
    { id: "a", heading: "A", blocks: [{ kind: "paragraph", text: "Words." }] },
  ],
};
const readyOperator: OperatorDetails = {
  legalName: "HearMe Pvt Ltd",
  address: "1 Main Road",
  contactEmail: "hello@hearme.test",
  grievanceContact: "Asha, grievance@hearme.test",
};
const readyHelpline: Helpline = {
  label: "Helpline",
  number: "1234",
  verifiedOn: "2027-01-01",
};

const check = (
  key: string,
  overrides: {
    documents?: LegalDocument[];
    operator?: OperatorDetails;
    helplines?: Helpline[];
    noteErasureJobRegistered?: boolean;
  } = {},
) =>
  legalLaunchBlockers(
    key,
    overrides.documents ?? [readyDocument],
    overrides.operator ?? readyOperator,
    overrides.helplines ?? [readyHelpline],
    overrides.noteErasureJobRegistered ?? true,
  );

describe("legalLaunchBlockers", () => {
  it("blocks live payments while the 7 day note deletion job is not registered (spec 0008, AC-11)", () => {
    const result = check(LIVE, { noteErasureJobRegistered: false });
    expect(result.blockers.map((b) => b.kind)).toEqual([
      "MISSING_NOTE_ERASURE_JOB",
    ]);
    expect(result.blockers[0]?.message).toContain("item 17");
  });

  it("finds nothing to fix when everything is reviewed and filled in", () => {
    expect(check(LIVE)).toEqual({ mode: "live", blockers: [] });
  });

  it("reads the mode from the key prefix", () => {
    expect(check(LIVE).mode).toBe("live");
    expect(check(TEST).mode).toBe("test");
    expect(check("k").mode).toBe("test");
  });

  it("flags an unreviewed document", () => {
    const result = check(LIVE, {
      documents: [{ ...readyDocument, slug: "privacy", reviewed: false }],
    });
    expect(result.blockers).toEqual([
      {
        kind: "UNREVIEWED_DOCUMENT",
        message: "The privacy document is not marked reviewed.",
      },
    ]);
  });

  it("flags a reviewed document that still has text to be written", () => {
    const result = check(LIVE, {
      documents: [
        {
          ...readyDocument,
          sections: [
            { id: "x", heading: "X", blocks: [placeholder("write me")] },
          ],
        },
      ],
    });
    expect(result.blockers).toMatchObject([
      { kind: "PLACEHOLDER_IN_DOCUMENT" },
    ]);
    expect(result.blockers[0]?.message).toContain("x");
  });

  it("flags each placeholder operator detail by name", () => {
    const result = check(LIVE, {
      operator: {
        ...readyOperator,
        address: placeholder("a"),
        grievanceContact: placeholder("g"),
      },
    });
    expect(result.blockers.map((b) => b.kind)).toEqual([
      "PLACEHOLDER_OPERATOR",
      "PLACEHOLDER_OPERATOR",
    ]);
    expect(result.blockers[0]?.message).toContain("address");
    expect(result.blockers[1]?.message).toContain("grievanceContact");
  });

  it("flags a placeholder helpline number and an unverified helpline separately", () => {
    const result = check(LIVE, {
      helplines: [
        { ...readyHelpline, number: placeholder("n") },
        { ...readyHelpline, label: "Second", verifiedOn: placeholder("d") },
      ],
    });
    expect(result.blockers.map((b) => b.kind)).toEqual([
      "PLACEHOLDER_HELPLINE",
      "UNVERIFIED_HELPLINE",
    ]);
  });

  it("lists every blocker for the shipped draft content", () => {
    const result = legalLaunchBlockers(
      LIVE,
      DOCUMENTS,
      OPERATOR,
      HELPLINES,
      false,
    );
    const kinds = result.blockers.map((b) => b.kind);
    expect(kinds.filter((k) => k === "UNREVIEWED_DOCUMENT")).toHaveLength(4);
    expect(kinds.filter((k) => k === "PLACEHOLDER_OPERATOR")).toHaveLength(4);
    expect(kinds.filter((k) => k === "PLACEHOLDER_HELPLINE")).toHaveLength(2);
    expect(kinds.filter((k) => k === "UNVERIFIED_HELPLINE")).toHaveLength(2);
  });
});

describe("enforceLaunchGuard", () => {
  const draft = () =>
    legalLaunchBlockers(LIVE, DOCUMENTS, OPERATOR, HELPLINES, false);

  it("stops a live build, naming every blocker", () => {
    const result = draft();
    const run = () => enforceLaunchGuard(result, "build", vi.fn());
    expect(run).toThrow(/Refusing to build with live Razorpay keys/);
    for (const blocker of result.blockers) {
      expect(run).toThrow(blocker.message);
    }
  });

  it("stops a live boot with the word boot", () => {
    expect(() => enforceLaunchGuard(draft(), "start", vi.fn())).toThrow(
      /Refusing to start/,
    );
  });

  it("only warns with test keys, and goes on", () => {
    const warn = vi.fn();
    const result = { ...draft(), mode: "test" as const };

    expect(() => enforceLaunchGuard(result, "build", warn)).not.toThrow();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[1]).toHaveLength(result.blockers.length);
  });

  it("does nothing when there is nothing to fix", () => {
    const warn = vi.fn();
    enforceLaunchGuard(check(LIVE), "build", warn);
    enforceLaunchGuard(check(TEST), "build", warn);
    expect(warn).not.toHaveBeenCalled();
  });
});
