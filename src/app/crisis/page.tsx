import { getDocument } from "@/legal/content";
import { CrisisNotice } from "@/legal/crisis-notice";
import { LegalPage } from "@/legal/legal-page";
import { legalMetadata } from "@/legal/metadata";

export const generateMetadata = () => legalMetadata("crisis");

/// The crisis page (spec 0005, AC-2): static, rendered from the content module.
export default function Page() {
  return (
    <LegalPage document={getDocument("crisis")}>
      <CrisisNotice />
    </LegalPage>
  );
}
