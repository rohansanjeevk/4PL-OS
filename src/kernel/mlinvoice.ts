// ML bench, unusual carrier invoices (#939): which invoices do not look like their peers'.
//
//   one row      a carrier invoice for one shipment leg, before tax, in rupees at finance's rates
//   peers        invoices from the same carrier on the same lane; with fewer than PEERS_MIN of those, any carrier on the
//                lane; failing that, the same mode. Every input is measured from the middle one of its peers
//   amounts      per kg by air, where freight is priced by weight; per shipment by sea and road, priced by the trip or box
//   not used     the contract, and anything the audit worked out from it: variance, flags, holds and status. The check
//                against the past uses those as its answer, so the model must not see them
//   the answer   the audit found an overbilled, unexpected, included or duplicate line that nobody has accepted, or a
//                person disputed the invoice
//   simple way   rank by how far the amount billed is above its peers
//   used         the model only when change() calls it better; otherwise the simple way. Going by one invoice more or
//                less would switch the list from one day to the next
//
// Unusual is not wrong: the result is a list for a person to look at. Nothing is disputed, held or approved from it.
// Internal only: it shows what carriers charge.
import type { InvoiceState } from './audit';
import { CHARGE_LABEL, conv } from './audit';
import type { ShipmentState } from './types';
import { change, INVOICE_FOUND, invoiceRows, type Cell, type Change } from './metrics';
import type { UnusualFit } from './work/mliforest';

const D = 864e5;
export const MIN_INVOICES = 60;
export const MAX_INVOICES = 1500;
export const PEERS_MIN = 6;

export const INVOICE_INPUTS = [
  { id: 'billed', label: 'Amount billed, per kg by air and per shipment otherwise' },
  { id: 'base', label: 'Base freight' },
  { id: 'extras', label: 'Extra charges as a share of the total' },
  { id: 'rare', label: 'A charge its peers rarely have' },
  { id: 'lines', label: 'Number of lines' },
  { id: 'days', label: 'Days from delivery to invoice' },
] as const;

export interface InvoiceRow {
  id: string;
  number: string;
  partyId: string;
  date: number;
  shipment: string;
  lane: string; // from>to of the leg billed
  billedInr: number;
  /** still waiting for a decision, so worth looking at now */
  open: boolean;
  /** what the audit or a person found; never an input */
  found: boolean;
  x: number[];
  /** each input in words against its peers */
  say: string[];
  simple: number;
  peers: number;
  peerKind: 'carrier' | 'lane' | 'mode';
}
export interface InvoiceTable {
  rows: InvoiceRow[]; // oldest first
  found: number;
  /** invoices that could not be tied to a shipment leg, left out */
  unmatched: number;
  short: string | null;
}

const mid = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : 0;
};
const FLAGGED = new Set(['over', 'included', 'unexpected', 'duplicate']);
const pctOff = (v: number, m: number) => `${Math.round(Math.abs(v / m - 1) * 100)}% ${v >= m ? 'above' : 'below'} its peers`;

export function buildInvoices(invoices: readonly InvoiceState[], ships: Map<string, ShipmentState>): InvoiceTable {
  const byId = new Map(invoices.map((i) => [i.id, i]));
  let unmatched = 0;
  const raw = [...invoices]
    .sort((a, b) => a.date - b.date || (a.id < b.id ? -1 : 1))
    .slice(-MAX_INVOICES)
    .flatMap((inv) => {
      // a repeated invoice is tied to its shipment through the first one
      const m = (inv.duplicateOf ? byId.get(inv.duplicateOf) : inv)?.matches.find((x) => x.shipmentId);
      const s = m?.shipmentId ? ships.get(m.shipmentId) : undefined;
      const leg = s?.legs.find((l) => (m!.legSeq != null ? l.seq === m!.legSeq : l.partyId === inv.partyId));
      const lines = inv.lines.filter((l) => l.code !== 'TAX');
      const billed = conv(lines.reduce((a, l) => a + l.amount, 0), inv.ccy, 'INR');
      if (!s || !leg || !(billed > 0)) return unmatched++, [];
      const base = conv(lines.filter((l) => l.code === 'BASE').reduce((a, l) => a + l.amount, 0), inv.ccy, 'INR');
      const end = leg.milestones[leg.milestones.length - 1]?.act;
      const per = leg.mode === 'air' && s.plan.weightKg > 0 ? s.plan.weightKg : 1;
      return [{ inv, s, leg, billed, rate: billed / per, base: base / per, extras: 1 - base / billed, codes: [...new Set(lines.map((l) => l.code))], lines: lines.length, days: end != null ? (inv.date - end) / D : null }];
    });
  type Raw = (typeof raw)[number];
  const group = (key: (r: Raw) => string) => {
    const g = new Map<string, Raw[]>();
    for (const r of raw) g.set(key(r), [...(g.get(key(r)) ?? []), r]);
    return g;
  };
  const laneKey = (r: Raw) => `${r.leg.mode}|${r.leg.from}|${r.leg.to}`;
  const carrierKey = (r: Raw) => `${r.inv.partyId}|${laneKey(r)}`;
  const carriers = group(carrierKey);
  const lanes = group(laneKey);
  const modes = group((r) => r.leg.mode);
  const ratio = (v: number | null, m: number) => (v != null && v > 0 && m > 0 ? Math.log2(v / m) : 0);
  const rows = raw.map((r): InvoiceRow => {
    const near = { carrier: carriers.get(carrierKey(r))!, lane: lanes.get(laneKey(r))!, mode: modes.get(r.leg.mode)! };
    const peerKind = near.carrier.length >= PEERS_MIN ? 'carrier' : near.lane.length >= PEERS_MIN ? 'lane' : 'mode';
    const peers = near[peerKind];
    const m = (f: (p: Raw) => number | null) => mid(peers.map(f).filter((v): v is number => v != null));
    const med = { rate: m((p) => p.rate), base: m((p) => (p.base > 0 ? p.base : null)), extras: m((p) => p.extras), lines: m((p) => p.lines), days: m((p) => p.days) };
    const others = peers.length - 1;
    const share = (code: Raw['codes'][number]) => (others ? (peers.filter((p) => p.codes.includes(code)).length - 1) / others : 1);
    const rarest = [...r.codes].sort((a, b) => share(a) - share(b))[0];
    const rare = 1 - share(rarest);
    const days = r.days == null ? 0 : r.days - med.days;
    return {
      id: r.inv.id,
      number: r.inv.number,
      partyId: r.inv.partyId,
      date: r.inv.date,
      shipment: r.s.plan.ref,
      lane: `${r.leg.from}>${r.leg.to}`,
      billedInr: r.billed,
      open: r.inv.status === 'Clean' || r.inv.status === 'Review',
      found: r.inv.status === 'Disputed' || !!r.inv.dispute || r.inv.matches.some((x) => FLAGGED.has(x.status)),
      x: [ratio(r.rate, med.rate), ratio(r.base, med.base), r.extras - med.extras, rare, r.lines - med.lines, days],
      say: [
        `billed ${pctOff(r.rate, med.rate)}${r.leg.mode === 'air' ? ' per kg' : ''}`,
        r.base > 0 && med.base > 0 ? `base freight ${pctOff(r.base, med.base)}` : 'no base freight',
        `extras are ${Math.round(r.extras * 100)}% of it, usually ${Math.round(med.extras * 100)}%`,
        `${CHARGE_LABEL[rarest].toLowerCase()}, on ${Math.round((1 - rare) * 100)}% of its peers’ invoices`,
        `${r.lines} lines, usually ${Math.round(med.lines)}`,
        `sent ${Math.abs(Math.round(days))} days ${days >= 0 ? 'later' : 'sooner'} than usual`,
      ],
      simple: ratio(r.rate, med.rate),
      peers: others,
      peerKind,
    };
  });
  return { rows, found: rows.filter((r) => r.found).length, unmatched, short: rows.length < MIN_INVOICES ? `${rows.length} carrier invoices tied to a shipment; this needs at least ${MIN_INVOICES}.` : null };
}

export interface InvoiceCheck {
  tested: number;
  found: number;
  model: { found: number; n: number; cell: Cell };
  simple: { found: number; n: number; cell: Cell };
  change: Change;
  used: 'model' | 'simple';
}
export function judgeInvoices(t: InvoiceTable, fit: UnusualFit): InvoiceCheck {
  const n = Math.round(t.rows.length * 0.2);
  const top = (score: (i: number) => number) => {
    const picked = t.rows.map((r, i) => ({ r, v: score(i) })).sort((a, b) => b.v - a.v || (a.r.id < b.r.id ? -1 : 1)).slice(0, n);
    const rr = invoiceRows(picked.map((p) => p.r.found));
    return { found: picked.filter((p) => p.r.found).length, n, rr, cell: INVOICE_FOUND.calc(rr) };
  };
  const m = top((i) => fit.score[i]);
  const s = top((i) => t.rows[i].simple);
  const verdict = change(INVOICE_FOUND, m.rr, s.rr);
  return { tested: t.rows.length, found: t.found, model: { found: m.found, n, cell: m.cell }, simple: { found: s.found, n, cell: s.cell }, change: verdict, used: verdict.verdict === 'better' ? 'model' : 'simple' };
}

export interface Standout {
  row: InvoiceRow;
  why: string[];
}
/** The open invoices in the most unusual fifth of all of them, by the way used, most unusual first. */
export function standouts(t: InvoiceTable, fit: UnusualFit, used: InvoiceCheck['used']): Standout[] {
  const score = (i: number) => (used === 'model' ? fit.score[i] : t.rows[i].simple);
  return t.rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => score(b.i) - score(a.i) || (a.row.id < b.row.id ? -1 : 1))
    .slice(0, Math.round(t.rows.length * 0.2))
    .filter(({ row }) => row.open)
    .map(({ row, i }) => {
      const model = whyUnusual(row, fit.part[i], 3);
      return { row, why: (used === 'model' ? model : [row.say[0], ...model.filter((w) => w !== row.say[0])]).slice(0, 2) };
    });
}

/** Why an invoice stands out: the inputs that would make it ordinary if they were like its peers', biggest first. */
export function whyUnusual(r: InvoiceRow, part: number[], max = 2): string[] {
  return part
    .map((p, i) => ({ p, i }))
    .filter(({ p, i }) => p > 0.005 && r.say[i])
    .sort((a, b) => b.p - a.p)
    .slice(0, max)
    .map(({ i }) => r.say[i]);
}
