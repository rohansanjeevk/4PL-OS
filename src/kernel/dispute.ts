import { parseSchedule, describe } from './freetime';
// Freight audit dispute packs (#415): the proof behind each flagged line of a carrier invoice.
//
// For every flagged line the pack holds what the OS has on record, and only that:
//   the contract basis    the rate card version the audit used (or the accepted tender), who published it and when,
//                         and the document it was read from
//   the contract passage  the exact words the contract reader tied to that charge (#17), carried on the card as
//                         `passages`. A card typed in, imported from a sheet or made from sample quotes has none, and
//                         a person's note on an extra charge is not the contract's words, so neither is quoted
//   the deciding times    actual times only, each with where it came from: dock gate arrival and release for
//                         detention (docks.ts), discharge and gate-out for demurrage, arrival and release for airport
//                         storage, pick-up and delivery for base freight. A planned or estimated time is never used
//   the proof of delivery what the driver sent through the delivery link (#152): receiver, capture and receipt
//                         times, location if shared, and the photo and signature paths in the private "pod" bucket
//                         with the SHA-256 recorded when they arrived. Only for a leg that ends in the delivery
// Anything the pack needs and the OS does not hold is listed as missing, never filled in (rule 7).
//
// The letter is drafted from the pack. The rule-based letter quotes each passage exactly and lists what is
// attached; Claude may reword it (ai.ts `draftDispute`), but a draft that drops or changes a passage, or brings
// in a number the pack does not have, is refused and the rule-based letter stands. Nothing is sent from the OS:
// a person exports the pack (print to PDF, or the letter and a list of the evidence as files) and sends it.
import type { ShipmentState } from './types';
import type { CardState, ChargeCode, InvoiceState, LegContract, LineMatch, RateCard } from './audit';
import { CHARGE_LABEL, gateOut } from './audit';
import { dateFormat, exactMoney } from './intl';
import type { Gate } from './surcharges';
import { deliveryCaptures } from './podlink';
import { LOC, PARTY } from './ref';
import { newNumbers } from './briefing';


const r2 = (v: number) => Math.round(v * 100) / 100;
/** The lines a dispute is about: the same set the dispute dialog and the overbilled total use. */
export const FLAGGED = new Set(['over', 'included', 'unexpected', 'duplicate']);
export const flaggedLines = (inv: InvoiceState) => inv.matches.filter((m) => FLAGGED.has(m.status));
const disputedOn = (m: LineMatch) => r2(Math.max(0, m.variance));
/** What a dispute of this invoice asks back: the letter's total, and the figure on the button that opens it (#1589). */
export const disputedTotal = (inv: InvoiceState) => r2(flaggedLines(inv).reduce((a, m) => a + disputedOn(m), 0));

export interface PackTime {
  label: string;
  at: number;
  /** a location id, for showing the time in local time */
  loc?: string;
  source: string;
}
export interface PackPassage {
  text: string;
  /** the document the contract reader read it from */
  doc: string;
}
export interface PackPod {
  shipmentId: string;
  legSeq: number;
  captureId: string;
  signedBy: string;
  capturedAt: number;
  receivedAt: number;
  photo: { path: string; sha256: string };
  signature: { path: string; sha256: string };
  geo?: { lat: number; lon: number; accuracyM: number };
  driver: string;
}
export interface PackLine {
  n: number;
  code: LineMatch['code'];
  description: string;
  ref: string;
  status: LineMatch['status'];
  billed: number;
  payable: number;
  disputed: number;
  why: string;
  shipmentId?: string;
  shipmentRef?: string;
  legSeq?: number;
  basis?: { kind: 'ratecard'; id: string; version: number; publishedBy: string; publishedAt: number; validFrom: number; validTo: number; doc?: string } | { kind: 'tender'; text: string };
  passage?: PackPassage;
  times: PackTime[];
  pod?: PackPod;
  missing: string[];
}
export interface Attachment {
  line: number;
  kind: 'passage' | 'ratecard' | 'times' | 'pod-photo' | 'pod-signature' | 'pod-record';
  label: string;
  path?: string;
  sha256?: string;
}
export interface DisputePack {
  invoiceId: string;
  invoiceNo: string;
  carrier: string;
  partyId: string;
  date: number;
  ccy: InvoiceState['ccy'];
  amount: number;
  lines: PackLine[];
  attached: Attachment[];
  missing: { line: number; what: string }[];
  simulated: boolean;
}

export interface PackContext {
  shipments: Map<string, ShipmentState>;
  cards: Map<string, CardState>;
  contractFor: (sid: string, seq: number) => LegContract;
  gates?: Map<string, Gate>;
  /** the sandbox, or a sample invoice: the pack and its letter say so (rule 8) */
  simulated: boolean;
}

/** A time in the place's own time zone, with its name; India time when the place is unknown. */
export function when(t: number, loc?: string): string {
  const l = loc ? LOC[loc] : undefined;
  const f = dateFormat('en-GB', { timeZone: l?.tz ?? 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  return `${f.format(t)} ${l ? `${l.name} local time` : 'India time'}`;
}
const dayFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
const dayLabels = new Map<number, string>();
const dayOf = (t: number) => {
  const day = Math.floor((t + 5.5 * 36e5) / 864e5);
  let label = dayLabels.get(day);
  if (!label) dayLabels.set(day, (label = dayFmt.format(t)));
  return label;
};

type Leg = ShipmentState['legs'][number];
const act = (leg: Leg | undefined, code: string) => leg?.milestones.find((m) => m.code === code)?.act;
const endsInDelivery = (leg: Leg | undefined) => leg?.milestones[leg.milestones.length - 1]?.code === 'DELIVERED';

/** The actual times that decide a charge, and what is missing for it. */
function timesFor(code: LineMatch['code'], s: ShipmentState, leg: Leg, gates: Map<string, Gate> | undefined, terms?: LegContract['container']): { times: PackTime[]; missing: string[] } {
  const times: PackTime[] = [];
  const missing: string[] = [];
  const name = (id: string) => LOC[id]?.name ?? id;
  if (code === 'DETENTION' && leg.mode === 'road') {
    const g = gates?.get(s.id);
    if (g && g.site === leg.to) {
      if (g.arrivedAt != null) times.push({ label: `Gate arrival at ${name(g.site)}`, at: g.arrivedAt, loc: g.site, source: 'the dock’s gate times' });
      else missing.push(`the gate arrival time at ${name(leg.to)}`);
      if (g.releasedAt != null) times.push({ label: `Gate release at ${name(g.site)}`, at: g.releasedAt, loc: g.site, source: 'the dock’s gate times' });
      else missing.push(`the gate release time at ${name(leg.to)}`);
    } else missing.push(`the gate arrival and release times at ${name(leg.to)} (no dock appointment there)`);
  } else if (terms && (code === 'DETENTION' || code === 'DEMURRAGE')) {
    const record = (label: string, at: number | undefined, loc: string) => {
      if (at != null) times.push({ label: label + ' at ' + name(loc), at, loc, source: 'the shipment’s events' });
      else missing.push(label + ' at ' + name(loc));
    };
    if (code === 'DETENTION' && terms.detention) {
      record('Gate-out', terms.gate, leg.to);
      record('Empty return', terms.returned, leg.to);
    }
    if (code === 'DEMURRAGE' && terms.demurrage) {
      record('Discharge', act(leg, 'DISCHARGED'), leg.to);
      record('Gate-out', terms.gate, leg.to);
    }
    if (code === 'DETENTION' && terms.origin?.detention) {
      record('Empty release', terms.origin.release, leg.from);
      record('Receipt', act(leg, 'RECEIVED'), leg.from);
    }
    if (code === 'DEMURRAGE' && terms.origin?.demurrage) {
      record('Receipt', act(leg, 'RECEIVED'), leg.from);
      record('Loading', act(leg, 'LOADED'), leg.from);
    }
  } else if (code === 'DETENTION') {

    const out = gateOut(s, leg.seq);
    if (out != null) times.push({ label: `Gate-out at ${name(leg.to)}`, at: out, loc: leg.to, source: 'the shipment’s milestones' });
    else missing.push(`the actual gate-out time at ${name(leg.to)}`);
    missing.push('the time the empty container was returned');
  } else if (code === 'DEMURRAGE') {
    const disc = act(leg, 'DISCHARGED');
    const out = gateOut(s, leg.seq);
    if (disc != null) times.push({ label: `Discharged at ${name(leg.to)}`, at: disc, loc: leg.to, source: 'the shipment’s milestones' });
    else missing.push(`the actual discharge time at ${name(leg.to)}`);
    if (out != null) times.push({ label: `Gate-out at ${name(leg.to)}`, at: out, loc: leg.to, source: 'the shipment’s milestones' });
    else missing.push(`the actual gate-out time at ${name(leg.to)}`);
  } else if (code === 'STORAGE') {
    const arr = act(leg, 'ARRIVED');
    const av = act(leg, 'AVAILABLE');
    if (arr != null) times.push({ label: `Arrived at ${name(leg.to)}`, at: arr, loc: leg.to, source: 'the shipment’s milestones' });
    else missing.push(`the actual arrival time at ${name(leg.to)}`);
    if (av != null) times.push({ label: `Released at ${name(leg.to)}`, at: av, loc: leg.to, source: 'the shipment’s milestones' });
    else missing.push(`the actual release time at ${name(leg.to)}`);
  } else if (code === 'BASE') {
    const first = leg.milestones[0];
    const last = leg.milestones[leg.milestones.length - 1];
    if (first?.act != null) times.push({ label: `${first.code === 'PICKED_UP' ? 'Picked up' : 'Started'} at ${name(leg.from)}`, at: first.act, loc: leg.from, source: 'the shipment’s milestones' });
    if (last?.act != null) times.push({ label: `${last.code === 'DELIVERED' ? 'Delivered' : 'Leg completed'} at ${name(leg.to)}`, at: last.act, loc: leg.to, source: 'the shipment’s milestones' });
    else missing.push(`the actual ${last?.code === 'DELIVERED' ? 'delivery' : 'completion'} time at ${name(leg.to)}`);
  }
  return { times, missing };
}

/** The dispute pack for one invoice's flagged lines, from the record only. */
export function buildPack(inv: InvoiceState, ctx: PackContext): DisputePack {
  const lines: PackLine[] = [];
  for (const m of flaggedLines(inv)) {
    // what is payable is what is left, so the three amounts add up as printed (#1574)
    const disputed = disputedOn(m);
    const line: PackLine = { n: m.n, code: m.code, description: m.description, ref: m.ref, status: m.status, billed: m.amount, payable: r2(m.amount - disputed), disputed, why: m.why, times: [], missing: [] };
    lines.push(line);
    const s = m.shipmentId ? ctx.shipments.get(m.shipmentId) : undefined;
    if (!s) {
      if (m.status !== 'duplicate') line.missing.push(`a shipment matching “${m.ref}”`);
      continue;
    }
    line.shipmentId = s.id;
    line.shipmentRef = s.plan.ref;
    const leg = s.legs.find((l) => l.seq === m.legSeq) ?? s.legs.find((l) => l.partyId === inv.partyId);
    if (!leg) continue;
    line.legSeq = leg.seq;
    // a line billed twice needs the earlier invoice, not the contract: its reason says which
    if (m.status === 'duplicate') continue;
    const c = ctx.contractFor(s.id, leg.seq);
    const latest = c.card ? ctx.cards.get(c.card.id) : undefined;
    const card = latest?.versions?.find(v => v.version === c.card?.version) ?? latest;
    if (c.source === 'tender') line.basis = { kind: 'tender', text: c.expected.find((x) => x.code === 'BASE')?.why ?? 'Accepted tender, all-in' };
    else if (c.card && card) line.basis = { kind: 'ratecard', id: c.card.id, version: c.card.version, publishedBy: c.card.publishedBy, publishedAt: c.card.publishedAt, validFrom: card.validFrom, validTo: card.validTo, doc: card.source };
    else line.missing.push('a rate card or accepted tender for this carrier and lane');
    // the contract's own words for this charge; for a charge outside the contract, the passage is what it does allow
    const p = card?.passages?.find(x => {
      if (x.code !== m.code || !x.text.trim()) return false;
      const term = parseSchedule(x.text);
      const kind = m.code === 'DEMURRAGE' ? 'demurrage' : m.code === 'DETENTION' ? 'detention' : undefined;
      if (!term) {
        if (!kind || !c.container) return true;
        const flat = c.container[kind];
        return flat && !('slabs' in flat);
      }
      const selected = (term.direction === 'import' ? c.container : c.container?.origin)?.[term.kind];
      return selected && describe(selected) === describe(term);
    });
    if (p && card) line.passage = { text: p.text, doc: card.source ?? 'the contract' };
    else if (c.source === 'tender' || m.status === 'unexpected') {
      /* an all-in tender has no clause per charge; a charge outside the contract has none by definition, and its reason says what the card allows */
    } else if (card && !card.passages?.length) line.missing.push(`the contract passage for ${CHARGE_LABEL[m.code].toLowerCase()}: rate card v${card.version} was not read from a contract`);
    else if (card) line.missing.push(`the contract passage for ${CHARGE_LABEL[m.code].toLowerCase()}: the contract reader found none on rate card v${card.version}`);
    const t = timesFor(m.code, s, leg, ctx.gates, c.container);
    line.times = t.times;
    line.missing.push(...t.missing);
    if (endsInDelivery(leg)) {
      // proof of delivery only: a pickup photo (#827) is not one
      const cap = deliveryCaptures(s).find((x) => x.legSeq === leg.seq);
      if (cap) line.pod = { shipmentId: s.id, legSeq: leg.seq, captureId: cap.captureId, signedBy: cap.signedBy, capturedAt: cap.capturedAt, receivedAt: cap.receivedAt, photo: cap.photo, signature: cap.signature, geo: cap.geo, driver: cap.actor.startsWith('driver:') ? cap.actor.slice(7) : cap.actor };
      else line.missing.push(s.podUploaded ? 'the proof of delivery itself: it was marked received, but the OS holds no copy from the driver link' : 'the proof of delivery: none received through the driver link');
    }
  }
  // what goes with the letter: passages, then rate cards (once each), then times, then the proof of delivery (once per capture)
  const attached: Attachment[] = [];
  for (const l of lines) if (l.passage) attached.push({ line: l.n, kind: 'passage', label: `Line ${l.n}: contract passage for ${CHARGE_LABEL[l.code].toLowerCase()}, from ${l.passage.doc}` });
  const seenCard = new Set<string>();
  for (const l of lines) {
    const b = l.basis;
    if (b?.kind !== 'ratecard' || seenCard.has(`${b.id}|${b.version}`)) continue;
    seenCard.add(`${b.id}|${b.version}`);
    const on = lines.filter((x) => x.basis?.kind === 'ratecard' && x.basis.id === b.id).map((x) => x.n);
    attached.push({ line: l.n, kind: 'ratecard', label: `Rate card v${b.version} for line${on.length === 1 ? '' : 's'} ${on.join(', ')}, published ${dayOf(b.publishedAt)}${b.doc ? `, read from ${b.doc}` : ''}` });
  }
  for (const l of lines) if (l.times.length) attached.push({ line: l.n, kind: 'times', label: `Line ${l.n}: ${l.times.map((t) => t.label).join('; ')} (from ${[...new Set(l.times.map((t) => t.source))].join(' and ')})` });
  const seenPod = new Set<string>();
  for (const l of lines) {
    if (!l.pod || seenPod.has(l.pod.captureId)) continue;
    seenPod.add(l.pod.captureId);
    attached.push({ line: l.n, kind: 'pod-record', label: `Proof of delivery for ${l.shipmentRef}: signed by ${l.pod.signedBy}, ${when(l.pod.capturedAt)}` });
    // a photo or signature purged after its retention period (#392) has no file left to attach
    if (l.pod.photo.path) attached.push({ line: l.n, kind: 'pod-photo', label: `Proof of delivery photo for ${l.shipmentRef}`, path: l.pod.photo.path, sha256: l.pod.photo.sha256 });
    if (l.pod.signature.path) attached.push({ line: l.n, kind: 'pod-signature', label: `Receiver’s signature for ${l.shipmentRef}`, path: l.pod.signature.path, sha256: l.pod.signature.sha256 });
  }
  return {
    invoiceId: inv.id,
    invoiceNo: inv.number,
    carrier: PARTY[inv.partyId]?.name ?? inv.partyId,
    partyId: inv.partyId,
    date: inv.date,
    ccy: inv.ccy,
    amount: disputedTotal(inv),
    lines,
    attached,
    missing: lines.flatMap((l) => l.missing.map((what) => ({ line: l.n, what }))),
    simulated: ctx.simulated,
  };
}

export const SIM_NOTE = 'Practice data: this pack is built from simulated shipments and invoices. Do not send it to a carrier.';

/** The lines of evidence for one pack line, in words; shared by the rule letter and the facts given to Claude. */
export function lineEvidence(l: PackLine, ccy: DisputePack['ccy']): string[] {
  const out = [`Billed ${exactMoney(l.billed, ccy)}, payable ${exactMoney(l.payable, ccy)}, in dispute ${exactMoney(l.disputed, ccy)}. ${l.why}.`];
  if (l.basis?.kind === 'ratecard') out.push(`Contract basis: rate card v${l.basis.version}, valid ${dayOf(l.basis.validFrom)} to ${dayOf(l.basis.validTo)}${l.basis.doc ? `, read from ${l.basis.doc}` : ''}.`);
  else if (l.basis?.kind === 'tender') out.push(`Contract basis: ${l.basis.text}.`);
  if (l.passage) out.push(`The contract says: “${l.passage.text}”`);
  for (const t of l.times) out.push(`${t.label}: ${when(t.at, t.loc)} (from ${t.source}).`);
  if (l.pod) out.push(`Proof of delivery: received by ${l.pod.signedBy}, captured ${when(l.pod.capturedAt)}, with photo and signature.`);
  return out;
}

/** The rule-based letter: every passage quoted exactly, and what is attached. Needs no AI. */
export function ruleLetter(p: DisputePack): { subject: string; body: string } {
  const parts: string[] = [];
  if (p.simulated) parts.push(`[${SIM_NOTE}]`, '');
  parts.push(`Dear ${p.carrier} billing team,`, '');
  parts.push(`We have reviewed invoice ${p.invoiceNo} dated ${dayOf(p.date)} against our contract and shipment records and are disputing the following line${p.lines.length === 1 ? '' : 's'}:`, '');
  for (const l of p.lines) {
    parts.push(`Line ${l.n}: ${l.description} (${l.ref}${l.shipmentRef && l.shipmentRef !== l.ref ? `, shipment ${l.shipmentRef}` : ''})`);
    for (const e of lineEvidence(l, p.ccy)) parts.push(`  ${e}`);
    parts.push('');
  }
  parts.push(`Total in dispute: ${exactMoney(p.amount, p.ccy)}. The undisputed balance will be processed for payment as normal. Please send a credit note for the disputed amount, or documents that support the charges, within 7 days.`, '');
  if (p.attached.length) {
    parts.push('Attached:');
    for (const a of p.attached) parts.push(`- ${a.label}`);
    parts.push('');
  }
  parts.push('Regards,', '[Your name]');
  return { subject: `Dispute: invoice ${p.invoiceNo}${p.simulated ? ' (practice data)' : ''}`, body: parts.join('\n') };
}

/** Every fact Claude may use: the rule letter carries them all. */
export const packFacts = (p: DisputePack) => ruleLetter(p).body;

const squash = (s: string) => s.replace(/[“”"]/g, '"').replace(/\s+/g, ' ').trim();
/** The passages a letter leaves out or changes; spacing differences are allowed, nothing else. */
export function missingQuotes(p: DisputePack, text: string): string[] {
  const t = squash(text);
  return [...new Set(p.lines.map((l) => l.passage?.text).filter((x): x is string => !!x))].filter((q) => !t.includes(squash(q)));
}
/** Why a drafted letter cannot be used, or null: a passage dropped or changed, a number not in the pack, or no practice-data notice. */
export function letterProblem(p: DisputePack, text: string): string | null {
  const q = missingQuotes(p, text);
  if (q.length) return `The draft does not quote ${q.length === 1 ? 'a contract passage' : `${q.length} contract passages`} exactly, so the rule-based letter is kept.`;
  const extra = newNumbers(packFacts(p), text);
  if (extra.length) return `The draft has figures the pack does not (${extra.slice(0, 3).join(', ')}), so the rule-based letter is kept.`;
  if (p.simulated && !text.includes(SIM_NOTE)) return 'The draft dropped the practice-data notice, so the rule-based letter is kept.';
  return null;
}

/**
 * The passages a hand-edited card may keep (#415): only those whose term did not change, so a letter never quotes
 * words the new version contradicts. Base freight, each charge, demurrage, detention (and the detention extra),
 * storage and the fuel clause are compared separately.
 */
export function keptPassages(before: RateCard, after: RateCard): RateCard['passages'] {
  if (!before.passages?.length) return undefined;
  const j = (v: unknown) => JSON.stringify(v ?? null);
  const termOf = (c: RateCard, code: ChargeCode) =>
    code === 'BASE' ? [c.base, c.basis, c.ccy] : code === 'DEMURRAGE' ? c.demurrage : code === 'DETENTION' ? [c.detention, c.extras?.filter((x) => x.code === code)] : code === 'STORAGE' ? c.storage : [c.charges.filter((x) => x.code === code), c.extras?.filter((x) => x.code === code), code === 'FUEL' ? c.fuel : null];
  const kept = before.passages.filter((p) => j(termOf(before, p.code)) === j(termOf(after, p.code)));
  return kept.length ? kept : undefined;
}

/** What is recorded on the invoice's dispute: the letter and what went with it, by path and fingerprint, never a link. */
export interface DisputeRecord {
  letter: { subject: string; body: string; by: 'claude' | 'rules' };
  attached: Attachment[];
  missing: { line: number; what: string }[];
}
export const LETTER_MAX = 12000;
export function disputeRecord(p: DisputePack, letter: { subject: string; body: string; by: 'claude' | 'rules' }): DisputeRecord {
  return {
    letter: { subject: letter.subject.slice(0, 200), body: letter.body.slice(0, LETTER_MAX), by: letter.by },
    attached: p.attached.slice(0, 200).map((a) => ({ line: a.line, kind: a.kind, label: a.label.slice(0, 300), ...(a.path ? { path: a.path, sha256: a.sha256 } : {}) })),
    missing: p.missing.slice(0, 200).map((m) => ({ line: m.line, what: m.what.slice(0, 300) })),
  };
}

/** The evidence as a file a person can keep with the letter: paths and fingerprints, no links (they expire). */
export function packManifest(p: DisputePack): string {
  return JSON.stringify(
    {
      note: p.simulated ? SIM_NOTE : 'Evidence held by the OS for this dispute. Proof-of-delivery files are in the team’s private storage under the paths given; the SHA-256 is the fingerprint recorded when each file arrived.',
      invoice: { number: p.invoiceNo, carrier: p.carrier, date: new Date(p.date).toISOString(), currency: p.ccy, inDispute: p.amount },
      lines: p.lines.map((l) => ({
        line: l.n,
        charge: l.description,
        ref: l.ref,
        shipment: l.shipmentRef,
        billed: l.billed,
        payable: l.payable,
        inDispute: l.disputed,
        reason: l.why,
        basis: l.basis,
        passage: l.passage,
        times: l.times.map((t) => ({ what: t.label, at: new Date(t.at).toISOString(), local: when(t.at, t.loc), from: t.source })),
        proofOfDelivery: l.pod ? { signedBy: l.pod.signedBy, capturedAt: new Date(l.pod.capturedAt).toISOString(), receivedAt: new Date(l.pod.receivedAt).toISOString(), geo: l.pod.geo, photo: l.pod.photo, signature: l.pod.signature } : undefined,
        missing: l.missing,
      })),
      attached: p.attached,
      missing: p.missing,
    },
    null,
    2,
  );
}


/** The dispute-pack evidence queues (#2018): by the missing, proof-of-delivery and passage facts each line states. */
export type PackLineQueue = 'attention' | 'complete' | 'pod' | 'passage' | 'all';
export function filterPackLines<T extends Pick<PackLine, 'missing' | 'passage' | 'pod'>>(rows: readonly T[], queue: PackLineQueue): T[] {
  if (queue === 'all') return [...rows];
  if (queue === 'attention') return rows.filter((l) => l.missing.length > 0);
  if (queue === 'complete') return rows.filter((l) => l.missing.length === 0);
  if (queue === 'pod') return rows.filter((l) => !!l.pod);
  return rows.filter((l) => !!l.passage);
}
