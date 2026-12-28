// Where the money goes (#1076): invoiced freight split by what the check found and where each part stands, the same for
// money asked back from carriers, and one invoice from its contract price to its billed price.
//
//   cell        one amount of one record (an invoice or a recovery case) going from one node to another. Every total on
//               the drawing (a node, a band, the whole) is a sum of cells, so they add up by construction. An amount can
//               be below zero (a credit line, or more back than asked): it stays in the sums and the table
//   invoices    each line is split into what the contract supports and what was questioned, by the match's own status.
//               The four overbilling reasons add up to `overbilledInr` (Overbilling caught). Money in a decision (a
//               credit, a cut, a dispute) is taken from the disputed lines first, then the other questioned ones;
//               anything beyond them is "Beyond the questioned lines". Credits add up to Credits recovered
//   recoveries  asked amounts by type and what came of each. Open steps add up to the open total on the Recoveries page
//   steps       contract price + the difference on each charge = the billed total
//
// Pure: reads projections, writes nothing. Internal: carrier cost, never shown to a client.
import { CHARGE_LABEL, conv, type InvoiceState, type LineStatus } from './audit';
import { STATUS_LABEL, typeLabel, type RecoveryState } from './recovery';

export interface Cell {
  /** the invoice or case the amount belongs to */
  id: string;
  from: string;
  to: string;
  inr: number;
}
export interface FlowNode {
  id: string;
  label: string;
  inr: number;
  /** records with money here */
  n: number;
}
export interface FlowBand {
  from: string;
  to: string;
  inr: number;
  n: number;
}
export interface Flow {
  cells: Cell[];
  sources: FlowNode[];
  targets: FlowNode[];
  bands: FlowBand[];
  inr: number;
}
/** Under this, in rupees, an amount is rounding and not a record to list. It stays in every sum. */
export const TRIVIAL_INR = 0.5;

/** Add cells up into nodes and bands, in the order of the names given. */
export function buildFlow(cells: Cell[], from: [string, string][], to: [string, string][]): Flow {
  const sum = (cs: Cell[]) => {
    const by = new Map<string, number>();
    for (const c of cs) by.set(c.id, (by.get(c.id) ?? 0) + c.inr);
    return { inr: cs.reduce((a, c) => a + c.inr, 0), n: [...by.values()].filter((v) => Math.abs(v) >= TRIVIAL_INR).length };
  };
  const node = (side: 'from' | 'to') => ([id, label]: [string, string]) => ({ id, label, ...sum(cells.filter((c) => c[side] === id)) });
  const seen = (x: { inr: number; n: number }) => x.n > 0 || Math.abs(x.inr) >= TRIVIAL_INR;
  const sources = from.map(node('from')).filter(seen);
  const targets = to.map(node('to')).filter(seen);
  const bands = from.flatMap(([f]) => to.map(([t]) => ({ from: f, to: t, ...sum(cells.filter((c) => c.from === f && c.to === t)) }))).filter(seen);
  return { cells, sources, targets, bands, inr: cells.reduce((a, c) => a + c.inr, 0) };
}

// ---------- carrier invoices ----------
/** Why money was questioned, in reading order. The first four are overbilling; the rest is not proven either way. */
export const REASONS: [string, string][] = [
  ['over', 'Over contract'],
  ['included', 'Already included'],
  ['unexpected', 'No contract basis'],
  ['duplicate', 'Duplicate'],
  ['no-evidence', 'Needs evidence'],
  ['unmatched', 'No shipment'],
  ['beyond', 'Beyond the questioned lines'],
];
export const OVERBILLED = new Set(['over', 'included', 'unexpected', 'duplicate']);
export const OUTCOMES: [string, string][] = [
  ['open', 'Still open'],
  ['dispute', 'In dispute'],
  ['credit', 'Credit recovered'],
  ['cut', 'Cut before approval'],
  ['approved', 'Approved as billed'],
];
/** Money nobody questioned. */
export const SETTLED: [string, string][] = [
  ['matched', 'Matches the contract'],
  ['accepted', 'Accepted by a person'],
];
export const SETTLED_TO: [string, string][] = [
  ['approved', 'Approved to pay'],
  ['waiting', 'Waiting for approval'],
];

const questionedPart = (status: LineStatus, amount: number, variance: number) =>
  OVERBILLED.has(status) ? Math.max(0, variance) : status === 'no-evidence' || status === 'unmatched' ? amount : 0;

/** One invoice's cells. They add up to its billed total in rupees. */
export function invoiceCells(inv: InvoiceState): Cell[] {
  const inr = (v: number) => conv(v, inv.ccy, 'INR');
  const out: Cell[] = [];
  const put = (from: string, to: string, v: number) => {
    if (v !== 0) out.push({ id: inv.id, from, to, inr: inr(v) });
  };
  const disputed = new Set(inv.dispute?.lines ?? []);
  const parts = inv.matches
    .map((m) => ({ from: m.status as string, first: disputed.has(m.n), left: questionedPart(m.status, m.amount, m.variance) }))
    .filter((p) => p.left !== 0)
    .sort((a, b) => Number(b.first) - Number(a.first) || Number(OVERBILLED.has(b.from)) - Number(OVERBILLED.has(a.from)));
  const accepted = inv.matches.filter((m) => m.status === 'accepted').reduce((a, m) => a + m.amount, 0);
  let matched = inv.total - accepted - parts.reduce((a, p) => a + p.left, 0);
  // a decision takes its money from the questioned lines, disputed ones first; the rest comes out of what matched
  const take = (to: string, amount: number) => {
    let need = amount;
    for (const p of parts) {
      if (!(need > 0)) return;
      const v = Math.min(Math.max(0, p.left), need);
      put(p.from, to, v);
      p.left -= v;
      need -= v;
    }
    if (need > 0) {
      put('beyond', to, need);
      matched -= need;
    }
  };
  const done = inv.status === 'Approved' || inv.status === 'Exported';
  const credit = inv.credit ?? 0;
  if (credit > 0) take('credit', credit);
  if (done) take('cut', inv.total - (inv.approvedAmount ?? inv.total) - credit);
  if (inv.status === 'Disputed') take('dispute', inv.dispute?.amount ?? 0);
  for (const p of parts) put(p.from, done ? 'approved' : 'open', p.left);
  put('matched', done ? 'approved' : 'waiting', matched);
  put('accepted', done ? 'approved' : 'waiting', accepted);
  return out;
}

export interface InvoiceFlow {
  /** every invoice's billed total, rupees */
  billedInr: number;
  invoices: number;
  simulated: number;
  /** the questioned money: why, and where it stands */
  questioned: Flow;
  /** the rest */
  settled: Flow;
  /** the overbilling reasons: equals Overbilling caught */
  overbilledInr: number;
  /** equals Credits recovered */
  creditInr: number;
}
export function invoiceFlow(invoices: readonly InvoiceState[]): InvoiceFlow {
  const cells = invoices.flatMap(invoiceCells);
  const plain = new Set(SETTLED.map((s) => s[0]));
  const questioned = buildFlow(cells.filter((c) => !plain.has(c.from)), REASONS, OUTCOMES);
  const settled = buildFlow(cells.filter((c) => plain.has(c.from)), SETTLED, SETTLED_TO);
  const add = (keep: (c: Cell) => boolean) => cells.filter(keep).reduce((a, c) => a + c.inr, 0);
  return {
    billedInr: invoices.reduce((a, i) => a + conv(i.total, i.ccy, 'INR'), 0),
    invoices: invoices.length,
    simulated: invoices.filter((i) => i.source === 'sim').length,
    questioned,
    settled,
    overbilledInr: add((c) => OVERBILLED.has(c.from)),
    creditInr: add((c) => c.to === 'credit'),
  };
}

// ---------- recovery cases ----------
export const CASE_OUTCOMES: [string, string][] = [
  ['raised', STATUS_LABEL.raised],
  ['acknowledged', STATUS_LABEL.acknowledged],
  ['agreed', 'Agreed, not back yet'],
  ['realised', 'Came back'],
  ['short', 'Settled for less'],
  ['rejected', STATUS_LABEL.rejected],
  ['written-off', STATUS_LABEL['written-off']],
];
/** Types drawn on their own; smaller ones share one node, so the drawing stays readable. */
export const MAX_TYPES = 7;
/** Money asked back, by type, and what came of it. A case that came back for less than was asked is split in two. */
export function recoveryFlow(cases: readonly RecoveryState[]): Flow {
  const asked = new Map<string, number>();
  for (const c of cases) asked.set(c.type, (asked.get(c.type) ?? 0) + c.amountInr);
  const types = [...asked].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
  const own = types.length > MAX_TYPES ? types.slice(0, MAX_TYPES - 1) : types;
  const rest = types.length - own.length;
  const from = (t: string) => (own.includes(t) ? t : 'the-rest');
  const cells = cases.flatMap((c): Cell[] =>
    c.status === 'realised'
      ? [
          { id: c.id, from: from(c.type), to: 'realised', inr: c.realisedInr },
          ...(c.amountInr !== c.realisedInr ? [{ id: c.id, from: from(c.type), to: 'short', inr: c.amountInr - c.realisedInr }] : []),
        ]
      : [{ id: c.id, from: from(c.type), to: c.status, inr: c.amountInr }],
  );
  return buildFlow(cells, [...own.map((t): [string, string] => [t, typeLabel(t)]), ...(rest ? [['the-rest', `${rest} smaller types`] as [string, string]] : [])], CASE_OUTCOMES);
}

// ---------- one invoice, charge by charge ----------
export interface PriceStep {
  label: string;
  /** what this charge adds to the contract price, invoice currency */
  delta: number;
  kind: 'over' | 'under' | 'unproven' | 'accepted' | 'within';
  why: string;
}
export interface PriceSteps {
  /** what the contract supports, with tax passed through, invoice currency */
  contract: number;
  steps: PriceStep[];
  billed: number;
  /** charges billed as the contract has them */
  same: number;
}
/** From the contract price to the billed price: contract + every step = billed. */
export function priceSteps(inv: InvoiceState): PriceSteps {
  const steps: PriceStep[] = [];
  let contract = 0;
  let same = 0;
  for (const m of inv.matches) {
    // passed-through tax is owed as billed; a charge with no contract figure adds its whole amount
    const base = m.status === 'pass' ? m.amount : (m.expected ?? 0);
    contract += base;
    const delta = m.amount - base;
    if (Math.abs(delta) < 0.005) {
      same++;
      contract += delta;
      continue;
    }
    const kind = OVERBILLED.has(m.status) ? 'over' : m.status === 'under' ? 'under' : m.status === 'accepted' ? 'accepted' : m.status === 'ok' ? 'within' : 'unproven';
    steps.push({ label: m.description || CHARGE_LABEL[m.code], delta, kind, why: m.override ? `Accepted: ${m.override}` : m.why });
  }
  const loose = inv.total - inv.matches.reduce((a, m) => a + m.amount, 0);
  if (Math.abs(loose) >= 0.005) steps.push({ label: 'Not on any line', delta: loose, kind: 'unproven', why: 'The invoice total differs from the sum of its lines' });
  return { contract, steps, billed: inv.total, same };
}

export interface InvoiceLevels {
  /** whole paise or cents, so billed is exactly agreed plus the difference */
  billed: number;
  /** what the contract supports; null when there is no agreed freight to check against, and `why` says why */
  agreed: number | null;
  why: string;
}
/** The two prices of an invoice for a picture (#1506): those of `priceSteps`. The contract price is only a line to hold the bill
 *  against when the freight itself has a contract figure: without one, the few small charges that have one are not a price. */
export function invoiceLevels(inv: InvoiceState): InvoiceLevels {
  const p = priceSteps(inv);
  const cents = (v: number) => Math.round(v * 100);
  const billed = cents(p.billed);
  const priced = (m: InvoiceState['matches'][number]) => (m.expected ?? 0) > 0 && m.status !== 'pass' && m.code !== 'TAX';
  const freight = inv.matches.filter((m) => m.code === 'BASE' && m.amount > 0);
  const missing = freight.find((m) => !priced(m));
  if (missing) return { billed, agreed: null, why: missing.why };
  if (!inv.matches.some(priced)) return { billed, agreed: null, why: 'No charge on it has a contract price' };
  return { billed, agreed: cents(p.contract), why: '' };
}
