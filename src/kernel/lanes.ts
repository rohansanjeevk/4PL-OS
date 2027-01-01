// The lane book (#370): the routes a workspace plans orders, prices quotes and takes portal requests on. A lane is
// a fixed route of legs (mode, from, to, planned transit hours). This is the one lookup every reader uses; nothing
// outside the simulator reads the simulator's lane list (kernel/samplelanes.ts) directly (rule 2).
//
// Like the other reference data (kernel/ref.ts), the list is folded together before anything is projected:
//   sandbox  the simulator's sample lanes, plus any lanes the team adds there
//   live     only the lanes the team has defined (REF_LANE_SET); none to start with (rule 6)
// The kernel calls applyLanes next to applyReference; a server holding one team's settings does the same
// (server/read/live.ts). The array and the lookup record are changed in place, so every reader sees the current book.
import type { MilestoneCode, Mode, PlannedMilestone } from './types';
import { CLIENT, LOC } from './ref';
import { H } from './ids';
import { PROFILES } from './samplelanes';

export interface LaneLeg {
  mode: Mode;
  from: string;
  to: string;
  transitH: number; // core transit (departure -> arrival); 0 for a warehouse stay
  customs?: boolean; // clearance at the end of this leg
  dwellH?: number; // warehouse stay
}
export interface Lane {
  id: string;
  label: string;
  legs: LaneLeg[];
  /** the clients that ship on it; empty or absent means any client */
  clients?: string[];
}

export function legMilestones(t: LaneLeg, start: number, isLast: boolean): { ms: PlannedMilestone[]; end: number } {
  const ms: PlannedMilestone[] = [];
  const add = (code: MilestoneCode, at: number, loc: string) => ms.push({ code, plannedAt: Math.round(at), locationId: loc });
  if (t.mode === 'ocean') {
    const dep = start + 48 * H;
    add('RECEIVED', start, t.from);
    add('LOADED', dep - 8 * H, t.from);
    add('DEPARTED', dep, t.from);
    const arr = dep + t.transitH * H;
    add('ARRIVED', arr, t.to);
    add('DISCHARGED', arr + 14 * H, t.to);
    let end = arr + 14 * H;
    if (t.customs) {
      add('CUSTOMS_CLEARED', end + 36 * H, t.to);
      end += 36 * H;
    }
    add('AVAILABLE', end + 8 * H, t.to);
    return { ms, end: end + 8 * H };
  }
  if (t.mode === 'air') {
    const dep = start + 10 * H;
    add('RECEIVED', start, t.from);
    add('DEPARTED', dep, t.from);
    const arr = dep + t.transitH * H;
    add('ARRIVED', arr, t.to);
    let end = arr;
    if (t.customs) {
      add('CUSTOMS_CLEARED', arr + 14 * H, t.to);
      end = arr + 14 * H;
    }
    add('AVAILABLE', end + 4 * H, t.to);
    return { ms, end: end + 4 * H };
  }
  if (t.mode === 'warehouse') {
    add('WH_IN', start, t.from);
    add('WH_OUT', start + (t.dwellH ?? 72) * H, t.from);
    return { ms, end: start + (t.dwellH ?? 72) * H };
  }
  add('PICKED_UP', start, t.from);
  add(isLast ? 'DELIVERED' : 'ARRIVED', start + t.transitH * H, t.to);
  return { ms, end: start + t.transitH * H };
}
// ---------- the book ----------
const SAMPLE: Lane[] = PROFILES;
/** The lanes this workspace offers now. */
export const LANES: Lane[] = [...SAMPLE];
const LANE: Record<string, Lane> = Object.fromEntries(SAMPLE.map((l) => [l.id, l]));
let teamIds = new Set<string>();
// lanes by their two ends, in book order (#1472): a screen asking per order (Trips) must not scan the whole book each time
let byEnds = new Map<string, Lane[]>();
const indexLanes = () => {
  byEnds = new Map();
  for (const l of LANES) {
    const key = `${l.legs[0].from} ${l.legs[l.legs.length - 1].to}`;
    const held = byEnds.get(key);
    if (held) held.push(l);
    else byEnds.set(key, [l]);
  }
};
indexLanes();

/**
 * Rebuild the book for a workspace: the sample lanes in the sandbox, none in live, then the team's own on top.
 * The sample lanes stay resolvable by id in both, so an old reference never breaks a screen.
 */
export function applyLanes(team: (Lane & { removed?: boolean })[], sandbox: boolean) {
  LANES.length = 0;
  for (const k of Object.keys(LANE)) delete LANE[k];
  for (const l of SAMPLE) {
    LANE[l.id] = l;
    if (sandbox) LANES.push(l);
  }
  teamIds = new Set();
  for (const t of team) {
    const { removed, ...lane } = t;
    LANE[lane.id] = lane;
    const i = LANES.findIndex((x) => x.id === lane.id);
    if (i >= 0) LANES.splice(i, 1);
    if (!removed) {
      LANES.push(lane);
      teamIds.add(lane.id);
    }
  }
  indexLanes();
}

export const allLanes = (): Lane[] => LANES;
export const laneById = (id: string): Lane | undefined => LANE[id];
/** A lane the simulator ships with, rather than one the team defined. */
export const isSampleLane = (id: string) => SAMPLE.some((l) => l.id === id) && !teamIds.has(id);
/** The queues the lane list filters by (#1964): the same source and client-scope facts each row states. */
export type LaneQueue = 'team' | 'sample' | 'client' | 'any' | 'all';
export function filterLanes(lanes: Lane[], queue: LaneQueue): Lane[] {
  if (queue === 'all') return lanes;
  if (queue === 'sample') return lanes.filter((l) => isSampleLane(l.id));
  if (queue === 'team') return lanes.filter((l) => !isSampleLane(l.id));
  if (queue === 'client') return lanes.filter((l) => l.clients?.length);
  return lanes.filter((l) => !l.clients?.length);
}
export const laneFrom = (l: Lane) => l.legs[0].from;
export const laneTo = (l: Lane) => l.legs[l.legs.length - 1].to;
/** Whether a client may ship on a lane (a lane with no clients named is open to all). */
export const laneServes = (l: Lane, clientId?: string) => !clientId || !l.clients?.length || l.clients.includes(clientId);
/** The lanes from one place to another, optionally only those a client ships on. */
export function lanesFor(origin: string, destination: string, clientId?: string): Lane[] {
  return (byEnds.get(`${origin} ${destination}`) ?? []).filter((l) => laneServes(l, clientId));
}
export function laneLegTemplates(id: string) {
  return (LANE[id]?.legs ?? []).map((l, i) => ({ seq: i + 1, mode: l.mode, from: l.from, to: l.to, transitH: l.transitH }));
}
/** Planned duration from first milestone to delivery, in ms; 0 for an unknown lane. */
export function laneDuration(id: string) {
  const lane = LANE[id];
  if (!lane) return 0;
  let t = 0;
  lane.legs.forEach((l, i) => {
    const { end } = legMilestones(l, t, i === lane.legs.length - 1);
    t = end + 12 * H;
  });
  return t - 12 * H;
}
export function profileLabel(id?: string) {
  return id ? LANE[id]?.label ?? id : 'Manual';
}
/** The places a lane starts or ends at, for pickers. */
export const laneEnds = () => new Set(LANES.flatMap((l) => [laneFrom(l), laneTo(l)]));

/** The lane book as one seam (registered in kernel/sources.ts as `sources.lanes`). Today it is the team's own
 *  REF_LANE_SET events plus, in the sandbox, the simulator's sample lanes; a master-data service or a TMS lane
 *  export would be a new provider behind the same lookups. */
export const laneBook = { all: allLanes, byId: laneById, between: lanesFor, legs: laneLegTemplates, duration: laneDuration, label: profileLabel };
export type LaneBook = typeof laneBook;

// ---------- checks before a lane is written ----------
export const LANE_ID = /^[A-Z0-9][A-Z0-9_-]{1,23}$/;
export const LANE_MODES: Mode[] = ['ocean', 'air', 'road', 'warehouse'];
export const MAX_LEGS = 8;
const placeName = (id: string) => LOC[id]?.name ?? id;
/** Which places and clients a lane may name. By default those on record; a spreadsheet import (#371) that adds
 *  sites and clients in the same run passes them too, since they are not on record until the events are projected. */
export interface LaneRefs {
  place: (id: string) => boolean;
  client: (id: string) => boolean;
}
const ON_RECORD: LaneRefs = { place: (id) => !!LOC[id], client: (id) => !!CLIENT[id] };
/** What is wrong with a lane, in plain words; empty when it can be saved. The kernel refuses a lane with errors. */
export function laneErrors(lane: Lane, has: LaneRefs = ON_RECORD): string[] {
  const out: string[] = [];
  if (!lane || typeof lane !== 'object') return ['The lane is empty.'];
  if (typeof lane.id !== 'string' || !LANE_ID.test(lane.id)) out.push('The lane needs an id of 2 to 24 capital letters, digits, dashes or underscores.');
  if (typeof lane.label !== 'string' || lane.label.trim().length < 2 || lane.label.length > 60) out.push('Give the lane a name of 2 to 60 characters.');
  const legs = Array.isArray(lane.legs) ? lane.legs : [];
  if (!legs.length) out.push('Add at least one leg.');
  if (legs.length > MAX_LEGS) out.push(`A lane can have up to ${MAX_LEGS} legs.`);
  legs.forEach((l, i) => {
    const name = legs.length > 1 ? `Leg ${i + 1}: ` : '';
    if (!LANE_MODES.includes(l?.mode)) out.push(`${name}choose sea, air, road or warehouse.`);
    if (!l?.from || !has.place(l.from)) out.push(`${name}choose a known place where it starts.`);
    if (!l?.to || !has.place(l.to)) out.push(`${name}choose a known place where it ends.`);
    if (l?.mode === 'warehouse') {
      if (l.from && l.to && l.from !== l.to) out.push(`${name}a warehouse stay starts and ends at the same site.`);
      if (!(typeof l.dwellH === 'number' && Number.isFinite(l.dwellH) && l.dwellH > 0)) out.push(`${name}enter how many hours the goods stay, above zero.`);
    } else {
      if (l?.from && l.from === l.to) out.push(`${name}the start and end are the same place.`);
      if (!(typeof l?.transitH === 'number' && Number.isFinite(l.transitH) && l.transitH > 0)) out.push(`${name}enter the transit time in hours, above zero.`);
    }
    if (i > 0 && legs[i - 1]?.to && l?.from && legs[i - 1].to !== l.from) out.push(`${name}it starts at ${placeName(l.from)}, but the leg before ends at ${placeName(legs[i - 1].to)}.`);
  });
  if (legs.length && legs.some((l) => l?.mode !== 'warehouse') && legs[0]?.from && legs[0].from === legs[legs.length - 1]?.to) out.push('The lane ends where it starts.');
  for (const c of lane.clients ?? []) if (!has.client(c)) out.push(`There is no client ${c}.`);
  return out;
}
