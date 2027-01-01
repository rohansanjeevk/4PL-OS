// The carrier review pack (#498): what a shipper, or a 4PL, sets in front of one carrier at its quarterly review.
// Per carrier and quarter of the Indian financial year: on time with its range, transit spread by lane, exceptions,
// claims, invoice accuracy, tender acceptance, emissions intensity with its range, the carrier's own rates against
// market figures and the should-cost estimate, and the actions agreed at earlier reviews, carried forward until
// ticked.
//
// One definition per figure (rule 9): on time, honest estimates, invoice accuracy and tender acceptance are the
// carrier scorecard's own parts (carrierscore.ts); leg transit is metrics.legTransitDays; emissions use the same
// per-leg estimate and range as the client report (carbonreport.legEstimate). The pack faces the carrier, so it
// carries only that carrier's records: never another carrier's name, rates or share of volume, and never what the
// team charges its clients (rule 11).
//
// Agreed actions are the one stored fact: CARRIER_ACTION_SET and CARRIER_ACTION_DONE, written by a person.
import type { ExceptionState, KernelEvent, Mode, ShipmentState } from './types';
import { dateFormat } from './intl';
import { conv, type CardState, type InvoiceState } from './audit';
import type { TenderState } from './orders';
import type { ClaimState } from './claims';
import { KIND_LABEL } from './claims';
import { DEFAULT_WEIGHTS, scoreCarriers, carrierName, type PartScore } from './carrierscore';
import { legEstimate, type Est } from './carbonreport';
import { legCo2 } from './carbon';
import { legTransitDays, quantile } from './metrics';
import { cardMarket, type MarketSeries, type MarketSettings } from './market';
import { gapToRate, shouldCost, type CostInputState } from './shouldcost';
import { fyOf as fyText, QUARTER_LABEL } from './tds';
import { LOC, PARTY } from './ref';
import type { FamilyId } from './eventfamily';

// ---------- quarters of the financial year (Q1 April to June, India time, as TDS counts them) ----------
export interface Quarter {
  /** the year the financial year starts in */
  fy: number;
  q: 1 | 2 | 3 | 4;
  from: number;
  to: number;
  /** "2026-27 Q3", the key actions are agreed under */
  key: string;
  /** "Q3 (Oct to Dec) 2026-27" */
  label: string;
}
const startMonth = (q: 1 | 2 | 3 | 4) => (q - 1) * 3 + 3; // April = 3
export function quarterBounds(fy: number, q: 1 | 2 | 3 | 4): Quarter {
  const m = startMonth(q);
  const from = monthStart(fy + Math.floor(m / 12), m % 12);
  const nm = m + 3;
  const to = monthStart(fy + Math.floor(nm / 12), nm % 12);
  const fyS = `${fy}-${String((fy + 1) % 100).padStart(2, '0')}`;
  return { fy, q, from, to, key: `${fyS} Q${q}`, label: `${QUARTER_LABEL[q]} ${fyS}` };
}
/** Midnight India time on the first of a month. */
function monthStart(y: number, m: number): number {
  return Date.UTC(y, m, 1) - 5.5 * 36e5;
}
export function quarterOf(t: number): Quarter {
  const fy = Number(fyText(t).slice(0, 4));
  const m = new Date(t + 5.5 * 36e5).getUTCMonth();
  const q = (m >= 3 ? Math.floor((m - 3) / 3) + 1 : 4) as 1 | 2 | 3 | 4;
  return quarterBounds(fy, q);
}
export const previousQuarter = (x: Quarter): Quarter => (x.q === 1 ? quarterBounds(x.fy - 1, 4) : quarterBounds(x.fy, (x.q - 1) as 1 | 2 | 3));

// ---------- agreed actions ----------
export const ACTION_TEXT_MAX = 300;
export type CarrierActionEvent =
  | { type: 'CARRIER_ACTION_SET'; actionId: string; partyId: string; text: string; owner: 'us' | 'carrier'; dueAt?: number | null; quarter: string }
  | { type: 'CARRIER_ACTION_DONE'; actionId: string; partyId: string; done: boolean };

/** Security-pack family of each CarrierActionEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const CARRIER_ACTION_EVENT_FAMILY: Record<CarrierActionEvent['type'], FamilyId> = {
  CARRIER_ACTION_SET: 'reference',
  CARRIER_ACTION_DONE: 'reference',
};

export interface CarrierAction {
  id: string;
  partyId: string;
  text: string;
  owner: 'us' | 'carrier';
  dueAt: number | null;
  /** the review it was agreed at, "2026-27 Q3" */
  quarter: string;
  agreedAt: number;
  by: string;
  doneAt: number | null;
  doneBy: string | null;
}
/** What is wrong with an action before it is written; null when it can be saved. */
export function actionError(a: { text: string; partyId: string }): string | null {
  if (!PARTY[a.partyId]) return 'Choose a carrier.';
  const t = a.text.trim();
  if (!t) return 'Write what was agreed.';
  if (t.length > ACTION_TEXT_MAX) return `Keep it under ${ACTION_TEXT_MAX} characters.`;
  return null;
}
export function projectCarrierActions(events: KernelEvent[]): Map<string, CarrierAction> {
  const out = new Map<string, CarrierAction>();
  for (const e of events) {
    if (e.type === 'CARRIER_ACTION_SET') {
      const x = e as unknown as Extract<CarrierActionEvent, { type: 'CARRIER_ACTION_SET' }>;
      if (actionError(x)) continue;
      const was = out.get(x.actionId);
      out.set(x.actionId, { id: x.actionId, partyId: x.partyId, text: x.text.trim(), owner: x.owner === 'us' ? 'us' : 'carrier', dueAt: typeof x.dueAt === 'number' ? x.dueAt : null, quarter: x.quarter, agreedAt: was?.agreedAt ?? e.occurredAt, by: was?.by ?? e.actor, doneAt: was?.doneAt ?? null, doneBy: was?.doneBy ?? null });
    } else if (e.type === 'CARRIER_ACTION_DONE') {
      const x = e as unknown as Extract<CarrierActionEvent, { type: 'CARRIER_ACTION_DONE' }>;
      const a = out.get(x.actionId);
      if (!a || a.partyId !== x.partyId) continue;
      out.set(a.id, { ...a, doneAt: x.done ? e.occurredAt : null, doneBy: x.done ? e.actor : null });
    }
  }
  return out;
}
/** The actions to put in front of the carrier for a quarter: everything agreed before its end that was still open at
 *  its start, ticked when done before the quarter ended. */
export function actionsFor(actions: Map<string, CarrierAction>, partyId: string, qr: Quarter): (CarrierAction & { carried: boolean; ticked: boolean })[] {
  return [...actions.values()]
    .filter((a) => a.partyId === partyId && a.agreedAt < qr.to && (a.doneAt == null || a.doneAt >= qr.from))
    .map((a) => ({ ...a, carried: a.agreedAt < qr.from, ticked: a.doneAt != null && a.doneAt < qr.to }))
    .sort((a, b) => a.agreedAt - b.agreedAt);
}

/** The queues the Carrier review agreed-actions list can be filtered to on screen (#1918):
 *  open is not ticked, overdue is open with a due date before now, carried forward is open
 *  and carried, done is ticked — the same facts each row already states. Filtering changes
 *  only what is shown; the printed and downloaded pack keeps every action. */
export type ActionQueue = 'open' | 'overdue' | 'carried' | 'done' | 'all';
export function filterActions<T extends { carried: boolean; dueAt: number | null; ticked: boolean }>(rows: readonly T[], queue: ActionQueue, now: number): T[] {
  if (queue === 'all') return [...rows];
  if (queue === 'done') return rows.filter((x) => x.ticked);
  if (queue === 'overdue') return Number.isFinite(now) ? rows.filter((x) => !x.ticked && x.dueAt != null && x.dueAt < now) : [];
  if (queue === 'carried') return rows.filter((x) => !x.ticked && x.carried);
  return rows.filter((x) => !x.ticked);
}

// ---------- the pack ----------
export interface LaneTransit {
  mode: Mode;
  from: string;
  to: string;
  legs: number;
  /** days */
  p50: number;
  p10: number;
  p90: number;
}
export interface RateRow {
  cardId: string;
  mode: Mode;
  from: string;
  to: string;
  equipment: string;
  basis: string;
  rate: number;
  ccy: string;
  /** against the latest market figure on the lane: the carrier's rate less the figure, as a share of it (0.08 = 8% above) */
  market: { diffPct: number; source: string; asOf: number; stale: boolean } | null;
  /** road only: the rate against the should-cost estimate */
  should: { pct: number; text: string } | null;
}
export interface CarrierReview {
  partyId: string;
  name: string;
  mode: Mode;
  quarter: Quarter;
  legs: number;
  onTime: PartScore;
  honesty: PartScore;
  invoices: PartScore;
  tenders: PartScore;
  lanes: LaneTransit[];
  exceptions: { total: number; open: number; byRule: { rule: string; title: string; n: number }[] };
  claims: { opened: number; open: number; byKind: { kind: string; n: number }[] };
  emissions: { tkm: number; total: Est; intensity: Est; placeholder: boolean } | null;
  rates: RateRow[];
  actions: (CarrierAction & { carried: boolean; ticked: boolean })[];
}

export interface ReviewInput {
  partyId: string;
  quarter: Quarter;
  ships: ShipmentState[];
  invoices: InvoiceState[];
  tenders: TenderState[];
  exceptions: ExceptionState[];
  claims: ClaimState[];
  cards: Map<string, CardState>;
  market: { series: MarketSeries[]; settings: MarketSettings };
  costInputs: Pick<CostInputState, 'inputs' | 'tolls' | 'diesel' | 'placeDiesel'>;
  actions: Map<string, CarrierAction>;
}

const delivered = (l: ShipmentState['legs'][number], qr: Quarter) => {
  const end = l.milestones[l.milestones.length - 1];
  return end.act != null && end.act >= qr.from && end.act < qr.to;
};

export function carrierReview(inp: ReviewInput): CarrierReview {
  const { partyId, quarter: qr } = inp;
  const party = PARTY[partyId];
  const score = scoreCarriers({ ships: inp.ships, invoices: inp.invoices, tenders: inp.tenders, from: qr.from, to: qr.to, weights: DEFAULT_WEIGHTS }).find((s) => s.partyId === partyId);
  const empty: PartScore = { value: null, n: 0, k: 0, shipments: [], invoices: [], note: 'no records in this quarter' };

  // transit by lane, and emissions, from this carrier's legs delivered in the quarter
  const lanes = new Map<string, { mode: Mode; from: string; to: string; days: number[] }>();
  const em = { kg: 0, lo: 0, hi: 0, tkm: 0, placeholder: false };
  let legs = 0;
  const legOf = new Map<string, ShipmentState['legs'][number]>();
  for (const s of inp.ships)
    for (const l of s.legs) {
      if (l.partyId !== partyId) continue;
      legOf.set(`${s.id}|${l.seq}`, l);
      if (!delivered(l, qr)) continue;
      legs++;
      const d = legTransitDays(l);
      if (d != null) {
        const key = `${l.mode}|${l.from}|${l.to}`;
        const ln = lanes.get(key) ?? lanes.set(key, { mode: l.mode, from: l.from, to: l.to, days: [] }).get(key)!;
        ln.days.push(d);
      }
      if (l.mode !== 'warehouse') {
        const e = legEstimate(s, l);
        const c = legCo2(s, l);
        em.kg += e.kg;
        em.lo += e.lo;
        em.hi += e.hi;
        em.tkm += c.tkm;
        if (c.factor?.simulated) em.placeholder = true;
      }
    }

  // exceptions opened in the quarter on this carrier's legs
  const exc = inp.exceptions.filter((x) => x.openedAt >= qr.from && x.openedAt < qr.to && legOf.has(`${x.shipmentId}|${x.legSeq}`));
  const byRule = new Map<string, { rule: string; title: string; n: number }>();
  for (const x of exc) {
    const r = byRule.get(x.rule) ?? byRule.set(x.rule, { rule: x.rule, title: x.title, n: 0 }).get(x.rule)!;
    r.n++;
  }
  // claims opened against the carrier in the quarter
  const cl = inp.claims.filter((c) => c.partyId === partyId && c.openedAt >= qr.from && c.openedAt < qr.to);
  const byKind = new Map<string, number>();
  for (const c of cl) byKind.set(KIND_LABEL[c.kind], (byKind.get(KIND_LABEL[c.kind]) ?? 0) + 1);

  // the carrier's own rate cards in force during the quarter, against market and should-cost
  const rates: RateRow[] = [];
  for (const c of inp.cards.values()) {
    if (c.partyId !== partyId) continue;
    if ((c.validFrom ?? -Infinity) >= qr.to || (c.validTo ?? Infinity) < qr.from) continue;
    const mk = cardMarket(c, inp.market.series, qr.to - 1, inp.market.settings);
    for (const [equipment, rate] of Object.entries(c.base)) {
      const m = mk.find((x) => x.equipment === equipment) ?? (equipment === '*' ? mk[0] : undefined);
      let should: RateRow['should'] = null;
      if (c.mode === 'road' && c.basis === 'trip') {
        const est = shouldCost([{ from: c.from, to: c.to }], equipment, qr.to - 1, inp.costInputs);
        const g = est.total != null ? gapToRate(est, conv(rate, c.ccy, 'INR'), 'Your rate') : null;
        if (g) should = { pct: g.pct, text: g.text };
      }
      rates.push({ cardId: c.id, mode: c.mode, from: c.from, to: c.to, equipment, basis: c.basis, rate, ccy: c.ccy, market: m ? { diffPct: m.diffPct, source: m.figure.source, asOf: m.figure.asOf, stale: m.stale } : null, should });
    }
  }

  const per = (kg: number) => (em.tkm ? +((kg * 1000) / em.tkm).toFixed(1) : 0);
  return {
    partyId,
    name: carrierName(partyId),
    mode: (party?.kind === 'warehouse' ? 'road' : party?.kind) ?? 'road',
    quarter: qr,
    legs,
    onTime: score?.parts.onTime ?? empty,
    honesty: score?.parts.honesty ?? empty,
    invoices: score?.parts.invoices ?? empty,
    tenders: score?.parts.tenders ?? empty,
    lanes: [...lanes.values()]
      .map((l) => ({ mode: l.mode, from: l.from, to: l.to, legs: l.days.length, p50: quantile(l.days, 0.5)!, p10: quantile(l.days, 0.1)!, p90: quantile(l.days, 0.9)! }))
      .sort((a, b) => b.legs - a.legs),
    exceptions: { total: exc.length, open: exc.filter((x) => x.state === 'open' || x.state === 'acknowledged').length, byRule: [...byRule.values()].sort((a, b) => b.n - a.n) },
    claims: { opened: cl.length, open: cl.filter((c) => c.status === 'Open' || c.status === 'Notice given' || c.status === 'Filed').length, byKind: [...byKind].map(([kind, n]) => ({ kind, n })) },
    emissions: em.tkm ? { tkm: Math.round(em.tkm), total: { kg: Math.round(em.kg), lo: Math.round(em.lo), hi: Math.round(em.hi) }, intensity: { kg: per(em.kg), lo: per(em.lo), hi: per(em.hi) }, placeholder: em.placeholder } : null,
    rates,
    actions: actionsFor(inp.actions, partyId, qr),
  };
}

// ---------- words and workbook ----------
const place = (id: string) => LOC[id]?.name ?? id;
const n0 = (x: number | null | undefined) => (x == null ? 'none' : String(Math.round(x)));
const dayText = (t: number) => dateFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(t);
export const partText = (p: PartScore) => (p.value == null ? `none (${p.note})` : `${n0(p.value)}%${p.lo != null && p.hi != null ? ` (likely ${n0(p.lo)}% to ${n0(p.hi)}%)` : ''}, ${p.note}`);
const signed = (x: number) => `${x >= 0 ? '+' : ''}${Math.round(x * 100)}%`;
export const marketText = (m: RateRow['market']) => (m ? `${signed(m.diffPct)} against ${m.source} of ${dayText(m.asOf)}${m.stale ? ' (out of date)' : ''}` : 'no market figure on this lane');

/** The pack as rows of plain text, the same words on screen, in print and in the workbook's summary sheet. */
export function reviewSummary(r: CarrierReview): { item: string; value: string }[] {
  return [
    { item: 'Carrier', value: r.name },
    { item: 'Quarter', value: `${r.quarter.label}: ${dayText(r.quarter.from)} to ${dayText(r.quarter.to - 1)}` },
    { item: 'Legs delivered', value: String(r.legs) },
    { item: 'On time', value: partText(r.onTime) },
    { item: 'Honest estimates', value: partText(r.honesty) },
    { item: 'Invoice accuracy', value: partText(r.invoices) },
    { item: 'Tender acceptance', value: partText(r.tenders) },
    { item: 'Exceptions', value: r.exceptions.total ? `${r.exceptions.total} opened (${r.exceptions.open} still open): ${r.exceptions.byRule.map((x) => `${x.title} ${x.n}`).join(', ')}` : 'None opened' },
    { item: 'Claims', value: r.claims.opened ? `${r.claims.opened} opened (${r.claims.open} still open): ${r.claims.byKind.map((x) => `${x.kind.toLowerCase()} ${x.n}`).join(', ')}` : 'None opened' },
    {
      item: 'Emissions intensity',
      value: r.emissions ? `${r.emissions.intensity.kg} g CO2e per tonne-km (likely ${r.emissions.intensity.lo} to ${r.emissions.intensity.hi} g), over ${r.emissions.tkm.toLocaleString('en-IN')} tonne-km. ${r.emissions.placeholder ? 'Estimated with placeholder factors and a simulated fleet index, not measured' : 'On your own figure or an entered GLEC default'}` : 'No tonne-km this quarter',
    },
  ];
}

export function reviewSheets(r: CarrierReview, simulated: boolean) {
  const base = { audience: 'carrier' as const, simulated, note: `${r.name}, ${r.quarter.label}. Only this carrier's own records.` };
  return [
    { ...base, title: `Review ${r.quarter.key}`, columns: [{ key: 'item', label: 'Item' }, { key: 'value', label: 'This quarter' }], rows: reviewSummary(r) },
    {
      ...base,
      title: 'Transit by lane',
      columns: [{ key: 'lane', label: 'Lane' }, { key: 'legs', label: 'Legs', type: 'number' as const }, { key: 'p50', label: 'Median days', type: 'number' as const, dp: 1 }, { key: 'p10', label: '10th percentile days', type: 'number' as const, dp: 1 }, { key: 'p90', label: '90th percentile days', type: 'number' as const, dp: 1 }],
      rows: r.lanes.map((l) => ({ lane: `${place(l.from)} to ${place(l.to)}`, legs: l.legs, p50: l.p50, p10: l.p10, p90: l.p90 })),
    },
    {
      ...base,
      title: 'Your rates',
      columns: [{ key: 'lane', label: 'Lane' }, { key: 'equipment', label: 'Equipment' }, { key: 'basis', label: 'Per' }, { key: 'rate', label: 'Your rate', type: 'number' as const, dp: 2 }, { key: 'ccy', label: 'Currency' }, { key: 'market', label: 'Against market' }, { key: 'should', label: 'Against the should-cost estimate' }],
      rows: r.rates.map((x) => ({ lane: `${place(x.from)} to ${place(x.to)}`, equipment: x.equipment === '*' ? 'any' : x.equipment, basis: x.basis, rate: x.rate, ccy: x.ccy, market: marketText(x.market), should: x.should ? x.should.text : x.mode === 'road' ? 'estimate incomplete' : 'road only' })),
    },
    {
      ...base,
      title: 'Agreed actions',
      columns: [{ key: 'text', label: 'Action' }, { key: 'owner', label: 'Who' }, { key: 'agreed', label: 'Agreed at' }, { key: 'due', label: 'Due', type: 'date' as const }, { key: 'status', label: 'Status' }],
      rows: r.actions.map((a) => ({ text: a.text, owner: a.owner === 'us' ? 'Us' : r.name, agreed: a.quarter, due: a.dueAt, status: a.ticked ? `Done ${dayText(a.doneAt!)}` : a.carried ? 'Open, carried forward' : 'Open' })),
    },
  ];
}
