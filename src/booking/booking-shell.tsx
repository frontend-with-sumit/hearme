import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Icon } from "@/components/ui/icon";
import { Wordmark } from "@/components/wordmark";
import { snippets } from "@/legal/content/snippets";
import { cn } from "@/lib/utils";

import { fillTokens } from "./fill-tokens";

/// How many steps the booking flow has (spec 0006, AC-1). Steps 2 to 4 reuse the shell.
export const BOOKING_STEPS = 4;

/// The frame every booking step sits in (spec 0006, AC-1, AC-9): a top bar with
/// a Back link, the wordmark and "step/total", a four segment progress bar, then
/// the step's own content. The segments are decorative; screen readers get the
/// text "Step 1 of 4" instead. The Back link is a plain link, so it works
/// without scripts.
export function BookingShell({
  step,
  backHref,
  children,
}: {
  step: number;
  backHref: string;
  children: ReactNode;
}) {
  const values = { step, total: BOOKING_STEPS };
  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col">
      <header className="flex flex-col gap-3.5 px-4 pt-3.5 pb-[18px]">
        <div className="flex items-center justify-between">
          <Link
            href={backHref}
            aria-label={snippets.bookBackLabel}
            className="touch-target text-foreground flex size-11 items-center justify-center"
          >
            <Icon icon={ChevronLeft} size={22} />
          </Link>
          <Wordmark />
          <p className="text-muted-foreground w-11 text-right text-[0.8125rem] font-semibold">
            <span aria-hidden="true">
              {fillTokens(snippets.bookProgressShort, values)}
            </span>
            <span className="sr-only">
              {fillTokens(snippets.bookProgressLabel, values)}
            </span>
          </p>
        </div>
        <div aria-hidden="true" className="flex gap-1.5 px-1">
          {Array.from({ length: BOOKING_STEPS }, (_, index) => (
            <span
              key={index}
              className={cn(
                "h-1 flex-1 rounded-full",
                index < step ? "bg-primary" : "bg-border",
              )}
            />
          ))}
        </div>
      </header>
      {children}
    </div>
  );
}
