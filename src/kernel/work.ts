// Workspaces, team master data and personal work: the everyday layer.
//
// Workspace. One store holds two separate books. Anything written while working in the live workspace
// is stamped `ws: 'live'`; everything else belongs to the sandbox, where the simulator runs. A screen
// only ever sees the events of the workspace it is in, so practice data can never leak into real work.
// The code the OS wrote for itself (Evolution) is shared by both.
import type { KernelEvent } from './types';
import type { Client, CustomRef, Location, Party } from './ref';
import type { Lane } from './lanes';
import type { ExceptionState, LegPlan, Mode, PlannedMilestone, ShipmentState } from './types';
import { H } from './ids';
import type { FamilyId } from './eventfamily';
import { projectMasterGovernance } from './masterdata';

export type Workspace = 'sandbox' | 'live';

export type WorkEvent =
  | { type: 'REF_CLIENT_SET'; client: Client; removed?: boolean }
  | { type: 'REF_PARTY_SET'; party: Party; removed?: boolean }
  | { type: 'REF_LOCATION_SET'; location: Location; removed?: boolean }
  | { type: 'REF_LANE_SET'; lane: Lane; removed?: boolean } // a lane the team defines (#370), checked by laneErrors before it is written
  | { type: 'SHIFT_HANDOVER'; handoverId: string; text: string; to?: string; open: { mine: number; pastSla: number; team: number } }
  | { type: 'HANDOVER_READ'; handoverId: string }
  | { type: 'SHIPMENT_WATCH'; watchId: string; on: boolean }
  | { type: 'SHIPMENT_REF_SET'; key: string; value: string }; // a reference added or corrected after the shipment was created

/** Security-pack family of each WorkEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const WORK_EVENT_FAMILY: Record<WorkEvent['type'], FamilyId> = {
  REF_CLIENT_SET: 'reference',
  REF_PARTY_SET: 'reference',
  REF_LOCATION_SET: 'reference',
  REF_LANE_SET: 'reference',
  SHIFT_HANDOVER: 'workspace',
  HANDOVER_READ: 'workspace',
  SHIPMENT_WATCH: 'shipments',
  SHIPMENT_REF_SET: 'shipments',
};

const SHARED = new Set(['MODULE_PROPOSED', 'MODULE_EVALUATED', 'MODULE_PROMOTED', 'MODULE_REJECTED', 'MODULE_ROLLED_BACK', 'WATCH_CLOSED', 'STRATEGY_PROPOSED', 'STRATEGY_ADOPTED']);
/** Whether events of this type are seen in both workspaces (Evolution's). */
export const isShared = (type: string) => SHARED.has(type);
// the workspace stamp first (#1472): most events are in the workspace asked for, and this
// runs over the whole log wherever the log is cut to one workspace
export const inWorkspace = (e: KernelEvent, ws: Workspace) => (e.ws === 'live') === (ws === 'live') || SHARED.has(e.type);

/** The id prefix of a live event document. The sandbox keeps the plain ids it always had. */
export const LIVE_DOC = 'live_';

/** The document id of one stored event. A live event has its own id, so the same event written in the sandbox
 *  and in live never shares a document (#303). The browser (`workspacePath`) and every server handler that
 *  writes live events use this, so a live event written by both is stored once. */
export const eventDocId = (e: { id: string; ws?: string }) => (e.ws === 'live' ? LIVE_DOC + e.id : e.id);

/** Where a document is stored in a workspace. Event documents written in live get the live prefix; every other
 *  collection keeps its path (staging ids are random, telemetry is sandbox-only, archives are per shipment). */
export function workspacePath(path: string, ws: Workspace): string {
  if (ws !== 'live' || !path.startsWith('events/')) return path;
  const id = path.slice('events/'.length);
  return id.startsWith(LIVE_DOC) ? path : `events/${LIVE_DOC}${id}`;
}

/** The key an event is de-duplicated by when documents are flattened. The same id in the sandbox and in live is
 *  two facts, one per workspace; shared events (Evolution) are visible in both and stay one. Live documents
 *  stored before #303, under the plain id, give the same key as their copies under the live id, so they load once. */
export const eventKey = (e: { id: string; ws?: string; type: string }) => (e.ws === 'live' && !SHARED.has(e.type) ? LIVE_DOC + e.id : e.id);

/** Stamp a document that is about to be stored with the workspace it was written in. */
export function stampWorkspace(path: string, data: Record<string, unknown>, ws: Workspace): Record<string, unknown> {
  if (ws !== 'live') return data;
  if (path.startsWith('events/')) {
    const d = data as { kind?: string; event?: KernelEvent; events?: KernelEvent[] };
    if (d.kind === 'event' && d.event) return { ...data, event: { ...d.event, ws: 'live' } };
    if (d.kind === 'batch' && Array.isArray(d.events)) return { ...data, events: d.events.map((e) => ({ ...e, ws: 'live' })) };
    return data;
  }
  if (path.startsWith('staging/')) return { ...data, ws: 'live' };
  return data;
}

// ---------- master data ----------
export function projectReference(events: KernelEvent[]): CustomRef {
  const c = new Map<string, CustomRef['clients'][number]>();
  const p = new Map<string, CustomRef['parties'][number]>();
  const l = new Map<string, CustomRef['locations'][number]>();
  const lanes = new Map<string, CustomRef['lanes'][number]>();
  for (const e of events) {
    if (e.type === 'REF_CLIENT_SET') c.set(e.client.id, { ...e.client, removed: e.removed });
    else if (e.type === 'REF_PARTY_SET') p.set(e.party.id, { ...e.party, removed: e.removed });
    else if (e.type === 'REF_LOCATION_SET') l.set(e.location.id, { ...e.location, removed: e.removed });
    else if (e.type === 'REF_LANE_SET' && e.lane && typeof e.lane.id === 'string' && Array.isArray(e.lane.legs)) lanes.set(e.lane.id, { ...e.lane, removed: e.removed });
  }
  // approved governance merges and retirements (#727) fold in here, so every reader of the reference
  // lists sees the canonical record and not the duplicate
  const gov = projectMasterGovernance(events);
  const kindOf = (domain: string, recordKind?: string) =>
    domain === 'places' ? ('location' as const) : domain === 'parties' ? (recordKind === 'client' ? ('client' as const) : ('party' as const)) : null;
  const merges = gov.merges.flatMap((m) => { const kind = kindOf(m.domain, m.recordKind); return kind ? [{ kind, fromId: m.fromId, toId: m.toId }] : []; });
  const retired = [...gov.retired].flatMap((key) => {
    const [domain, a, b] = key.split(':');
    const kind = kindOf(domain, domain === 'parties' ? a : undefined);
    return kind ? [{ kind, id: domain === 'parties' ? b : a }] : [];
  });
  return { clients: [...c.values()], parties: [...p.values()], locations: [...l.values()], lanes: [...lanes.values()], merges, retired };
}
/** A short, stable id from a name: "Acme Foods Pvt Ltd" -> "ACME-FOODS". Never collides with `taken`. */
export function refId(name: string, taken: (id: string) => boolean): string {
  const base =
    name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .split('-')
      .filter((w) => !['PVT', 'LTD', 'LIMITED', 'PRIVATE', 'INC', 'LLC', 'GMBH', 'CO'].includes(w))
      .slice(0, 2)
      .join('-')
      .slice(0, 14) || 'X';
  let id = base;
  for (let n = 2; taken(id); n++) id = `${base}-${n}`;
  return id;
}

// ---------- handover and watching ----------
export interface Handover {
  id: string;
  by: string;
  at: number;
  text: string;
  to?: string;
  open: { mine: number; pastSla: number; team: number };
  readBy: Set<string>;
}
export function projectWork(events: KernelEvent[], me: string) {
  const hand = new Map<string, Handover>();
  const watching = new Set<string>();
  for (const e of events) {
    if (e.type === 'SHIFT_HANDOVER') hand.set(e.handoverId, { id: e.handoverId, by: e.actor, at: e.occurredAt, text: e.text, to: e.to, open: e.open, readBy: new Set() });
    else if (e.type === 'HANDOVER_READ') hand.get(e.handoverId)?.readBy.add(e.actor);
    else if (e.type === 'SHIPMENT_WATCH' && e.actor === me) {
      if (e.on) watching.add(e.watchId);
      else watching.delete(e.watchId);
    }
  }
  return { handovers: [...hand.values()].sort((a, b) => b.at - a.at), watching };
}

// ---------- my work ----------
/** The first `n` rows a screen draws before a “show all” (#1665): counts and totals still use every row. */
export const firstRows = <T,>(rows: readonly T[], n: number, all: boolean): readonly T[] => (all ? rows : rows.slice(0, n));

const SEV = { critical: 0, high: 1, medium: 2, low: 3 } as const;
const openNow = (x: ExceptionState) => x.state === 'open' || x.state === 'acknowledged';
/** The clock an open exception is running against: acknowledge first, then resolve. */
export const dueAt = (x: Pick<ExceptionState, 'state' | 'ackDueAt' | 'resolveDueAt'>) => (x.state === 'open' ? x.ackDueAt : x.resolveDueAt);
/** The queues the open-with-me list filters by (#2062), on the same clock the header counts use. */
export type MyWorkQueue = 'attention' | 'past' | 'duesoon' | 'unacked' | 'later' | 'all';
export interface MyWorkRow {
  state: ExceptionState['state'];
  ackDueAt: number;
  resolveDueAt: number;
}
export function filterMyWork<T extends MyWorkRow>(rows: readonly T[], queue: MyWorkQueue, now: number): T[] {
  if (queue === 'all') return [...rows];
  return rows.filter((x) => {
    const due = dueAt(x);
    const past = due < now;
    const duesoon = due >= now && due < now + 2 * H;
    return queue === 'past' ? past : queue === 'duesoon' ? duesoon : queue === 'later' ? due >= now + 2 * H : queue === 'unacked' ? x.state === 'open' : past || duesoon;
  });
}
export const byUrgency = (a: ExceptionState, b: ExceptionState) => dueAt(a) - dueAt(b) || SEV[a.severity] - SEV[b.severity];

export interface MyWork {
  mine: ExceptionState[]; // assigned to me, still open
  team: ExceptionState[]; // open and nobody's yet
  pastSla: number; // of mine, already past the clock
  dueSoon: number; // of mine, due within two hours
  watched: ShipmentState[];
}
export function myWork(exceptions: ExceptionState[], shipments: Map<string, ShipmentState>, watching: Set<string>, me: string, now: number): MyWork {
  const open = exceptions.filter(openNow);
  const mine = open.filter((x) => x.assignee === me).sort(byUrgency);
  const team = open.filter((x) => !x.assignee).sort(byUrgency);
  const watched = [...watching].map((id) => shipments.get(id)).filter((s): s is ShipmentState => !!s);
  return { mine, team, watched, pastSla: filterMyWork(mine, 'past', now).length, dueSoon: filterMyWork(mine, 'duesoon', now).length };
}

const hrs = (ms: number) => {
  const h = Math.abs(ms) / H;
  return h >= 48 ? `${Math.round(h / 24)} d` : h >= 1 ? `${Math.round(h)} h` : `${Math.max(1, Math.round(h * 60))} min`;
};
/** A plain handover note written from the facts, for the person to edit before saving. */
export function draftHandover(w: MyWork, shipments: Map<string, ShipmentState>, now: number, plansWaiting: number): string {
  const lines: string[] = [];
  const line = (x: ExceptionState) => {
    const s = shipments.get(x.shipmentId);
    const d = dueAt(x) - now;
    return `- ${s?.plan.ref ?? x.shipmentId}: ${x.title} (${x.severity}; ${d < 0 ? `${hrs(d)} past its clock` : `due in ${hrs(d)}`})${x.comments.length ? `. Last note: ${x.comments[x.comments.length - 1].text}` : ''}`;
  };
  if (w.mine.length) {
    lines.push(`Open with me (${w.mine.length}):`);
    for (const x of w.mine.slice(0, 12)) lines.push(line(x));
    if (w.mine.length > 12) lines.push(`- and ${w.mine.length - 12} more in the queue`);
  } else lines.push('Nothing open with me.');
  if (w.team.length) {
    const hot = w.team.filter((x) => x.severity === 'critical' || x.severity === 'high');
    lines.push('', `Unassigned in the team queue: ${w.team.length}${hot.length ? `, ${hot.length} high or critical` : ''}.`);
    for (const x of hot.slice(0, 5)) lines.push(line(x));
  }
  if (plansWaiting) lines.push('', `${plansWaiting} ops room plan${plansWaiting === 1 ? '' : 's'} waiting for approval.`);
  if (w.watched.length) {
    const late = w.watched.filter((s) => !s.actualDelivery && s.driftH > 0);
    if (late.length) {
      lines.push('', 'Watching:');
      for (const s of late.slice(0, 6)) lines.push(`- ${s.plan.ref}: running ${hrs(s.driftH * H)} late`);
    }
  }
  return lines.join('\n');
}

// ---------- registering a shipment by hand ----------
// Reference names the rest of the OS already understands (intake matches carrier updates on these).
export const REF_NAMES = ['MBL', 'HBL', 'Container', 'MAWB', 'HAWB', 'LR', 'E-way bill', 'PO', 'Booking'] as const;

export interface NewLeg {
  mode: Mode;
  partyId: string;
  from: string;
  to: string;
  departAt: number;
  arriveAt: number;
  customs?: boolean; // clearance at the end of this leg
  carrierRef?: string; // vessel and voyage, flight number or vehicle, if known
}
export interface NewShipment {
  clientId: string;
  incoterm: string;
  pieces: number;
  weightKg: number;
  refs: Record<string, string>;
  legs: NewLeg[];
  lines?: import('./stock').PlanLine[]; // order lines, if the person enters them
}
/** When a leg's freight is free to move on: its last planned step. */
export const legEnd = (l: NewLeg) => {
  const ms = manualLegs([l])[0].milestones;
  return ms[ms.length - 1].plannedAt;
};
/** Planned steps that are already in the past when the shipment is being registered. */
export const stepsInPast = (legs: NewLeg[], now: number) => manualLegs(legs.filter((l) => Number.isFinite(l.departAt) && Number.isFinite(l.arriveAt))).flatMap((l) => l.milestones).filter((m) => m.plannedAt < now).length;
/** What is wrong with a shipment someone is typing in, in words; empty when it can be saved. */
export function checkNewShipment(n: NewShipment): string[] {
  const out: string[] = [];
  if (!n.clientId) out.push('Choose a client.');
  if (!(n.weightKg > 0)) out.push('Enter the weight.');
  n.legs.forEach((l, i) => {
    const name = n.legs.length > 1 ? `Leg ${i + 1}: ` : '';
    if (!l.partyId) out.push(`${name}choose who moves it.`);
    if (!l.from || (l.mode !== 'warehouse' && !l.to)) out.push(`${name}choose where it starts and ends.`);
    else if (l.mode !== 'warehouse' && l.from === l.to) out.push(`${name}the start and end are the same place.`);
    if (!Number.isFinite(l.departAt) || !Number.isFinite(l.arriveAt)) out.push(`${name}enter both dates.`);
    else if (l.arriveAt <= l.departAt) out.push(`${name}it arrives before it leaves.`);
    if (i > 0 && Number.isFinite(l.departAt) && Number.isFinite(n.legs[i - 1].arriveAt) && l.departAt < legEnd(n.legs[i - 1])) out.push(`${name}it starts before the leg before it is released (allow for discharge and clearance).`);
  });
  (n.lines ?? []).forEach((l, i) => {
    const name = `Order line ${i + 1}: `;
    if (!l.sku.trim() && !l.description.trim()) out.push(`${name}enter the item.`);
    if (!(l.qty > 0)) out.push(`${name}enter a quantity above zero.`);
    if (!Number.isFinite(l.needBy)) out.push(`${name}enter the date the site needs it.`);
  });
  return out;
}
/**
 * The planned milestones for legs entered by hand. The person gives a departure and an arrival; the
 * steps around them (gate-in, loading, discharge, clearance, release) are placed at typical offsets
 * so the timeline and the clocks have something to run against. Nothing here is invented as fact:
 * these are planned times, and no reference numbers are made up.
 */
export function manualLegs(legs: NewLeg[]): LegPlan[] {
  return legs.map((l, i) => {
    const ms: PlannedMilestone[] = [];
    const add = (code: PlannedMilestone['code'], at: number, loc: string) => ms.push({ code, plannedAt: Math.round(at), locationId: loc });
    const last = i === legs.length - 1;
    const to = l.mode === 'warehouse' ? l.from : l.to;
    if (l.mode === 'ocean') {
      add('RECEIVED', l.departAt - 48 * H, l.from);
      add('LOADED', l.departAt - 8 * H, l.from);
      add('DEPARTED', l.departAt, l.from);
      add('ARRIVED', l.arriveAt, to);
      add('DISCHARGED', l.arriveAt + 14 * H, to);
      let end = l.arriveAt + 14 * H;
      if (l.customs) add('CUSTOMS_CLEARED', (end += 36 * H), to);
      add('AVAILABLE', end + 8 * H, to);
    } else if (l.mode === 'air') {
      add('RECEIVED', l.departAt - 10 * H, l.from);
      add('DEPARTED', l.departAt, l.from);
      add('ARRIVED', l.arriveAt, to);
      let end = l.arriveAt;
      if (l.customs) add('CUSTOMS_CLEARED', (end += 14 * H), to);
      add('AVAILABLE', end + 4 * H, to);
    } else if (l.mode === 'warehouse') {
      add('WH_IN', l.departAt, l.from);
      add('WH_OUT', l.arriveAt, l.from);
    } else {
      add('PICKED_UP', l.departAt, l.from);
      add(last ? 'DELIVERED' : 'ARRIVED', l.arriveAt, to);
    }
    const details: LegPlan['details'] = {};
    const cr = l.carrierRef?.trim();
    if (cr) details[l.mode === 'ocean' ? 'vessel' : l.mode === 'air' ? 'flight' : 'vehicle'] = cr;
    return { seq: i + 1, mode: l.mode, partyId: l.partyId, from: l.from, to, milestones: ms, details };
  });
}
