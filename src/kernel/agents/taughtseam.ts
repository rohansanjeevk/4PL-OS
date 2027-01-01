// The light seam for routines a person teaches (#1190, #2123): what the first screen needs to answer
// for a taught routine's id and actions, and to tell whether a write is a routine's own. The fixed
// lists a routine is made of, their validation and the projection are in taughtlist.ts, which only
// the agents screens and the routine's own module load; importing it from the kernel or the registry
// dragged all of that into the /?try first download.
import type { KernelEvent } from '../types';
import type { AgentId } from '../ops';
import type { ActionInfo, DutyId, DutyInfo, TaughtId } from './contract';
import type { ActionKind } from './taughtlist';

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
export const TAUGHT_DESKS = ['carrier', 'comms', 'customs', 'lead'] as const satisfies readonly AgentId[];
const ID = new RegExp(`^(${TAUGHT_DESKS.join('|')})\\.taught-[a-z0-9]{6,40}$`);
export const isTaughtId = (id: unknown): id is TaughtId => typeof id === 'string' && ID.test(id);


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

/** Whether `put` must ask `guardTaught`: a routine's own event, or a setting on a taught routine. */
export const isTaughtDoc = (events: readonly (KernelEvent | undefined)[]) =>
  events.some((e) => !!e && (e.type === 'ROUTINE_TAUGHT' || e.type === 'ROUTINE_RETIRED' || ((e.type === 'AGENT_MODE_SET' || e.type === 'AGENT_LIMITS_SET') && isTaughtId(e.duty))));
