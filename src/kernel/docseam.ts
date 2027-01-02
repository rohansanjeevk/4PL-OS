// Shipment documents as the kernel reads them (#2123): the document types, the projection of
// attached papers and their comparison with the booking, moved unchanged from docs.ts so the
// rule-based reader, the Claude prompt and the sample document there stay off the first screen.
// docs.ts re-exports these, so its screens and tests are unchanged; do not import docs.ts
// statically from anything the entry reaches.
import type { ShipmentState } from './types';
import { CLIENT, LOC, LOCATIONS } from './ref';
import { excId, type RuleHit } from './rules';
import { hsReviewProblem, parseValue, type HsReviewReason } from './docEvidence';
import type { FamilyId } from './eventfamily';

export type DocKind = 'BL' | 'AWB' | 'INVOICE' | 'PACKING_LIST' | 'BOE' | 'COO' | 'SHIPPING_BILL' | 'OTHER';
export type FieldKey = 'grossWeightKg' | 'pieces' | 'shipper' | 'consignee' | 'incoterm' | 'pol' | 'pod' | 'hsCodes' | 'MBL' | 'HBL' | 'MAWB' | 'HAWB' | 'Container' | 'PO' | 'invoiceNo' | 'value' | 'origin' | 'irn';
export const FIELD_LABEL: Record<FieldKey, string> = {
  grossWeightKg: 'Gross weight',
  pieces: 'Packages',
  shipper: 'Shipper',
  consignee: 'Consignee',
  incoterm: 'Incoterm',
  pol: 'Port or airport of loading',
  pod: 'Port or airport of discharge',
  hsCodes: 'HS codes',
  MBL: 'Master bill of lading',
  HBL: 'House bill of lading',
  MAWB: 'Master air waybill',
  HAWB: 'House air waybill',
  Container: 'Container',
  PO: 'Purchase order',
  invoiceNo: 'Invoice number',
  value: 'Declared value',
  origin: 'Country of origin',
  irn: 'E-invoice reference (IRN)',
};
export interface Field {
  value: string;
  evidence: string;
}
export interface Doc {
  id: string;
  name: string;
  kind: DocKind;
  sha256: string;
  by: 'claude' | 'rules';
  fields: Partial<Record<FieldKey, Field>>;
  excerpt: string; // the first part of the text, for showing passages in context
  unread?: string[]; // what the reader could not make out
  /** Projected human review; never trusted directly from an attachment. */
  hsReview?: { replacementId: string; reason: HsReviewReason; by: string; at: number };
}
export type DocEvent =
  /** `replaces`: a corrected paper takes the place of one already here (#1238); the old one stays on record */
  | { type: 'DOC_ATTACHED'; doc: Doc; replaces?: string }
  | { type: 'DOC_MISMATCH_DECIDED'; docId: string; field: FieldKey; right: 'document' | 'booking'; note?: string }
  | { type: 'DOC_HS_REVIEWED'; docId: string; replacementId: string; reason: HsReviewReason };

/** Security-pack family of each DocEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const DOC_EVENT_FAMILY: Record<DocEvent['type'], FamilyId> = {
  DOC_ATTACHED: 'shipments',
  DOC_HS_REVIEWED: 'shipments', DOC_MISMATCH_DECIDED: 'shipments',
};

// ---------- compared with the booking ----------
export interface Mismatch {
  docId: string;
  docName: string;
  field: FieldKey;
  document: string;
  booking: string; // what the booking, or the other document, says
  against: 'booking' | string; // 'booking', or the other document's name
  evidence: string;
  decided?: { right: 'document' | 'booking'; by: string; at: number; note?: string };
}
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !['pvt', 'ltd', 'limited', 'private', 'gmbh', 'inc', 'llc', 'the', 'and', 'co'].includes(w));
/** Trade words many companies share; agreeing only on one of these says nothing about which company it is (#479). */
const GENERIC = new Set([
  'pharma', 'pharmaceutical', 'pharmaceuticals', 'textiles', 'textile', 'foods', 'food', 'logistics', 'exports', 'export', 'imports', 'import', 'industries', 'industry', 'industrial', 'trading', 'trade', 'electronics', 'electronic', 'auto', 'automotive', 'components', 'component', 'parts', 'appliances', 'appliance', 'home', 'india', 'indian', 'international', 'global', 'group', 'holdings', 'enterprises', 'enterprise', 'solutions', 'services', 'service', 'systems', 'system', 'technologies', 'technology', 'labs', 'laboratories', 'chemicals', 'chemical', 'plastics', 'plastic', 'steel', 'metals', 'metal', 'engineering', 'engineers', 'manufacturing', 'manufacturers', 'products', 'product', 'consumer', 'retail', 'distribution', 'distributors', 'agency', 'agencies', 'company', 'corporation', 'corp', 'business', 'ventures', 'associates', 'brothers', 'sons', 'general', 'national', 'united', 'new', 'modern', 'quality',
]);
const distinctive = (s: string) => words(s).filter((w) => !GENERIC.has(w));
/** Small spelling slips in a long word: one edit, or two in a word of nine letters or more. */
const nearWord = (a: string, b: string) => {
  if (a === b) return true;
  const max = Math.min(a.length, b.length) >= 9 ? 2 : Math.min(a.length, b.length) >= 5 ? 1 : 0;
  if (!max || Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length] <= max;
};
/**
 * The same party when the distinctive part of the name agrees — exactly, or with a small spelling slip.
 * Sharing only a trade word ("Sarvottam Pharma" for the client "Saraswati Pharma") is a different company (#479).
 * A name with no distinctive part at all matches only the identical name.
 */
export const sameParty = (a: string, b: string) => {
  const da = distinctive(a);
  const db = distinctive(b);
  if (!da.length || !db.length) return words(a).join(' ') === words(b).join(' ') && words(a).length > 0;
  return da.some((x) => db.some((y) => nearWord(x, y)));
};
/**
 * The place a document names: its whole name, else its code as a word, else its name without the bracket, else the
 * word in its bracket. The strongest kind of match wins, and the longer text within a kind, so "Kolkata port (Syama
 * Prasad Mookerjee)" is the port and not "Dankuni DC (Kolkata)" whose bracket says Kolkata (#477).
 */
export const placeOf = (s: string) => {
  const t = s.toLowerCase();
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let best: string | undefined;
  let top = 0;
  for (const l of LOCATIONS) {
    const name = l.name.toLowerCase();
    const bare = name.replace(/\s*\(.*\)/, '');
    const paren = /\((\w+)\)/.exec(name)?.[1];
    const code = l.code.toLowerCase();
    const sc = t.includes(name) ? 4000 + name.length : code && new RegExp(`(^|[^a-z0-9])${esc(code)}($|[^a-z0-9])`).test(t) ? 3000 + code.length : bare && t.includes(bare) ? 2000 + bare.length : paren && t.includes(paren) ? 1000 + paren.length : 0;
    if (sc > top) (top = sc), (best = l.id);
  }
  return best;
};
/** The main leg's ports or airports, where a document's loading and discharge should match. */
/** Two documents' HS codes agree when each code on one is the same as, or the start of, a code on the other: an
 *  invoice giving 8471.30 and a bill of entry giving 8471.30.10 agree (#460). */
export function sameHs(a: string, b: string): boolean {
  const list = (x: string) => x.split(/[,\s]+/).map((c) => c.replace(/\D/g, '')).filter(Boolean);
  const A = list(a);
  const B = list(b);
  const covered = (xs: string[], ys: string[]) => xs.every((x) => ys.some((y) => x.startsWith(y) || y.startsWith(x)));
  return covered(A, B) && covered(B, A);
}
function mainPorts(s: ShipmentState) {
  const l = s.legs.find((x) => x.mode === 'ocean' || x.mode === 'air') ?? s.legs[0];
  return { from: l.from, to: l.to };
}
export function mismatches(s: ShipmentState, docs: Doc[], decisions: Map<string, Mismatch['decided']>): Mismatch[] {
  const out: Mismatch[] = [];
  const client = CLIENT[s.plan.clientId]?.name ?? '';
  const ports = mainPorts(s);
  const add = (d: Doc, field: FieldKey, document: string, booking: string, against = 'booking') => out.push({ docId: d.id, docName: d.name, field, document, booking, against, evidence: d.fields[field]?.evidence ?? '', decided: decisions.get(`${d.id}|${field}`) });
  for (const d of docs) {
    const f = d.fields;
    if (f.grossWeightKg) {
      const v = Number(f.grossWeightKg.value);
      const b = s.plan.weightKg;
      if (Math.abs(v - b) > Math.max(50, b * 0.02)) add(d, 'grossWeightKg', `${v.toLocaleString('en-IN')} kg`, `${b.toLocaleString('en-IN')} kg`);
    }
    if (f.pieces && Number(f.pieces.value) !== s.plan.pieces) add(d, 'pieces', f.pieces.value, String(s.plan.pieces));
    if (f.incoterm && f.incoterm.value !== s.plan.incoterm) add(d, 'incoterm', f.incoterm.value, s.plan.incoterm);
    // the client is the shipper on exports and the consignee on imports: a mismatch only if neither names it
    if (client && (f.shipper || f.consignee) && ![f.shipper, f.consignee].some((x) => x && sameParty(x.value, client))) add(d, f.consignee ? 'consignee' : 'shipper', (f.consignee ?? f.shipper)!.value, `${client} (the client)`);
    if (d.kind === 'BL' || d.kind === 'AWB') {
      // A named port or airport the OS does not know is a difference to settle, not a
      // pass (#480): every planted port difference the synthetic test missed was a
      // place not on record. Only a field that actually names a place is flagged.
      const port = (field: 'pol' | 'pod', booked: string) => {
        const v = f[field]?.value.trim();
        if (!v || !/[a-z]/i.test(v)) return;
        const found = placeOf(v);
        if (found && found !== booked) add(d, field, v, LOC[booked]?.name ?? booked);
        else if (!found) add(d, field, `${v} (not a place on record)`, LOC[booked]?.name ?? booked);
      };
      port('pol', ports.from);
      port('pod', ports.to);
    }
    for (const k of ['MBL', 'HBL', 'MAWB', 'HAWB', 'Container', 'PO'] as const) {
      const b = s.plan.refs[k];
      if (f[k] && b && !b.split(/[,\s]+/).some((x) => x.replace(/\W/g, '').toUpperCase() === f[k]!.value.replace(/\W/g, '').toUpperCase())) add(d, k, f[k]!.value, b);
    }
  }
  // across documents: HS codes and weights should agree
  for (let i = 0; i < docs.length; i++)
    for (let j = i + 1; j < docs.length; j++) {
      const a = docs[i],
        b = docs[j];
      if (a.fields.hsCodes && b.fields.hsCodes && !sameHs(a.fields.hsCodes.value, b.fields.hsCodes.value)) add(b, 'hsCodes', b.fields.hsCodes.value, a.fields.hsCodes.value, a.name);
      // the declared value on the invoice and on the bill of entry should agree (to a rupee, a cent)
      const va = a.fields.value ? parseValue(a.fields.value.value) : null;
      const vb = b.fields.value ? parseValue(b.fields.value.value) : null;
      if (va && vb && (va.ccy !== vb.ccy || Math.abs(va.amount - vb.amount) > 1)) add(b, 'value', b.fields.value!.value, a.fields.value!.value, a.name);
    }
  return out;
}
export interface ReplacedDoc {
  doc: Doc;
  /** the paper that took its place */
  by: string;
  byName: string;
  at: number;
}
/** `docs` holds the papers that count now; one that a corrected paper replaced is in `replaced`, so no check reads it. */
export function projectDocs(events: { type: string; recordedAt: number; actor: string }[]): { docs: Map<string, Doc[]>; decisions: Map<string, Mismatch['decided']>; attachedAt: Map<string, number>; replaced: Map<string, ReplacedDoc[]> } {
  const swaps: { sid: string; old: string; by: string; byName: string; at: number }[] = [];
  const docs = new Map<string, Doc[]>();
  const attachedAt = new Map<string, number>();
  const attachedOnShipment = new Map<string, Map<string, number>>();
  const decisions = new Map<string, Mismatch['decided']>();
  const reviews: { shipmentId: string; docId: string; replacementId: string; reason: HsReviewReason; actor: string; recordedAt: number; id: string }[] = [];
  for (const e0 of events) {
    const e = e0 as typeof e0 & Record<string, any>;
    if (e.type === 'DOC_ATTACHED') {
      const sid = e.shipmentId as string;
      const list = docs.get(sid) ?? [];
      if (!list.some((d) => d.id === e.doc.id)) {
        const attached = { ...e.doc } as Doc;
        delete attached.hsReview; // a review is accepted only from its own event
        list.push(attached);
        if (typeof e.replaces === 'string' && e.replaces !== attached.id) swaps.push({ sid, old: e.replaces, by: attached.id, byName: attached.name, at: e.recordedAt });
        attachedAt.set(e.doc.id, e.recordedAt);
        const dates = attachedOnShipment.get(sid) ?? new Map<string, number>();
        dates.set(e.doc.id, e.recordedAt);
        attachedOnShipment.set(sid, dates);
      }
      docs.set(sid, list);
    } else if (e.type === 'DOC_MISMATCH_DECIDED') decisions.set(`${e.docId}|${e.field}`, { right: e.right, by: e.actor, at: e.recordedAt, note: e.note });
    else if (e.type === 'DOC_HS_REVIEWED' && e.source === 'manual' && typeof e.shipmentId === 'string' && typeof e.docId === 'string' && typeof e.replacementId === 'string' && typeof e.actor === 'string' && !!e.actor.trim() && e.actor.trim().toLowerCase() !== 'system' && Number.isFinite(e.recordedAt))
      reviews.push({ shipmentId: e.shipmentId, docId: e.docId, replacementId: e.replacementId, reason: e.reason, actor: e.actor, recordedAt: e.recordedAt, id: String(e.id ?? '') });
  }
  reviews.sort((a, b) => a.recordedAt - b.recordedAt || a.id.localeCompare(b.id));
  for (const e of reviews) {
    const list = docs.get(e.shipmentId);
    if (!list || hsReviewProblem(list, e.docId, e.replacementId, e.reason)) continue;
    const dates = attachedOnShipment.get(e.shipmentId);
    const originalAt = dates?.get(e.docId), replacementAt = dates?.get(e.replacementId);
    if (!Number.isFinite(originalAt) || !Number.isFinite(replacementAt) || e.recordedAt < originalAt! || e.recordedAt < replacementAt!) continue;
    const index = list.findIndex((d) => d.id === e.docId);
    list[index] = { ...list[index], hsReview: { replacementId: e.replacementId, reason: e.reason, by: e.actor, at: e.recordedAt } };
  }
  const replaced = new Map<string, ReplacedDoc[]>();
  for (const w of swaps.sort((a, b) => a.at - b.at)) {
    const here = docs.get(w.sid) ?? [];
    const old = here.find((x) => x.id === w.old);
    // only a paper of the same kind that is still here, and only while its successor is too
    if (!old || here.find((x) => x.id === w.by)?.kind !== old.kind) continue;
    docs.set(w.sid, here.filter((x) => x !== old));
    replaced.set(w.sid, [...(replaced.get(w.sid) ?? []), { doc: old, by: w.by, byName: w.byName, at: w.at }]);
  }
  return { docs, decisions, attachedAt, replaced };
}
/** An open DOC_MISMATCH exception for every shipment with a difference no one has decided. */
export function docHits(ships: Map<string, ShipmentState>, p: ReturnType<typeof projectDocs>): { shipmentId: string; rule: string; hit: RuleHit }[] {
  const out: { shipmentId: string; rule: string; hit: RuleHit }[] = [];
  for (const [sid, ds] of p.docs) {
    const s = ships.get(sid);
    if (!s) continue;
    const open = mismatches(s, ds, p.decisions).filter((m) => !m.decided);
    if (!open.length) continue;
    out.push({ shipmentId: sid, rule: 'DOC_MISMATCH', hit: { legSeq: 0, openedAt: Math.min(...open.map((m) => p.attachedAt.get(m.docId) ?? s.lastEventAt)), severity: open.some((m) => m.field === 'grossWeightKg' || m.field === 'consignee' || m.field === 'hsCodes' || m.field === 'value') ? 'high' : 'medium', title: `${open.length} document difference${open.length === 1 ? '' : 's'} to settle`, detail: open.map((m) => `${FIELD_LABEL[m.field]}: ${m.document} on the ${m.docName}, ${m.booking} on the ${m.against === 'booking' ? 'booking' : m.against}`).join('; ') } });
  }
  return out;
}
export const docExceptionId = (sid: string) => excId(sid, 'DOC_MISMATCH', 0);
