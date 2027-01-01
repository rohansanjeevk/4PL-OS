// Ask for a screen (#1411): a page's blocks filled from the log as it stands now. This is the only place a page gets a
// number, and none is worked out here: shipments are matched by `retrieve` (ask.ts), figures come from metrics.ts with
// their range, what waits for a person from `NEEDS` (paths.ts), and the cost of one more day from triagefield.ts.
//
// The walls are here too, whoever wrote the page and whenever it was kept: cost and margin only for those who may read
// them, nothing internal on a page meant for a client, and nothing from a screen this kind of team does not have.
import type { Filter } from '../analytics';
import { retrieve, type Match } from '../ask';
import type { LateCost } from '../lateness';
import { liveCounts, liveShips } from '../livemap';
import { change, MIN_N, DIMENSION, MEASURE, OTHER_DEFINITIONS, openRecoveryAmount, declinedTenders, shipmentSnapshotChanges, pivot, previous, VERDICT_TEXT, type Cell, type Measure, type Row } from '../metrics';
import { APP_LABEL, NEEDS, type AppId, type NeedId } from '../paths';
import { CLIENT, LOC, PARTY } from '../ref';
import { projectRecoveries } from '../recovery';
import { project } from '../projector';
import { asOf } from '../timemachine';
import type { TenderState } from '../orders';
import type { KernelEvent } from '../types';
import type { Role } from '../roles';
import { isBreached, ruleName, slaDue } from '../rules';
import { isLate } from '../sla';
import { measureShown, type TeamKind } from '../teamkind';
import { dayMoreInr } from '../triagefield';
import type { ExceptionState, ShipmentState } from '../types';
import { byUrgency } from '../work';
import { filterWords, isPast, parsedOf, type OpenId, type PageBlock, type PageFilter, type PageSpec } from './spec';

const D = 864e5;
const H = 36e5;
export const DEFAULT_DAYS = 90;
export const ROWS = 12;
export const BARS = 12;

export interface FillInput {
  now: number;
  /** Workspace-scoped events and tender projection, absent when the caller cannot supply them. */
  events?: readonly KernelEvent[];
  tenders?: readonly TenderState[];
  /** The workspace event log plus archived shipment events, for historical comparison. */
  history?: readonly KernelEvent[];
  me: string;
  role: Role;
  kind: TeamKind;
  shipments: readonly ShipmentState[];
  exceptions: ExceptionState[];
  /** delivered shipments with what the measures need, for a period (buildRows) */
  rows: (f: Filter) => Row[];
  needs: Partial<Record<NeedId, number>>;
  /** ops room plans nobody has decided, newest first */
  plans: readonly { id: string }[];
  costOf: (s: ShipmentState) => LateCost;
  /** whether this team has the screen, and whether the person's path has it in view */
  app: (app: AppId, tab?: string) => boolean;
}

export interface ShipRow {
  s: ShipmentState;
  why: string[];
  dayMore: { inr: number; assumed: boolean } | null;
}
export interface Bar {
  key: string;
  label: string;
  cell: Cell;
}
export interface NeedRow {
  id: NeedId;
  n: number;
}
export type Filled =
  | { kind: 'headline'; text: string; more?: string }
  | { kind: 'recorded'; title: string; text: string; detail: string; definition: string }
  | { kind: 'figure'; m: Measure; cell: Cell; period: string; /** what it is of, when the page has the same figure for another */ of?: string; versus?: { text: string; tone?: 'red' | 'ok' } }
  | { kind: 'chart'; m: Measure; by: string; ordered: boolean; bars: Bar[]; left: number; all: Cell; period: string }
  | { kind: 'shipments'; rows: ShipRow[]; ids: string[]; total: number; words: string; money: boolean }
  | { kind: 'exceptions'; rows: { x: ExceptionState; s: ShipmentState | undefined; breached: boolean }[]; total: number; causes: { name: string; n: number }[]; words: string }
  | { kind: 'timeline'; rows: ShipmentState[]; total: number; from: number; to: number }
  | { kind: 'map'; ships: ShipmentState[]; open: number }
  | { kind: 'decisions'; rows: NeedRow[]; clear: NeedId[] }
  | { kind: 'action'; open: OpenId; label: string; app: AppId; tab?: string; ids?: string[]; words: string; exception?: string; plan?: string; client?: string };
export interface FilledPage {
  blocks: Filled[];
  /** what was left out for this person, in plain words */
  left: string[];
  /** it shows cost, revenue or margin */
  internal: boolean;
}

const open = (x: ExceptionState) => x.state === 'open' || x.state === 'acknowledged';
const num = (n: number) => n.toLocaleString('en-IN');
const count = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const list = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const span = (h: number) => (Math.abs(h) >= 48 ? `${(Math.abs(h) / 24).toFixed(1)} days` : `${Math.round(Math.abs(h))} hours`);

/** The period a figure is of. */
export function periodOf(f: PageFilter, now: number): { from: number; to: number; label: string } {
  const w = parsedOf(f, now).window;
  return w ? { from: w.from, to: w.to, label: w.label } : { from: now - DEFAULT_DAYS * D, to: now + 1, label: `last ${DEFAULT_DAYS} days` };
}
/** The figure's range in words; what it rests on when it has none. */
export function rangeWords(m: Measure, c: Cell): string {
  const n = `${count(c.n, 'shipment')}`;
  if (c.value == null) return 'nothing to measure';
  if (c.lo == null || c.hi == null || !Number.isFinite(c.lo) || !Number.isFinite(c.hi)) return m.kind === 'median' ? `${n}, too few for a range` : m.kind === 'count' ? 'counted' : n;
  return `likely ${m.kind === 'rate' ? `${Math.round(c.lo * 100)} to ${Math.round(c.hi * 100)}%` : `${m.format(c.lo)} to ${m.format(c.hi)}`}, ${n}`;
}

const OPEN_AT: Record<OpenId, { app: AppId; tab?: string; label: string }> = {
  shipments: { app: 'shipments', label: 'Open them in Shipments' },
  exceptions: { app: 'exceptions', label: 'Open the first exception' },
  plans: { app: 'ops', tab: 'room', label: 'Open the plan to decide' },
  agents: { app: 'ops', tab: 'agents', label: 'Open agent proposals' },
  updates: { app: 'clients', tab: 'notices', label: 'Open client updates to approve' },
  invoices: { app: 'audit', tab: 'invoices', label: 'Open carrier invoices to review' },
  clientInvoices: { app: 'audit', tab: 'billing', label: 'Open client invoices to approve' },
  claims: { app: 'audit', tab: 'claims', label: 'Open claims' },
  loads: { app: 'orders', tab: 'loads', label: 'Open loads' },
  staged: { app: 'intake', label: 'Open intake' },
};
/** What waits for a decision, most pressing first. */
const DECIDE: readonly NeedId[] = ['breached', 'mine', 'plans', 'agents', 'dnd', 'staged', 'handovers', 'invoices', 'clientInvoices', 'claims', 'loads', 'renewals', 'blocked', 'evolution'];

export function fillPage(page: PageSpec, i: FillInput): FilledPage {
  const left = new Set<string>();
  let internal = false;
  const safe = page.clientSafe === true;
  const matches = new Map<string, Match[]>();
  const find = (f: PageFilter): Match[] => {
    const key = JSON.stringify(f);
    let m = matches.get(key);
    if (!m) {
      m = retrieve(i.shipments, i.exceptions, parsedOf(f, i.now), Infinity);
      // in transit by road is on a road leg now, not a sea shipment that a truck will meet later
      if (f.mode && f.states?.length === 1 && f.states[0] === 'in_transit') m = m.filter(({ s }) => (s.legs.find((l) => l.seq === s.currentLeg) ?? s.legs[0])?.mode === f.mode);
      matches.set(key, m);
    }
    return m;
  };
  const excOf = (f: PageFilter) => {
    // an exception belongs to the page when its shipment does. The state is not asked of the shipment twice
    const states = f.states?.filter((s) => s !== 'exceptions');
    const g: PageFilter = { ...f, states: states?.length ? states : undefined };
    const limited = !!(g.client || g.mode || g.carrier || g.place || g.refs || g.states || g.when);
    const ids = limited ? new Set(find(g).map((m) => m.s.id)) : null;
    return i.exceptions.filter((x) => open(x) && (!ids || ids.has(x.shipmentId))).sort(byUrgency);
  };
  /** Why a measure may not be shown to this person on this page; undefined when it may. */
  const hidden = (m: Measure): string | undefined => {
    if (!measureShown(i.kind, m.id)) return `${m.name}: a shipper team has no such figure`;
    if (m.internal && safe) return `${m.name}: cost and margin are never on a page for a client`;
    if (m.internal && i.role === 'viewer') return `${m.name}: your role does not show cost or margin`;
    return undefined;
  };
  const rowsOf = (f: PageFilter, p: { from: number; to: number }): Row[] => {
    const rows = i.rows({ from: p.from, to: p.to, client: f.client, mode: f.mode });
    if (!f.carrier && !f.place && !f.refs) return rows;
    const ids = new Set(retrieve(rows.map((r) => r.s), [], parsedOf({ carrier: f.carrier, place: f.place, refs: f.refs }, i.now), Infinity).map((m) => m.s.id));
    return rows.filter((r) => ids.has(r.id));
  };
  const words = (f: PageFilter) => filterWords(f).join(' · ') || 'all shipments';

  const headline = (b: Extract<PageBlock, { kind: 'headline' }>): Filled | null => {
    const f = b.filter;
    if (b.about === 'measure') {
      const m = MEASURE[b.measure!];
      const no = hidden(m);
      if (no) return left.add(no), null;
      internal ||= !!m.internal;
      const p = periodOf(f, i.now);
      const rows = rowsOf(f, p);
      const c = m.calc(rows);
      if (b.against) {
        if (safe && (f.client || b.against.client)) return left.add('A comparison: it would show other clients'), null;
        const other = rowsOf(b.against, periodOf(b.against, i.now));
        const d = m.calc(other);
        const kinds = (['client', 'carrier', 'mode', 'place'] as const).filter((k) => f[k] !== b.against![k]);
        const nameOf = (g: PageFilter) => cap(filterWords(Object.fromEntries(kinds.map((k) => [k, g[k]])) as PageFilter).join(', '));
        const say = (g: PageFilter, x: Cell) => `${nameOf(g)} ${x.value == null ? 'has no figure' : m.format(x.value)}`;
        const ids = new Set(rows.map((r) => r.id));
        const shared = other.filter((r) => ids.has(r.id)).length;
        const v = change(m, rows, other).verdict;
        const gap = shared ? `${count(shared, 'shipment')} went both ways and ${shared === 1 ? 'is' : 'are'} counted on both sides, so the gap is not tested.` : v === 'better' || v === 'worse' || v === 'changed' ? 'The gap is more than chance.' : v === 'unclear' ? 'The gap may be chance.' : v === 'few' ? 'There are too few shipments to compare them.' : 'It moves with volume and mix, so the gap is not tested.';
        return { kind: 'headline', text: `${m.name}: ${say(f, c)}, ${say(b.against, d)}.`, more: `${cap(p.label)}. ${gap}${m.estimate ? ' An estimate, from assumed factors.' : ''}` };
      }
      if (b.by && !(safe && b.by === 'client')) {
        const one = endOf(rows, m, b.by, b.end ?? 'worst');
        if (one) return one(p.label, c);
      }
      const of = filterWords({ ...f, when: undefined });
      if (c.value == null) return { kind: 'headline', text: rows.length ? `${m.name} cannot be worked out yet: nothing delivered in this period has what it needs.` : `Nothing was delivered${of.length ? ` (${of.join(', ')})` : ''} in this period.`, more: `${cap(p.label)}. The “?” beside the figure says what it is worked out from.` };
      return { kind: 'headline', text: `${m.name}${of.length ? `, ${of.join(', ')}` : ''}: ${m.format(c.value)}${m.kind === 'count' ? ` ${m.unit}` : ''}.`, more: `${cap(p.label)}; ${rangeWords(m, c)}.${m.estimate ? ' An estimate, from assumed factors.' : ''}` };
    }
    if (b.about === 'decisions') {
      const xs = excOf(f);
      const past = xs.filter((x) => isBreached(x, i.now)).length;
      const soon = xs.filter((x) => !isBreached(x, i.now) && slaDue(x) < i.now + D).length;
      const plans = i.needs.plans ?? 0;
      const parts = [past && `${count(past, 'exception')} past ${past === 1 ? 'its' : 'their'} deadline`, soon && `${count(soon, past ? 'more' : 'exception', past ? 'more' : 'exceptions')} due within 24 hours`, plans && `${count(plans, 'ops room plan')} waiting for an answer`].filter((x): x is string => !!x);
      const first = xs[0];
      if (!parts.length) return { kind: 'headline', text: 'Nothing is past its deadline or due in the next 24 hours.' };
      return { kind: 'headline', text: `${cap(list(parts))}.`, ...(first ? { more: `Most pressing: ${first.title}, on ${i.shipments.find((s) => s.id === first.shipmentId)?.plan.ref ?? 'a shipment'}.` } : {}) };
    }
    if (b.about === 'client') {
      const name = CLIENT[f.client!]?.short ?? f.client!;
      const live = find({ ...f, states: undefined }).filter((m) => !m.s.actualDelivery);
      const late = live.filter((m) => isLate(m.s)).length;
      if (safe) return { kind: 'headline', text: live.length ? `${count(live.length, 'shipment')} under way for ${name}, ${late ? `${num(late)} running late` : 'none running late'}.` : `Nothing is under way for ${name}.` };
      const xs = excOf({ ...f, states: undefined });
      const p = periodOf(f, i.now);
      const now = rowsOf(f, p);
      const ch = change(MEASURE.onTime, now, rowsOf(f, previous({ from: p.from, to: p.to })));
      const trend = ch.verdict === 'worse' || ch.verdict === 'better' ? ` On-time delivery shows ${VERDICT_TEXT[ch.verdict]} on the period before.` : '';
      const by = causes(xs);
      const why = by.length ? ` ${by.length === 1 ? 'What is wrong:' : 'What goes wrong most:'} ${by[0].name.toLowerCase()} (${by[0].n} of ${xs.length}).` : '';
      if (!live.length && !now.length) return { kind: 'headline', text: `There is nothing on record for ${name} yet.` };
      return {
        kind: 'headline',
        text: `${late ? `${num(late)} of ${name}’s ${count(live.length, 'open shipment')} ${late === 1 ? 'is' : 'are'} running late` : `None of ${name}’s ${count(live.length, 'open shipment')} is running late`}, ${xs.length ? `and ${count(xs.length, 'exception is', 'exceptions are')} open` : 'and no exception is open'}.`,
        more: `${why}${trend}`.trim() || undefined,
      };
    }
    // shipments
    const ms = find(f);
    const what = filterWords(f);
    if (f.refs) {
      const s = ms[0]?.s;
      if (!s) return { kind: 'headline', text: `${f.refs.join(', ')} is not in this workspace.` };
      const last = s.legs.flatMap((l) => l.milestones).filter((m) => m.act != null).sort((a, c) => c.act! - a.act!)[0];
      return {
        kind: 'headline',
        text: s.actualDelivery ? `${s.plan.ref} was delivered${isLate(s) ? `, ${span((s.actualDelivery - s.plannedEta) / H)} after plan` : ''}.` : `${s.plan.ref} is ${s.status.toLowerCase()}, expected ${Math.abs(s.driftH) < 1 ? 'on plan' : `${span(s.driftH)} ${s.driftH > 0 ? 'after' : 'before'} plan`}.`,
        more: `${LOC[s.plan.origin]?.name ?? s.plan.origin} to ${LOC[s.plan.destination]?.name ?? s.plan.destination}${last ? `. Last reported at ${LOC[last.locationId]?.name ?? last.locationId}` : ''}.`,
      };
    }
    if (ms.length && !f.states && !f.when) {
      // nobody asking where things are means those delivered months ago
      const under = ms.filter((m) => !m.s.actualDelivery);
      const late = under.filter((m) => isLate(m.s)).length;
      return { kind: 'headline', text: `${count(under.length, 'shipment')} under way${what.length ? `: ${what.join(', ')}` : ''}, ${late ? `${num(late)} running late` : 'none running late'}.` };
    }
    if (!ms.length) return { kind: 'headline', text: `No shipment matches${what.length ? `: ${what.join(', ')}` : ''}.` };
    if (f.when && !isPast(f.when) && !f.states) {
      const due = ms.filter((m) => !m.s.actualDelivery).length;
      const who = filterWords({ ...f, when: undefined });
      return { kind: 'headline', text: `${count(due, 'shipment')} still to arrive ${f.when}${who.length ? `: ${who.join(', ')}` : ''}.`, ...(ms.length > due ? { more: `${count(ms.length - due, 'other')} already delivered.` } : {}) };
    }
    if (f.states?.length === 1 && f.states[0] === 'in_transit' && !f.when) {
      const at = liveCounts(liveShips(ms.map((m) => m.s), i.now, new Set())).place;
      const who = filterWords({ ...f, states: undefined });
      const still = ms.length - at.moving;
      return { kind: 'headline', text: `${count(at.moving, 'shipment')} moving now${who.length ? `: ${who.join(', ')}` : ''}.`, more: `${still ? `${num(still)} more ${still === 1 ? 'has' : 'have'} started and ${still === 1 ? 'is' : 'are'} waiting at a site or not confirmed. ` : ''}Movement between reports is estimated.` };
    }
    const worst = ms.filter((m) => !m.s.actualDelivery).sort((a, c) => c.s.driftH - a.s.driftH)[0]?.s;
    return {
      kind: 'headline',
      text: `${count(ms.length, 'shipment')}${what.length ? `: ${what.join(', ')}` : ''}.`,
      ...(worst && worst.driftH >= 1 ? { more: `Furthest behind: ${worst.plan.ref}, expected ${span(worst.driftH)} after plan.` } : {}),
    };
  };

  const one = (b: PageBlock): Filled | null => {
    const f = b.filter;
    switch (b.kind) {
      case 'headline':
        return headline(b);
      case 'recovery': {
        if (safe || i.role === 'viewer' || !i.app('audit', 'recoveries')) return left.add('Open recoveries: not available on this page'), null;
        if (!i.events) return left.add('Open recoveries: the event log is unavailable'), null;
        const events = asOf([...i.events].sort((a, c) => a.recordedAt - c.recordedAt), i.now);
        const result = openRecoveryAmount(projectRecoveries(events, i.now).cases);
        internal = true;
        return { kind: 'recorded', title: OTHER_DEFINITIONS.pageRecoveryOpen.name, definition: OTHER_DEFINITIONS.pageRecoveryOpen.definition, text: `₹${result.askedInr.toLocaleString('en-IN', { maximumFractionDigits: 2 })} asked in ${count(result.cases, 'open case')}.`, detail: 'As recorded now; not money recovered or guaranteed. Counted, so no sampling range.' };
      }
      case 'declines': {
        if (safe || !i.app('orders', 'loads')) return left.add('Tender refusals: not available on this page'), null;
        if (!i.tenders) return left.add('Tender refusals: the tender projection is unavailable'), null;
        const result = declinedTenders(i.tenders, i.now - 90 * D, i.now + 1);
        return { kind: 'recorded', title: OTHER_DEFINITIONS.pageDeclinedTenders.name, definition: OTHER_DEFINITIONS.pageDeclinedTenders.definition, text: result.length ? result.map((x) => `${PARTY[x.partyId]?.name ?? x.partyId}: ${count(x.count, 'refusal')}`).join('; ') + '.' : 'No recorded tender refusals.', detail: 'Last 90 days; unanswered or expired tenders are not refusals. Counted, so no sampling range.' };
      }
      case 'changes': {
        if (safe || !i.app('shipments')) return left.add('Shipment changes: not available on this page'), null;
        if (!i.history) return left.add('Shipment changes: the full event history is unavailable'), null;
        const events = [...i.history].sort((a, c) => a.recordedAt - c.recordedAt);
        const beforeAt = i.now - D;
        const before = project(asOf(events, beforeAt), beforeAt);
        const after = project(asOf(events, i.now), i.now);
        const x = shipmentSnapshotChanges(before, after);
        return { kind: 'recorded', title: OTHER_DEFINITIONS.pageShipmentChanges.name, definition: OTHER_DEFINITIONS.pageShipmentChanges.definition, text: `${count(x.added, 'shipment')} added; ${count(x.removed, 'shipment')} removed; ${count(x.delivered, 'shipment')} newly recorded as delivered.`, detail: 'Compared with the same time yesterday. These are shipment changes, not every change; counts have no sampling range.' };
      }

      case 'figure': {
        const m = MEASURE[b.measure];
        if (safe && new Set(page.blocks.map((x) => x.filter.client)).size > 1) return left.add('Figures of more than one client'), null;
        const no = hidden(m);
        if (no) return left.add(no), null;
        internal ||= !!m.internal;
        const p = periodOf(f, i.now);
        const rows = rowsOf(f, p);
        const cell = m.calc(rows);
        const ch = change(m, rows, rowsOf(f, previous({ from: p.from, to: p.to })));
        const real = ch.verdict === 'better' || ch.verdict === 'worse' || ch.verdict === 'changed';
        const twice = page.blocks.filter((x) => x.kind === 'figure' && x.measure === b.measure).length > 1;
        return { kind: 'figure', m, cell, period: p.label, ...(twice ? { of: cap(filterWords({ ...f, when: undefined }).join(', ')) } : {}), ...(real ? { versus: { text: `${VERDICT_TEXT[ch.verdict]} on the period before`, tone: ch.verdict === 'worse' ? ('red' as const) : ch.verdict === 'better' ? ('ok' as const) : undefined } } : {}) };
      }
      case 'chart': {
        const m = MEASURE[b.measure];
        const no = hidden(m);
        if (no) return left.add(no), null;
        // a page for one client never sets it beside the others
        if (safe && (b.by === 'client' || !f.client)) return left.add('A chart: it would show other clients'), null;
        internal ||= !!m.internal;
        const p = periodOf(f, i.now);
        const dim = DIMENSION[b.by];
        const { groups, total } = pivot(rowsOf(f, p), dim, [m]);
        const bars = groups.map((g): Bar => ({ key: g.key, label: g.label, cell: g.cells[m.id] })).filter((x) => x.cell.value != null);
        // worst first where one end is worse, largest first otherwise; weeks and months in their own order
        if (dim.ordered) bars.sort((a, c) => (a.key < c.key ? -1 : 1));
        else bars.sort((a, c) => (m.better === 'high' ? a.cell.value! - c.cell.value! : c.cell.value! - a.cell.value!) || (a.label < c.label ? -1 : 1));
        const kept = dim.ordered ? bars.slice(-BARS) : bars.slice(0, BARS);
        return { kind: 'chart', m, by: dim.name, ordered: !!dim.ordered, bars: kept, left: bars.length - kept.length, all: total.cells[m.id], period: p.label };
      }
      case 'table': {
        if (b.of === 'exceptions') {
          if (safe) return left.add('Exceptions: they are for the team, not for a client'), null;
          const xs = excOf(f);
          return { kind: 'exceptions', rows: xs.slice(0, ROWS).map((x) => ({ x, s: i.shipments.find((s) => s.id === x.shipmentId), breached: isBreached(x, i.now) })), total: xs.length, causes: causes(xs), words: words(f) };
        }
        const ms = find(f);
        return {
          kind: 'shipments',
          ids: ms.map((m) => m.s.id),
          total: ms.length,
          words: words(f),
          money: !safe,
          rows: ms.slice(0, ROWS).map(({ s, why }) => {
            const lc = i.costOf(s);
            const inr = safe ? null : dayMoreInr(s, lc);
            // reasons name exceptions and disruptions, which a client is told through client updates, not here
            return { s, why: safe ? [] : [...new Set(why)].filter((x) => x !== s.status.toLowerCase()), dayMore: inr == null ? null : { inr, assumed: lc.assumed } };
          }),
        };
      }
      case 'timeline': {
        const all = find(f).map((m) => m.s);
        const end = (x: ShipmentState) => x.actualDelivery ?? x.predictedEta;
        // what is still to come has first call on the rows, then the latest delivered; drawn in order of date. A state such
        // as late keeps the order of the search instead, the most pressing first
        const rows = f.states?.length ? all.slice(0, ROWS) : [...all].sort((a, c) => Number(!!a.actualDelivery) - Number(!!c.actualDelivery) || (a.actualDelivery ? end(c) - end(a) : end(a) - end(c))).slice(0, ROWS).sort((a, c) => end(a) - end(c));
        const ts = rows.flatMap((s) => [s.plannedEta, s.actualDelivery ?? s.predictedEta]);
        return { kind: 'timeline', rows, total: all.length, from: Math.min(i.now, ...ts), to: Math.max(i.now, ...ts) };
      }
      case 'map': {
        const ships = find(f).map((m) => m.s).filter((s) => !s.actualDelivery);
        return { kind: 'map', ships, open: ships.length };
      }
      case 'decisions': {
        if (safe) return left.add('Decisions: they are for the team, not for a client'), null;
        const may = DECIDE.filter((n) => i.app(NEEDS[n].app, NEEDS[n].tab) && (n !== 'clientInvoices' || i.role === 'admin'));
        return { kind: 'decisions', rows: may.filter((n) => (i.needs[n] ?? 0) > 0).map((id) => ({ id, n: i.needs[id]! })), clear: may.filter((n) => i.needs[n] === 0) };
      }
      case 'action': {
        const at = OPEN_AT[b.open];
        if (safe) return null;
        if (!i.app(at.app, at.tab)) return left.add(`${at.label}: ${APP_LABEL[at.app]} is not among your screens`), null;
        const base = { kind: 'action' as const, open: b.open, label: at.label, app: at.app, tab: at.tab, words: words(f), client: f.client };
        // a button with nothing behind it is not drawn
        if (b.open === 'exceptions') {
          const x = excOf(f)[0];
          return x ? { ...base, exception: x.id } : null;
        }
        if (b.open === 'plans') return i.plans[0] ? { ...base, plan: i.plans[0].id } : null;
        if (b.open === 'shipments') {
          const all = find(f);
          const ms = f.states || f.when || f.refs ? all : all.filter((m) => !m.s.actualDelivery);
          return ms.length ? { ...base, ids: ms.map((m) => m.s.id), label: ms.length === 1 ? `Open ${ms[0].s.plan.ref}` : `${at.label} (${num(ms.length)})` } : null;
        }
        return base;
      }
    }
  };
  const blocks = page.blocks.map(one).filter((x): x is Filled => !!x);
  return { blocks, left: [...left], internal };
}

/** The group at one end of a measure, and whether it stands apart from the others. Picking the most extreme of many is
 *  bound to find a gap, so the test (`change`) has to pass at a level divided by how many were looked at. */
function endOf(rows: Row[], m: Measure, by: string, end: 'best' | 'worst'): ((period: string, all: Cell) => Filled) | null {
  if (!m.better) return null;
  const { groups } = pivot(rows, DIMENSION[by], [m]);
  const enough = groups.filter((g) => g.cells[m.id].value != null && g.cells[m.id].n >= MIN_N);
  if (enough.length < 2) return null;
  const high = (m.better === 'high') === (end === 'best');
  const g = [...enough].sort((a, b) => (high ? -1 : 1) * (a.cells[m.id].value! - b.cells[m.id].value!) || (a.label < b.label ? -1 : 1))[0];
  const cell = g.cells[m.id];
  const rest = new Set(g.rows);
  const p = change(m, g.rows, rows.filter((r) => !rest.has(r))).p;
  const clear = p != null && p * enough.length < 0.05;
  const few = groups.length - enough.length;
  return (period, all) => ({
    kind: 'headline',
    text: `${g.label} has the ${high ? 'highest' : 'lowest'} ${m.name.toLowerCase().replace('co2e', 'CO2e')}: ${m.format(cell.value!)}.`,
    more: `${cap(period)}; ${rangeWords(m, cell)}. All together: ${m.format(all.value!)}. ${clear ? 'The gap to the rest is more than chance.' : 'The gap to the rest may be chance.'}${few ? ` ${count(few, 'other')} with under ${MIN_N} shipments ${few === 1 ? 'is' : 'are'} left out of this comparison.` : ''}${m.estimate ? ' An estimate, from assumed factors.' : ''}`,
  });
}
/** Open exceptions by what they are, most first. */
function causes(xs: ExceptionState[]): { name: string; n: number }[] {
  const by = new Map<string, number>();
  for (const x of xs) by.set(x.rule, (by.get(x.rule) ?? 0) + 1);
  return [...by].map(([r, n]) => ({ name: ruleName(r), n })).sort((a, b) => b.n - a.n || (a.name < b.name ? -1 : 1));
}
export const DAY_MORE = OTHER_DEFINITIONS.dayMore;
