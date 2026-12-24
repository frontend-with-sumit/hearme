import Link from "next/link";

import { snippets } from "./content/snippets";

const linkClass =
  "touch-target text-body-small text-muted-foreground hover:text-foreground inline-flex min-h-11 items-center underline underline-offset-4";

/// The footer shown on every page (spec 0005, AC-4): a Legal navigation to the
/// terms, privacy notice and refund policy, and a link to urgent help. It sits
/// in the root layout outside <main>, so it is a page level footer landmark.
export function LegalFooter() {
  return (
    <footer className="border-border mt-auto border-t py-6">
      {/* Same width and side padding as the legal pages, so the edges line up. */}
      <div className="mx-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-6">
        <nav aria-label={snippets.footerLegalNavLabel}>
          <ul className="flex flex-wrap gap-x-6">
            <li>
              <Link href="/terms" className={linkClass}>
                {snippets.footerTerms}
              </Link>
            </li>
            <li>
              <Link href="/privacy" className={linkClass}>
                {snippets.footerPrivacy}
              </Link>
            </li>
            <li>
              <Link href="/refunds" className={linkClass}>
                {snippets.footerRefunds}
              </Link>
            </li>
          </ul>
        </nav>
        <Link href="/crisis" className={linkClass}>
          {snippets.footerUrgentHelp}
        </Link>
      </div>
    </footer>
  );
}
