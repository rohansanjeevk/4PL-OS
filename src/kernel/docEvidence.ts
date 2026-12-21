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

export const HS_UNREAD_WARNING = 'HS codes: unsupported length or ambiguous continuation; check the original document before estimating duty';
export type HsReviewReason = 'corrected-document' | 'wrong-document';
export interface HsReviewDocument {
  id?: string;
  unread?: readonly string[];
  fields?: { hsCodes?: { value: string; evidence: string } };
  hsReview?: { replacementId: string; reason: HsReviewReason };
}
const unreadHs = (d: HsReviewDocument) => !!d.unread?.some((message) => message.startsWith('HS codes:'));

/** The replacement is another attached document on the same shipment; a person chooses it explicitly. */
export function hsReviewProblem(docs: readonly HsReviewDocument[], docId: string, replacementId: string, reason: string): string | null {
  const original = docs.find((d) => d.id === docId), replacement = docs.find((d) => d.id === replacementId);
  if (!original || !unreadHs(original)) return 'The original document has no unresolved HS field.';
  if (!replacement || replacementId === docId) return 'Choose a different document attached to this shipment.';
  if (reason !== 'corrected-document' && reason !== 'wrong-document') return 'Choose why the document is being replaced.';
  const field = replacement.fields?.hsCodes;
  if (unreadHs(replacement) || !field || !hsSupported(field.value, field.evidence)) return 'The replacement needs a supported HS list and its evidence.';
  return null;
}

/** A refused HS field blocks shipment-wide estimates until a valid human review is projected. */
export function hasUnresolvedHs(docs: readonly HsReviewDocument[]): boolean {
  return docs.some((d) => unreadHs(d) && (!d.id || !d.hsReview || !!hsReviewProblem(docs, d.id, d.hsReview.replacementId, d.hsReview.reason)));
}

/** Read a labelled HS list without shortening a code or keeping a partial list. */
export function readHsCodes(text: string): { field?: { value: string; evidence: string }; unsupported: boolean } {
  const part = String.raw`(?:\d{4,}(?:\.\d{2})+|\d{4}(?:[ \t]+\d{2})+|\d{6,})`;
  const label = String.raw`\b(?:HS|H\.S\.|HSN|tariff)[ \t]*(?:codes?)?[ \t]*(?:no\.?)?[ \t]*:?[ \t]*`;
  const re = new RegExp(String.raw`${label}(${part}(?:[ \t]*[,;][ \t]*${part})*)\b(?!\.\d)`, 'gi');
  const codes: string[] = [];
  const passages: string[] = [];
  const starts = new Set<number>();
  let unsupported = false;
  for (const m of text.matchAll(re)) {
    starts.add(m.index ?? 0);
    const values = m[1].split(/[,;]/).map((v) => v.replace(/[.\s]/g, ''));
    if (values.some((v) => !/^(?:\d{6}|\d{8})$/.test(v))) unsupported = true;
    // A numeric continuation that was not part of the list is ambiguous: do not keep only the first code.
    const tail = text.slice((m.index ?? 0) + m[0].length);
    if (/^[ \t]*[,;][ \t]*(?:\r?\n[ \t]*)?\d/.test(tail) || /^(?:[ \t]+|\r?\n[ \t]*)\d{2,}\b/.test(tail)) unsupported = true;
    codes.push(...values);
    passages.push(m[0]);
  }
  // A labelled numeric field the parser could not consume must not disappear from an otherwise valid list.
  for (const m of text.matchAll(new RegExp(`${label}(?=\\d)`, 'gi'))) if (!starts.has(m.index ?? 0)) unsupported = true;
  if (new RegExp(`${label}\\r?\\n[ \\t]*\\d`, 'i').test(text)) unsupported = true;
  if (unsupported || !codes.length) return { unsupported };
  return { field: { value: [...new Set(codes)].sort().join(', '), evidence: passages.join('; ').slice(0, 200) }, unsupported: false };
}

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
