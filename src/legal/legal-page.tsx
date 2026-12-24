import { Alert } from "@/components/ui/alert";

import { snippets } from "./content/snippets";
import type { Block, LegalDocument } from "./content/types";

/// Shown as a date in India time, whatever zone the server runs in.
const dateFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "long",
  year: "numeric",
});

const formatUpdated = (lastUpdated: string): string =>
  dateFormat.format(new Date(`${lastUpdated}T00:00:00+05:30`));

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case "paragraph":
      return <p>{block.text}</p>;
    case "list":
      return (
        <ul className="list-disc space-y-1 pl-6">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      );
    case "placeholder":
      return (
        <div
          data-slot="to-be-written"
          className="rounded-alert border-input text-helper text-muted-foreground flex flex-col gap-1 border border-dashed p-3.5"
        >
          <p className="text-label text-foreground">{snippets.toBeWritten}</p>
          <p>{block.note}</p>
        </div>
      );
  }
}

/// One legal document as a page (spec 0005, AC-2): a single h1, the last
/// updated date, a draft banner while it is unreviewed, and each section under
/// a heading with an anchor id. A server component: no script, no cookie.
export function LegalPage({
  document,
  children,
}: {
  document: LegalDocument;
  /// Extra content shown after the sections, such as the helpline list.
  children?: React.ReactNode;
}) {
  return (
    <article className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-6 py-16">
      <header className="flex flex-col gap-3">
        <h1 className="text-heading-1 font-serif">{document.title}</h1>
        <p className="text-helper text-muted-foreground">
          {snippets.lastUpdatedLabel}{" "}
          <time dateTime={document.lastUpdated}>
            {formatUpdated(document.lastUpdated)}
          </time>
        </p>
        {document.reviewed ? undefined : (
          <Alert tone="warning">{snippets.draftBanner}</Alert>
        )}
      </header>

      {document.sections.map((section) => (
        <section
          key={section.id}
          aria-labelledby={section.id}
          className="flex flex-col gap-3"
        >
          <h2 id={section.id} className="text-card-title">
            {section.heading}
          </h2>
          {section.blocks.map((block, index) => (
            <BlockView key={index} block={block} />
          ))}
        </section>
      ))}

      {children}
    </article>
  );
}
