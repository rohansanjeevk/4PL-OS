// A receipt for one thing an agent did or proposed (#1383): what it knew, why it was allowed, who approved it and how it turned
// out, in one file that `tools/verify-receipt.mjs` checks without this app.
//
//   lines      each part of the receipt is a line with its own random salt. Its hash is SHA-256 of the salt and the line, and a
//              link covers that hash, the line's kind and the link before it. The last link is the receipt's digest
//   place      a fact from a shipment's history carries its place in that history's chain (chain.ts): the link before it, and the
//              seal that covers it, so a fact changed or added after the seal shows
//   client     a client's copy is the same receipt with lines taken out. What stays of one is its hash and the reason, so the
//              digest is the same for both copies, and the salt keeps a short amount from being guessed from its hash
//   left out   costs, limits in rupees, who did it by name, raw records with notes, and any words that mention money or another
//              client (rule 11). What cannot be judged by its fields is judged by its words, and when in doubt it is left out
//   not proved that the facts were true, that nothing was left unsaid, and who made the file (no server key signs it). The
//              agents' own records (settings, proposals, checks) are in no sealed history: only the digest, sent apart, covers them
//
// Covered here: the agents' everyday work on the common contract (agents/). receiptspend.ts makes the ones for a Carrier desk
// booking and an ops room move (#1451), in the same format, with `histories` and `finish` from here.
import type { KernelEvent, ShipmentState } from './types';
import { numberFormat } from './intl';
import { canon, chainOrder, isSeal, sha256, verify, type Seal } from './chain';
import { CLIENT, LOC, MILESTONE_LABEL } from './ref';
import type { InvoiceState, LegContract } from './audit';
import { projectBars } from './autonomy';
import { AGENT } from './ops';
import { isDesk, type Proposal } from './agents/contract';
import { DUTIES, needsTwin } from './agents/registry';
import { agentStandings, bareLimits, isStopped, limitsOf, modeOf, projectAgents } from './agents/book';
import { projectRoutines } from './agents/taughtlist';
import { sharedLimit, sharedParts } from './sharedlimit';

const DAY = 864e5;
export type LineKind =
  | 'about'
  | 'rule'
  | 'routine'
  | 'proposal'
  | 'reason'
  | 'evidence'
  | 'fact'
  | 'event'
  | 'seal'
  | 'sealrest'
  | 'check'
  | 'twin'
  | 'mode'
  | 'earned'
  | 'limits'
  | 'spent'
  | 'money'
  | 'options'
  | 'together'
  | 'shared'
  | 'allowed'
  | 'decision'
  | 'people'
  | 'done'
  | 'effect'
  | 'outcome';
/** What each line is, in words: used on the page, and by the checker to name a line that fails. */
export const LINE_LABEL: Record<LineKind, string> = {
  about: 'What this receipt is for',
  rule: 'What the job is allowed to do',
  routine: 'The routine a person taught',
  proposal: 'What was proposed',
  reason: 'Why',
  evidence: 'Evidence it gave',
  fact: 'On record at that moment',
  event: 'The record itself, with its place in the history',
  seal: 'The seal on the shipment’s history',
  sealrest: 'The rest of that seal',
  check: 'What the Checker found',
  twin: 'What the network twin showed',
  mode: 'How far it was allowed to go',
  earned: 'Whether it had earned acting alone',
  limits: 'The limits in force',
  spent: 'Already done alone in the 24 hours before',
  money: 'The money',
  options: 'The carriers it chose from',
  together: 'Counted against the limit for one plan',
  shared: 'The limit all agents share',
  allowed: 'Which limit allowed it',
  decision: 'Who decided',
  people: 'Names',
  done: 'What was done',
  effect: 'What it wrote',
  outcome: 'How it turned out',
};
export interface Line {
  n: number;
  kind: LineKind;
  /** SHA-256 of the salt and the canonical JSON of the data */
  hash: string;
  link: string;
  /** absent in a line left out of this copy */
  salt?: string;
  data?: Record<string, unknown>;
  leftOut?: string;
}
export interface Receipt {
  kind: '4pl-os/receipt';
  /** 2 for a booking or an ops room move, which have limits of their own (#1451) */
  version: 1 | 2;
  copy: 'full' | 'client';
  digest: string;
  lines: Line[];
  how: string;
  notProved: string[];
}
const HOW =
  'Each line’s hash is SHA-256 of its salt followed by the line’s data as canonical JSON (keys sorted, undefined left out). Each link is SHA-256 of the link before it, the line’s kind and its hash; the first starts from SHA-256 of "4pl-os/receipt/1". The digest is the last link. Check it with tools/verify-receipt.mjs, which needs only Node 18 or later, and compare the digest with the one you were sent separately.';
export const NOT_PROVED = [
  'That the facts themselves were true: only that this is what was on record.',
  'That nothing that matters was left unsaid.',
  'That the decision was a good one.',
  'Who made this file. No server key signs it yet, so compare the digest with one sent to you separately.',
  'The agents’ own records (settings, proposals and checks) are in no sealed history. Only the digest covers them.',
];

const MONEY = /₹|\$|€|£|\b(?:inr|usd|eur|gbp|rs)\b|\b(?:cost|price|rate|margin|revenue|profit|invoice|billed?|charge|amount|budget|surcharge|spend|spent|pa(?:y|id|yment)|tariff|fee)s?\b/i;
const MONEY_KEY = /inr|cost|rate|price|amount|total|value|ccy|margin/i;
/** Whether any field of an event is about money: a client is never given such an event, nor a link that would let its amount be guessed. */
const holdsMoney = (v: unknown): boolean => (typeof v === 'string' ? MONEY.test(v) : Array.isArray(v) ? v.some(holdsMoney) : !!v && typeof v === 'object' ? Object.entries(v).some(([k, y]) => MONEY_KEY.test(k) || holdsMoney(y)) : false);

const START = '4pl-os/receipt/1';
const salt = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
/** One link of the receipt. `tools/verify-receipt.mjs` writes the same rule out again, on purpose. */
export const linkOf = (prev: string, kind: string, hash: string) => sha256(`${prev}|${kind}|${hash}`);
export const lineHash = (s: string, data: unknown) => sha256(`${s}|${canon(data)}`);

// ---------- what goes in ----------
export interface ReceiptInput {
  proposalId: string;
  events: KernelEvent[];
  shipments: ReadonlyMap<string, ShipmentState>;
  archived?: ReadonlyMap<string, ShipmentState>;
  /** for an invoice: which shipments its lines are for, and the contract behind each (audit.ts) */
  invoices?: InvoiceState[];
  contractFor?: (sid: string, legSeq: number) => LegContract;
  workspace: 'live' | 'sandbox';
  nameOf: (id: string) => string;
  now: number;
}
export const LATEST = 6; // steps of a shipment's history shown as on record then
const MOST_SHIPS = 10;
const WORDS: Partial<Record<KernelEvent['type'], string>> = {
  SHIPMENT_CREATED: 'Shipment booked',
  INVOICE_RECEIVED: 'Carrier invoice received',
  INVOICE_APPROVED: 'Carrier invoice approved',
  INVOICE_DISPUTED: 'Carrier invoice disputed',
  RATECARD_PUBLISHED: 'Rate card published',
  OUTREACH_DRAFTED: 'Message to a carrier drafted',
  EXC_COMMENT: 'Note on an exception',
  EXC_RESOLVE: 'Exception closed',
  EXC_ASSIGN: 'Exception given to a colleague',
  DOC_ATTACHED: 'Document attached',
  LOAD_PLANNED: 'Load planned',
  TENDER_SENT: 'Load offered to a carrier',
  TENDER_RESPONSE: 'Carrier answered',
  SPOT_OFFERED: 'Load put out for bids',
  SPOT_BID: 'Bid received from a carrier',
  SPOT_AWARDED: 'Bid accepted',
  AGENT_BOOKING_DECIDED: 'Booking decided',
  AGENT_BOOKING_MADE: 'Booking recorded',
  MITIGATION: 'Move ordered',
  OPS_PLAN_DECIDED: 'Plan decided',
  OPS_ACTED_ALONE: 'Limits applied, recorded',
};
export function eventWords(e: KernelEvent): string {
  if (e.type === 'MILESTONE') return `${MILESTONE_LABEL[e.code] ?? e.code} at ${LOC[e.locationId]?.name ?? e.locationId}, ${e.classifier === 'ACT' ? 'actual' : 'expected'}`;
  return WORDS[e.type] ?? e.type.toLowerCase().replace(/_/g, ' ');
}
/** Events that evidence points to: by their own id, or as the thing they are about (an invoice, an exception). */
const cited = (p: Proposal, events: KernelEvent[], before: number) => {
  const ids = new Set([p.target.id, ...p.evidence.map((e) => e.source)]);
  return events.filter((e) => e.recordedAt <= before && !e.type.startsWith('AGENT_') && !isSeal(e) && e.type !== 'SHIPMENT_CREATED' && e.type !== 'MILESTONE' && (ids.has(e.id) || (e.type === 'INVOICE_RECEIVED' && ids.has(e.invoice.id)))).slice(-20);
};

export interface Part {
  kind: LineKind;
  data: Record<string, unknown>;
}
export type Add = (kind: LineKind, data: object) => void;
export const collect = (out: Part[]): Add => (kind, data) => void out.push({ kind, data: JSON.parse(JSON.stringify(data)) });
/** The histories a receipt rests on: a record goes in with its place in its shipment's chain, and `seals` puts the seals last. */
export async function histories(ships: ShipmentState[], add: Add) {
  const chains = new Map<string, { order: KernelEvent[]; links: string[]; seal: Seal | null; covered: number }>();
  for (const s of ships) {
    const v = await verify(s.id, s.events);
    if (v.status === 'broken') throw new Error(`The history of ${s.plan.ref} does not match its seals, so no receipt can rest on it. Check it in Sim & data first.`);
    const order = chainOrder(s.events);
    const links: string[] = [];
    let prev = await sha256('genesis');
    for (const e of order) links.push((prev = await sha256(prev + canon(e))));
    const seal = s.events.filter(isSeal).map((e) => (e as unknown as { seal: Seal }).seal).sort((a, b) => a.at - b.at || a.count - b.count).pop() ?? null;
    chains.set(s.id, { order, links, seal, covered: v.covered });
  }
  const genesis = await sha256('genesis');
  const record = (kind: 'fact' | 'effect', e: KernelEvent) => {
    const c = chains.get(e.shipmentId);
    const i = c ? c.order.findIndex((o) => o.id === e.id) : -1;
    add(kind, { eventId: e.id, type: e.type, what: eventWords(e), at: e.occurredAt, recordedAt: e.recordedAt, shipmentId: e.shipmentId, place: i < 0 ? null : i + 1, sealed: i >= 0 && i < c!.covered });
    add('event', { event: e, ...(i < 0 ? {} : { place: i + 1, prev: i ? c!.links[i - 1] : genesis }) });
  };
  // last, so that everything above can be checked against them. The links of records that hold an amount are on a line of their
  // own: with the link before one, somebody could try amounts until its link comes out
  const seals = () => {
    for (const s of ships) {
      const { seal, order } = chains.get(s.id)!;
      if (!seal) continue;
      const kept = seal.links.map((l, i) => (holdsMoney(order[i]) ? l : null));
      add('seal', { shipmentId: s.id, at: seal.at, count: seal.count, links: seal.links.map((l, i) => (kept[i] ? null : l)) });
      if (kept.some(Boolean)) add('sealrest', { shipmentId: s.id, links: kept });
    }
  };
  return { chains, record, seals };
}
/** The lines salted, hashed and linked. */
export async function finish(out: Part[], version: 1 | 2): Promise<Receipt> {
  const lines: Line[] = [];
  let link = await sha256(START);
  for (const [i, l] of out.entries()) {
    const s = salt();
    const hash = await lineHash(s, l.data);
    link = await linkOf(link, l.kind, hash);
    lines.push({ n: i + 1, kind: l.kind, hash, link, salt: s, data: l.data });
  }
  return { kind: '4pl-os/receipt', version, copy: 'full', digest: link, lines, how: HOW, notProved: NOT_PROVED };
}

/** The limit all agents share (#1459) as it stood just before a step, what each had spent alone, and where the step takes it. A step
 *  done alone before there was one says so. `desk` is the bookings' own figure, where the caller has it. */
export function sharedLine(before: KernelEvent[], when: number, stepInr: number, alone: boolean, desk?: number) {
  const { perDayInr, at, by } = sharedLimit(before);
  if (alone && !perDayInr) return { line: { perDayInr: null }, by };
  const parts = sharedParts(before, when, desk);
  const spent = parts.reduce((a, p) => a + p.inr, 0);
  const known = (v: number) => (Number.isFinite(v) ? v : null);
  return { line: { perDayInr, ...(at ? { setAt: at } : {}), from: when - DAY, spentInr: known(spent), parts: parts.map((p) => ({ ...p, inr: known(p.inr) })), stepInr, comesTo: known(spent + stepInr), ok: perDayInr > 0 && spent + stepInr <= perDayInr }, by };
}

/** The receipt in full. Throws where there is nothing to make one from, or where a history no longer matches its seals. */
export async function receiptOf(x: ReceiptInput): Promise<Receipt> {
  const { events } = x;
  const book = projectAgents(events);
  const p = book.proposals.get(x.proposalId);
  if (!p) throw new Error('There is no such proposal.');
  // the same rule as the screens: nobody sees a shadow answer before deciding for themselves
  if (p.shadow && !p.compared) throw new Error('This is a shadow answer. It is shown once a person has decided the same case.');
  const duty = DUTIES[p.duty];
  const action = duty.actions[p.action];
  const when = p.done?.at ?? x.now;
  const of = (sid: string) => x.shipments.get(sid) ?? x.archived?.get(sid);
  const invoice = p.target.kind === 'invoice' ? x.invoices?.find((i) => i.id === p.target.id) : undefined;
  const sids = [...new Set([p.target.shipmentId ?? (p.target.kind === 'shipment' ? p.target.id : undefined), ...(invoice?.matches.map((m) => m.shipmentId) ?? [])])].filter((s): s is string => !!s && !!of(s)).slice(0, MOST_SHIPS);
  const ships = sids.map((s) => of(s)!);

  const out: Part[] = [];
  const add = collect(out);
  add('about', { duty: p.duty, job: duty.name, agent: AGENT[duty.agent].name, action: p.action, actionName: action.label, reference: p.target.ref, shipments: ships.map((s) => ({ id: s.id, ref: s.plan.ref })), workspace: x.workspace, simulated: x.workspace === 'sandbox', state: p.done ? 'done' : p.status, madeAt: x.now });
  add('rule', { action: p.action, mayGoAlone: action.alone, contacts: action.contacts, writes: action.effects, triedInTwinFirst: needsTwin(action), mayNot: duty.mayNot });
  const taught = projectRoutines(events).get(p.duty as Parameters<ReturnType<typeof projectRoutines>['get']>[0]);
  if (taught) add('routine', { name: taught.routine.name, on: taught.routine.on, steps: taught.routine.steps, taughtAt: taught.at });
  add('proposal', { id: p.id, at: p.at, action: p.action, target: { kind: p.target.kind, id: p.target.id, ref: p.target.ref, ...(p.target.shipmentId ? { shipmentId: p.target.shipmentId } : {}) }, contacts: p.contacts });
  add('reason', { title: p.title, reason: p.reason });
  for (const e of p.evidence) add('evidence', { text: e.text, source: e.source });

  // ---- the facts, each with its place in its shipment's history ----
  const { chains, record, seals } = await histories(ships, add);
  const cards = new Map<string, number>();
  for (const m of invoice?.matches ?? []) {
    const card = m.shipmentId && m.legSeq != null ? x.contractFor?.(m.shipmentId, m.legSeq).card : undefined;
    if (card) cards.set(card.id, card.version);
  }
  const contracts = events.filter((e) => e.type === 'RATECARD_PUBLISHED' && cards.get(e.card.id) === e.card.version && e.recordedAt <= p.at);
  for (const s of ships) {
    const c = chains.get(s.id)!;
    const known = c.order.filter((e) => e.recordedAt <= p.at);
    for (const e of [...known.filter((o) => o.type === 'SHIPMENT_CREATED').slice(0, 1), ...known.filter((o) => o.type === 'MILESTONE').slice(-LATEST)]) record('fact', e);
  }
  for (const e of [...contracts, ...cited(p, events, p.at)]) record('fact', e);

  // ---- the checks and the settings ----
  const checks = events.flatMap((e) => (e.type === 'AGENT_CHECKED' ? e.items.filter((i) => i.proposalId === p.id).map((i) => ({ at: e.recordedAt, by: e.by, faults: i.faults.map((f) => ({ check: f.check, why: f.why })) })) : []));
  for (const c of checks) add('check', c);
  if (!checks.length) add('check', { at: null, by: 'rules', faults: [] });
  if (p.rehearsal) add('twin', { verdict: p.rehearsal.verdict, why: p.rehearsal.why, at: p.rehearsal.at });
  // as they stood just before it was done, from the log alone
  const before = events.filter((e) => e.recordedAt < when);
  const then = projectAgents(before);
  const lim = limitsOf(then, p.duty);
  add('mode', { mode: modeOf(then, p.duty), stopped: isStopped(then, p.duty) || then.stops.has('checker'), at: when });
  const standing = agentStandings(then, p.duty, projectBars(before)).find((s) => s.action === p.action);
  add('earned', { earned: !!standing?.earned, why: standing?.why ?? '' });
  add('limits', { inForce: bareLimits(lim), ...(lim.at ? { setAt: lim.at } : {}), ...(p.done ? { applied: bareLimits(p.done.limits) } : {}) });
  if (p.done) {
    const earlier = [...then.proposals.values()].filter((o) => o.id !== p.id && o.duty === p.duty && o.done?.alone && o.done.at > p.done!.at - DAY && o.done.at < p.done!.at).map((o) => ({ proposalId: o.id, at: o.done!.at, inr: o.done!.moneyInr ?? 0 }));
    add('spent', { from: p.done.at - DAY, actions: earlier.length, inr: earlier.reduce((a, e) => a + e.inr, 0), items: earlier });
  }
  add('money', { proposedInr: p.moneyInr, ...(p.done ? { doneInr: p.done.moneyInr } : {}) });
  const shared = p.done?.moneyInr ? sharedLine(before, when, p.done.moneyInr, p.done.alone) : null;
  if (shared) add('shared', shared.line);

  // ---- who, what and how it turned out ----
  if (p.decided) add('decision', { decision: p.decided.decision, at: p.decided.at, by: 'a person' });
  else add('decision', { decision: p.done?.alone ? 'alone, within limits' : 'none yet', by: p.done?.alone ? 'nobody' : null });
  add('people', { ...(p.decided ? { decidedBy: x.nameOf(p.decided.by), ...(p.decided.reason ? { said: p.decided.reason } : {}) } : {}), ...(lim.by ? { limitsSetBy: x.nameOf(lim.by) } : {}), ...(shared?.by ? { sharedSetBy: x.nameOf(shared.by) } : {}) });
  if (p.done) {
    add('done', { proposalId: p.id, at: p.done.at, alone: p.done.alone, by: isDesk(p.done.by) ? 'the agent' : 'a person', wrote: p.done.effects });
    const wrote = new Set(p.done.effects);
    const byId = new Map(ships.flatMap((s) => s.events).concat(events).filter((e) => wrote.has(e.id)).map((e) => [e.id, e]));
    for (const id of p.done.effects) if (byId.has(id)) record('effect', byId.get(id)!);
  }
  if (p.outcome) add('outcome', { good: p.outcome.good, why: p.outcome.why, at: p.outcome.at });
  else if (p.done) add('outcome', { good: null, why: 'Not known yet.', at: null });
  seals();
  return finish(out, 1);
}

// ---------- the client's copy ----------
/** The one client a receipt is about, or why it can have no client's copy. */
export function clientOfReceipt(r: Receipt, shipmentOf: (id: string) => ShipmentState | undefined): { clientId: string } | { no: string } {
  const about = r.lines[0].data as { shipments: { id: string }[] };
  const ids = new Set(about.shipments.map((s) => shipmentOf(s.id)?.plan.clientId));
  if (r.lines.some((l) => l.kind === 'proposal' && (l.data as { target: { kind: string } }).target.kind === 'invoice')) return { no: 'It is about what a carrier is paid, which a client never sees.' };
  if (!about.shipments.length) return { no: 'It is about no single shipment, so it belongs to no one client.' };
  const [clientId] = ids;
  if (ids.size !== 1 || !clientId) return { no: 'It is about more than one client’s shipments.' };
  return { clientId };
}
/**
 * The client's copy: the same receipt, with whole lines taken out and the reason in their place. Nothing is reworded, so the
 * digest is unchanged. `others` are words that name anybody else: other clients, and other shipments' references. `s` is null
 * where the receipt is about no shipment yet, as for a booking.
 */
export function clientCopy(r: Receipt, s: ShipmentState | null, others: Iterable<string>): Receipt {
  // whole words only, so that a client's short code is not found inside a hash
  const plain = (w: string) => ` ${w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  const names = [...new Set([...others].map(plain))].filter((w) => w.length > 4);
  const order = s ? chainOrder(s.events) : [];
  const why = (l: Line): string | null => {
    const d = l.data!;
    const text = canon(d);
    const elsewhere = () => {
      const t = plain(text);
      return names.some((w) => t.includes(w)) ? 'It names somebody else.' : null;
    };
    switch (l.kind) {
      case 'limits':
      case 'spent':
      case 'money':
      case 'together':
      case 'shared':
      case 'allowed':
        return 'It holds internal amounts.';
      case 'options':
        return 'It holds what carriers charge.';
      case 'people':
        return 'It holds colleagues’ names.';
      case 'routine':
        return 'It is an internal routine.';
      case 'fact':
      case 'effect':
        return d.type === 'MILESTONE' || d.type === 'SHIPMENT_CREATED' ? elsewhere() : 'It is an internal record.';
      case 'event': {
        const e = d.event as KernelEvent;
        const last = order[(d.place as number) - 2]; // `place` counts from 1, so this is the record before it, whose link it carries
        if (e.type !== 'MILESTONE' || e.note || holdsMoney(e)) return 'The full record holds internal detail.';
        return last && holdsMoney(last) ? 'It carries a link that would help somebody guess an internal amount.' : elsewhere();
      }
      case 'seal':
        return null;
      case 'sealrest':
        return 'It would help somebody guess an internal amount.';
      case 'about':
        return null;
      case 'rule':
      case 'proposal':
      case 'mode':
      case 'earned':
      case 'decision':
      case 'done':
        return elsewhere();
      default:
        return MONEY.test(text) ? 'Its words are about money.' : elsewhere();
    }
  };
  return {
    ...r,
    copy: 'client',
    lines: r.lines.map((l) => {
      const no = l.data ? why(l) : l.leftOut!;
      return no ? { n: l.n, kind: l.kind, hash: l.hash, link: l.link, leftOut: no } : l;
    }),
  };
}
/** Words that name anybody but this shipment's client: every other client, and every other shipment's reference. */
export const otherNames = (s: ShipmentState, shipments: Iterable<ShipmentState>): string[] => namesBut(s.plan.clientId, [s.plan.ref], shipments);
/** The same for one client's own references, whatever they are of. */
export function namesBut(clientId: string, refs: string[], shipments: Iterable<ShipmentState>): string[] {
  const own = CLIENT[clientId];
  const mine = new Set([own?.name, own?.short, clientId, ...refs].map((w) => w?.toLowerCase()));
  const out = Object.values(CLIENT).flatMap((c) => (c.id === clientId ? [] : [c.name, c.short]));
  for (const o of shipments) out.push(o.plan.ref);
  return out.filter((w): w is string => !!w && !mine.has(w.toLowerCase()));
}

// ---------- in words, for the page ----------
const utc = (t: unknown) => (typeof t === 'number' ? `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC` : '');
const rs = (v: unknown) => (typeof v === 'number' ? `₹${numberFormat('en-IN', { maximumFractionDigits: 2 }).format(v)}` : 'not known');
/** The limits of a booking and of an ops room move, in words: `tools/verify-receipt.mjs` uses the same ones. */
export const LIMIT_WORDS: [string, string][] = [
  ['perBookingInr', 'for one booking'],
  ['perActionInr', 'for one move'],
  ['perIncidentInr', 'for one plan'],
  ['perDayInr', 'in 24 hours'],
  ['sharedInr', 'for all agents in 24 hours'],
];
/** One line of the receipt as a person reads it. */
export function lineWords(l: Line): string {
  if (!l.data) return `Left out of this copy. ${l.leftOut}`;
  const d = l.data as Record<string, any>;
  const caps = (v: Record<string, number>) => LIMIT_WORDS.flatMap(([k, w]) => (k in v ? [`${rs(v[k])} ${w}`] : [])).join(', ');
  const three = (v: Record<string, number>) => (!('perDay' in v) ? caps(v) : v.perDay ? `${v.perDay} actions, ${rs(v.perActionInr)} for one, ${rs(v.perDayInr)} together in 24 hours` : 'None, so a person decides everything');
  switch (l.kind) {
    case 'about':
      return `${d.actionName}: ${d.reference}. ${d.agent}, ${d.job}. ${d.state === 'done' ? 'Done' : `Not carried out: ${d.state}`}. Receipt made ${utc(d.madeAt)}.${d.simulated ? ' Practice data: everything here is simulated.' : ''}`;
    case 'rule':
      return `${d.mayGoAlone ? 'An admin may let it be done alone, inside limits' : 'It always needs a person'}. It contacts ${d.contacts === 'none' ? 'nobody' : `a ${d.contacts}`}.${d.triedInTwinFirst ? ' It is tried in the network twin first.' : ''} The job may not: ${(d.mayNot as string[]).join('; ').toLowerCase()}.`;
    case 'routine':
      return `“${d.name}”, taught ${utc(d.taughtAt)}: ${(d.steps as unknown[]).length} step${(d.steps as unknown[]).length === 1 ? '' : 's'}.`;
    case 'proposal':
      return `${utc(d.at)}: ${d.name ?? d.action} on ${d.target.kind} ${d.target.ref}.`;
    case 'reason':
      return `${d.title}. ${d.reason}`;
    case 'evidence':
      return d.text;
    case 'fact':
    case 'effect':
      return `${d.what}, ${utc(d.at)}. ${d.place ? `Record ${d.place} of its shipment’s history, ${d.sealed ? 'sealed' : 'not sealed yet'}.` : 'Not part of a shipment’s history, so no seal covers it.'}`;
    case 'event':
      return `The record in full (${d.event.type}, ${d.event.id})${d.place ? ', with the link before it' : ''}.`;
    case 'seal':
      return `Sealed ${utc(d.at)}, covering the first ${d.count} records.`;
    case 'sealrest':
      return 'The links of the records that hold an amount.';
    case 'check':
      return d.faults.length ? `${d.faults.length === 1 ? 'A fault' : `${d.faults.length} faults`}${d.by === 'ai' ? ' raised by Claude' : ''}, ${utc(d.at)}: ${d.faults.map((f: { why: string }) => f.why).join(' ')}` : 'No fault recorded.';
    case 'twin':
      return `${d.why} (${utc(d.at)})`;
    case 'mode':
      return `${{ off: 'Off', brief: 'It only briefs, and orders nothing', shadow: 'Shadow: it only records', propose: 'It proposes, and a person decides', alone: 'It may act alone inside its limits' }[d.mode as string]}${d.stopped ? ', but stopped' : ''}.`;
    case 'earned':
      return `${d.earned ? 'Yes.' : 'No.'} ${d.why}`;
    case 'limits':
      return `${three(d.inForce)}.${d.setAt ? ` Set ${utc(d.setAt)}.` : ' Never set.'}`;
    case 'spent':
      return `${d.actions} action${d.actions === 1 ? '' : 's'}, ${rs(d.inr)}.`;
    case 'money':
      return d.proposedInr === 0 ? 'It spends nothing.' : `${rs(d.proposedInr)}${d.doneInr != null && d.doneInr !== d.proposedInr ? `, ${rs(d.doneInr)} when done` : ''}${d.avoidedInr != null ? `, expected to avoid ${rs(d.avoidedInr)}` : ''}.`;
    case 'options':
      return (d.legs as any[]).map((g) => `Leg ${g.legSeq}, ${g.from} to ${g.to}: ${g.options.map((o: any) => `${o.rank}. ${o.name}, ${rs(o.rateInr)} (${o.price.toLowerCase()})${o.partyId === g.chosen ? ', chosen' : ''}`).join('; ') || 'nobody passed the checks'}.${g.leftOut.length ? ` Left out: ${g.leftOut.map((o: any) => `${o.name} (${o.why})`).join(', ')}.` : ''}`).join(' ');
    case 'together':
      return d.moves.length === 1 ? `This move only, ${rs(d.inr)}.` : `${d.moves.length} moves ordered alone together, this one included, ${rs(d.inr)}.`;
    case 'shared': {
      if (d.perDayInr == null) return 'There was none yet when it went ahead.';
      const who = (d.parts as any[]).map((p) => `${p.name} ${rs(p.inr)}`).join(', ');
      return `${rs(d.perDayInr)} in 24 hours. Agents had spent ${rs(d.spentInr)} alone before it${who ? ` (${who})` : ''}, and it brings that to ${rs(d.comesTo)}${d.ok ? '' : ', which the limit does not allow alone'}.`;
    }
    case 'allowed': {
      const each = (d.tests as any[]).map((t) => `${rs(t.inr)} against ${rs(t.most)} ${LIMIT_WORDS.find(([k]) => k === t.limit)?.[1] ?? ''}`).join('; ');
      const lead = d.by === 'limits' ? 'It was inside every limit, so it went ahead alone' : `${d.by === 'a person' ? 'None: a person decided' : 'None: it waits for a person'}. ${d.on ? 'Measured against the limits' : 'Acting alone was off'}`;
      return `${lead}: ${each}.${d.waits.length ? ` ${d.waits.join(' ')}` : ''}`;
    }
    case 'decision':
      return d.by === 'a person' ? `A person ${{ approved: 'approved it', changed: 'did something else', refused: 'refused it' }[d.decision as string]}, ${utc(d.at)}.` : d.by === 'nobody' ? 'Nobody: it was done alone, within limits.' : 'Nobody has decided yet.';
    case 'people':
      return [d.decidedBy && `Decided by ${d.decidedBy}${d.said ? `, who said: ${d.said}` : ''}`, d.limitsSetBy && `Limits set by ${d.limitsSetBy}`, d.sharedSetBy && `Shared limit set by ${d.sharedSetBy}`].filter(Boolean).join('. ') || 'Nobody is named.';
    case 'done':
      return `${utc(d.at)}, by ${d.by}. It wrote ${d.wrote.length} record${d.wrote.length === 1 ? '' : 's'}.`;
    case 'outcome':
      return d.good == null ? d.why : `${d.good ? 'Well' : 'Badly'}: ${d.why}`;
  }
}
