import { getDocument } from "@/legal/content";
import { LegalPage } from "@/legal/legal-page";
import { legalMetadata } from "@/legal/metadata";

export const generateMetadata = () => legalMetadata("privacy");

/// The privacy page (spec 0005, AC-2): static, rendered from the content module.
export default function Page() {
  return <LegalPage document={getDocument("privacy")} />;
}
