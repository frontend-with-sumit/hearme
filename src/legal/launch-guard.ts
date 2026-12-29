import type { Helpline, LegalDocument, OperatorDetails } from "./content/types";
import { isPlaceholder } from "./content/types";

/// The launch guard (spec 0005, AC-11): real payments must not start while any
/// legal text is still a draft. The check is pure; `scripts/check-legal-launch.ts`
/// runs it before a build and `src/instrumentation.ts` runs it at server start.

export type LaunchBlocker = {
  kind:
    | "UNREVIEWED_DOCUMENT"
    | "PLACEHOLDER_IN_DOCUMENT"
    | "PLACEHOLDER_OPERATOR"
    | "PLACEHOLDER_HELPLINE"
    | "UNVERIFIED_HELPLINE"
    | "MISSING_NOTE_ERASURE_JOB";
  /// A plain sentence that names exactly what to fix.
  message: string;
};

export type LaunchCheck = {
  /// "live" when the Razorpay key id starts with `rzp_live_`.
  mode: "live" | "test";
  /// Every blocker found, in a stable order. Empty means ready.
  blockers: LaunchBlocker[];
};

/// Looks at the Razorpay key to decide the mode, then lists every blocker in
/// the documents, operator details and helplines. The blockers are listed in
/// both modes: test mode shows them as a warning, live mode refuses to start.
export function legalLaunchBlockers(
  razorpayKeyId: string,
  documents: readonly LegalDocument[],
  operator: OperatorDetails,
  helplines: readonly Helpline[],
  noteErasureJobRegistered: boolean,
): LaunchCheck {
  const blockers: LaunchBlocker[] = [];

  for (const document of documents) {
    if (!document.reviewed) {
      blockers.push({
        kind: "UNREVIEWED_DOCUMENT",
        message: `The ${document.slug} document is not marked reviewed.`,
      });
    }
    // A document marked reviewed that still holds a "to be written" block was
    // flipped too early.
    const left = document.sections.flatMap((section) =>
      section.blocks.filter(isPlaceholder).map(() => section.id),
    );
    if (document.reviewed && left.length > 0) {
      blockers.push({
        kind: "PLACEHOLDER_IN_DOCUMENT",
        message: `The ${document.slug} document is marked reviewed but still has text to be written in: ${left.join(", ")}.`,
      });
    }
  }

  for (const [field, value] of Object.entries(operator)) {
    if (isPlaceholder(value)) {
      blockers.push({
        kind: "PLACEHOLDER_OPERATOR",
        message: `The operator detail "${field}" is still a placeholder.`,
      });
    }
  }

  helplines.forEach((helpline, index) => {
    const name = isPlaceholder(helpline.label)
      ? `helpline ${index + 1}`
      : `the "${helpline.label}" helpline`;
    if (isPlaceholder(helpline.label) || isPlaceholder(helpline.number)) {
      blockers.push({
        kind: "PLACEHOLDER_HELPLINE",
        message: `The number for ${name} is still a placeholder.`,
      });
    }
    if (isPlaceholder(helpline.verifiedOn)) {
      blockers.push({
        kind: "UNVERIFIED_HELPLINE",
        message: `${name[0]?.toUpperCase()}${name.slice(1)} has not been checked: its verified on date is still a placeholder.`,
      });
    }
  });

  // Step 3 promises the note is deleted 7 days after the session (spec 0008).
  if (!noteErasureJobRegistered) {
    blockers.push({
      kind: "MISSING_NOTE_ERASURE_JOB",
      message:
        'The booking form says a note is "Deleted 7 days after your session", but the job that deletes it is not registered yet (item 17).',
    });
  }

  return {
    mode: razorpayKeyId.startsWith("rzp_live_") ? "live" : "test",
    blockers,
  };
}

/// Applies the result: live keys with any blocker throw an error that names
/// each one, so the build or the boot stops. Test keys only call `warn` and go
/// on. `where` says which check is running ("build" or "boot").
export function enforceLaunchGuard(
  check: LaunchCheck,
  where: string,
  warn: (message: string, blockers: string[]) => void,
): void {
  if (check.blockers.length === 0) return;
  const messages = check.blockers.map((blocker) => blocker.message);
  if (check.mode === "live") {
    throw new Error(
      `Refusing to ${where} with live Razorpay keys while legal text is unfinished:\n${messages.map((m) => `  - ${m}`).join("\n")}`,
    );
  }
  warn(
    `Legal text is unfinished (${messages.length}); this blocks live payments, not test mode.`,
    messages,
  );
}
