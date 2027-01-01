// Client handling instructions (#133): rules like "call the site before delivery" or "no double stacking", written
// down once and shown at the step they belong to, with a tick when they were followed.
//
//   scope        a client, a site, a lane (origin to destination) or an item (SKU). A site instruction applies to
//                the step only where that step happens at the site; the others apply wherever the step happens
//   step         a milestone on the shipment: pickup, receipt at origin, loading, customs, warehouse in or out,
//                delivery. An instruction applies to each leg whose milestones include the step
//   tick         a person records that the instruction was followed at that step on that leg (INSTRUCTION_DONE),
//                with who and when; a tick can be taken back
//   followed     ticked no later than FOLLOW_GRACE_H after the step actually happened
//   missed       the step happened and the instruction was not ticked by then. Counted only where the instruction
//                was in force before the step happened. A missed rate is shown with its Wilson range
//   what worked  each past case of an exception says how many instructions were missed on its shipment, so the
//                panel can show whether cases with a missed instruction were saved less often (precedent.ts)
import type { KernelEvent, ShipmentState } from './types';
import { CLIENT, LOC } from './ref';
import { wilson } from './metrics';
import type { FamilyId } from './eventfamily';

const H = 36e5;
const D = 864e5;
export const FOLLOW_GRACE_H = 2;
/** a step coming up within this many hours shows its instructions as due now */
export const DUE_SOON_H = 24;

export type ScopeKind = 'client' | 'site' | 'lane' | 'item';
export const SCOPE_LABEL: Record<ScopeKind, string> = { client: 'Client', site: 'Site', lane: 'Lane', item: 'Item' };
export type InstructionStep = 'PICKED_UP' | 'RECEIVED' | 'LOADED' | 'CUSTOMS_CLEARED' | 'WH_IN' | 'WH_OUT' | 'DELIVERED';
export const STEPS: InstructionStep[] = ['PICKED_UP', 'RECEIVED', 'LOADED', 'CUSTOMS_CLEARED', 'WH_IN', 'WH_OUT', 'DELIVERED'];
export const STEP_LABEL: Record<InstructionStep, string> = {
  PICKED_UP: 'At pickup',
  RECEIVED: 'At receipt at origin',
  LOADED: 'At loading',
  CUSTOMS_CLEARED: 'At customs',
  WH_IN: 'Into the warehouse',
  WH_OUT: 'Out of the warehouse',
  DELIVERED: 'At delivery',
};

export interface Instruction {
  id: string;
  scope: ScopeKind;
  /** client id, location id, `origin|destination`, or SKU */
  value: string;
  step: InstructionStep;
  text: string;
  /** when it came into force */
  from: number;
}
export type InstructionEvent =
  | { type: 'INSTRUCTION_SET'; instruction: Instruction; sample?: boolean }
  | { type: 'INSTRUCTION_REMOVED'; instructionId: string; sample?: boolean }
  | { type: 'INSTRUCTION_DONE'; sid: string; instructionId: string; legSeq: number; done: boolean; at?: number; sample?: boolean };

/** Security-pack family of each InstructionEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const INSTRUCTION_EVENT_FAMILY: Record<InstructionEvent['type'], FamilyId> = {
  INSTRUCTION_SET: 'orders',
  INSTRUCTION_REMOVED: 'orders',
  INSTRUCTION_DONE: 'orders',
};

export interface InstructionsState {
  /** in force now, newest first */
  active: Instruction[];
  /** every version ever set, with when it was removed; for counting what was in force at the time */
  history: (Instruction & { removedAt: number | null; by: string })[];
  /** `${sid}|${instructionId}|${legSeq}` → the latest tick */
  ticks: Map<string, { at: number; by: string }>;
  hasSample: boolean;
}
/** The scopes the Handling instructions in-force list can be filtered to (#1920): one
 *  scope kind each, in the same scope meanings each row already states. Filtering
 *  changes only what is shown. */
export type InstructionQueue = ScopeKind | 'all';
export function filterInstructions<T extends Pick<Instruction, 'scope'>>(rows: readonly T[], queue: InstructionQueue): T[] {
  return queue === 'all' ? [...rows] : rows.filter((x) => x.scope === queue);
}
export const tickKey = (sid: string, instructionId: string, legSeq: number) => `${sid}|${instructionId}|${legSeq}`;

export function instructionErrors(i: Instruction): string[] {
  const out: string[] = [];
  if (!i.text.trim()) out.push('Write the instruction.');
  else if (i.text.trim().length > 240) out.push('Keep the instruction under 240 characters.');
  if (!STEPS.includes(i.step)) out.push('Choose the step it applies to.');
  if (i.scope === 'client' && !CLIENT[i.value]) out.push('Choose a client.');
  if (i.scope === 'site' && !LOC[i.value]) out.push('Choose a site.');
  if (i.scope === 'lane') {
    const [a, b] = i.value.split('|');
    if (!LOC[a] || !LOC[b] || a === b) out.push('Choose a lane with two different ends.');
  }
  if (i.scope === 'item' && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(i.value)) out.push('Give the item code (letters, digits, dots, dashes).');
  return out;
}

export function projectInstructions(events: KernelEvent[]): InstructionsState {
  const byId = new Map<string, Instruction & { removedAt: number | null; by: string }>();
  const history: (Instruction & { removedAt: number | null; by: string })[] = [];
  const ticks = new Map<string, { at: number; by: string }>();
  let hasSample = false;
  for (const ev of events) {
    if (!ev.type.startsWith('INSTRUCTION_')) continue;
    const e = ev as Extract<KernelEvent, InstructionEvent>;
    if (e.sample) hasSample = true;
    if (e.type === 'INSTRUCTION_SET') {
      if (instructionErrors(e.instruction).length) continue;
      const old = byId.get(e.instruction.id);
      if (old && old.removedAt == null) old.removedAt = Math.max(old.from, e.instruction.from);
      const v = { ...e.instruction, text: e.instruction.text.trim(), removedAt: null, by: ev.actor };
      byId.set(v.id, v);
      history.push(v);
    } else if (e.type === 'INSTRUCTION_REMOVED') {
      const old = byId.get(e.instructionId);
      if (old && old.removedAt == null) old.removedAt = ev.occurredAt;
    } else if (e.type === 'INSTRUCTION_DONE') {
      const k = tickKey(e.sid, e.instructionId, e.legSeq);
      if (e.done) ticks.set(k, { at: e.at ?? ev.occurredAt, by: ev.actor });
      else ticks.delete(k);
    }
  }
  const active = [...byId.values()].filter((i) => i.removedAt == null).sort((a, b) => b.from - a.from);
  return { active, history, ticks, hasSample };
}

/** Whether an instruction's scope takes in this shipment, and, for a site, this place. */
export function inScope(i: Pick<Instruction, 'scope' | 'value'>, s: ShipmentState, place: string): boolean {
  if (i.scope === 'client') return s.plan.clientId === i.value;
  if (i.scope === 'site') return place === i.value;
  if (i.scope === 'lane') return `${s.plan.origin}|${s.plan.destination}` === i.value;
  return (s.plan.lines ?? []).some((l) => l.sku === i.value);
}

export type DueState = 'done' | 'missed' | 'due' | 'later';
export interface Due {
  instruction: Instruction;
  legSeq: number;
  step: InstructionStep;
  place: string;
  /** the step's planned, estimated and actual times */
  plannedAt: number;
  est?: number;
  act?: number;
  tick: { at: number; by: string } | null;
  state: DueState;
}
/** in force at time t: set before it and not removed by then */
const inForce = (i: { from: number; removedAt: number | null }, t: number) => i.from <= t && (i.removedAt == null || i.removedAt > t);

/**
 * The instructions that apply to a shipment, one per leg and step where the step is on that leg. For a step that has
 * happened, the version in force then (an instruction set later does not apply); for one still to come, those in
 * force now. Ordered by when the step is planned.
 */
export function dueFor(s: ShipmentState, st: InstructionsState, now: number, legSeq?: number): Due[] {
  const out: Due[] = [];
  for (const l of s.legs) {
    if (legSeq != null && l.seq !== legSeq) continue;
    for (const m of l.milestones) {
      if (!STEPS.includes(m.code as InstructionStep)) continue;
      const step = m.code as InstructionStep;
      const when = m.act ?? now;
      const seen = new Set<string>();
      for (const i of [...st.history].reverse()) {
        if (seen.has(i.id) || i.step !== step || !inForce(i, when) || !inScope(i, s, m.locationId)) continue;
        seen.add(i.id);
        const tick = st.ticks.get(tickKey(s.id, i.id, l.seq)) ?? null;
        const t = m.est ?? m.plannedAt;
        const state: DueState =
          m.act != null ? (tick && tick.at <= m.act + FOLLOW_GRACE_H * H ? 'done' : 'missed') : tick ? 'done' : t - now <= DUE_SOON_H * H ? 'due' : 'later';
        out.push({ instruction: i, legSeq: l.seq, step, place: m.locationId, plannedAt: m.plannedAt, est: m.est, act: m.act, tick, state });
      }
    }
  }
  return out.sort((a, b) => (a.act ?? a.est ?? a.plannedAt) - (b.act ?? b.est ?? b.plannedAt));
}

export interface MissRow {
  key: string;
  label: string;
  /** steps that happened with the instruction in force */
  n: number;
  missed: number;
  rate: number;
  lo: number;
  hi: number;
}
const row = (key: string, label: string, missed: number, n: number): MissRow => {
  const [lo, hi] = wilson(missed, n);
  return { key, label, n, missed, rate: n ? missed / n : NaN, lo, hi };
};
/**
 * Instructions missed at steps that happened in [from, to): overall, by instruction, by client and by step, each as
 * the share of applicable steps with no tick in time, with its Wilson range. Also the missed count per shipment, for
 * every shipment that had an instruction in force at a step in the period (0 where all were followed).
 */
export function missedInstructions(ships: Iterable<ShipmentState>, st: InstructionsState, from: number, to: number, now: number) {
  const all: [number, number] = [0, 0];
  const byI = new Map<string, [number, number, string]>();
  const byC = new Map<string, [number, number]>();
  const byS = new Map<InstructionStep, [number, number]>();
  const perShipment = new Map<string, number>();
  const list: (Due & { sid: string; ref: string })[] = [];
  if (!st.history.length) return { all: row('all', 'All', 0, 0), byInstruction: [], byClient: [], byStep: [], perShipment, missed: list };
  for (const s of ships) {
    for (const d of dueFor(s, st, now)) {
      if (d.act == null || d.act < from || d.act >= to) continue;
      const m = d.state === 'missed' ? 1 : 0;
      all[0] += m;
      all[1] += 1;
      const a = byI.get(d.instruction.id) ?? [0, 0, d.instruction.text];
      byI.set(d.instruction.id, [a[0] + m, a[1] + 1, d.instruction.text]);
      const c = byC.get(s.plan.clientId) ?? [0, 0];
      byC.set(s.plan.clientId, [c[0] + m, c[1] + 1]);
      const x = byS.get(d.step) ?? [0, 0];
      byS.set(d.step, [x[0] + m, x[1] + 1]);
      perShipment.set(s.id, (perShipment.get(s.id) ?? 0) + m);
      if (m) {
        list.push({ ...d, sid: s.id, ref: s.plan.ref });
      }
    }
  }
  return {
    all: row('all', 'All', all[0], all[1]),
    byInstruction: [...byI].map(([id, [m, n, t]]) => row(id, t, m, n)).sort((a, b) => b.rate - a.rate || b.n - a.n),
    byClient: [...byC].map(([c, [m, n]]) => row(c, CLIENT[c]?.short ?? c, m, n)).sort((a, b) => b.rate - a.rate),
    byStep: [...byS].map(([s, [m, n]]) => row(s, STEP_LABEL[s], m, n)).sort((a, b) => b.rate - a.rate),
    perShipment,
    missed: list.sort((a, b) => b.act! - a.act!),
  };
}

/** Past cases split by whether their shipment had a handling instruction missed: how often each was delivered on time. */
export function savedByFollowed(cases: { sid: string; delivered: boolean; saved: boolean | null; missed?: number }[]) {
  const half = (cs: typeof cases) => {
    const del = cs.filter((c) => c.delivered);
    const saved = del.filter((c) => c.saved).length;
    const [lo, hi] = wilson(saved, del.length);
    return { n: cs.length, delivered: del.length, saved, rate: del.length ? saved / del.length : null, lo, hi };
  };
  const known = cases.filter((c) => c.missed != null);
  return { followed: half(known.filter((c) => c.missed === 0)), missed: half(known.filter((c) => c.missed! > 0)), known: known.length };
}

/** Where the scope points, in words. */
export function scopeText(i: Pick<Instruction, 'scope' | 'value'>): string {
  const name = (id: string) => LOC[id]?.name ?? id;
  if (i.scope === 'client') return CLIENT[i.value]?.name ?? i.value;
  if (i.scope === 'site') return name(i.value);
  if (i.scope === 'lane') return i.value.split('|').map(name).join(' to ');
  return `Item ${i.value}`;
}

// ---------- sample instructions for the sandbox ----------
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SAMPLE_TEXT: [ScopeKind, InstructionStep, string][] = [
  ['client', 'DELIVERED', 'Call the receiving site 2 hours before arrival'],
  ['client', 'LOADED', 'No double stacking'],
  ['client', 'PICKED_UP', 'Check the seal number against the booking'],
  ['site', 'DELIVERED', 'Deliver to gate 3 only, between 08:00 and 16:00'],
  ['site', 'WH_IN', 'Photograph each pallet on receipt'],
  ['item', 'LOADED', 'Keep upright, fragile'],
  ['lane', 'CUSTOMS_CLEARED', 'Send the packing list to the broker before arrival'],
];
/**
 * Made-up instructions for practice, chosen from the shipments in the sandbox, and ticks on the steps that have
 * happened: about seven in eight followed in time, the rest missed or ticked late. Sandbox only; the caller gates it
 * and every event says `sample`.
 */
export function sampleInstructions(ships: Iterable<ShipmentState>, now: number, seed = 133): { e: InstructionEvent; at: number }[] {
  const r = rng(seed);
  const all = [...ships].sort((a, b) => (a.id < b.id ? -1 : 1));
  if (!all.length) return [];
  const from = Math.min(...all.map((s) => s.createdAt)) - D;
  const count = (key: (s: ShipmentState) => string[]) => {
    const m = new Map<string, number>();
    for (const s of all) for (const k of key(s)) m.set(k, (m.get(k) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k]) => k);
  };
  const clients = count((s) => [s.plan.clientId]);
  const dests = count((s) => [s.plan.destination]);
  const lanes = count((s) => (s.legs.some((l) => l.milestones.some((m) => m.code === 'CUSTOMS_CLEARED')) ? [`${s.plan.origin}|${s.plan.destination}`] : []));
  const items = count((s) => (s.plan.lines ?? []).map((l) => l.sku));
  const whs = count((s) => s.legs.flatMap((l) => l.milestones.filter((m) => m.code === 'WH_IN').map((m) => m.locationId)));
  const out: { e: InstructionEvent; at: number }[] = [];
  let n = 0;
  for (const [scope, step, text] of SAMPLE_TEXT) {
    const value = scope === 'client' ? clients[n % Math.max(1, clients.length)] : scope === 'site' ? (step === 'WH_IN' ? whs[0] : dests[0]) : scope === 'lane' ? lanes[0] : items[0];
    if (!value) continue;
    const instruction: Instruction = { id: `HI-S${++n}`, scope, value, step, text, from };
    if (instructionErrors(instruction).length) continue;
    out.push({ e: { type: 'INSTRUCTION_SET', instruction, sample: true }, at: from });
  }
  const st = projectInstructions(out.map((x, i) => ({ ...x.e, id: `s${i}`, aggregateId: '_hi', shipmentId: '_hi', occurredAt: x.at, recordedAt: x.at, source: 'manual', actor: 'sim' }) as KernelEvent));
  for (const s of all) {
    for (const d of dueFor(s, st, now)) {
      if (d.act == null) continue;
      const u = r();
      if (u < 0.08) continue; // missed: never ticked
      const at = Math.min(now, Math.round(u < 0.12 ? d.act + (FOLLOW_GRACE_H + 1 + r() * 20) * H : d.act - r() * 3 * H));
      out.push({ e: { type: 'INSTRUCTION_DONE', sid: s.id, instructionId: d.instruction.id, legSeq: d.legSeq, done: true, at, sample: true }, at });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
