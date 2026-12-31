/// The short form of the name shown on the pay screen (spec 0009, AC-10): the
/// first word of the stored name, trimmed and cut at 40 characters, or the whole
/// name (cut the same way) when that first word is one letter or ends in a full
/// stop, which makes it an initial ("A. Verma" is shown as "A. Verma").

const MAX_LENGTH = 40;

export function firstName(fullName: string): string {
  const name = fullName.trim();
  const first = name.split(/\s+/)[0] ?? "";
  const isInitial = [...first].length === 1 || first.endsWith(".");
  return [...(isInitial ? name : first)].slice(0, MAX_LENGTH).join("");
}
