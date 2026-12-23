// Routines a person teaches (#1190): the fixed lists they are made of, and nothing else. A routine is data in one event:
// a trigger, and steps of checks and one action each, all from the lists here. There is nowhere in it to put code, an
// action of its own or a limit, and `routineErrors` refuses anything it does not know, extra fields included.
//
//   one duty per routine   `<desk>.taught-<hash>`, so its mode, limits, stop and record are its own. The id is worked out
//                          from the steps, the writer and the time, so a changed routine is a new one: back in shadow,
//                          limits at zero, nothing earned
//   what it may do         TAUGHT_ACTIONS, the same for every routine and decided by the shape of the id, never by the
//                          routine. registry.ts answers for these ids through `withTaught`
//
// This file is in the first download, so it stays small. The judgement, the test on past cases and the check in `put`
// are in taught.ts; reading a description or past cases into steps is in taughtread.ts.
import type { KernelEvent, Mode, ResolutionCode, Severity } from '../types';
import type { AgentId } from '../ops';
import type { FamilyId } from '../eventfamily';
import { hash } from '../ids';
import type { AgentBook } from './book';
import type { ActionInfo, DutyId, DutyInfo, TaughtId } from './contract';

// ---------- the lists ----------
/** Kinds of exception that can start a routine. A radar warning is left out: it is decided once, on the Radar. */
export const TRIGGERS = ['CUSTOMS_DWELL', 'DAMAGE', 'DOC_MISMATCH', 'ETA_DRIFT', 'EWAY_EXPIRY', 'FREE_TIME', 'MILESTONE_OVERDUE', 'MISSING_MILESTONE', 'PIECES_SHORT', 'POD_MISSING', 'SILENT_LEG'] as const;
export type Trigger = (typeof TRIGGERS)[number];
export type Check =
  | { kind: 'open'; hours: number }
  | { kind: 'asked'; hours: number }
  | { kind: 'severity'; atLeast: Severity }
  | { kind: 'client'; ids: string[] }
  | { kind: 'carrier'; ids: string[] }
  | { kind: 'mode'; mode: Mode }
  | { kind: 'unassigned' }
  | { kind: 'moved'; yes: boolean }
  | { kind: 'pod'; yes: boolean };
export type Action = { kind: 'chase' } | { kind: 'note'; text: string } | { kind: 'assign'; who: string } | { kind: 'close'; reason: ResolutionCode } | { kind: 'brief' } | { kind: 'tell_client' };
export type CheckKind = Check['kind'];
export type ActionKind = Action['kind'];
export interface Step {
  checks: Check[];
  action: Action;
}
export interface Routine {
  name: string;
  /** what the person wrote, kept as they wrote it. Shown, never acted on */
  words: string;
  on: Trigger[];
  steps: Step[];
}
export const CHECK_LABEL: Record<CheckKind, string> = {
  open: 'Open for at least',
  asked: 'Carrier asked, and nothing new for at least',
  severity: 'Severity is at least',
  client: 'The client is',
  carrier: 'The carrier is',
  mode: 'The leg goes by',
  unassigned: 'Nobody has it yet',
  moved: 'A step has been reported since it opened',
  pod: 'The proof of delivery is on file',
};
const BRIEF: ActionInfo = { label: 'Hand to a person with a brief', effects: [], contacts: 'none', alone: false };
/** All a taught routine can ever do. Nothing here spends money or reaches anyone outside the team. */
export const TAUGHT_ACTIONS: Record<ActionKind, ActionInfo> = {
  chase: { label: 'Draft a chase to the carrier', effects: ['OUTREACH_DRAFTED'], contacts: 'none', alone: true, saves: { min: 5, assumes: 'five minutes to find the references and write the message; not measured' } },
  note: { label: 'Write a note on the exception', effects: ['EXC_COMMENT'], contacts: 'none', alone: false },
  assign: { label: 'Give it to a colleague', effects: ['EXC_ASSIGN'], contacts: 'none', alone: true },
  close: { label: 'Close the exception', effects: ['EXC_RESOLVE'], contacts: 'none', alone: false },
  brief: BRIEF,
  tell_client: { label: 'Suggest telling the client', effects: [], contacts: 'client', alone: false },
};
/** Nothing in the log says these were carried out, so nothing can follow them. */
export const LAST_ONLY = new Set<ActionKind>(['close', 'brief', 'tell_client']);
export const REASONS: ResolutionCode[] = ['CARRIER_CONFIRMED_NEW_ETA', 'DATA_CORRECTED', 'CLIENT_INFORMED', 'REROUTED', 'DOCS_SUBMITTED', 'NO_ACTION_NEEDED'];
export const SEVERITIES: Severity[] = ['low', 'medium', 'high', 'critical'];
export const LEG_MODES: Mode[] = ['ocean', 'air', 'road', 'warehouse'];
export const MAX = { name: 60, words: 1500, on: 4, steps: 5, checks: 4, ids: 10, note: 300, hours: 720 };

// ---------- is it only what the lists allow ----------
const FIELDS: Record<CheckKind | ActionKind, string[]> = { open: ['hours'], asked: ['hours'], severity: ['atLeast'], client: ['ids'], carrier: ['ids'], mode: ['mode'], unassigned: [], moved: ['yes'], pod: ['yes'], chase: [], note: ['text'], assign: ['who'], close: ['reason'], brief: [], tell_client: [] };
const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const only = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k));
const str = (v: unknown, n: number): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= n;
const list = (v: unknown, n: number): v is unknown[] => Array.isArray(v) && v.length > 0 && v.length <= n && new Set(v).size === v.length;
export function checkErrors(c: unknown): string[] {
  if (!plain(c) || typeof c.kind !== 'string' || !Object.hasOwn(CHECK_LABEL, c.kind)) return ['A check is not on the list.'];
  const kind = c.kind as CheckKind;
  if (!only(c, ['kind', ...FIELDS[kind]])) return [`“${CHECK_LABEL[kind]}” has a part missing, or one that is not on the list.`];
  if ((kind === 'open' || kind === 'asked') && !(Number.isInteger(c.hours) && (c.hours as number) >= 1 && (c.hours as number) <= MAX.hours)) return [`“${CHECK_LABEL[kind]}” needs whole hours from 1 to ${MAX.hours}.`];
  if (kind === 'severity' && !SEVERITIES.includes(c.atLeast as Severity)) return ['Choose a severity.'];
  if ((kind === 'client' || kind === 'carrier') && !(list(c.ids, MAX.ids) && c.ids.every((x) => str(x, 60)))) return [`“${CHECK_LABEL[kind]}” needs 1 to ${MAX.ids} names.`];
  if (kind === 'mode' && !LEG_MODES.includes(c.mode as Mode)) return ['Choose how the leg travels.'];
  if ((kind === 'moved' || kind === 'pod') && typeof c.yes !== 'boolean') return [`“${CHECK_LABEL[kind]}” is yes or no.`];
  return [];
}
export function actionErrors(a: unknown): string[] {
  if (!plain(a) || typeof a.kind !== 'string' || !Object.hasOwn(TAUGHT_ACTIONS, a.kind)) return ['An action is not on the list.'];
  const kind = a.kind as ActionKind;
  if (!only(a, ['kind', ...FIELDS[kind]])) return [`“${TAUGHT_ACTIONS[kind].label}” has a part missing, or one that is not on the list.`];
  if (kind === 'note' && !str(a.text, MAX.note)) return [`Write the note, up to ${MAX.note} characters.`];
  if (kind === 'assign' && !str(a.who, 120)) return ['Choose a colleague.'];
  if (kind === 'close' && !REASONS.includes(a.reason as ResolutionCode)) return ['Choose the reason for closing.'];
  return [];
}
/** What is wrong with a routine, in words for the person building it; empty when it holds only what the lists allow. */
export function routineErrors(r: unknown): string[] {
  if (!plain(r) || !only(r, ['name', 'words', 'on', 'steps'])) return ['A routine is a name, a description, what starts it and its steps, and nothing else.'];
  const out: string[] = [];
  if (!str(r.name, MAX.name)) out.push(`Give it a name, up to ${MAX.name} characters.`);
  if (typeof r.words !== 'string' || r.words.length > MAX.words) out.push(`The description may be up to ${MAX.words} characters.`);
  if (!list(r.on, MAX.on) || !r.on.every((x) => TRIGGERS.includes(x as Trigger))) out.push(`Choose 1 to ${MAX.on} kinds of exception that start it.`);
  if (!Array.isArray(r.steps) || !r.steps.length || r.steps.length > MAX.steps) return [...out, `Add 1 to ${MAX.steps} steps.`];
  r.steps.forEach((s: unknown, i) => {
    const say = (e: string) => out.push(`Step ${i + 1}: ${e}`);
    if (!plain(s) || !only(s, ['checks', 'action']) || !Array.isArray(s.checks)) return void say('it is checks and one action, and nothing else.');
    if (s.checks.length > MAX.checks) say(`up to ${MAX.checks} checks.`);
    if (new Set(s.checks.map((c) => (plain(c) ? c.kind : c))).size !== s.checks.length) say('the same check is there twice.');
    s.checks.forEach((c) => checkErrors(c).forEach(say));
    const bad = actionErrors(s.action);
    bad.forEach(say);
    if (!bad.length && LAST_ONLY.has((s.action as Action).kind) && i < (r.steps as unknown[]).length - 1) say(`“${TAUGHT_ACTIONS[(s.action as Action).kind].label}” ends a routine, so it must be the last step.`);
  });
  return out;
}

// ---------- which desk, and its id ----------
/** The desks a routine can join, all in the ops room's team already. */
export const TAUGHT_DESKS = ['carrier', 'comms', 'customs', 'lead'] as const satisfies readonly AgentId[];
/** The desk whose work it is: customs by its trigger, then whoever deals with the people its first step is about. */
export function deskFor(r: Pick<Routine, 'on' | 'steps'>): (typeof TAUGHT_DESKS)[number] {
  if (r.on.every((x) => x === 'CUSTOMS_DWELL' || x === 'DOC_MISMATCH')) return 'customs';
  const first = r.steps[0]?.action.kind;
  return first === 'chase' ? 'carrier' : first === 'tell_client' ? 'comms' : 'lead';
}
const ID = new RegExp(`^(${TAUGHT_DESKS.join('|')})\\.taught-[a-z0-9]{6,40}$`);
export const isTaughtId = (id: unknown): id is TaughtId => typeof id === 'string' && ID.test(id);
/** The same text whatever order a store gave the fields back in. */
export const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (plain(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
export const taughtId = (r: Routine, by: string, at: number): TaughtId => `${deskFor(r)}.taught-${hash(stable([r, by, at]))}`;

const infos = new Map<string, DutyInfo>();
/** What any taught routine is and may do. Its own name and steps are only for screens (`projectRoutines`). */
function infoFor(id: TaughtId): DutyInfo {
  const was = infos.get(id);
  if (was) return was;
  const x: DutyInfo = {
    id,
    agent: id.slice(0, id.indexOf('.')) as AgentId,
    name: 'Taught routine',
    purpose: 'A routine a colleague taught, made of checks and actions from a fixed list.',
    may: ['Draft a chase to the carrier', 'Give an exception to a colleague', 'Propose a note, or closing the exception, for a person to approve', 'Hand it to a person'],
    mayNot: ['Do anything that is not on the list', 'Send a message', 'Contact a client', 'Spend money', 'Change a limit or its own steps'],
    issue: 1190,
    actions: TAUGHT_ACTIONS,
    load: () => import('./taught').then((m) => m.taughtModule(id)),
  };
  infos.set(id, x);
  return x;
}
/** The registry's list, answering for taught routines too. They are looked up, never listed: `Object.keys` gives the
 *  duties in code, and `projectRoutines` those a team has taught. */
export const withTaught = (listed: Record<DutyId, DutyInfo>): Record<DutyId, DutyInfo> =>
  new Proxy(listed, {
    get: (t, k) => (isTaughtId(k) ? infoFor(k) : Reflect.get(t, k)),
    has: (t, k) => isTaughtId(k) || Reflect.has(t, k),
    getOwnPropertyDescriptor: (t, k) => (isTaughtId(k) ? { value: infoFor(k), configurable: true, enumerable: false, writable: false } : Reflect.getOwnPropertyDescriptor(t, k)),
  });

// ---------- events ----------
/** The test on past cases, as it stood when the routine was started. */
export interface Tested {
  /** past cases of its kind that a person closed, newest first, up to a cap */
  cases: number;
  /** of those, how many could be replayed: the rest lack something a check needs */
  replayed: number;
  /** replayed cases in which it would have done something */
  acted: number;
  /** of those, how many in which people did everything it would have done */
  same: number;
  simulated: boolean;
}
export type RoutineEvent =
  /** a routine taught: only what the lists allow, its test on past cases, and the routine it replaces */
  | { type: 'ROUTINE_TAUGHT'; duty: TaughtId; routine: Routine; tested: Tested; replaces?: TaughtId }
  /** taken out of use for good; teaching it again starts a new one in shadow */
  | { type: 'ROUTINE_RETIRED'; duty: TaughtId };
export const ROUTINE_EVENT_FAMILY: Record<RoutineEvent['type'], FamilyId> = { ROUTINE_TAUGHT: 'automation', ROUTINE_RETIRED: 'automation' };
export const ROUTINE_EVENT_TYPES = Object.keys(ROUTINE_EVENT_FAMILY) as RoutineEvent['type'][];
export interface TaughtRoutine {
  id: TaughtId;
  routine: Routine;
  tested: Tested;
  by: string;
  at: number;
  retired?: { by: string; at: number; replacedBy?: TaughtId };
}
/** Every routine taught, oldest first. One that does not pass the lists is not read at all, however it got into the log. */
export function projectRoutines(events: Iterable<KernelEvent>): Map<TaughtId, TaughtRoutine> {
  const out = new Map<TaughtId, TaughtRoutine>();
  for (const e of events) {
    if (e.type === 'ROUTINE_TAUGHT') {
      if (out.has(e.duty) || routineErrors(e.routine).length || e.duty !== taughtId(e.routine, e.actor, e.recordedAt)) continue;
      out.set(e.duty, { id: e.duty, routine: e.routine, tested: e.tested, by: e.actor, at: e.recordedAt });
      const old = e.replaces && out.get(e.replaces);
      if (old && !old.retired) old.retired = { by: e.actor, at: e.recordedAt, replacedBy: e.duty };
    } else if (e.type === 'ROUTINE_RETIRED') {
      const r = out.get(e.duty);
      if (r && !r.retired) r.retired = { by: e.actor, at: e.recordedAt };
    }
  }
  return out;
}
/** The routines a round runs: those in use, and one taken out of use until what it had waiting is withdrawn. */
export const taughtToRun = (events: Iterable<KernelEvent>, book: AgentBook): TaughtId[] => [...projectRoutines(events).values()].filter((r) => !r.retired || [...book.proposals.values()].some((p) => p.duty === r.id && p.status === 'waiting')).map((r) => r.id);
/** Whether `put` must ask `guardTaught`: a routine's own event, or a setting on a taught routine. */
export const isTaughtDoc = (events: readonly (KernelEvent | undefined)[]) =>
  events.some((e) => !!e && (e.type === 'ROUTINE_TAUGHT' || e.type === 'ROUTINE_RETIRED' || ((e.type === 'AGENT_MODE_SET' || e.type === 'AGENT_LIMITS_SET') && isTaughtId(e.duty))));
