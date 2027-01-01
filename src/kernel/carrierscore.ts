// Carrier scorecards: one score per carrier from five parts, each a share out of 100 with the records
// behind it, combined with weights a person can see and change.
//
//   On time         legs whose last step came within the mode's grace of plan
//   Honest ETAs     carrier estimates sent a day or more ahead that landed within 12 hours (quality.ts)
//   Invoice accuracy invoices received with no line over the contract
//   Tender response tenders answered with an acceptance, of those answered or expired
//   Emissions       the carrier's fleet intensity against its mode's average: 0.85× scores 100, 1.2× scores 0
//
// A part with no records is left out and the remaining weights are scaled up; the screen says which parts
// a score rests on. Carriers are compared within their mode.
// The suggested split of a lane's volume leans towards higher scores (share in proportion to the square of
// the score) among carriers with a rate card on the lane, and shows its effect on cost and on-time as an
// estimate against the split the period actually had. It is advice: nothing is booked from it.
import type { Mode, ShipmentState } from './types';
import type { InvoiceState } from './audit';
import { conv, legContract, type CardState, type LegContract } from './audit';
import type { LoadState, TenderState } from './orders';
import { PARTIES, PARTY, canonicalRef } from './ref';
import { MODE_SLA, legOnTime } from './sla';
import { carrierIndex } from './carbon';
import { carrierErrors, WITHIN_H } from './quality';
import { wilson } from './metrics';

/** The span of fleet intensity against the mode average that maps to 100 (best) and 0 (worst). */
const IDX_LO = 0.85,
  IDX_HI = 1.2;
export type Part = 'onTime' | 'honesty' | 'invoices' | 'tenders' | 'emissions';
export const PARTS: Part[] = ['onTime', 'honesty', 'invoices', 'tenders', 'emissions'];
export const PART_LABEL: Record<Part, string> = { onTime: 'On time', honesty: 'Honest ETAs', invoices: 'Invoice accuracy', tenders: 'Tender response', emissions: 'Emissions' };
export const DEFAULT_WEIGHTS: Record<Part, number> = { onTime: 35, honesty: 20, invoices: 20, tenders: 15, emissions: 10 };

export interface PartScore {
  value: number | null; // 0..100, null with no records
  n: number;
  k: number;
  lo?: number;
  hi?: number;
  shipments: string[]; // evidence
  invoices: { id: string; number: string; status: string; overbilledInr: number }[];
  note: string;
}
export interface CarrierScore {
  partyId: string;
  mode: Mode;
  parts: Record<Part, PartScore>;
  score: number | null;
  restsOn: Part[];
}
const empty = (note = 'no records in this range'): PartScore => ({ value: null, n: 0, k: 0, shipments: [], invoices: [], note });
const rate = (k: number, n: number, ids: string[], note: string): PartScore => {
  const [lo, hi] = wilson(k, n);
  return { value: n ? (100 * k) / n : null, n, k, lo: lo * 100, hi: hi * 100, shipments: ids, invoices: [], note };
};

export function scoreCarriers(inp: { ships: ShipmentState[]; invoices: InvoiceState[]; tenders: TenderState[]; from: number; to: number; weights: Record<Part, number> }): CarrierScore[] {
  const legs = new Map<string, { k: number; n: number; ids: Set<string> }>();
  for (const s of inp.ships)
    for (const l of s.legs) {
      const end = l.milestones[l.milestones.length - 1];
      if (end.act == null || end.act < inp.from || end.act >= inp.to) continue;
      const cp = canonicalRef('party', l.partyId); // merged duplicates score under the canonical carrier (#727)
      const r = legs.get(cp) ?? { k: 0, n: 0, ids: new Set() };
      r.n++;
      if (legOnTime(l)) r.k++;
      r.ids.add(s.id);
      legs.set(cp, r);
    }
  const est = new Map<string, { k: number; n: number; ids: Set<string> }>();
  const byId = new Map(inp.ships.map((x) => [x.id, x]));
  for (const e of carrierErrors(inp.ships)) {
    const s = byId.get(e.sid);
    const t = s?.actualDelivery ?? s?.lastEventAt ?? 0;
    if (t < inp.from || t >= inp.to) continue;
    const r = est.get(e.who) ?? { k: 0, n: 0, ids: new Set() };
    r.n++;
    if (Math.abs(e.errH) <= WITHIN_H) r.k++;
    r.ids.add(e.sid);
    est.set(e.who, r);
  }
  // invoices and tenders grouped by carrier once (#1472): filtering both for every carrier
  // rescanned tens of thousands of invoices per party at 10,000 shipments. Order is kept.
  const invBy = new Map<string, InvoiceState[]>();
  for (const i of inp.invoices) {
    if (i.date < inp.from || i.date >= inp.to || i.duplicateOf) continue;
    const cp = canonicalRef('party', i.partyId);
    const rows = invBy.get(cp);
    if (rows) rows.push(i);
    else invBy.set(cp, [i]);
  }
  const tnBy = new Map<string, TenderState[]>();
  for (const t of inp.tenders) {
    if (t.sentAt < inp.from || t.sentAt >= inp.to || (t.status !== 'accepted' && t.status !== 'rejected' && t.status !== 'expired')) continue;
    const cp = canonicalRef('party', t.partyId);
    const rows = tnBy.get(cp);
    if (rows) rows.push(t);
    else tnBy.set(cp, [t]);
  }
  const out: CarrierScore[] = [];
  for (const p of PARTIES) {
    if (p.kind === 'warehouse') continue;
    const lg = legs.get(p.id);
    const es = est.get(p.id);
    const inv = invBy.get(p.id) ?? [];
    const clean = inv.filter((i) => i.overbilledInr <= 0);
    const tn = tnBy.get(p.id) ?? [];
    const acc = tn.filter((t) => t.status === 'accepted');
    const idx = carrierIndex(p.id);
    const parts: Record<Part, PartScore> = {
      onTime: lg ? rate(lg.k, lg.n, [...lg.ids], `${lg.k} of ${lg.n} legs within the ${MODE_SLA[p.kind].etaDriftH} h grace`) : empty(),
      honesty: es ? rate(es.k, es.n, [...es.ids], `${es.k} of ${es.n} estimates within ${WITHIN_H} h`) : empty('no estimates sent a day ahead'),
      invoices: inv.length ? { ...rate(clean.length, inv.length, [], `${clean.length} of ${inv.length} invoices with no line over contract`), invoices: inv.map((i) => ({ id: i.id, number: i.number, status: i.status, overbilledInr: i.overbilledInr })) } : empty('no invoices received'),
      tenders: tn.length ? rate(acc.length, tn.length, [], `${acc.length} of ${tn.length} tenders accepted`) : empty('no tenders answered'),
      emissions: { value: Math.max(0, Math.min(100, (100 * (IDX_HI - idx)) / (IDX_HI - IDX_LO))), n: 1, k: 0, shipments: [], invoices: [], note: `fleet intensity ${idx.toFixed(2)} × the ${p.kind} average` },
    };
    const restsOn = PARTS.filter((x) => parts[x].value != null && inp.weights[x] > 0);
    const wsum = restsOn.reduce((s, x) => s + inp.weights[x], 0);
    const score = wsum > 0 && (parts.onTime.value != null || parts.honesty.value != null) ? restsOn.reduce((s, x) => s + parts[x].value! * inp.weights[x], 0) / wsum : null;
    out.push({ partyId: p.id, mode: p.kind, parts, score, restsOn });
  }
  return out.sort((x, y) => (x.mode < y.mode ? -1 : x.mode > y.mode ? 1 : (y.score ?? -1) - (x.score ?? -1)));
}


/** The queues the Carrier scorecards list can be filtered to (#2076), in the same score and
 *  rests-on meanings each row states: needs attention is no score at all, or a score resting on
 *  fewer than all five parts (the row says “rests on N of 5”); needs attention and all-five-parts
 *  partition the list, and scored is rests-on-some plus all-five. Filtering changes only what is
 *  shown; scores, weights and suggested splits never change with the queue. */
export type CarrierScoreQueue = 'attention' | 'no-score' | 'some-parts' | 'all-parts' | 'scored' | 'all';
export function filterCarrierScores<T extends Pick<CarrierScore, 'score' | 'restsOn'>>(list: readonly T[], queue: CarrierScoreQueue): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'attention') return list.filter((s) => s.score == null || s.restsOn.length < PARTS.length);
  if (queue === 'no-score') return list.filter((s) => s.score == null);
  if (queue === 'some-parts') return list.filter((s) => s.score != null && s.restsOn.length < PARTS.length);
  if (queue === 'all-parts') return list.filter((s) => s.score != null && s.restsOn.length >= PARTS.length);
  return list.filter((s) => s.score != null);
}

// ---------- suggested split by lane ----------
export interface Split {
  lane: string;
  mode: Mode;
  from: string;
  to: string;
  legs: number;
  rows: { partyId: string; now: number; suggested: number; costPerLegInr: number | null; onTime: number | null }[];
  costNowInr: number | null; // estimated cost of the period's legs at the current split
  costSuggestedInr: number | null;
  onTimeNow: number | null;
  onTimeSuggested: number | null;
}
const inr = (e: LegContract) => e.expected.reduce((a, x) => a + conv(x.amount, x.ccy, 'INR'), 0);

export function suggestSplits(inp: { ships: ShipmentState[]; scores: CarrierScore[]; cards: Map<string, CardState>; loads: Map<string, LoadState>; from: number; to: number }): Split[] {
  const byLane = new Map<string, { s: ShipmentState; seq: number }[]>();
  for (const s of inp.ships)
    for (const l of s.legs) {
      const end = l.milestones[l.milestones.length - 1];
      if (l.mode === 'warehouse' || end.act == null || end.act < inp.from || end.act >= inp.to) continue;
      const key = `${l.mode}|${l.from}|${l.to}`;
      byLane.set(key, [...(byLane.get(key) ?? []), { s, seq: l.seq }]);
    }
  const score = new Map(inp.scores.map((c) => [c.partyId, c]));
  const out: Split[] = [];
  for (const [key, legs] of byLane) {
    const [mode, from, to] = key.split('|') as [Mode, string, string];
    const carriers = [...inp.cards.values()].filter((c) => c.mode === mode && c.from === from && c.to === to).map((c) => c.partyId);
    const scored = carriers.filter((id) => score.get(id)?.score != null);
    if (scored.length < 2 || legs.length < 4) continue;
    const nowCount = new Map<string, number>();
    for (const x of legs) {
      const p = canonicalRef('party', x.s.legs.find((l) => l.seq === x.seq)!.partyId);
      nowCount.set(p, (nowCount.get(p) ?? 0) + 1);
    }
    const w = scored.map((id) => score.get(id)!.score! ** 2);
    const wsum = w.reduce((a, b) => a + b, 0);
    const rows = scored.map((id, i) => {
      let c = 0,
        n = 0;
      for (const x of legs) {
        const clone = { ...x.s, legs: x.s.legs.map((l) => (l.seq === x.seq ? { ...l, partyId: id } : l)) } as ShipmentState;
        const lc = legContract(clone, x.seq, inp.cards, inp.loads);
        if (lc.source !== 'none') (c += inr(lc)), n++;
      }
      const ot = score.get(id)!.parts.onTime.value;
      return { partyId: id, now: (nowCount.get(id) ?? 0) / legs.length, suggested: w[i] / wsum, costPerLegInr: n ? c / n : null, onTime: ot != null ? ot / 100 : null };
    });
    const known = rows.every((r) => r.costPerLegInr != null);
    const nowCovered = rows.reduce((a, r) => a + r.now, 0);
    const cost = (f: (r: (typeof rows)[number]) => number) => (known ? legs.length * rows.reduce((a, r) => a + f(r) * r.costPerLegInr!, 0) : null);
    const ot = (f: (r: (typeof rows)[number]) => number) => (rows.every((r) => r.onTime != null) ? rows.reduce((a, r) => a + f(r) * r.onTime!, 0) : null);
    out.push({
      lane: `${from} → ${to}`,
      mode,
      from,
      to,
      legs: legs.length,
      rows,
      costNowInr: nowCovered > 0.999 ? cost((r) => r.now) : null,
      costSuggestedInr: cost((r) => r.suggested),
      onTimeNow: nowCovered > 0.999 ? ot((r) => r.now) : null,
      onTimeSuggested: ot((r) => r.suggested),
    });
  }
  return out.sort((a, b) => b.legs - a.legs);
}
export const carrierName = (id: string) => PARTY[id]?.name ?? id;
