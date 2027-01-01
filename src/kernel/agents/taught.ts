// What a taught routine does with a case (#1190), its test on past cases, and the check on every write about one. The
// lists it is made of, and the refusal of anything else, are in taughtlist.ts. Pure: no clock, storage, network or model.
//
//   deciding    the first step that fits: a step already done is passed over, one whose checks do not hold is passed
//               over, and a chase that is not due yet waits. One step is proposed at a time, once for each case
//   replay      the same code over past cases a person closed, using only what was recorded by each moment, set beside
//               what people did. People who opted out of being an example (#547) are left out
//   guard       `put` works a routine's event out again, its test included, and refuses one that differs
import type { ExceptionState, KernelEvent, ShipmentState, Severity } from '../types';
import { effectId, factsKey, isDesk, type AgentFacts, type Comparison, type Doer, type Draft, type DutyModule, type Json, type Outcome, type Proposal, type TaughtId } from './contract';
import { isTaughtId, projectRoutines, routineErrors, stable, TAUGHT_ACTIONS, taughtId, type Action, type Check, type Routine, type RoutineEvent, type Step, type Tested, type TaughtRoutine } from './taughtlist';
import { chaseCandidates, draftEvent, type Chase } from '../outreach';
import { foldShipment } from '../projector';
import { active } from '../config';
import { excId, RULES } from '../rules';
import { isPerson, mineCases, optedOut, type HandledCase } from '../knowhow';
import { REASON_LABEL } from '../precedent';
import { CLIENT, PARTY } from '../ref';
import { evtId } from '../ids';

const H = 36e5;
export const MODE_WORD = { ocean: 'sea', air: 'air', road: 'road', warehouse: 'warehouse' } as const;
const RANK: Record<Severity, number> = { low: 0, medium: 1, high: 2, critical: 3 };
/** Steps of the built-in playbooks (playbooks.ts) that are the same thing as an action here. */
export const ASK_STEPS: Record<string, number[]> = { DAMAGE: [2], DOC_MISMATCH: [1], ETA_DRIFT: [0], EWAY_EXPIRY: [0], FREE_TIME: [1], MILESTONE_OVERDUE: [0], MISSING_MILESTONE: [0], PIECES_SHORT: [1], POD_MISSING: [0], SILENT_LEG: [0, 2] };
export const TELL_STEPS: Record<string, number[]> = { ETA_DRIFT: [3], FREE_TIME: [2] };

// ---------- words ----------
const names = (ids: string[], of: Record<string, { name: string }>) => ids.map((i) => (Object.hasOwn(of, i) ? of[i].name : i)).join(' or ');
const hours = (n: number) => `${n} ${n === 1 ? 'hour' : 'hours'}`;
export function checkText(c: Check): string {
  switch (c.kind) {
    case 'open': return `it has been open for at least ${hours(c.hours)}`;
    case 'asked': return `the carrier was asked at least ${hours(c.hours)} ago and nothing new has come in`;
    case 'severity': return c.atLeast === 'critical' ? 'its severity is critical' : `its severity is ${c.atLeast} or higher`;
    case 'client': return `the client is ${names(c.ids, CLIENT)}`;
    case 'carrier': return `the carrier is ${names(c.ids, PARTY)}`;
    case 'mode': return c.mode === 'warehouse' ? 'the leg is in a warehouse' : `the leg goes by ${MODE_WORD[c.mode]}`;
    case 'unassigned': return 'nobody has it yet';
    case 'moved': return c.yes ? 'a step has been reported since it opened' : 'no step has been reported since it opened';
    case 'pod': return c.yes ? 'the proof of delivery is on file' : 'the proof of delivery is not on file';
  }
}
export function actionText(a: Action, nameOf: (id: string) => string = () => 'a colleague'): string {
  switch (a.kind) {
    case 'chase': return 'draft a chase to the carrier';
    case 'note': return `write the note “${a.text}”`;
    case 'assign': return `give it to ${nameOf(a.who)}`;
    case 'close': return `close it as “${REASON_LABEL[a.reason]}”`;
    case 'brief': return 'hand it to a person with a brief';
    case 'tell_client': return 'suggest that a person tells the client';
  }
}
export const stepText = (s: Step, nameOf?: (id: string) => string) => (s.checks.length ? `If ${s.checks.map(checkText).join(', and ')}: ${actionText(s.action, nameOf)}` : actionText(s.action, nameOf));

// ---------- one case at one moment ----------
export interface CaseView {
  now: number;
  openedAt: number;
  /** null when the record does not say what it was at this moment */
  severity: Severity | null;
  legSeq: number;
  ship: ShipmentState;
  assignee?: string;
  notes: string[];
  /** when the carrier was last asked, since it opened */
  askedAt: number | null;
  /** a chase was drafted or sent since it opened, or this very one was before */
  chased: boolean;
  /** what the carrier would be asked now, by the outreach rules; null while nothing is due */
  chase: Chase | null;
}
const reported = (v: CaseView, after: number) => v.ship.events.some((e) => (e.type === 'MILESTONE' || e.type === 'POD_UPLOADED') && e.recordedAt > after && e.recordedAt <= v.now);
/** Whether a check holds; null when the record cannot say. */
export function holds(c: Check, v: CaseView): boolean | null {
  const leg = v.ship.legs.find((l) => l.seq === v.legSeq);
  switch (c.kind) {
    case 'open': return v.now - v.openedAt >= c.hours * H;
    case 'asked': return v.askedAt != null && v.now - v.askedAt >= c.hours * H && !reported(v, v.askedAt);
    case 'severity': return v.severity == null ? null : RANK[v.severity] >= RANK[c.atLeast];
    case 'client': return c.ids.includes(v.ship.plan.clientId);
    case 'carrier': return leg ? c.ids.includes(leg.partyId) : null;
    case 'mode': return leg ? leg.mode === c.mode : null;
    case 'unassigned': return !v.assignee;
    case 'moved': return reported(v, v.openedAt) === c.yes;
    case 'pod': return !!v.ship.podUploaded === c.yes;
  }
}
const isDone = (a: Action, v: CaseView) => (a.kind === 'chase' ? v.chased : a.kind === 'note' ? v.notes.includes(a.text) : a.kind === 'assign' ? v.assignee === a.who : false);
/** The step to take now, or why there is none. */
export function decide(r: Routine, v: CaseView): { step: number; action: Action } | 'nothing' | 'unknown' {
  for (const [step, { checks, action }] of r.steps.entries()) {
    if (isDone(action, v)) continue;
    const said = checks.map((c) => holds(c, v));
    if (said.includes(false)) continue;
    if (said.includes(null)) return 'unknown';
    return action.kind === 'chase' && !v.chase ? 'nothing' : { step, action };
  }
  return 'nothing';
}

// ---------- what the log says, by case ----------
type Ev = KernelEvent & { exceptionId?: string; target?: { kind?: string; id?: string } };
interface Index {
  byExc: Map<string, Ev[]>;
  byShip: Map<string, KernelEvent[]>;
}
const indexOf = (f: AgentFacts): Index =>
  f.once('taught.index', () => {
    const x: Index = { byExc: new Map(), byShip: new Map() };
    const add = <T>(m: Map<string, T[]>, k: string | undefined, e: T) => void (k && (m.get(k)?.push(e) ?? m.set(k, [e])));
    const chaseShip = new Map<string, string>();
    for (const e of f.events as readonly Ev[]) {
      if (e.type === 'OUTREACH_DRAFTED') chaseShip.set(e.chase.id, e.chase.shipmentId);
      const sid = e.type === 'OUTREACH_DRAFTED' ? e.chase.shipmentId : e.type === 'OUTREACH_SENT' ? chaseShip.get(e.chaseId) : e.shipmentId.startsWith('_') ? undefined : e.shipmentId;
      add(x.byShip, sid, e);
      add(x.byExc, e.type === 'NOTE_ADDED' ? (e.target?.kind === 'exception' ? e.target.id : undefined) : e.exceptionId, e);
    }
    return x;
  });
const asks = (e: Ev, rule: string) => e.type === 'AI_DRAFT' || (e.type === 'PLAYBOOK_STEP' && e.done && !!ASK_STEPS[rule]?.includes(e.step));
function viewOf(x: { id: string; rule: string; openedAt: number; legSeq: number; severity: Severity | null; assignee?: string }, ship: ShipmentState, now: number, ix: Index): CaseView {
  const own = (ix.byExc.get(x.id) ?? []).filter((e) => e.recordedAt <= now);
  const out = (ix.byShip.get(ship.id) ?? []).filter((e) => (e.type === 'OUTREACH_DRAFTED' || e.type === 'OUTREACH_SENT') && e.recordedAt <= now);
  const since = out.filter((e) => e.recordedAt >= x.openedAt);
  const asked = [...own.filter((e) => asks(e, x.rule)), ...since.filter((e) => e.type === 'OUTREACH_SENT')].map((e) => e.recordedAt);
  const chase = chaseCandidates([ship], now, new Set())[0] ?? null;
  return {
    now, openedAt: x.openedAt, severity: x.severity, legSeq: x.legSeq, ship, chase,
    ...(x.assignee ? { assignee: x.assignee } : {}),
    notes: own.flatMap((e) => (e.type === 'EXC_COMMENT' ? [e.text] : [])),
    askedAt: asked.length ? Math.max(...asked) : null,
    chased: asked.length > 0 || since.length > 0 || out.some((e) => e.type === 'OUTREACH_DRAFTED' && e.chase.id === chase?.id),
  };
}

// ---------- what people did ----------
export interface Did {
  kind: Action['kind'] | 'other';
  at: number;
  what: string;
  /** who it was given to, or why it was closed */
  detail?: string;
}
/** What people did about a case between two moments, in the routine's own terms. */
function didIn(x: { id: string; rule: string; shipmentId: string }, from: number, to: number, ix: Index, person: (e: KernelEvent) => boolean): Did[] {
  const out: Did[] = [];
  const within = (e: KernelEvent) => e.recordedAt >= from && e.recordedAt <= to && person(e);
  const add = (e: KernelEvent, kind: Did['kind'], what: string, detail?: string) => out.push({ kind, at: e.recordedAt, what, ...(detail ? { detail } : {}) });
  for (const e of (ix.byExc.get(x.id) ?? []).filter(within)) {
    if (asks(e, x.rule)) add(e, 'chase', 'asked the carrier');
    else if (e.type === 'PLAYBOOK_STEP' && e.done) TELL_STEPS[x.rule]?.includes(e.step) ? add(e, 'tell_client', 'told the client') : add(e, 'other', 'worked through the playbook');
    else if (e.type === 'EXC_COMMENT' || e.type === 'NOTE_ADDED') add(e, 'note', 'wrote a note');
    else if (e.type === 'EXC_ASSIGN') e.assignee === e.actor ? add(e, 'assign', 'took it themselves', e.assignee) : add(e, 'assign', 'gave it to a colleague', e.assignee);
    else if (e.type === 'EXC_RESOLVE') add(e, 'close', `closed it as “${REASON_LABEL[e.reason] ?? e.reason}”`, e.reason);
  }
  for (const e of (ix.byShip.get(x.shipmentId) ?? []).filter(within)) {
    if (e.type === 'OUTREACH_DRAFTED' || e.type === 'OUTREACH_SENT') add(e, 'chase', 'asked the carrier');
    else if (e.type === 'CLIENT_NOTICE_APPROVED') add(e, 'tell_client', 'told the client');
    else if (e.type === 'MITIGATION') add(e, 'other', 'ordered a recovery move');
  }
  return out.sort((a, b) => a.at - b.at);
}
const didText = (d: Did[]) => [...new Set(d.map((v) => v.what))].join(', ') || 'nothing on record';
const asNothing = (reason?: string) => reason === 'NO_ACTION_NEEDED' || reason === 'DATA_CORRECTED';
/** Whether people did what the routine would have. Handing over agrees with anyone taking or working it. */
function agrees(a: Action, d: Did[]): boolean {
  if (a.kind === 'assign') return d.some((v) => v.kind === 'assign' && v.detail === a.who);
  if (a.kind === 'close') return d.some((v) => v.kind === 'close' && v.detail === a.reason);
  if (a.kind === 'brief') return d.some((v) => v.kind === 'assign' || (v.kind === 'close' && !asNothing(v.detail)));
  return d.some((v) => v.kind === a.kind);
}

// ---------- the test on past cases ----------
/** Past cases looked at, newest first; the replay is run again when the routine is written, so it stays short. */
export const MAX_CASES = 100;
/** Fewer than this, and the screen says the test is too thin to judge by. */
export const FEW_CASES = 20;
export interface Replay {
  case: HandledCase;
  ref: string;
  /** what it would have done, step by step, with when */
  would: { step: number; action: Action; at: number }[];
  did: Did[];
  didText: string;
  same: boolean;
}
export interface Backtest extends Tested {
  replays: Replay[];
  /** all past cases of the kind, before the cap */
  found: number;
  from: number | null;
  to: number | null;
}
/** Closed exceptions that a person handled and that may be used as an example, newest first. */
export function pastCases(on: readonly string[], f: AgentFacts, now: number): HandledCase[] {
  const all = f.once('taught.cases', () => {
    const out = optedOut(f.events as KernelEvent[]);
    return mineCases({ events: f.events as KernelEvent[], exceptions: f.exceptions, practice: f.workspace === 'sandbox' })
      .filter((c) => c.kind === 'exception' && isPerson(c.handler) && !isDesk(c.handler) && !out.has(c.handler))
      .reverse();
  });
  return all.filter((c) => on.includes(c.topic) && c.resolvedAt != null && c.resolvedAt <= now);
}
const caseOf = (c: HandledCase) => ({ id: c.id, rule: c.topic, shipmentId: c.shipmentId!, legSeq: Number(c.id.split(':').pop()) });
const closedAt = (c: HandledCase) => c.actions.find((a) => a.token.startsWith('resolve:'))?.at ?? c.resolvedAt!;
const handledBy = (f: AgentFacts) => (e: KernelEvent) => !isDesk(e.actor) && e.actor !== 'system' && (e.actor !== 'sim' || f.workspace === 'sandbox');
/** What people did about a past case until it was first closed. */
export const didAbout = (c: HandledCase, f: AgentFacts): Did[] => didIn(caseOf(c), c.openedAt, closedAt(c), indexOf(f), handledBy(f));
/** What one person themselves did about a past case, for offering a routine from their pattern (#1600). */
export const didBy = (c: HandledCase, f: AgentFacts, who: string): Did[] => didIn(caseOf(c), c.openedAt, closedAt(c), indexOf(f), (e) => e.actor === who);

function replay(r: Routine, c: HandledCase, f: AgentFacts): Replay | null {
  const ix = indexOf(f);
  const x = caseOf(c);
  const evs = [...(ix.byShip.get(x.shipmentId) ?? [])].filter((e) => !e.type.startsWith('OUTREACH_')).sort((a, b) => a.recordedAt - b.recordedAt);
  const own = ix.byExc.get(c.id) ?? [];
  const end = closedAt(c);
  // the moments at which its answer could change: it opened, something was recorded, an hour mark was reached, or time passed
  const marks = [c.openedAt, ...[...own, ...evs].map((e) => e.recordedAt + 1)];
  const waits = r.steps.flatMap((s) => s.checks.flatMap((k) => (k.kind === 'open' || k.kind === 'asked' ? [k.hours * H] : [])));
  const grid = Array.from({ length: 12 }, (_, i) => Math.round(c.openedAt + ((end - c.openedAt) * i) / 12));
  const times = [...new Set([...marks, ...marks.flatMap((t) => waits.map((w) => t + w)), ...grid])].filter((t) => t >= c.openedAt && t < end).sort((a, b) => a - b);
  const every = Math.ceil(times.length / 40);
  const rule = RULES.find((v) => v.id === x.rule);
  const would: Replay['would'] = [];
  let ref = '';
  let known = false;
  for (const [i, t] of times.entries()) {
    if (i % every && !waits.length) continue;
    const ship = foldShipment(x.shipmentId, evs.filter((e) => e.recordedAt <= t), t, active());
    if (!ship) continue;
    ref = ship.plan.ref;
    const assigned = own.filter((e) => e.type === 'EXC_ASSIGN' && e.recordedAt <= t).pop();
    const severity = rule?.evaluate(ship, t).find((h) => excId(ship.id, x.rule, h.legSeq) === c.id)?.severity ?? null;
    const d = decide(r, viewOf({ ...x, openedAt: c.openedAt, severity, ...(assigned?.type === 'EXC_ASSIGN' ? { assignee: assigned.assignee } : {}) }, ship, t, ix));
    if (d === 'unknown') continue;
    known = true;
    if (d !== 'nothing' && !would.some((w) => w.step === d.step)) would.push({ ...d, at: t });
  }
  if (!known) return null;
  const did = didAbout(c, f);
  return { case: c, ref, would, did, didText: didText(did), same: would.every((w) => agrees(w.action, did)) };
}
export function backtest(r: Routine, f: AgentFacts, now: number): Backtest {
  const found = pastCases(r.on, f, now);
  const cases = found.slice(0, MAX_CASES);
  const replays = cases.flatMap((c) => replay(r, c, f) ?? []);
  const acted = replays.filter((x) => x.would.length);
  return {
    cases: cases.length, replayed: replays.length, acted: acted.length, same: acted.filter((x) => x.same).length,
    simulated: f.workspace === 'sandbox', found: found.length, replays,
    from: cases.length ? cases[cases.length - 1].openedAt : null, to: cases.length ? cases[0].resolvedAt : null,
  };
}
const testedOf = (b: Backtest): Tested => ({ cases: b.cases, replayed: b.replayed, acted: b.acted, same: b.same, simulated: b.simulated });

// ---------- teaching one, and taking it out of use ----------
export interface TeachCtx {
  facts: AgentFacts;
  me: string;
  now: number;
  /** ids of the people on the team, the writer included */
  people: readonly string[];
}
export const MAX_ROUTINES = 30;
const routinesOf = (f: AgentFacts) => f.once('taught.routines', () => projectRoutines(f.events as KernelEvent[]));
const steps = (r: Routine) => stable([r.on, r.steps]);
/** Why a routine cannot be taught now; empty when it can. */
export function teachErrors(r: Routine, c: Pick<TeachCtx, 'facts' | 'people'>, replaces?: TaughtId): string[] {
  const bad = routineErrors(r);
  if (bad.length) return bad;
  const out: string[] = [];
  for (const s of r.steps) {
    if (s.action.kind === 'assign' && !c.people.includes(s.action.who)) out.push('It gives work to somebody who is not on the team.');
    for (const k of s.checks) {
      if (k.kind === 'client' && !k.ids.every((i) => Object.hasOwn(CLIENT, i))) out.push('It names a client that is not on record.');
      if (k.kind === 'carrier' && !k.ids.every((i) => Object.hasOwn(PARTY, i))) out.push('It names a carrier that is not on record.');
    }
  }
  const used = [...routinesOf(c.facts).values()].filter((x) => !x.retired);
  if (replaces && !used.some((x) => x.id === replaces)) out.push('The routine it replaces is not in use.');
  const twin = used.find((x) => x.id !== replaces && steps(x.routine) === steps(r));
  if (twin) out.push(`“${twin.routine.name}” already has exactly these steps.`);
  if (!replaces && used.length >= MAX_ROUTINES) out.push(`${MAX_ROUTINES} routines are in use, which is the most. Take one out of use first.`);
  return out;
}
const event = (duty: TaughtId, key: string, c: TeachCtx, body: object) => ({ id: evtId('agent', duty, key), aggregateId: duty, shipmentId: '_agents', occurredAt: c.now, recordedAt: c.now, source: 'manual', actor: c.me, duty, ...body }) as unknown as KernelEvent;
/** The one event that starts a routine, its test on past cases included. Throws with the reason when it may not be. */
export function taughtEvent(r: Routine, c: TeachCtx, replaces?: TaughtId): Extract<KernelEvent, { type: 'ROUTINE_TAUGHT' }> {
  const bad = teachErrors(r, c, replaces);
  if (bad.length) throw new Error(bad[0]);
  const routine: Routine = JSON.parse(JSON.stringify(r));
  return event(taughtId(routine, c.me, c.now), 'taught', c, { type: 'ROUTINE_TAUGHT', routine, tested: testedOf(backtest(routine, c.facts, c.now)), ...(replaces ? { replaces } : {}) } satisfies Omit<Extract<RoutineEvent, { type: 'ROUTINE_TAUGHT' }>, 'duty'>) as Extract<KernelEvent, { type: 'ROUTINE_TAUGHT' }>;
}
export function retiredEvent(id: TaughtId, c: TeachCtx): KernelEvent {
  const r = routinesOf(c.facts).get(id);
  if (!r || r.retired) throw new Error('This routine is not in use.');
  return event(id, 'retired', c, { type: 'ROUTINE_RETIRED' });
}
/** Run by the kernel's `put`, whoever made the document: a routine enters the log only as `taughtEvent` writes it, and a
 *  mode or a limit can be set only for a routine in use, so none can be set ahead of time. */
export function guardTaught(events: readonly KernelEvent[], c: TeachCtx): void {
  const refuse = (why: string): never => {
    throw new Error(`Refused: ${why}`);
  };
  const ours = events.filter((e) => e.type === 'ROUTINE_TAUGHT' || e.type === 'ROUTINE_RETIRED');
  for (const e of events) if ((e.type === 'AGENT_MODE_SET' || e.type === 'AGENT_LIMITS_SET') && isTaughtId(e.duty)) {
    const r = routinesOf(c.facts).get(e.duty);
    if (!r || r.retired) refuse('this routine is not in use.');
  }
  if (!ours.length) return;
  if (events.length !== 1) refuse('a routine is written on its own.');
  const e = ours[0];
  if (e.actor !== c.me || !isPerson(e.actor) || isDesk(e.actor)) refuse('a person teaches a routine, as themselves.');
  if (!(Math.abs(e.recordedAt - c.now) < 5 * 60_000)) refuse('its time is not the present.');
  const at = { ...c, now: e.recordedAt };
  const want = e.type === 'ROUTINE_TAUGHT' ? taughtEvent(e.routine, at, e.replaces) : retiredEvent(e.duty, at);
  if (stable(e) !== stable(want)) refuse('it is not what teaching this routine writes now. If a past case was just closed, try again.');
}

// ---------- the duty ----------
const openCases = (r: Routine, f: AgentFacts) => f.exceptions.filter((x) => (x.state === 'open' || x.state === 'acknowledged') && (r.on as string[]).includes(x.rule));
function draftOf(t: TaughtRoutine, x: ExceptionState, ship: ShipmentState, now: number, ix: Index): { draft: Draft; view: CaseView } | null {
  const view = viewOf(x, ship, now, ix);
  const d = decide(t.routine, view);
  if (typeof d === 'string') return null;
  const s = t.routine.steps[d.step];
  const a = d.action;
  const title = a.kind === 'chase' ? `Ask ${PARTY[view.chase!.partyId].name} for ${view.chase!.kind === 'pod' ? 'the proof of delivery' : 'the status'}` : a.kind === 'note' ? 'Write a note on it' : a.kind === 'close' ? `Close it as “${REASON_LABEL[a.reason]}”` : TAUGHT_ACTIONS[a.kind].label;
  const why = `“${t.routine.name}”, step ${d.step + 1} of ${t.routine.steps.length}: ${s.checks.length ? `${s.checks.map(checkText).join(', and ')}.` : 'it applies to every such case.'}`;
  return {
    view,
    draft: {
      action: a.kind,
      target: { kind: 'exception', id: x.id, ref: ship.plan.ref, shipmentId: ship.id },
      key: factsKey(x.id, d.step),
      title,
      reason: (why[0].toUpperCase() + why.slice(1)).slice(0, 600),
      evidence: [
        { text: `${x.title}. ${x.detail}`.slice(0, 400), source: 'exception' },
        ...(a.kind === 'chase' ? [{ text: view.chase!.why.slice(0, 400), source: 'milestones' }] : []),
        ...(a.kind === 'note' ? [{ text: `The note: ${a.text}`, source: 'the routine' }] : []),
        ...(view.askedAt != null ? [{ text: `The carrier was asked ${hours(Math.round((now - view.askedAt) / H))} ago`, source: 'the exception’s record' }] : []),
      ],
      moneyInr: 0,
      contacts: TAUGHT_ACTIONS[a.kind].contacts,
      params: { step: d.step, do: a as unknown as Json },
    },
  };
}
const inUse = (id: TaughtId, f: AgentFacts) => {
  const t = routinesOf(f).get(id);
  return t && !t.retired ? t : null;
};
function propose(id: TaughtId, f: AgentFacts, now: number): Draft[] {
  const t = inUse(id, f);
  if (!t) return [];
  const ix = indexOf(f);
  return openCases(t.routine, f).flatMap((x) => {
    const ship = f.shipments.get(x.shipmentId);
    return (ship && draftOf(t, x, ship, now, ix)?.draft) || [];
  });
}
function effects(id: TaughtId, p: Proposal, f: AgentFacts, by: Doer): KernelEvent[] {
  const t = inUse(id, f);
  const x = t && openCases(t.routine, f).find((v) => v.id === p.target.id);
  const ship = x && f.shipments.get(x.shipmentId);
  const d = ship && draftOf(t, x, ship, by.at, indexOf(f));
  if (!d || d.draft.key !== p.key || d.draft.action !== p.action) return [];
  const a = t.routine.steps[d.draft.params!.step as number].action;
  const ev = (aggregateId: string, body: object) => [{ id: effectId(p), aggregateId, shipmentId: ship.id, occurredAt: by.at, recordedAt: by.at, source: 'system', actor: by.actor, ...body } as KernelEvent];
  switch (a.kind) {
    case 'chase': return ev('outreach', draftEvent(d.view.chase!)); // a draft: the address, the approval and the sending stay with outreach.ts
    case 'note': return ev(x.id, { type: 'EXC_COMMENT', exceptionId: x.id, text: a.text });
    case 'assign': return ev(x.id, { type: 'EXC_ASSIGN', exceptionId: x.id, assignee: a.who });
    case 'close': return ev(x.id, { type: 'EXC_RESOLVE', exceptionId: x.id, reason: a.reason, text: `By the routine “${t.routine.name}”.` });
    default: return []; // a brief and a word to the client are a person's to take further
  }
}
const proposedAt = (f: AgentFacts) =>
  f.once('taught.proposedAt', () => {
    const m = new Map<string, number>();
    for (const e of f.events) if (e.type === 'AGENT_PROPOSED' && isTaughtId(e.duty)) for (const p of e.proposals) if (!m.has(p.id)) m.set(p.id, e.recordedAt);
    return m;
  });
function compare(p: Proposal, f: AgentFacts): Comparison | null {
  const at = proposedAt(f).get(p.id);
  if (at == null) return null;
  const did = didIn({ id: p.target.id, rule: p.target.id.split(':').slice(-2)[0], shipmentId: p.target.shipmentId! }, at + 1, Infinity, indexOf(f), (e) => !isDesk(e.actor) && isPerson(e.actor));
  if (agrees(p.params!.do as unknown as Action, did)) return { agreed: true, did: didText(did) };
  return did.some((d) => d.kind === 'close') ? { agreed: false, did: didText(did) } : null;
}
function outcome(p: Proposal, f: AgentFacts, doneAt: number): Outcome | null {
  const a = p.params!.do as unknown as Action;
  const own = effectId(p);
  const ix = indexOf(f);
  if (a.kind === 'chase') return (ix.byShip.get(p.target.shipmentId!) ?? []).some((e) => e.recordedAt > doneAt && (e.type === 'MILESTONE' || e.type === 'POD_UPLOADED')) ? { good: true, why: 'News came in after the chase.' } : null;
  if (a.kind !== 'assign') return null;
  const next = (ix.byExc.get(p.target.id) ?? []).find((e) => e.recordedAt > doneAt && e.id !== own && !isDesk(e.actor) && isPerson(e.actor) && (e.type === 'EXC_RESOLVE' || (e.type === 'EXC_ASSIGN' && e.assignee !== a.who)));
  if (!next) return null;
  return next.type === 'EXC_RESOLVE' ? { good: true, why: next.actor === a.who ? 'The colleague it went to closed it.' : 'It was closed without being passed on.' } : { good: false, why: 'It had to be passed to somebody else.' };
}
const modules = new Map<string, DutyModule>();
export function taughtModule(id: TaughtId): DutyModule {
  const m = modules.get(id) ?? {
    id,
    propose: (f, now) => propose(id, f, now),
    draftStands: (p, appended) => appended.every((e) => !/ROUTINE|OUTREACH/.test(e.type) && e.shipmentId !== p.target.shipmentId && e.aggregateId !== p.target.id),
    effects: (p, f, by) => effects(id, p, f, by),
    compare,
    outcome,
  };
  modules.set(id, m);
  return m;
}
