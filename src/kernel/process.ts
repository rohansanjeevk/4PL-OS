// The paths shipments actually take, read from the event log.
//
// Each delivered shipment is turned into a trace: its reported milestones in the order they happened,
// together with what else happened along the way (a further delay being announced, a recorded disruption,
// a person's intervention, proof of delivery arriving late). The traces are folded into a directly-follows
// graph (which step came straight after which, how often, and how long it took), grouped into variants
// (the distinct paths, with the share of shipments on each), and compared with the planned sequence, leg
// by leg, so that leaving the plan can be counted against the carrier of that leg.
//
// Nothing here is stored: it is worked out from the shipments in view, so it follows the workspace and
// the page filters.
import type { DisruptionKind, MilestoneCode, ShipmentState } from './types';
import { MILESTONE_LABEL, PARTY } from './ref';
import { LEVER } from './mitigate';
import { delayLimitH } from './sla';
import { wilson, type Row } from './metrics';
import { sortedNums } from './stats';

const H = 36e5;
export { delayLimitH };

export type StepKind = 'milestone' | 'delay' | 'disruption' | 'action' | 'pod';
export interface Step {
  node: string;
  at: number;
  kind: StepKind;
  legSeq: number; // 0 = not tied to a leg
}

// ---------- naming ----------
const GROUP_LABEL: Record<string, string> = { first: 'First mile', ocean: 'Sea leg', air: 'Air leg', last: 'Last mile', road: 'Road', warehouse: 'Warehouse' };
const SHORT: Partial<Record<MilestoneCode, string>> = { RECEIVED: 'Received', WH_IN: 'Received in', WH_OUT: 'Dispatched' };
const DISRUPTION_LABEL: Record<DisruptionKind, string> = {
  PORT_CONGESTION: 'Port congestion',
  MISSED_CONNECTION: 'Missed connection',
  CUSTOMS_HOLD: 'Customs hold',
  BREAKDOWN: 'Breakdown',
  WEATHER: 'Weather',
  DATA_GAP: 'Data gap',
};
const ACTION_LABEL: Record<string, string> = {
  REROUTED: 'Rerouted',
  DOCS_SUBMITTED: 'Documents resubmitted',
  DATA_CORRECTED: 'Data corrected',
  ...Object.fromEntries(Object.entries(LEVER).map(([k, v]) => [k, v.label])),
};
const groupLabel = (g: string) => {
  const [base, k] = g.split('#');
  return `${GROUP_LABEL[base] ?? base}${k ? ` (${k})` : ''}`;
};
/** Which part of the journey each leg is, in order. A part that occurs twice is numbered. */
export function legGroups(s: ShipmentState): string[] {
  const main = s.legs.findIndex((l) => l.mode === 'ocean' || l.mode === 'air');
  const seen = new Map<string, number>();
  return s.legs.map((l, i) => {
    const base = l.mode === 'warehouse' ? 'warehouse' : l.mode === 'road' ? (main < 0 ? 'road' : i < main ? 'first' : 'last') : l.mode;
    const k = (seen.get(base) ?? 0) + 1;
    seen.set(base, k);
    return k > 1 ? `${base}#${k}` : base;
  });
}
export interface NodeName {
  kind: StepKind;
  label: string; // the step
  group: string; // the part of the journey it belongs to, or what sort of step it is
  groupId: string;
}
export function nodeName(id: string): NodeName {
  const [t, a, b] = id.split('|');
  if (t === 'm') return { kind: 'milestone', label: SHORT[b as MilestoneCode] ?? MILESTONE_LABEL[b as MilestoneCode] ?? b, group: groupLabel(a), groupId: a };
  if (t === 'd') return { kind: 'delay', label: 'Delay announced', group: groupLabel(a), groupId: a };
  if (t === 'x') return { kind: 'disruption', label: DISRUPTION_LABEL[a as DisruptionKind] ?? a, group: 'Disruption', groupId: 'x' };
  if (t === 'a') return { kind: 'action', label: ACTION_LABEL[a] ?? a, group: 'Intervention', groupId: 'a' };
  return { kind: 'pod', label: 'Proof of delivery', group: 'Later', groupId: 'p' };
}
const full = (id: string) => {
  const n = nodeName(id);
  return n.kind === 'milestone' || n.kind === 'delay' ? `${n.label} (${n.group.toLowerCase()})` : n.label;
};
export const nodeTitle = full;

// ---------- one shipment ----------
/** The planned sequence of steps. */
export function plannedPath(s: ShipmentState): string[] {
  const g = legGroups(s);
  return s.legs.flatMap((l, i) => l.milestones.map((m) => `m|${g[i]}|${m.code}`));
}
const REWORK = new Set(['REROUTED', 'DOCS_SUBMITTED', 'DATA_CORRECTED']);
// steps are usually built in time order already (legs in order, news as it
// arrived); sorting 10,000 shipments' handfuls of steps cost more than the
// check that they are ordered, and an ordered list sorts to itself (#1472)
const sortByAtOrd = <T extends { at: number; ord: number }>(a: T[]) => {
  for (let i = 1; i < a.length; i++)
    if (!Number.isFinite(a[i].at) || !Number.isFinite(a[i - 1].at) || a[i].at < a[i - 1].at || (a[i].at === a[i - 1].at && a[i].ord < a[i - 1].ord)) {
      a.sort((x, y) => x.at - y.at || x.ord - y.ord);
      return;
    }
};
/** What actually happened, in the order it happened. Repeats of the same step in a row are one step. */
export function trace(s: ShipmentState): Step[] {
  const g = legGroups(s);
  const raw: (Step & { ord: number })[] = [];
  // milestone news in time order: actual times, and revised times as they became known
  const news: { at: number; lateH: number; actual: boolean; legIdx: number; ord: number }[] = [];
  s.legs.forEach((l, li) =>
    l.milestones.forEach((m, mi) => {
      if (m.act == null) return;
      raw.push({ node: `m|${g[li]}|${m.code}`, at: m.act, kind: 'milestone', legSeq: l.seq, ord: li * 100 + mi });
      news.push({ at: m.act, lateH: (m.act - m.plannedAt) / H, actual: true, legIdx: li, ord: li * 100 + mi });
    }),
  );
  for (const e of s.events) {
    if (e.type === 'MILESTONE' && e.classifier === 'EST') {
      const li = s.legs.findIndex((l) => l.seq === e.legSeq);
      const mi = li < 0 ? -1 : s.legs[li].milestones.findIndex((m) => m.code === e.code);
      if (mi < 0) continue;
      const m = s.legs[li].milestones[mi];
      if (m.act != null && e.occurredAt >= m.act) continue; // not news: the step had already happened
      news.push({ at: e.occurredAt, lateH: (e.at - m.plannedAt) / H, actual: false, legIdx: li, ord: li * 100 + mi - 0.5 });
    } else if (e.type === 'DISRUPTION') raw.push({ node: `x|${e.kind}`, at: e.occurredAt, kind: 'disruption', legSeq: e.legSeq, ord: e.legSeq * 100 - 0.4 });
    else if (e.type === 'EXC_RESOLVE' && REWORK.has(e.reason)) raw.push({ node: `a|${e.reason}`, at: e.occurredAt, kind: 'action', legSeq: 0, ord: 1e6 });
    else if (e.type === 'POD_UPLOADED') raw.push({ node: 'p|POD', at: e.occurredAt, kind: 'pod', legSeq: e.legSeq, ord: 1e7 });
  }
  for (const mt of s.mitigations ?? []) raw.push({ node: `a|${mt.kind}`, at: mt.at, kind: 'action', legSeq: mt.legSeq, ord: mt.legSeq * 100 - 0.3 });
  // a revised time is a further delay only when it is later than the shipment was already known to be running
  sortByAtOrd(news);
  let late = 0;
  for (const n of news) {
    if (!n.actual && n.lateH - late > delayLimitH(s.legs[n.legIdx].mode)) raw.push({ node: `d|${g[n.legIdx]}`, at: n.at, kind: 'delay', legSeq: s.legs[n.legIdx].seq, ord: n.ord });
    late = n.lateH;
  }
  sortByAtOrd(raw);
  const out: Step[] = [];
  for (const r of raw) if (!out.length || out[out.length - 1].node !== r.node) out.push({ node: r.node, at: r.at, kind: r.kind, legSeq: r.legSeq });
  return out;
}

export interface LegCheck {
  legSeq: number;
  partyId: string;
  missing: MilestoneCode[]; // planned steps never reported
  outOfOrder: MilestoneCode[]; // reported with a time before the step planned ahead of it
  delays: number; // further delays announced on the leg
  events: number; // disruptions recorded and interventions made on the leg
  off: boolean;
}
/** Each leg against its plan. The shipment must be delivered: only then is an unreported step known to be missing. */
export function checkLegs(s: ShipmentState, steps: Step[] = trace(s)): LegCheck[] {
  let prev = -Infinity;
  return s.legs.map((l) => {
    const missing: MilestoneCode[] = [],
      outOfOrder: MilestoneCode[] = [];
    for (const m of l.milestones) {
      if (m.act == null) missing.push(m.code);
      else {
        if (m.act < prev - 60_000) outOfOrder.push(m.code);
        prev = Math.max(prev, m.act);
      }
    }
    const delays = steps.filter((x) => x.kind === 'delay' && x.legSeq === l.seq).length;
    const events = steps.filter((x) => (x.kind === 'disruption' || x.kind === 'action') && x.legSeq === l.seq).length;
    return { legSeq: l.seq, partyId: l.partyId, missing, outOfOrder, delays, events, off: missing.length + outOfOrder.length + delays + events > 0 };
  });
}

// ---------- all shipments in view ----------
const quant = (s: ArrayLike<number>, p: number) => {
  if (!s.length) return NaN;
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (i - lo);
};
const asc = sortedNums;

export interface PNode extends NodeName {
  id: string;
  n: number; // shipments that pass through it
  visits: number; // times it was reached (more than n where shipments come back to it)
  ids: string[];
  planned: boolean; // part of the planned sequence of at least one shipment in view
}
export interface PEdge {
  key: string;
  from: string;
  to: string;
  n: number; // shipments that went straight from one step to the other
  times: number; // how often (more than n where shipments repeat it)
  ids: string[];
  medianH: number;
  p25: number;
  p75: number;
  planned: boolean; // the two steps follow each other in the plan of at least one shipment in view
  plannedH: number | null; // median planned hours, on the shipments whose plan has this step
  overH: number | null; // median of actual minus planned, on the same shipments
}
export interface Variant {
  key: string;
  nodes: string[];
  ids: string[];
  n: number;
  share: number;
  lo: number;
  hi: number;
  medianH: number; // first step to last step
  p25: number;
  p75: number;
  journey: string;
  asPlanned: boolean;
  note: string; // how it differs from the plan
}
export interface CarrierCheck {
  partyId: string;
  name: string;
  legs: number;
  off: number;
  rate: number;
  lo: number;
  hi: number;
  notReported: number; // legs with a step never reported
  outOfOrder: number;
  delayed: number; // legs with a further delay announced
  other: number; // legs with a disruption recorded or an intervention made
  ids: string[]; // shipments with a leg of this carrier that left the plan
}
export interface ProcessMap {
  n: number;
  nodes: PNode[];
  edges: PEdge[]; // most shipments first
  plan: [string, string][]; // every pair of steps that follow each other in a plan, taken or not
  variants: Variant[]; // most shipments first
  carriers: CarrierCheck[]; // most legs first
  followed: { n: number; rate: number; lo: number; hi: number }; // shipments whose every leg followed its plan
  /** steps that shipments come back to (a loop), most often first */
  loops: { node: string; n: number }[];
}

const list = (a: string[]) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
function noteFor(s: ShipmentState, steps: Step[], checks: LegCheck[]): string {
  const g = legGroups(s);
  const parts: string[] = [];
  const name = (li: number, c: MilestoneCode) => full(`m|${g[li]}|${c}`).toLowerCase();
  const miss = checks.flatMap((c, li) => c.missing.map((m) => name(li, m)));
  if (miss.length) parts.push(`${list(miss)} not reported`);
  const ooo = checks.flatMap((c, li) => c.outOfOrder.map((m) => name(li, m)));
  if (ooo.length) parts.push(`${list(ooo)} timed before the step ahead of it`);
  // a delay is named by the step it was announced ahead of
  const ahead = steps.flatMap((x, i) => {
    if (x.kind !== 'delay') return [];
    const next = steps.slice(i + 1).find((y) => y.kind === 'milestone');
    return [next ? full(next.node).toLowerCase() : 'delivery'];
  });
  if (ahead.length) parts.push(`${ahead.length === 1 ? 'a further delay' : 'further delays'} announced ahead of ${list(ahead)}`);
  const other = [...new Set(steps.filter((x) => x.kind === 'disruption' || x.kind === 'action').map((x) => nodeName(x.node).label.toLowerCase()))];
  if (other.length) parts.push(list(other));
  if (steps.some((x) => x.kind === 'pod')) parts.push('proof of delivery received later');
  return parts.length ? parts.join('; ') : 'as planned';
}

export function processMap(rows: Row[]): ProcessMap {
  const nodes = new Map<string, { ids: Set<string>; visits: number; planned: boolean }>();
  const edges = new Map<string, { from: string; to: string; ids: Set<string>; h: number[]; plannedH: number[]; over: number[]; planned: boolean }>();
  const variants = new Map<string, { nodes: string[]; ids: string[]; h: number[]; journey: string; asPlanned: boolean; note: string }>();
  const carriers = new Map<string, { legs: number; off: number; notReported: number; outOfOrder: number; delayed: number; other: number; ids: Set<string> }>();
  const node = (id: string) => {
    let n = nodes.get(id);
    if (!n) nodes.set(id, (n = { ids: new Set(), visits: 0, planned: false }));
    return n;
  };
  const edge = (from: string, to: string) => {
    const key = `${from}>${to}`;
    let e = edges.get(key);
    if (!e) edges.set(key, (e = { from, to, ids: new Set(), h: [], plannedH: [], over: [], planned: false }));
    return e;
  };
  let followed = 0;
  for (const r of rows) {
    const s = r.s;
    const steps = trace(s);
    if (!steps.length) continue;
    const plan = plannedPath(s);
    // planned hours between consecutive planned steps of this shipment
    const flat = s.legs.flatMap((l) => l.milestones);
    const planGap = new Map<string, number>();
    for (let i = 1; i < plan.length; i++) {
      planGap.set(`${plan[i - 1]}>${plan[i]}`, (flat[i].plannedAt - flat[i - 1].plannedAt) / H);
      edge(plan[i - 1], plan[i]).planned = true;
    }
    for (const p of plan) node(p).planned = true;
    steps.forEach((st, i) => {
      const n = node(st.node);
      n.ids.add(s.id);
      n.visits++;
      if (!i) return;
      const e = edge(steps[i - 1].node, st.node);
      const h = (st.at - steps[i - 1].at) / H;
      e.ids.add(s.id);
      e.h.push(h);
      const pg = planGap.get(`${steps[i - 1].node}>${st.node}`);
      if (pg != null) {
        e.plannedH.push(pg);
        e.over.push(h - pg);
      }
    });
    const checks = checkLegs(s, steps);
    if (checks.every((c) => !c.off)) followed++;
    for (const c of checks) {
      let x = carriers.get(c.partyId);
      if (!x) carriers.set(c.partyId, (x = { legs: 0, off: 0, notReported: 0, outOfOrder: 0, delayed: 0, other: 0, ids: new Set() }));
      x.legs++;
      if (c.off) {
        x.off++;
        x.ids.add(s.id);
      }
      if (c.missing.length) x.notReported++;
      if (c.outOfOrder.length) x.outOfOrder++;
      if (c.delays) x.delayed++;
      if (c.events) x.other++;
    }
    const seq = steps.map((x) => x.node);
    const key = `${plan.join('>')}||${seq.join('>')}`;
    let v = variants.get(key);
    if (!v) {
      const journey = legGroups(s).map(groupLabel).join(' → ');
      variants.set(key, (v = { nodes: seq, ids: [], h: [], journey, asPlanned: seq.join('>') === plan.join('>'), note: noteFor(s, steps, checks) }));
    }
    v.ids.push(s.id);
    v.h.push((steps[steps.length - 1].at - steps[0].at) / H);
  }
  const n = rows.length;
  const rate = (k: number, of: number) => {
    const [lo, hi] = wilson(k, of);
    return { rate: of ? k / of : NaN, lo, hi };
  };
  return {
    n,
    nodes: [...nodes].filter(([, v]) => v.ids.size > 0).map(([id, v]) => ({ id, ...nodeName(id), n: v.ids.size, visits: v.visits, ids: [...v.ids], planned: v.planned })),
    edges: [...edges]
      .filter(([, e]) => e.h.length > 0)
      .map(([key, e]) => {
        const h = asc(e.h);
        return { key, from: e.from, to: e.to, n: e.ids.size, times: h.length, ids: [...e.ids], medianH: quant(h, 0.5), p25: quant(h, 0.25), p75: quant(h, 0.75), planned: e.planned, plannedH: e.plannedH.length ? quant(asc(e.plannedH), 0.5) : null, overH: e.over.length ? quant(asc(e.over), 0.5) : null };
      })
      .sort((a, b) => b.n - a.n || a.key.localeCompare(b.key)),
    plan: [...edges.values()].filter((e) => e.planned).map((e) => [e.from, e.to] as [string, string]),
    variants: [...variants]
      .map(([key, v]) => {
        const h = asc(v.h);
        return { key, nodes: v.nodes, ids: v.ids, n: v.ids.length, share: v.ids.length / n, lo: wilson(v.ids.length, n)[0], hi: wilson(v.ids.length, n)[1], medianH: quant(h, 0.5), p25: quant(h, 0.25), p75: quant(h, 0.75), journey: v.journey, asPlanned: v.asPlanned, note: v.note };
      })
      .sort((a, b) => b.n - a.n || a.key.localeCompare(b.key)),
    carriers: [...carriers].map(([partyId, c]) => ({ partyId, name: PARTY[partyId]?.name ?? (partyId || 'Not set'), legs: c.legs, off: c.off, ...rate(c.off, c.legs), notReported: c.notReported, outOfOrder: c.outOfOrder, delayed: c.delayed, other: c.other, ids: [...c.ids] })).sort((a, b) => b.legs - a.legs || a.name.localeCompare(b.name)),
    followed: { n: followed, ...rate(followed, n) },
    loops: [...nodes].filter(([, v]) => v.visits > v.ids.size).map(([id, v]) => ({ node: id, n: v.visits - v.ids.size })).sort((a, b) => b.n - a.n),
  };
}

// ---------- where to draw it ----------
export interface Layout {
  pos: Map<string, { col: number; lane: number }>;
  cols: number;
  lanes: number;
}
const LANE: Record<string, number> = { air: 0, first: 1, ocean: 1, last: 1, warehouse: 2, road: 2 };
/**
 * Columns follow the planned order of steps (the longest planned route to each step); rows keep the air
 * leg, the sea leg with its road legs, and road or warehouse journeys apart. Steps that are not part of
 * any plan (delays, disruptions, interventions) sit in rows underneath, below the steps they occur between.
 */
export function layout(map: ProcessMap, visible: Set<string> = new Set(map.nodes.map((n) => n.id))): Layout {
  const planned = map.nodes.filter((n) => n.planned);
  const succ = new Map<string, string[]>();
  for (const [f, t] of map.plan) succ.set(f, [...(succ.get(f) ?? []), t]);
  const state = new Map<string, 0 | 1 | 2>();
  const back = new Set<string>();
  const visit = (id: string) => {
    state.set(id, 1);
    for (const t of succ.get(id) ?? []) {
      if (state.get(t) === 1) back.add(`${id}>${t}`);
      else if (!state.get(t)) visit(t);
    }
    state.set(id, 2);
  };
  for (const n of planned) if (!state.get(n.id)) visit(n.id);
  const pred = new Map<string, string[]>();
  for (const [f, ts] of succ) for (const t of ts) if (!back.has(`${f}>${t}`)) pred.set(t, [...(pred.get(t) ?? []), f]);
  const depth = new Map<string, number>();
  const col = (id: string): number => {
    const d = depth.get(id);
    if (d != null) return d;
    depth.set(id, 0); // guards against anything the cycle check missed
    const v = Math.max(-1, ...(pred.get(id) ?? []).map(col)) + 1;
    depth.set(id, v);
    return v;
  };
  const taken = new Set<string>();
  const raw = new Map<string, { col: number; lane: number }>();
  const place = (id: string, c: number, lane: number) => {
    let l = lane;
    while (taken.has(`${c},${l}`)) l++;
    taken.add(`${c},${l}`);
    raw.set(id, { col: c, lane: l });
  };
  for (const n of [...planned].sort((a, b) => col(a.id) - col(b.id) || b.n - a.n)) place(n.id, col(n.id), LANE[n.groupId.split('#')[0]] ?? 2);
  // a step that is in no plan sits in a row of its own just under the row it mostly connects to,
  // at the column it falls between
  const isPlanned = new Set(planned.map((n) => n.id));
  const extras = map.nodes.filter((n) => !n.planned).sort((a, b) => b.n - a.n);
  for (const n of extras) {
    let w = 0,
      sum = 0,
      after = -1,
      hasNext = false;
    const home = new Map<number, number>();
    for (const e of map.edges) {
      const other = e.to === n.id ? e.from : e.from === n.id ? e.to : null;
      if (!other || !isPlanned.has(other)) continue;
      const p = raw.get(other)!;
      home.set(p.lane, (home.get(p.lane) ?? 0) + e.n);
      w += e.n;
      if (e.to === n.id) {
        sum += (p.col + 0.5) * e.n;
        after = Math.max(after, p.col);
      } else {
        sum += (p.col - 0.5) * e.n;
        hasNext = true;
      }
    }
    const lane = ([...home].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? Math.max(0, ...[...raw.values()].map((p) => Math.floor(p.lane)))) + 0.5;
    const want = !w ? 0 : hasNext ? Math.max(0, Math.round(sum / w)) : after + 1;
    let c = want;
    for (let step = 1; taken.has(`${c},${lane}`); step++) {
      c = want + (step % 2 ? (step + 1) / 2 : -step / 2);
      if (c < 0) c = want + step; // never left of the first column
    }
    taken.add(`${c},${lane}`);
    raw.set(n.id, { col: c, lane });
  }
  // close up the columns and rows that nothing visible uses
  const vis = [...raw].filter(([id]) => visible.has(id));
  const cs = [...new Set(vis.map(([, p]) => p.col))].sort((a, b) => a - b);
  const ls = [...new Set(vis.map(([, p]) => p.lane))].sort((a, b) => a - b);
  const pos = new Map<string, { col: number; lane: number }>();
  for (const [id, p] of vis) pos.set(id, { col: cs.indexOf(p.col), lane: ls.indexOf(p.lane) });
  return { pos, cols: cs.length, lanes: ls.length };
}
