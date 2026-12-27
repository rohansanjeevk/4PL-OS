// The number in what a person typed into a box (#1545): 52000.75, 52,000.75 or 1,00,000. Commas count only where they group
// thousands, so 52,75 is not read as 5275. Null when it is not a number, or not one yet.
const PLAIN = /^-?(\d+\.?\d*|\.\d+)$/;
const GROUPED = /^-?\d{1,3}(,\d{2,3})*,\d{3}(\.\d*)?$/;
export function typedNumber(text: string): number | null {
  const t = text.trim();
  if (PLAIN.test(t)) return Number(t);
  return GROUPED.test(t) ? Number(t.replaceAll(',', '')) : null;
}
