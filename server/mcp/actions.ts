// The MCP tools that act (#412): the same events a person's click writes, through the same rules. The caller is the
// signed-in person, and the events are written with their own token, so row-level security refuses anyone who may
// not write (a viewer, a client user) even if the check here were wrong. Only the live workspace is touched (rule 6).
//   - acknowledge_exception, assign_exception, comment_on_exception: EXC_ACK, EXC_ASSIGN, EXC_COMMENT, as in kernel.tsx.
//   - propose_ops_plan: the ops room by its rules (no Claude) for the incident behind a shipment, saved as OPS_PLAN.
//     Moves are then ordered alone only where the ops room would order them: the admin's limits in the log and the
//     kinds that have earned it (`withinLimits`, `decisionEvents` with auto, kernel/ops.ts). Everything else, and every
//     client notice, waits for a person (rule 4); the tool says so and never approves.
// Every acting call is logged as AGENT_CALL with actor `agent:<user id>`: the tool, its arguments, and what came of it.
import { acceptance, decidedMoves } from '../../src/kernel/overrides';
import { earnedKinds, projectBars, standings } from '../../src/kernel/autonomy';
import { evtId } from '../../src/kernel/ids';
import { projectReviews } from '../../src/kernel/review';
import { sharedLeft } from '../../src/kernel/sharedlimit';
import { convene, DEFAULT_LIMITS, decisionEvents, projectLimits, projectPlans, spentAlone, withinLimits } from '../../src/kernel/ops';
import { project } from '../../src/kernel/projector';
import { computeRadar, ObsIndex, radarHits, radarRaisedAt, type Incident } from '../../src/kernel/radar';
import { deriveExceptions } from '../../src/kernel/rules';
import type { RawDoc } from '../../src/kernel/store';
import { DEFAULT_COST, fitSteps } from '../../src/kernel/twin';
import type { ExceptionState, KernelEvent, ShipmentState } from '../../src/kernel/types';
import { archivedEvents, holdTeam, liveEvents, releaseTeam } from '../read/live';
import { teamBook } from '../../src/kernel/feed';
import type { Caller, ToolDef } from './tools';



const ACT = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
export const ACTIONS: (Omit<ToolDef, 'annotations'> & { annotations: typeof ACT })[] = [
  {
    name: 'acknowledge_exception',
    title: 'Acknowledge an exception',
    description: 'Acknowledge an open exception on a live shipment, as you would in the app. Contributors and admins only.',
    inputSchema: { type: 'object', properties: { exception_id: { type: 'string', description: 'The exception id, from list_exceptions', minLength: 3, maxLength: 200 } }, required: ['exception_id'], additionalProperties: false },
    annotations: ACT,
  },
  {
    name: 'assign_exception',
    title: 'Assign an exception',
    description: 'Assign an open exception to yourself or to another member of the team. Contributors and admins only.',
    inputSchema: { type: 'object', properties: { exception_id: { type: 'string', minLength: 3, maxLength: 200 }, to: { type: 'string', description: '"me", or the user id of a team member', minLength: 2, maxLength: 64 } }, required: ['exception_id', 'to'], additionalProperties: false },
    annotations: ACT,
  },
  {
    name: 'comment_on_exception',
    title: 'Comment on an exception',
    description: 'Add a note to an exception, seen by the team in the app. Contributors and admins only.',
    inputSchema: { type: 'object', properties: { exception_id: { type: 'string', minLength: 3, maxLength: 200 }, text: { type: 'string', minLength: 1, maxLength: 2000 } }, required: ['exception_id', 'text'], additionalProperties: false },
    annotations: { ...ACT, idempotentHint: false } as unknown as typeof ACT,
  },
  {
    name: 'propose_ops_plan',
    title: 'Propose an ops plan',
    description:
      "Run the ops room by its rules for the disruption affecting a live shipment and save the plan. Moves are ordered without a person only where the team's admin-set limits and earned autonomy allow, exactly as in the app; everything else and every client notice waits for a person to approve. Contributors and admins only.",
    inputSchema: { type: 'object', properties: { shipment: { type: 'string', description: 'A reference or id of a shipment caught in the disruption', minLength: 1, maxLength: 80 } }, required: ['shipment'], additionalProperties: false },
    annotations: { ...ACT, idempotentHint: false } as unknown as typeof ACT,
  },
];
export const isAction = (name: string) => ACTIONS.some((a) => a.name === name);

export class Refused extends Error {}

/** What an acting tool wrote and what to tell the caller. */
export interface Acted {
  events: KernelEvent[];
  text: string;
}

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const live = <T extends object>(e: T) => ({ ...e, ws: 'live' }) as unknown as KernelEvent;

/** Works out what an acting tool writes, from the team's documents. Synchronous inside the team's settings. */
export function act(name: string, args: Record<string, unknown>, caller: Caller, user: string, members: string[], docs: RawDoc[], archive: RawDoc[], now: number): Acted {
  if (caller.kind !== 'team') throw new Refused('A client user cannot act in the team’s workspace.');
  if (caller.role === 'viewer') throw new Refused('Viewers can read but not change anything. Ask an admin to make you a contributor.');
  const events = liveEvents(docs);
  holdTeam(`mcp-act:${caller.team}`, events);
  try {
    const shipments = project(events, now);
    const old = project(archivedEvents(archive), now);
    const book = teamBook(events, shipments, old, now);
    const t = now;
    const base = (sid: string, agg: string) => ({ aggregateId: agg, shipmentId: sid, occurredAt: t, recordedAt: t, source: 'manual' as const, actor: user });
    const exc = (): ExceptionState => {
      const id = str(args.exception_id);
      const x = book.exceptions.find((e) => e.id === id);
      if (!x) throw new Refused(`No exception ${id} on a live shipment. list_exceptions gives the ids.`);
      if (x.state === 'resolved' || x.state === 'cleared') throw new Refused(`Exception ${id} is already ${x.state}.`);
      return x;
    };
    const refOf = (sid: string) => shipments.get(sid)?.plan.ref || sid;

    if (name === 'acknowledge_exception') {
      const x = exc();
      if (x.state === 'acknowledged') return { events: [], text: `${x.title} on ${refOf(x.shipmentId)} was already acknowledged.` };
      return { events: [live({ ...base(x.shipmentId, x.id), id: evtId('manual', x.id, 'ACK', user), type: 'EXC_ACK', exceptionId: x.id })], text: `Acknowledged: ${x.title} on ${refOf(x.shipmentId)}.` };
    }
    if (name === 'assign_exception') {
      const x = exc();
      const to = str(args.to, 64) === 'me' ? user : str(args.to, 64);
      if (!members.includes(to)) throw new Refused('Assign to "me" or to the user id of a member of this team.');
      if (x.assignee === to) return { events: [], text: `${x.title} on ${refOf(x.shipmentId)} is already assigned there.` };
      return { events: [live({ ...base(x.shipmentId, x.id), id: evtId('manual', x.id, 'ASSIGN', to, t), type: 'EXC_ASSIGN', exceptionId: x.id, assignee: to })], text: `Assigned ${x.title} on ${refOf(x.shipmentId)} to ${to === user ? 'you' : to}.` };
    }
    if (name === 'comment_on_exception') {
      const x = exc();
      const text = str(args.text, 2000);
      if (!text) throw new Refused('Write the comment.');
      return { events: [live({ ...base(x.shipmentId, x.id), id: evtId('manual', x.id, 'C', user, t), type: 'EXC_COMMENT', exceptionId: x.id, text })], text: `Comment added to ${x.title} on ${refOf(x.shipmentId)}.` };
    }

    throw new Refused(`There is no acting tool called ${name}.`);
  } finally {
    releaseTeam();
  }
}

/** propose_ops_plan, which awaits the ops room: convened by its rules, saved, then ordered alone within limits. The
 *  caller holds the server's lock (mcp.ts `serial`), since the team's settings stay held across the room's awaits. */
export async function proposePlan(caller: Caller, user: string, docs: RawDoc[], archive: RawDoc[], ref: string, now: number, appUrl: string): Promise<Acted> {
  if (caller.kind !== 'team') throw new Refused('A client user cannot act in the team’s workspace.');
  if (caller.role === 'viewer') throw new Refused('Viewers can read but not change anything. Ask an admin to make you a contributor.');
  const events = liveEvents(docs);
  holdTeam(`mcp-plan:${caller.team}`, events);
  try {
    const shipments = project(events, now);
    const old = project(archivedEvents(archive), now);
    const q = ref.trim().toLowerCase();
    const s = [...shipments.values()].find((x) => x.id.toLowerCase() === q || (x.plan.ref ?? '').toLowerCase() === q);
    if (!s) throw new Refused(`No live shipment has the reference or id "${ref.trim()}".`);
    const refOf = (sid: string) => shipments.get(sid)?.plan.ref || sid;
    const radar = computeRadar(new ObsIndex([...shipments.values(), ...old.values()]), [...shipments.values()], now);
    const inc = radar.incidents.find((i) => i.affected.some((a) => a.sid === s.id));
    if (!inc) return { events: [], text: `The radar sees no disruption affecting ${refOf(s.id)} right now, so there is nothing for the ops room to plan.` };
    return await draftAndAct(inc, radar.incidents, radarHits(radar, radarRaisedAt(events), now), shipments, old, events, user, now, appUrl);
  } finally {
    releaseTeam();
  }
}

/** The ops room for one incident, by its rules: the plan saved, then moves ordered alone only within the admin's
 *  limits and earned kinds, as the app's ops room does. Call it with the team's settings held. */
export async function draftAndAct(inc: Incident, incidents: Incident[], hits: ReturnType<typeof radarHits>, shipments: Map<string, ShipmentState>, old: Map<string, ShipmentState>, events: KernelEvent[], user: string, now: number, appUrl: string): Promise<Acted> {
  const exceptions = deriveExceptions(shipments, events, now, Infinity, hits);
  const plans = projectPlans(events);
  const limits = projectLimits(events);
  const acc = acceptance(decidedMoves(plans, events));
  // by its rules only: Claude is not called from here, so no budget is spent
  const plan = await convene({ incident: inc, incidents, own: shipments as Map<string, ShipmentState>, exceptions, model: fitSteps([...shipments.values(), ...old.values()], now), cost: DEFAULT_COST, budgetInr: limits.perIncidentInr || DEFAULT_LIMITS.perIncidentInr, acceptance: acc, me: user, ask: null }, () => {});
  const saved = live({ id: evtId('ops', plan.id), aggregateId: plan.id, shipmentId: '_ops', type: 'OPS_PLAN', plan: JSON.parse(JSON.stringify(plan)), occurredAt: now, recordedAt: now, source: 'system', actor: user });
  const out: KernelEvent[] = [saved];
  const earned = earnedKinds(standings(acc, projectReviews(events).values(), projectBars(events)));
  const spentInr = spentAlone(events, now);
  const sharedLeftInr = sharedLeft(events, now); // of the limit all agents share (#1459)
  const alone = withinLimits(plan, limits, earned, spentInr, sharedLeftInr);
  let ordered = 0;
  if (alone.length) {
    const d = decisionEvents(projectPlans([saved])[0], alone, shipments, exceptions, user, true, now, { limits, earned, spentInr, sharedLeftInr });
    out.push(...d.events.map((e) => live(e)));
    ordered = d.moves;
  }
  const waiting = plan.actions.length - ordered; // a move the Checker held back waits too, not only one outside the limits
  const link = `${appUrl.replace(/\/+$/, '')}/#ops`;
  return {
    events: out,
    text: [
      `Ops plan ${plan.ref} drafted by the ops room's rules for ${inc.title}: ${plan.summary}`,
      ordered ? `${ordered} move${ordered === 1 ? '' : 's'} ordered without a person, within the limits an admin set.` : 'No move was ordered without a person.',
      waiting > 0 ? `${waiting} move${waiting === 1 ? '' : 's'} waiting for a person to approve.` : null,
      plan.notices.length ? `${plan.notices.length} client notice${plan.notices.length === 1 ? '' : 's'} drafted, waiting for a person: nothing is sent to a client from here.` : null,
      `Open it in the ops room: ${link}`,
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

/** The log entry for one acting call. */
export function agentCall(user: string, tool: string, args: Record<string, unknown>, ok: boolean, result: string, now: number): KernelEvent {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) clean[k] = typeof v === 'string' ? v.slice(0, 300) : typeof v === 'number' || typeof v === 'boolean' ? v : null;
  return live({ id: evtId('agent', user, tool, now, JSON.stringify(clean)), aggregateId: `agent:${user}`, shipmentId: '_team', type: 'AGENT_CALL', tool, args: clean, ok, result: result.slice(0, 1000), occurredAt: now, recordedAt: now, source: 'manual', actor: `agent:${user}` });
}
