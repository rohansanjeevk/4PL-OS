// Freight spend breakdown and market benchmark (#206). Internal: never shown to a client.
//
//   spend       what was approved on carrier invoices (Approved or Exported), in INR at the app's exchange rates,
//               split over the invoice's lines in proportion to their billed amounts, so the parts add up to
//               the approved amounts exactly. Each line goes by carrier (the invoice's party), charge type,
//               month of the invoice date, and lane and mode from the shipment the line matched; a line
//               matched to no shipment counts under "not matched"
//   leakage     approved lines with no contract basis (the audit found no charge for them on the rate card, or
//               the line was accepted by a person over that), and the part above the contract on lines billed
//               over it that were accepted. Leakage is part of spend, never added to it
//   benchmark   a market index a person types in (for example a weekly container index for a trade lane),
//               with its source and date, set against the contract rate for one of our lanes. Nothing is
//               fetched; the figure is exactly what was entered until a licensed feed exists
import type { KernelEvent, ShipmentState } from './types';
import type { CardState, ChargeCode, InvoiceState } from './audit';
import { conv } from './audit';
import type { Ccy } from './orders';

export type SpendDim = 'carrier' | 'lane' | 'mode' | 'charge' | 'month';
export interface SpendLine {
  invoiceId: string;
  invoiceNumber: string;
  carrier: string;
  code: ChargeCode;
  description: string;
  month: string; // YYYY-MM
  date: number;
  sid?: string;
  lane: string; // 'from→to' or 'not matched'
  mode: string;
  inr: number; // approved spend for the line
  leak: 'no contract basis' | 'over contract' | null;
  leakInr: number; // the part of `inr` that is leakage
}
export const UNMATCHED = 'not matched';
const monthOf = (t: number) => new Date(t).toISOString().slice(0, 7);

export function spendLines(invoices: InvoiceState[], ships: Map<string, ShipmentState>): SpendLine[] {
  const out: SpendLine[] = [];
  for (const inv of invoices) {
    if (inv.status !== 'Approved' && inv.status !== 'Exported') continue;
    const approved = inv.approvedAmount ?? inv.total;
    const billed = inv.matches.reduce((a, m) => a + m.amount, 0);
    if (!(billed > 0) || !(approved > 0)) continue;
    const k = approved / billed; // a disputed invoice approved for less scales every line down
    for (const m of inv.matches) {
      const s = m.shipmentId ? ships.get(m.shipmentId) : undefined;
      const leg = s && m.legSeq != null ? s.plan.legs.find((l) => l.seq === m.legSeq) : undefined;
      const inr = conv(m.amount * k, inv.ccy as Ccy, 'INR');
      const noBasis = m.status === 'unexpected' || (m.status === 'accepted' && m.expected === 0);
      const over = !noBasis && (m.status === 'over' || m.status === 'accepted') && (m.expected ?? 0) > 0 && m.amount > (m.expected ?? 0);
      const leakInr = noBasis ? inr : over ? conv((m.amount - (m.expected ?? 0)) * k, inv.ccy as Ccy, 'INR') : 0;
      out.push({
        invoiceId: inv.id,
        invoiceNumber: inv.number,
        carrier: inv.partyId,
        code: m.code,
        description: m.description,
        month: monthOf(inv.date),
        date: inv.date,
        sid: s?.id,
        lane: leg ? `${leg.from}→${leg.to}` : s ? `${s.plan.origin}→${s.plan.destination}` : UNMATCHED,
        mode: leg?.mode ?? (s ? s.plan.legs[0]?.mode : undefined) ?? UNMATCHED,
        inr,
        leak: noBasis ? 'no contract basis' : over ? 'over contract' : null,
        leakInr,
      });
    }
  }
  return out;
}
export const approvedTotalInr = (invoices: InvoiceState[]) =>
  invoices.filter((i) => i.status === 'Approved' || i.status === 'Exported').reduce((a, i) => a + conv(i.approvedAmount ?? i.total, i.ccy as Ccy, 'INR'), 0);

const keyOf = (l: SpendLine, d: SpendDim) => (d === 'charge' ? l.code : l[d]);
export interface SpendGroup {
  key: string;
  inr: number;
  leakInr: number;
  lines: number;
  byMonth: Record<string, number>;
}
export function groupSpend(lines: SpendLine[], d: SpendDim): SpendGroup[] {
  const m = new Map<string, SpendGroup>();
  for (const l of lines) {
    const k = keyOf(l, d);
    const g = m.get(k) ?? { key: k, inr: 0, leakInr: 0, lines: 0, byMonth: {} };
    g.inr += l.inr;
    g.leakInr += l.leakInr;
    g.lines++;
    g.byMonth[l.month] = (g.byMonth[l.month] ?? 0) + l.inr;
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.inr - a.inr);
}

// ---------- the market benchmark, typed in ----------
export interface IndexEntry {
  ref: string;
  source: string; // the index's name, as the person gives it
  indexLane: string; // the index's own lane name
  from: string; // our lane it is compared with
  to: string;
  value: number;
  ccy: Ccy;
  unit: '40ft container' | '20ft container' | 'kg';
  asOf: number; // the date the index figure is for
}
export type SpendEvent = { type: 'MARKET_INDEX_ENTERED'; entry: IndexEntry } | { type: 'MARKET_INDEX_REMOVED'; ref: string };
type Ev<T extends SpendEvent['type']> = Extract<KernelEvent, { type: T }>;
export function projectIndex(events: KernelEvent[]): (IndexEntry & { by: string; at: number })[] {
  const m = new Map<string, IndexEntry & { by: string; at: number }>();
  for (const e of events) {
    if (e.type === 'MARKET_INDEX_ENTERED') {
      const x = (e as Ev<'MARKET_INDEX_ENTERED'>).entry;
      if (!x || !x.ref || !x.source?.trim() || !x.from || !x.to || !(x.value > 0) || !Number.isFinite(x.asOf)) continue;
      m.set(x.ref, { ...x, by: e.actor, at: e.recordedAt });
    } else if (e.type === 'MARKET_INDEX_REMOVED') m.delete((e as Ev<'MARKET_INDEX_REMOVED'>).ref);
  }
  return [...m.values()].sort((a, b) => b.asOf - a.asOf);
}
const UNIT_KEY: Record<IndexEntry['unit'], string[]> = { '40ft container': ['40HC', '40GP'], '20ft container': ['20GP'], kg: ['*'] };
export interface Benchmark {
  entry: IndexEntry & { by: string; at: number };
  contracts: { carrier: string; rate: number; ccy: Ccy; inIndexCcy: number; diffPct: number; valid: boolean }[];
}
/** Each entered index figure set against the base rate on every current rate card for that lane and unit. */
export function benchmark(entries: (IndexEntry & { by: string; at: number })[], cards: Map<string, CardState> | CardState[]): Benchmark[] {
  const list = Array.isArray(cards) ? cards : [...cards.values()];
  return entries.map((entry) => ({
    entry,
    contracts: list
      .filter((c) => c.from === entry.from && c.to === entry.to)
      .flatMap((c) => {
        const k = UNIT_KEY[entry.unit].find((u) => c.base[u] != null);
        if (!k) return [];
        const rate = c.base[k];
        const inIndexCcy = conv(rate, c.ccy, entry.ccy);
        return [{ carrier: c.partyId, rate, ccy: c.ccy, inIndexCcy, diffPct: (inIndexCcy - entry.value) / entry.value, valid: entry.asOf >= c.validFrom && entry.asOf <= c.validTo }];
      })
      .sort((a, b) => a.diffPct - b.diffPct),
  }));
}
