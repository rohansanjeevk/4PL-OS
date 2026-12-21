/** A declared value in the reader's supported currencies, normalised without changing its amount. */
export function normValue(v: string): string {
  const m = /(USD|EUR|INR|US\$|\$|€|₹)\s?(\d[\d,]*(?:\.\d{1,2})?)/i.exec(v);
  if (!m) return v.trim();
  const ccy = /€|EUR/i.test(m[1]) ? 'EUR' : /₹|INR/i.test(m[1]) ? 'INR' : 'USD';
  return `${ccy} ${Number(m[2].replace(/,/g, '')).toFixed(2)}`;
}
export const parseValue = (v: string): { ccy: 'USD' | 'EUR' | 'INR'; amount: number } | null => {
  const m = /^(USD|EUR|INR) (\d+(?:\.\d+)?)$/.exec(normValue(v));
  return m ? { ccy: m[1] as 'USD' | 'EUR' | 'INR', amount: Number(m[2]) } : null;
};

/** Every code must occur in the quoted passage, not just be a prefix of a longer code. */
export function hsSupported(value: string, evidence: string): boolean {
  const parts = value.split(/[,;]+/).map((x) => x.trim());
  if (!parts.length || parts.some((x) => !x || !/^[\d.\s]+$/.test(x))) return false;
  return parts.every((part) => {
    const code = part.replace(/[.\s]/g, '');
    if (!/^(?:\d{6}|\d{8})$/.test(code)) return false;
    const digits = code.split('').join('[.\\s-]*');
    return new RegExp(`(?<![\\d.-])${digits}(?![.\\s-]*\\d)`).test(evidence);
  });
}

/** Compare complete currency-and-amount pairs, never a substring of an integer. */
export function valueSupported(value: string, evidence: string): boolean {
  if (!/^(?:USD|EUR|INR|US\$|\$|€|₹)\s?\d[\d,]*(?:\.\d{1,2})?$/i.test(value.trim())) return false;
  const expected = parseValue(value);
  if (!expected || !Number.isFinite(expected.amount)) return false;
  // An unqualified "$" is ambiguous (USD, CAD, AUD, etc.); it does not prove USD.
  const values = evidence.matchAll(/(?<![A-Za-z])(?:USD|EUR|INR|US\$|€|₹)\s?\d[\d,]*(?:\.\d{1,2})?(?![A-Za-z0-9_,]|\.\d)/gi);
  for (const m of values) {
    const found = parseValue(m[0]);
    if (found && found.ccy === expected.ccy && found.amount === expected.amount) return true;
  }
  return false;
}
