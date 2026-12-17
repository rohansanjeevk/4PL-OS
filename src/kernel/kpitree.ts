// KPI tree for leadership (#208): the top measures broken down into what drives them, each node with its
// value, range and change verdict, and the shipments behind it.
//
//   on-time rate        → by mode → by carrier in that mode; and → by journey stage (median hours over plan)
//   exceptions          → by mode → by carrier in that mode
//   cost per kg         → by mode → by lane in that mode; and → approved spend by charge type (internal)
//   emission intensity  → by mode → by lane in that mode (an estimate)
//
// Every value is the catalogue's own (metrics.ts); the verdict is change() against the period before. The
// client version leaves out every internal measure and the charge breakdown, so it carries no cost.
import type { Cell, Row } from './metrics';
import { MEASURE, change, type Verdict } from './metrics';
import { STAGES, spans, stageStats, type StageId } from './explain';
import type { SpendLine } from './spend';

export const MAX_CHILDREN = 8;
export type TreeVersion = 'internal' | 'client';
export interface KpiNode {
  id: string;
  label: string;
  measure: string; // a catalogue measure, or 'stage' or 'spend' for the stage and charge nodes
  cell: Cell; // for a stage: median hours over plan, n = shipments with both ends reported
  verdict: Verdict;
  delta: number | null;
  sids: string[];
  children: KpiNode[];
  note?: string;
}
const modeName: Record<string, string> = { ocean: 'Ocean', air: 'Air', road: 'Road', rail: 'Rail', warehouse: 'Warehouse' };
type Labeler = { carrier: (k: string) => string; lane: (k: string) => string };
const laneOf = (r: Row) => `${r.s.plan.origin}>${r.s.plan.destination}`;

function node(id: string, label: string, measure: string, now: Row[], before: Row[], children: KpiNode[] = []): KpiNode {
  const m = MEASURE[measure];
  const c = change(m, now, before);
  return { id, label, measure, cell: m.calc(now), verdict: c.verdict, delta: c.delta, sids: now.map((r) => r.id), children };
}
function split(rows: Row[], key: (r: Row) => string) {
  const g = new Map<string, Row[]>();
  for (const r of rows) {
    const k = key(r);
    if (k) g.set(k, [...(g.get(k) ?? []), r]);
  }
  return [...g.entries()].sort((a, b) => b[1].length - a[1].length);
}
function byModeThen(id: string, measure: string, now: Row[], before: Row[], next: 'carrier' | 'lane', L: Labeler): KpiNode[] {
  const beforeBy = new Map(split(before, (r) => r.mode));
  return split(now, (r) => r.mode).map(([mode, rows]) => {
    const b = beforeBy.get(mode) ?? [];
    const key = next === 'carrier' ? (r: Row) => r.carrier : laneOf;
    const bb = new Map(split(b, key));
    const kids = split(rows, key)
      .slice(0, MAX_CHILDREN)
      .map(([k, rs]) => node(`${id}/${mode}/${k}`, next === 'carrier' ? L.carrier(k) : L.lane(k), measure, rs, bb.get(k) ?? []));
    return node(`${id}/${mode}`, modeName[mode] ?? mode, measure, rows, b, kids);
  });
}
function stageNodes(now: Row[], before: Row[]): KpiNode[] {
  return stageStats(now, before).map((st) => {
    const passing = now.filter((r) => spans(r.s).some((sp) => sp.stage === st.stage));
    return {
      id: `onTime/stage/${st.stage}`,
      label: st.name,
      measure: 'stage',
      cell: { value: st.overH, n: st.reported },
      verdict: !st.trend ? 'few' : st.trend.verdict === 'longer' ? 'worse' : st.trend.verdict === 'shorter' ? 'better' : st.trend.verdict,
      delta: st.trend?.deltaH ?? null,
      sids: passing.map((r) => r.id),
      children: [],
      note: STAGES.find((s) => s.id === (st.stage as StageId))?.what,
    };
  });
}
function chargeNodes(spend: SpendLine[], from: number, to: number): KpiNode[] {
  const g = new Map<string, { inr: number; leak: number; sids: Set<string> }>();
  for (const l of spend) {
    if (l.date < from || l.date >= to) continue;
    const x = g.get(l.code) ?? { inr: 0, leak: 0, sids: new Set() };
    x.inr += l.inr;
    x.leak += l.leakInr;
    if (l.sid) x.sids.add(l.sid);
    g.set(l.code, x);
  }
  return [...g.entries()]
    .sort((a, b) => b[1].inr - a[1].inr)
    .map(([code, x]) => ({ id: `costPerKg/charge/${code}`, label: code, measure: 'spend', cell: { value: x.inr, n: x.sids.size }, verdict: 'untested' as Verdict, delta: null, sids: [...x.sids], children: [], note: x.leak > 0 ? `leak:${x.leak}` : undefined }));
}

/** The tree for the rows of a period and the period before it. */
export function kpiTree(now: Row[], before: Row[], version: TreeVersion, L: Labeler, spend: SpendLine[] = [], period?: { from: number; to: number }): KpiNode[] {
  const roots: KpiNode[] = [];
  const onTime = node('onTime', MEASURE.onTime.name, 'onTime', now, before, byModeThen('onTime', 'onTime', now, before, 'carrier', L));
  const stages = stageNodes(now, before);
  if (stages.length) onTime.children.push({ id: 'onTime/stage', label: 'By journey stage', measure: 'group', cell: { value: null, n: now.length }, verdict: 'untested', delta: null, sids: onTime.sids, children: stages });
  roots.push(onTime);
  roots.push(node('exceptions', MEASURE.exceptions.name, 'exceptions', now, before, byModeThen('exceptions', 'exceptions', now, before, 'carrier', L)));
  if (version === 'internal') {
    const cost = node('costPerKg', MEASURE.costPerKg.name, 'costPerKg', now, before, byModeThen('costPerKg', 'costPerKg', now, before, 'lane', L));
    const charges = period ? chargeNodes(spend, period.from, period.to) : [];
    if (charges.length) cost.children.push({ id: 'costPerKg/charge', label: 'Approved spend by charge type', measure: 'group', cell: { value: null, n: 0 }, verdict: 'untested', delta: null, sids: [...new Set(charges.flatMap((c) => c.sids))], children: charges });
    roots.push(cost);
  }
  roots.push(node('intensity', MEASURE.intensity.name, 'intensity', now, before, byModeThen('intensity', 'intensity', now, before, 'lane', L)));
  return roots;
}
/** Every node, depth first. */
export const walk = (ns: KpiNode[]): KpiNode[] => ns.flatMap((n) => [n, ...walk(n.children)]);
