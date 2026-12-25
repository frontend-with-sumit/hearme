import { parseSessionParam } from "./session-types";

/// Works out which screen /book shows from the address and the bookable
/// sessions (spec 0006, AC-2 to AC-4, AC-10). Pure: no database, no request.
/// Nothing is stored; the visitor's place is in the address.

export type BookableSession = {
  id: string;
  name: string;
  tagline: string;
  durationMinutes: number;
  priceInPaise: number;
  gstRatePercent: number;
};

export type SearchParams = Record<string, string | string[] | undefined>;

export type BookView =
  | { kind: "closed" }
  | {
      kind: "choose";
      selectedId: string | undefined;
      /// "choose": nothing picked. "unavailable": a value that cannot be used.
      error: "choose" | "unavailable" | undefined;
    }
  /// Step 2 (`step=time`) and the placeholder step 3 (`step=details`), spec 0007.
  | { kind: "time" | "details"; session: BookableSession };

const first = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

/// The screen for this address. `sessions` are the bookable rows by sortOrder.
export function resolveBookView(
  params: SearchParams,
  sessions: readonly BookableSession[],
): BookView {
  if (sessions.length === 0) return { kind: "closed" };

  const step = first(params.step);
  const wantsTime = step === "time" || step === "details";
  const rawSession = first(params.session);
  const present = rawSession !== undefined && rawSession !== "";
  const parsed = parseSessionParam(params.session);
  const match = sessions.find((session) => session.id === parsed);

  if (match) {
    return wantsTime
      ? { kind: step === "details" ? "details" : "time", session: match }
      : { kind: "choose", selectedId: match.id, error: undefined };
  }

  // A message is only ever shown with nothing selected, so the alert never
  // contradicts the screen (spec 0006, AC-4).
  if (present) {
    return { kind: "choose", selectedId: undefined, error: "unavailable" };
  }
  if (wantsTime) {
    return { kind: "choose", selectedId: undefined, error: "choose" };
  }
  // Plain open with only one bookable session: it is preselected (AC-2).
  const only = sessions.length === 1 ? sessions[0]?.id : undefined;
  return { kind: "choose", selectedId: only, error: undefined };
}
