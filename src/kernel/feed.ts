// The analytics feed (issue #37): a team's live figures as flat tables for Power BI or a client's warehouse,
// with the definitions. Nothing here works out a figure of its own: delivered shipments become rows through
// `buildRows` and every value in the measures table is a measure's own `calc` from `metrics.ts` (rule 9), so a
// report built on the feed shows what the app shows for the same period and filters.
//
// Three readers, three scopes:
//   - an admin: every table, money included (cost, revenue, recovered claims);
//   - another team member: the same without money (rule 11 keeps margin internal; only admins see it outside the app);
//   - a client (a portal user, or a team member previewing what a client gets): their own shipments, worked out
//     from the client-safe copy of the event log, with no money and no exceptions, which are the team's work.
// Emissions are estimates from indicative factors: labelled as such, and never added to a measured figure
// (rule 10). Only the live workspace ever enters (the server reads it that way; see server/read/live.ts).
import { buildRows, DIMENSION, MEASURES, type Cell, type Measure, type Row } from './metrics';
import type { Filter } from './analytics';
import { primaryMode } from './analytics';
import { project } from './projector';
import { projectOrders, type LoadState, type OrderState } from './orders';
import { matchInvoices, projectAudit, unitsFor, type LegContract } from './audit';
import { boxes, dndHits, projectReturns, DEFAULT_TERMS, type Terms } from './dnd';
import { docHits, projectDocs } from './docs';
import { cartonHits, projectCounts } from './cartons';
import { damageHits, projectDamage } from './damage';
import { computeRadar, ObsIndex, radarHits, radarRaisedAt } from './radar';
import { deriveExceptions, isBreached } from './rules';
import { projectBilling, revenueFor } from './billing';
import { projectClaims, recoveredByShipment } from './claims';
import { conv } from './audit';
import { CLIENT, LOC, MILESTONE_LABEL, MODE_LABEL, PARTY } from './ref';
import type { ExceptionState, KernelEvent, Mode, ShipmentState } from './types';

export type FeedScope = { kind: 'team'; money: boolean } | { kind: 'client'; clientId: string };
export type TableName = 'shipments' | 'legs' | 'milestones' | 'exceptions' | 'costs' | 'emissions' | 'measures' | 'definitions';
export const TABLE_NAMES: TableName[] = ['shipments', 'legs', 'milestones', 'exceptions', 'costs', 'emissions', 'measures', 'definitions'];

export type Value = string | number | boolean | null;
export interface Column {
  name: string;
  type: 'text' | 'number' | 'boolean' | 'datetime';
  unit?: string;
  description: string;
}
export interface Table {
  name: TableName;
  description: string;
  columns: Column[];
  rows: Record<string, Value>[];
}
export interface Feed {
  meta: {
    generatedAt: string;
    workspace: 'live';
    simulated: false;
    scope: 'admin' | 'team' | 'client';
    clientId?: string;
    from: string;
    to: string;
    filter: { client?: string; mode?: Mode };
    notes: string[];
  };
  tables: Partial<Record<TableName, Table>>;
}

/** What the tables are built from: the projections the app's kernel works with, for one team or one client. */
export interface Book {
  shipments: Map<string, ShipmentState>;
  /** compacted shipments: out of the live views, still in analytics */
  archived: Map<string, ShipmentState>;
  exceptions: ExceptionState[];
  contractFor: (sid: string, seq: number) => LegContract;
  orders: Map<string, OrderState>;
  loads: Map<string, LoadState>;
  revenueOf?: (s: ShipmentState) => number | null;
  recoveredOf?: (s: ShipmentState) => number;
}

const MIN = 60_000;

/**
 * A team's book, worked out the way the app's kernel works it out (kernel.tsx): orders and loads, contract
 * cost from tenders and rate cards, exceptions from the rules plus radar warnings, demurrage clocks and
 * document mismatches, revenue from the client rates and claims recovered. Call it while the team's settings
 * are held (server/read/live.ts `withLiveTeam`), because reference lists, SLAs and exchange rates are module state.
 * Differs from the app only where the app has something a server does not: an Evolution rule module running in
 * the page, and the simulated network (never shown beside live shipments anyway).
 */
export function teamBook(events: KernelEvent[], shipments: Map<string, ShipmentState>, archived: Map<string, ShipmentState>, now: number): Book {
  const ord = projectOrders(events, shipments, now);
  const auditP = projectAudit(events, shipments, ord.loads, undefined, false, undefined, archived);
  const audit = matchInvoices(auditP);
  const loadBy = new Map<string, LoadState>();
  for (const l of ord.loads.values()) if (l.shipmentId) loadBy.set(l.shipmentId, l);
  const termsFor = (s: ShipmentState, seq: number): Terms => {
    const id = audit.contractFor(s.id, seq).card?.id;
    const card = id ? auditP.cards.get(id) : undefined;
    return card ? { demurrage: card.demurrage ?? DEFAULT_TERMS.demurrage, detention: card.detention, source: card.demurrage ? 'rate card' : 'default' } : DEFAULT_TERMS;
  };
  const dnd = boxes(shipments.values(), termsFor, (s) => unitsFor(s, loadBy.get(s.id)), projectReturns(events), Math.floor(now / MIN) * MIN, false);
  const radar = computeRadar(new ObsIndex([...shipments.values(), ...archived.values()]), [...shipments.values()], now);
  const exceptions = deriveExceptions(shipments, events, now, Infinity, [...radarHits(radar, radarRaisedAt(events), now), ...dndHits(dnd, now), ...docHits(shipments, projectDocs(events)), ...cartonHits(shipments, projectCounts(events)), ...damageHits(shipments, projectDamage(events))]);
  const billing = projectBilling(events);
  const recovered = recoveredByShipment(projectClaims(events, archived.size ? new Map([...archived, ...shipments]) : shipments));
  const legCost = (s: ShipmentState) => (seq: number) => {
    const c = audit.contractFor(s.id, seq);
    return c.source === 'none' ? null : c.expected.reduce((a, x) => a + conv(x.amount, x.ccy, 'INR'), 0);
  };
  return {
    shipments,
    archived,
    exceptions,
    contractFor: audit.contractFor,
    orders: ord.orders,
    loads: ord.loads,
    revenueOf: (s) => {
      const r = revenueFor(s, billing.rates, legCost(s));
      return r && r.complete ? r.inr : null;
    },
    recoveredOf: (s) => recovered.get(s.id) ?? 0,
  };
}

const NO_CONTRACT = (sid: string, seq: number): LegContract => ({ shipmentId: sid, legSeq: seq, partyId: '', source: 'none', allIn: false, expected: [], evidenceMissing: [], delivered: false });

/** One client's book, from the client-safe copy of the event log: shipments and milestones, no money, no exceptions. */
export function clientBook(events: KernelEvent[], clientId: string, now: number): Book {
  const all = project(events, now);
  const shipments = new Map([...all].filter(([, s]) => s.plan.clientId === clientId));
  return { shipments, archived: new Map(), exceptions: [], contractFor: NO_CONTRACT, orders: new Map(), loads: new Map() };
}

// ---------- the tables ----------
const iso = (t: number | null | undefined) => (t == null || !Number.isFinite(t) ? null : new Date(t).toISOString());
const num = (v: number | null | undefined, dp = 3) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** dp) / 10 ** dp);
const place = (id: string) => LOC[id]?.name ?? id;
const country = (id: string) => LOC[id]?.country ?? null;
const carrierName = (id: string) => PARTY[id]?.name ?? (id || null);

const T = (name: string, description: string, type: Column['type'] = 'text', unit?: string): Column => ({ name, type, description, ...(unit ? { unit } : {}) });

const SHIPMENT_COLS: Column[] = [
  T('shipment_id', 'The shipment.'),
  T('ref', 'Its reference.'),
  T('client_id', 'The client.'),
  T('client', 'The client’s name.'),
  T('origin', 'Where it starts.'),
  T('origin_country', 'Country it starts in.'),
  T('destination', 'Where it ends.'),
  T('destination_country', 'Country it ends in.'),
  T('mode', 'Main mode: ocean if any leg is ocean, else air, else road.'),
  T('modes', 'Every mode on its legs, comma separated.'),
  T('carrier_id', 'Carrier of the main-mode leg.'),
  T('carrier', 'That carrier’s name.'),
  T('weight_kg', 'Gross weight.', 'number', 'kg'),
  T('created_at', 'When the shipment was created.', 'datetime'),
  T('planned_delivery', 'Planned final delivery.', 'datetime'),
  T('expected_delivery', 'Predicted final delivery, or the actual one once delivered.', 'datetime'),
  T('delivered_at', 'Actual final delivery; empty while in transit.', 'datetime'),
  T('month_delivered', 'Month of delivery (YYYY-MM), the grouping the measures table uses.'),
  T('status', 'Where it stands now.'),
  T('on_time', 'Delivered on time, as the on-time rate counts it (see definitions); empty while in transit.', 'boolean'),
  T('delay_h', 'Actual minus planned delivery; positive is late. Empty while in transit.', 'number', 'hours'),
  T('exceptions', 'Exceptions raised on it, as the exceptions-per-shipment measure counts them.', 'number'),
];
const LEG_COLS: Column[] = [
  T('shipment_id', 'The shipment.'),
  T('leg_seq', 'Leg number, from 1.', 'number'),
  T('mode', 'Mode of the leg.'),
  T('carrier_id', 'Carrier of the leg.'),
  T('carrier', 'That carrier’s name.'),
  T('from', 'Where the leg starts.'),
  T('to', 'Where the leg ends.'),
  T('status', 'planned, active or done.'),
  T('planned_start', 'Planned time of the leg’s first step.', 'datetime'),
  T('actual_start', 'Actual time of the leg’s first step.', 'datetime'),
  T('planned_end', 'Planned time of the leg’s last step.', 'datetime'),
  T('expected_end', 'Latest estimate of the leg’s last step, or its actual time.', 'datetime'),
  T('actual_end', 'Actual time of the leg’s last step.', 'datetime'),
];
const MILESTONE_COLS: Column[] = [
  T('shipment_id', 'The shipment.'),
  T('leg_seq', 'Leg number.', 'number'),
  T('code', 'The step’s code.'),
  T('step', 'The step in words.'),
  T('location_id', 'Where it happens.'),
  T('location', 'That place’s name.'),
  T('planned_at', 'Planned time.', 'datetime'),
  T('estimated_at', 'Latest estimate, where one was reported.', 'datetime'),
  T('actual_at', 'Actual time, once reported.', 'datetime'),
  T('proof_of_delivery', 'A delivery step that came with proof of delivery.', 'boolean'),
];
const EXCEPTION_COLS: Column[] = [
  T('exception_id', 'The exception.'),
  T('shipment_id', 'The shipment it is about.'),
  T('leg_seq', 'Leg it is about.', 'number'),
  T('rule', 'The rule that raised it.'),
  T('title', 'What it says, in a line.'),
  T('severity', 'critical, high, medium or low.'),
  T('state', 'open, acknowledged, resolved or cleared.'),
  T('opened_at', 'When it was raised.', 'datetime'),
  T('ack_due_at', 'When it is due to be acknowledged.', 'datetime'),
  T('resolve_due_at', 'When it is due to be resolved.', 'datetime'),
  T('acknowledged_at', 'When someone acknowledged it.', 'datetime'),
  T('resolved_at', 'When it was resolved or cleared.', 'datetime'),
  T('past_clock', 'Past its acknowledge or resolve time at the moment the feed was made.', 'boolean'),
];
const COST_COLS: Column[] = [
  T('shipment_id', 'A shipment delivered in the period.'),
  T('cost_inr', 'Contract cost of its legs, as the freight cost measure counts it; empty when no rate applies.', 'number', 'INR'),
  T('revenue_inr', 'What the client is charged, as the revenue measure counts it; empty when a leg has no client rate.', 'number', 'INR'),
  T('recovered_inr', 'Recovered from carriers on settled claims.', 'number', 'INR'),
];
const EMISSION_COLS: Column[] = [
  T('shipment_id', 'A shipment delivered in the period.'),
  T('co2e_kg', 'Estimated well-to-wheel emissions of the shipment (see the emissions definition).', 'number', 'kg CO2e'),
  T('measured_co2e_kg', 'Emissions on a carrier figure or an entered GLEC default; 0 where no leg has one. Never add it to co2e_kg.', 'number', 'kg CO2e'),
  T('tonne_km', 'Tonne-km moved, the base of emission intensity.', 'number', 'tonne-km'),
  T('estimate', 'Always true: co2e_kg is worked out from indicative factors, not measured or carrier-reported. Do not add it to a measured figure.', 'boolean'),
];
const MEASURE_COLS: Column[] = [
  T('measure_id', 'The measure; its definition is in the definitions table.'),
  T('measure', 'Its name.'),
  T('period', '"all" for the whole period asked for, else a month delivered (YYYY-MM).'),
  T('value', 'The value, as the app shows it for the same period and filters. A rate is a share from 0 to 1.', 'number'),
  T('n', 'Shipments the value rests on.', 'number'),
  T('low', 'Low end of its 95% range, where one can be stated.', 'number'),
  T('high', 'High end of its 95% range, where one can be stated.', 'number'),
  T('unit', 'Unit of the value, low and high.'),
  T('estimate', 'Worked out from assumed factors rather than measured; never add it to a measured figure.', 'boolean'),
];
const DEFINITION_COLS: Column[] = [
  T('measure_id', 'The measure.'),
  T('name', 'Its name.'),
  T('unit', 'Its unit.'),
  T('kind', 'count, rate, median, sum or ratio: how values combine. Only counts and sums may be added across groups.'),
  T('better', 'Which direction is good, where one is.'),
  T('estimate', 'Worked out from assumed factors rather than measured.', 'boolean'),
  T('definition', 'What it counts and how, in words.'),
];

const DESCRIPTION: Record<TableName, string> = {
  shipments: 'One row per shipment delivered in the period, and per shipment still in transit that was created before its end.',
  legs: 'One row per leg of those shipments.',
  milestones: 'One row per planned step of each leg, with its estimate and actual time where reported.',
  exceptions: 'Exceptions on those shipments, open or closed. Team feeds only.',
  costs: 'Money per shipment delivered in the period. Internal: admins only, never in a client feed.',
  emissions: 'Estimated emissions per shipment delivered in the period.',
  measures: 'Each measure for the whole period and for each month delivered, worked out by the app’s own definitions.',
  definitions: 'What each measure counts and how.',
};

/** Measures a scope may carry: money only for an admin, exceptions only for the team. */
export function measuresFor(scope: FeedScope): Measure[] {
  return MEASURES.filter((m) => (scope.kind === 'team' ? scope.money || !m.internal : !m.internal && m.id !== 'exceptions'));
}

/** Tables a scope may carry. */
export function tablesFor(scope: FeedScope): TableName[] {
  return TABLE_NAMES.filter((t) => (t === 'costs' ? scope.kind === 'team' && scope.money : t === 'exceptions' ? scope.kind === 'team' : true));
}

const cellRow = (m: Measure, period: string, c: Cell): Record<string, Value> => ({
  measure_id: m.id,
  measure: m.name,
  period,
  value: num(c.value, 6),
  n: c.n,
  low: num(c.lo, 6),
  high: num(c.hi, 6),
  unit: m.kind === 'rate' ? 'share (0 to 1)' : m.unit,
  estimate: !!m.estimate,
});

export interface FeedOptions {
  from: number;
  to: number;
  now: number;
  scope: FeedScope;
  /** narrow a team feed to one client or one mode; a client feed is always its own client */
  client?: string;
  mode?: Mode;
}

/** The whole feed for one book. Pure: the same book and options always give the same tables. */
export function buildFeed(book: Book, o: FeedOptions): Feed {
  const scope = o.scope;
  const client = scope.kind === 'client' ? scope.clientId : o.client;
  const f: Filter = { from: o.from, to: o.to, ...(client ? { client } : {}), ...(o.mode ? { mode: o.mode } : {}) };
  const all = book.archived.size ? new Map([...book.archived, ...book.shipments]) : book.shipments;
  const team = scope.kind === 'team';
  const money = team && scope.money;
  const rows: Row[] = buildRows(f, all.values(), book.exceptions, book.contractFor, book.orders, book.loads, money ? book.revenueOf : undefined, money ? book.recoveredOf : undefined);
  const byId = new Map(rows.map((r) => [r.id, r]));
  // shipments: delivered in the period (the measures' rows), plus those still in transit created before its end
  const ships: ShipmentState[] = rows.map((r) => r.s);
  for (const s of book.shipments.values())
    if (!s.actualDelivery && s.createdAt < o.to && (!client || s.plan.clientId === client) && (!o.mode || s.modes.includes(o.mode))) ships.push(s);
  const excBy = new Map<string, number>();
  for (const x of book.exceptions) excBy.set(x.shipmentId, (excBy.get(x.shipmentId) ?? 0) + 1);
  const monthKey = DIMENSION.month.key;

  const tables: Partial<Record<TableName, Table>> = {};
  const add = (name: TableName, columns: Column[], data: Record<string, Value>[]) => {
    if (!tablesFor(scope).includes(name)) return;
    const keep = team ? columns : columns.filter((c) => c.name !== 'exceptions');
    tables[name] = { name, description: DESCRIPTION[name], columns: keep, rows: data.map((r) => Object.fromEntries(keep.map((c) => [c.name, r[c.name] ?? null]))) };
  };

  add(
    'shipments',
    SHIPMENT_COLS,
    ships.map((s) => {
      const r = byId.get(s.id);
      const mode = primaryMode(s);
      const main = s.legs.find((l) => l.mode === mode) ?? s.legs[0];
      return {
        shipment_id: s.id,
        ref: s.plan.ref,
        client_id: s.plan.clientId,
        client: CLIENT[s.plan.clientId]?.name ?? s.plan.clientId,
        origin: place(s.plan.origin),
        origin_country: country(s.plan.origin),
        destination: place(s.plan.destination),
        destination_country: country(s.plan.destination),
        mode: MODE_LABEL[mode] ?? mode,
        modes: s.modes.map((m) => MODE_LABEL[m] ?? m).join(', '),
        carrier_id: main?.partyId ?? null,
        carrier: carrierName(main?.partyId ?? ''),
        weight_kg: num(s.plan.weightKg),
        created_at: iso(s.createdAt),
        planned_delivery: iso(s.plannedEta),
        expected_delivery: iso(s.actualDelivery ?? s.predictedEta),
        delivered_at: iso(s.actualDelivery),
        month_delivered: r ? monthKey(r) : null,
        status: s.status,
        on_time: r ? r.onTime : null,
        delay_h: r ? num(r.delayH, 2) : null,
        exceptions: r ? r.exceptions : (excBy.get(s.id) ?? 0),
      };
    }),
  );
  add(
    'legs',
    LEG_COLS,
    ships.flatMap((s) =>
      s.legs.map((l) => {
        const first = l.milestones[0];
        const last = l.milestones[l.milestones.length - 1];
        return {
          shipment_id: s.id,
          leg_seq: l.seq,
          mode: MODE_LABEL[l.mode] ?? l.mode,
          carrier_id: l.partyId || null,
          carrier: carrierName(l.partyId),
          from: place(l.from),
          to: place(l.to),
          status: l.status,
          planned_start: iso(first?.plannedAt),
          actual_start: iso(first?.act),
          planned_end: iso(last?.plannedAt),
          expected_end: iso(last?.act ?? last?.est),
          actual_end: iso(last?.act),
        };
      }),
    ),
  );
  add(
    'milestones',
    MILESTONE_COLS,
    ships.flatMap((s) =>
      s.legs.flatMap((l) =>
        l.milestones.map((m) => ({
          shipment_id: s.id,
          leg_seq: l.seq,
          code: m.code,
          step: MILESTONE_LABEL[m.code] ?? m.code,
          location_id: m.locationId,
          location: place(m.locationId),
          planned_at: iso(m.plannedAt),
          estimated_at: iso(m.est),
          actual_at: iso(m.act),
          proof_of_delivery: !!m.pod,
        })),
      ),
    ),
  );
  const inFeed = new Set(ships.map((s) => s.id));
  add(
    'exceptions',
    EXCEPTION_COLS,
    book.exceptions
      .filter((x) => inFeed.has(x.shipmentId))
      .map((x) => ({
        exception_id: x.id,
        shipment_id: x.shipmentId,
        leg_seq: x.legSeq,
        rule: x.rule,
        title: x.title,
        severity: x.severity,
        state: x.state,
        opened_at: iso(x.openedAt),
        ack_due_at: iso(x.ackDueAt),
        resolve_due_at: iso(x.resolveDueAt),
        acknowledged_at: iso(x.ackedAt),
        resolved_at: iso(x.resolvedAt),
        past_clock: isBreached(x, o.now),
      })),
  );
  if (money)
    add(
      'costs',
      COST_COLS,
      rows.map((r) => ({ shipment_id: r.id, cost_inr: num(r.costInr, 2), revenue_inr: num(r.revenueInr, 2), recovered_inr: num(r.recoveredInr ?? 0, 2) })),
    );
  add(
    'emissions',
    EMISSION_COLS,
    rows.map((r) => ({ shipment_id: r.id, co2e_kg: num(r.co2Kg, 3), measured_co2e_kg: num(r.co2MeasuredKg ?? 0, 3), tonne_km: num(r.tkm, 3), estimate: true })),
  );
  const ms = measuresFor(scope);
  const months = [...new Set(rows.map(monthKey))].sort();
  add('measures', MEASURE_COLS, [
    ...ms.map((m) => cellRow(m, 'all', m.calc(rows))),
    ...months.flatMap((k) => {
      const sub = rows.filter((r) => monthKey(r) === k);
      return ms.map((m) => cellRow(m, k, m.calc(sub)));
    }),
  ]);
  add(
    'definitions',
    DEFINITION_COLS,
    ms.map((m) => ({ measure_id: m.id, name: m.name, unit: m.kind === 'rate' ? 'share (0 to 1)' : m.unit, kind: m.kind, better: m.better ?? null, estimate: !!m.estimate, definition: m.definition })),
  );

  const notes = [
    'Live workspace only: practice data from the sandbox never enters this feed.',
    'Emissions and emission intensity are estimates from indicative factors; never add them to a measured figure.',
    'A rate, a median or a ratio cannot be added or averaged across months or groups: take it from the measures table, or recompute it from the rows by its definition.',
    'Months are by the server clock (UTC); the app groups by the viewer’s own time zone, so a delivery near midnight at a month’s end can fall in the next or previous month.',
  ];
  if (scope.kind === 'client')
    notes.push(
      'A client feed is worked out from what the client portal shares: shipments and their steps. On-time uses each mode’s grace; dates required by an order and the team’s own SLA changes are not part of it.',
    );
  else if (!money) notes.push('Costs, revenue and margin are left out: only an admin’s feed carries them.');
  return {
    meta: {
      generatedAt: new Date(o.now).toISOString(),
      workspace: 'live',
      simulated: false,
      scope: scope.kind === 'client' ? 'client' : money ? 'admin' : 'team',
      ...(scope.kind === 'client' ? { clientId: scope.clientId } : {}),
      from: new Date(o.from).toISOString(),
      to: new Date(o.to).toISOString(),
      filter: { ...(client ? { client } : {}), ...(o.mode ? { mode: o.mode } : {}) },
      notes,
    },
    tables,
  };
}

/** One table as CSV (RFC 4180), for tools that read files. Times stay ISO 8601 in UTC. */
/** One CSV cell: quoted when needed, and text a spreadsheet would run as a formula kept as text (#487). */
export function csvCell(v: Value): string {
  if (v == null) return '';
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(t: Table): string {
  return [t.columns.map((c) => c.name).join(','), ...t.rows.map((r) => t.columns.map((c) => csvCell(r[c.name])).join(','))].join('\r\n') + '\r\n';
}
