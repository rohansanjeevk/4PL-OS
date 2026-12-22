// The steps of a figure that counts to its new value (#1073). Only two texts that are the same figure with a different
// number can count: "₹1,20,000" to "₹1,35,500", "82%" to "85%". Anything else changes at once.
const NUMBER = /\d[\d,]*(?:\.\d+)?/g;
const SIGN = /^[₹$€£+−\-~≈<>\s]*$/; // what may stand before it: a reference such as "SHP-104" does not count
const MONTH = /^\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;

function read(text: string) {
  const found = [...text.matchAll(NUMBER)];
  if (found.length !== 1) return null;
  const at = found[0].index;
  const digits = found[0][0];
  const before = text.slice(0, at);
  const after = text.slice(at + digits.length);
  if (!SIGN.test(before) || MONTH.test(after)) return null;
  return { before, after, digits, value: Number(digits.replace(/,/g, '')), places: digits.split('.')[1]?.length ?? 0 };
}

/** What to show a share `p` (0 to 1) of the way from one text to the other, or null when they cannot be counted between. */
export function countStep(from: string, to: string): ((p: number) => string) | null {
  const a = read(from);
  const b = read(to);
  if (!a || !b || a.before !== b.before || a.after !== b.after || a.value === b.value) return null;
  const write = (locale: string | null, v: number) => (locale ? v.toLocaleString(locale, { minimumFractionDigits: b.places, maximumFractionDigits: b.places }) : v.toFixed(b.places));
  // grouped as the two figures are: Indian, Western, or not at all
  const locale = [null, 'en-IN', 'en-GB'].find((l) => write(l, b.value) === b.digits && write(l, Number(a.value.toFixed(b.places))).split('.')[0] === a.digits.split('.')[0]);
  if (locale === undefined) return null;
  return (p) => (p >= 1 ? to : p <= 0 ? from : `${b.before}${write(locale, a.value + (b.value - a.value) * p)}${b.after}`);
}
