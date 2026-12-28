import { snippets } from "@/legal/content/snippets";

/// One card on step 1, already worked out for display (spec 0006, AC-1).
export type SessionCard = {
  id: string;
  name: string;
  /// "30 minutes · one thing off your chest"
  lengthLine: string;
  /// "₹900", price including GST.
  priceText: string;
};

export const SESSION_ERROR_ID = "session-error";
export const SESSION_FIELDSET_ID = "session-choice";

/// The step 1 cards as one native radio group (spec 0006, AC-2, AC-3, AC-9). Not
/// the Radix `RadioCardGroup`: its cards are buttons and cannot be chosen without
/// scripts. A real `fieldset` named by the page heading, real radio inputs (arrow
/// keys move the choice), the whole card is the label, and the chosen card is
/// shown by a thicker border and a filled ring, never by colour alone. Keep the
/// look in step with `RadioCard` in components/ui.
export function SessionPicker({
  cards,
  selectedId,
  invalid,
  headingId,
}: {
  cards: readonly SessionCard[];
  selectedId: string | undefined;
  /// True when the page was rendered with an error message above.
  invalid: boolean;
  headingId: string;
}) {
  return (
    <fieldset
      id={SESSION_FIELDSET_ID}
      aria-labelledby={headingId}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={invalid ? SESSION_ERROR_ID : undefined}
      className="flex min-w-0 flex-col gap-3"
    >
      {cards.map((card) => (
        <label
          key={card.id}
          className="bg-card border-input rounded-feature has-checked:border-primary has-focus-visible:outline-ring flex min-h-[88px] w-full cursor-pointer items-start gap-3.5 border-[1.5px] p-5 transition-colors duration-150 has-checked:border-2 has-checked:p-[calc(1.25rem-0.5px)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2"
        >
          <input
            type="radio"
            name="session"
            value={card.id}
            defaultChecked={card.id === selectedId}
            className="peer sr-only"
          />
          <span
            aria-hidden="true"
            className="bg-card border-input peer-checked:border-primary mt-0.5 size-[22px] shrink-0 rounded-full border-[1.5px] peer-checked:border-[7px]"
          />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex items-start justify-between gap-3">
              <span className="text-card-foreground font-serif text-[1.4375rem] leading-tight">
                {card.name}
              </span>
              <span className="text-card-foreground text-[1.25rem] leading-tight font-semibold">
                {card.priceText}
              </span>
            </span>
            <span className="text-muted-foreground text-[0.875rem]">
              {card.lengthLine}
            </span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/// The visible words for the two step 1 messages, by kind.
export function sessionErrorText(kind: "choose" | "unavailable"): string {
  return kind === "choose"
    ? snippets.chooseSessionError
    : snippets.sessionUnavailableError;
}
