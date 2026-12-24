/// Fills the `{name}` tokens in a copy string from `snippets.ts` (spec 0006,
/// AC-8). The copy stays a plain string so the consent fingerprint covers it;
/// the values (a step number, the refund hours) are put in here at render.
/// A token with no value is left as written, so a typo shows up on screen.
export function fillTokens(
  template: string,
  values: Readonly<Record<string, string | number>>,
): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in values ? String(values[name]) : whole,
  );
}
