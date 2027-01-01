// Read-only checks for a shipment's export documents. Values and passages come from attached documents;
// the checks do not write a classification, submit a declaration, or assert that a document is correct.
import type { Doc, FieldKey } from './docs';
import type { TariffSchedule } from './tariff';

export interface DocumentDifference {
  field: FieldKey;
  first: { document: string; kind: Doc['kind']; value: string; evidence: string };
  second: { document: string; kind: Doc['kind']; value: string; evidence: string };
}

const CHECK_FIELDS: FieldKey[] = ['pieces', 'grossWeightKg', 'value', 'shipper', 'consignee', 'hsCodes', 'incoterm'];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
const codes = (s: string) => s.split(/[,\s]+/).map((x) => x.replace(/\D/g, '')).filter(Boolean);
const money = (s: string) => {
  const m = /(USD|US\$|\$|EUR|€|INR|₹)\s*(\d[\d,]*(?:\.\d+)?)/i.exec(s);
  if (!m) return null;
  const ccy = /^(USD|US\$|\$)$/i.test(m[1]) ? 'USD' : /^(EUR|€)$/i.test(m[1]) ? 'EUR' : 'INR';
  return { ccy, amount: Number(m[2].replace(/,/g, '')) };
};
const equal = (field: FieldKey, a: string, b: string): boolean => {
  if (field === 'hsCodes') {
    const x = codes(a), y = codes(b);
    return !!x.length && !!y.length && x.every((v) => y.some((w) => v.startsWith(w) || w.startsWith(v))) && y.every((v) => x.some((w) => v.startsWith(w) || w.startsWith(v)));
  }
  if (field === 'pieces' || field === 'grossWeightKg') {
    const x = Number(a.replace(/,/g, '')), y = Number(b.replace(/,/g, ''));
    return Number.isFinite(x) && Number.isFinite(y) && x === y;
  }
  if (field === 'value') {
    const x = money(a), y = money(b);
    return !!x && !!y && x.ccy === y.ccy && x.amount === y.amount;
  }
  return norm(a) === norm(b);
};

/** Compare only fields that have an evidence passage in both documents; missing fields are not treated as matches. */
export function compareDocumentSet(docs: readonly Doc[]): DocumentDifference[] {
  const out: DocumentDifference[] = [];
  for (let i = 0; i < docs.length; i++) for (let j = i + 1; j < docs.length; j++) {
    const a = docs[i], b = docs[j];
    for (const field of CHECK_FIELDS) {
      const x = a.fields[field], y = b.fields[field];
      if (!x?.value.trim() || !x.evidence.trim() || !y?.value.trim() || !y.evidence.trim() || equal(field, x.value, y.value)) continue;
      out.push({ field, first: { document: a.name, kind: a.kind, value: x.value, evidence: x.evidence }, second: { document: b.name, kind: b.kind, value: y.value, evidence: y.evidence } });
    }
  }
  return out;
}

export type DifferenceQueue = 'quantity' | 'terms' | 'parties' | 'hs' | 'all';

const QUEUE_FIELDS: Record<Exclude<DifferenceQueue, 'all'>, readonly FieldKey[]> = {
  quantity: ['pieces', 'grossWeightKg'],
  terms: ['value', 'incoterm'],
  parties: ['shipper', 'consignee'],
  hs: ['hsCodes'],
};

/** Queue filter for the differences list, by the same field each difference row states; the four queues partition the differences. */
export function filterDifferences<T extends { field: FieldKey }>(differences: readonly T[], queue: DifferenceQueue): T[] {
  if (queue === 'all') return [...differences];
  return differences.filter((d) => QUEUE_FIELDS[queue].includes(d.field));
}

export interface HsSuggestion { code: string; description: string; terms: string[]; confidence: 'strong' | 'partial' }
const STOP = new Set(['and', 'the', 'for', 'with', 'other', 'parts', 'products', 'product', 'goods', 'articles', 'including', 'excluding', 'made', 'from']);
const terms = (s: string) => [...new Set((s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter((w) => !STOP.has(w)))];
/** Keyword overlap in the imported schedule, not a probability or a customs classification. */
export function suggestHs(description: string, schedule: TariffSchedule | null): HsSuggestion[] {
  const query = terms(description);
  if (!query.length || !schedule) return [];
  return [...schedule.lines.values()].flatMap((line) => {
    if (!line.description) return [];
    const words = new Set(terms(line.description));
    const matching = query.filter((w) => words.has(w));
    if (!matching.length) return [];
    return [{ code: line.code, description: line.description, terms: matching, confidence: matching.length >= 2 && matching.length / query.length >= 0.6 ? 'strong' as const : 'partial' as const }];
  }).sort((a, b) => b.terms.length - a.terms.length || a.code.localeCompare(b.code)).slice(0, 10);
}
