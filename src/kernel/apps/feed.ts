// What an app is given (#1388): built here, field by field, from what its definition asks for and nothing else. The app
// gets a copy in another thread, so it can change nothing and look nothing up.
import { onTime } from '../analytics';
import { CUT_OFF_KIND_LABEL, recordedCutOffs } from '../cutoffwatch';
import type { OrderState } from '../orders';
import { CLIENT, LOC, MILESTONE_LABEL, PARTY } from '../ref';
import type { ExceptionState, Mode, ShipmentState } from '../types';
import type { AppDef, Given } from './contract';

export interface AppShipment {
  id: string;
  ref: string;
  client: string;
  from: string;
  to: string;
  modes: Mode[];
  carriers: string[];
  status: string;
  planned: number;
  expected: number;
  /** when it was delivered, or null */
  delivered: number | null;
  /** expected against planned, in hours; more than 0 is late */
  lateH: number;
  /** the OS's own on-time rule; null until delivered */
  onTime: boolean | null;
  weightKg: number;
  pieces: number;
  steps: { code: string; name: string; legSeq: number; mode: Mode; place: string; carrier: string; planned: number; expected: number; done: number | null }[];
  /** cut-offs a person recorded for a leg (#2354), latest per leg and kind, soonest first; empty where none was recorded — never assumed from a step's planned time */
  cutOffs: { kind: string; label: string; at: number; legSeq: number; mode: Mode; place: string; carrier: string }[];
  /** only for an app that may read cost and margin; null where it is not known */
  costInr?: number | null;
  marginInr?: number | null;
}
export interface AppException {
  id: string;
  shipment: string;
  ref: string;
  client: string;
  what: string;
  detail: string;
  severity: string;
  state: string;
  openedAt: number;
  /** the deadline it is waiting on now: to be acknowledged while open, then to be resolved */
  dueAt: number;
  taken: boolean;
  mine: boolean;
}
export interface AppOrder {
  id: string;
  ref: string;
  client: string;
  from: string;
  to: string;
  status: string;
  readyAt: number | null;
  neededBy: number | null;
  incoterm: string;
  weightKg: number;
  volumeCbm: number;
  lines: { sku: string; what: string; qty: number; weightKg: number; volumeCbm: number }[];
}
export interface AppData {
  now: number;
  /** the reader's own day and week (Monday to Sunday), as times */
  dayStart: number;
  dayEnd: number;
  weekStart: number;
  weekEnd: number;
  /** the client's name, for an app about one client */
  client: string | null;
  filters: Record<string, string>;
  shipments?: AppShipment[];
  exceptions?: AppException[];
  orders?: AppOrder[];
}
/** What the OS knows, as the kernel holds it. */
export interface AppFacts {
  now: number;
  me: string;
  shipments: Iterable<ShipmentState>;
  exceptions: readonly ExceptionState[];
  orders: readonly OrderState[];
  /** revenue, cost and margin of a shipment, from the one place they are worked out (kernel `billRow`) */
  money: (s: ShipmentState) => { costInr: number | null; marginInr: number | null };
}
/** The most an app is given of each; the newest, open ones first. The host says when some were left out. */
export const MOST = { shipments: 2000, exceptions: 2000, orders: 2000 } as const;

const place = (id: string) => LOC[id]?.name ?? id;
const clientName = (id: string) => CLIENT[id]?.short ?? id;
const time = (x: number) => (Number.isFinite(x) && x > 0 ? x : null);

export function days(now: number) {
  const d = new Date(now);
  const at = (n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
  const mon = -((d.getDay() + 6) % 7);
  return { dayStart: at(0), dayEnd: at(1), weekStart: at(mon), weekEnd: at(mon + 7) };
}

/** The data for one run, the ids in it, and what was left out for size. */
export function appData(def: AppDef, f: AppFacts, filters: Record<string, string> = {}): { data: AppData; given: Given; left: string[] } {
  const given: Given = { shipments: new Set(), exceptions: new Set() };
  const left: string[] = [];
  const most = <T>(xs: T[], max: number, what: string) => {
    if (xs.length > max) left.push(`The app was given ${max.toLocaleString('en-IN')} of ${xs.length.toLocaleString('en-IN')} ${what}, the open and the newest first.`);
    return xs.slice(0, max);
  };
  const data: AppData = { now: f.now, ...days(f.now), client: def.client ? clientName(def.client) : null, filters: { ...filters } };
  const mine = (clientId: string) => !def.client || clientId === def.client;
  const ships = [...f.shipments].filter((s) => mine(s.plan.clientId));
  const byId = new Map(ships.map((s) => [s.id, s]));
  // a shipment made from orders is on time by the earliest date they ask for, as the measures count it (kernel/metrics.ts)
  const required = new Map<string, number>();
  for (const o of f.orders) if (o.shipmentId) required.set(o.shipmentId, Math.min(required.get(o.shipmentId) ?? Infinity, o.requiredAt));
  if (def.reads.includes('shipments')) {
    ships.sort((a, b) => Number(!!a.actualDelivery) - Number(!!b.actualDelivery) || b.plannedEta - a.plannedEta);
    data.shipments = most(ships, MOST.shipments, 'shipments').map((s) => {
      given.shipments.add(s.id);
      const money = def.reads.includes('money') ? f.money(s) : null;
      return {
        id: s.id,
        ref: s.plan.ref,
        client: clientName(s.plan.clientId),
        from: place(s.plan.origin),
        to: place(s.plan.destination),
        modes: [...s.modes],
        carriers: [...new Set(s.legs.map((l) => PARTY[l.partyId]?.name ?? l.partyId))],
        status: s.status,
        planned: s.plannedEta,
        expected: s.predictedEta,
        delivered: s.actualDelivery ?? null,
        lateH: Math.round(s.driftH * 10) / 10,
        onTime: s.actualDelivery ? onTime(s, required.get(s.id)) : null,
        weightKg: s.plan.weightKg,
        pieces: s.plan.pieces,
        steps: s.legs.flatMap((l) =>
          l.milestones.map((m) => ({ code: m.code, name: MILESTONE_LABEL[m.code], legSeq: l.seq, mode: l.mode, place: place(m.locationId), carrier: PARTY[l.partyId]?.name ?? l.partyId, planned: m.plannedAt, expected: m.act ?? m.est ?? m.plannedAt, done: m.act ?? null })),
        ),
        cutOffs: recordedCutOffs(s.events as unknown as ({ type: string } & Record<string, unknown>)[]).cutOffs
          .filter((c) => c.shipmentId === s.id)
          .flatMap((c) => {
            const leg = s.legs.find((l) => l.seq === c.legSeq);
            return leg ? [{ kind: c.kind, label: CUT_OFF_KIND_LABEL[c.kind] ?? c.kind, at: c.cutoffAt, legSeq: c.legSeq, mode: leg.mode, place: place(leg.from), carrier: PARTY[leg.partyId]?.name ?? leg.partyId }] : [];
          }),
        ...(money ? { costInr: money.costInr == null ? null : Math.round(money.costInr), marginInr: money.marginInr == null ? null : Math.round(money.marginInr) } : {}),
      };
    });
  }
  if (def.reads.includes('exceptions')) {
    const isOpen = (x: ExceptionState) => x.state === 'open' || x.state === 'acknowledged';
    const xs = f.exceptions.filter((x) => byId.has(x.shipmentId)).sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || b.openedAt - a.openedAt);
    data.exceptions = most(xs, MOST.exceptions, 'exceptions').map((x) => {
      given.exceptions.add(x.id);
      const s = byId.get(x.shipmentId)!;
      return { id: x.id, shipment: x.shipmentId, ref: s.plan.ref, client: clientName(s.plan.clientId), what: x.title, detail: x.detail, severity: x.severity, state: x.state, openedAt: x.openedAt, dueAt: x.state === 'open' ? x.ackDueAt : x.resolveDueAt, taken: !!x.assignee, mine: x.assignee === f.me };
    });
  }
  if (def.reads.includes('orders')) {
    const os = [...f.orders].filter((o) => mine(o.clientId)).sort((a, b) => Number(b.status === 'Open') - Number(a.status === 'Open') || b.createdAt - a.createdAt);
    data.orders = most(os, MOST.orders, 'orders').map((o) => ({
      id: o.id,
      ref: o.ref,
      client: clientName(o.clientId),
      from: o.origin ? place(o.origin) : '',
      to: o.destination ? place(o.destination) : '',
      status: o.status,
      readyAt: time(o.readyAt),
      neededBy: time(o.requiredAt),
      incoterm: o.incoterm ?? '',
      weightKg: o.weightKg || 0,
      volumeCbm: o.volumeCbm || 0,
      lines: o.lines.map((l) => ({ sku: l.sku, what: l.description, qty: l.qty || 0, weightKg: l.weightKg || 0, volumeCbm: l.volumeCbm || 0 })),
    }));
  }
  return { data, given, left };
}
