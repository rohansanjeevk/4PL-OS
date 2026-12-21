// The read-only tools of the MCP connector (#23). Each answers from what the caller may see, worked out on the server:
//   - a team member: the team's live workspace (shipments and exceptions, from the same book the analytics feed uses);
//   - a client portal user: their own client's copy of the log (client_events), with no exceptions, carriers or money.
// No tool shows money (rule 11 keeps margin internal; an assistant's answers travel). Only the live workspace is read,
// so no practice data is presented as real (rules 6, 8). Expected times are forecasts and say so (rule 7). Every
// figure comes from the app's own definitions: arrival from `trackingView`, the week's measures from the feed's
// measures table (`metrics.ts`, rule 9).
import { buildFeed, clientBook, teamBook, type Book, type FeedScope } from '../../src/kernel/feed';
import { trackingView } from '../../src/kernel/client';
import { project } from '../../src/kernel/projector';
import { CLIENT, MILESTONE_LABEL } from '../../src/kernel/ref';
import type { RawDoc } from '../../src/kernel/store';
import type { ExceptionState, KernelEvent, Severity, ShipmentState } from '../../src/kernel/types';
import { archivedEvents, holdTeam, releaseTeam, withLiveTeam } from '../read/live';

export type Caller = { kind: 'team'; team: string; role: 'viewer' | 'contributor' | 'admin' } | { kind: 'client'; team: string; clientId: string };

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
  annotations: { readOnlyHint: true; openWorldHint: false };
}

const RO = { readOnlyHint: true, openWorldHint: false } as const;
const SEVERITIES: Severity[] = ['low', 'medium', 'high', 'critical'];
export const TOOLS: ToolDef[] = [
  {
    name: 'find_shipment',
    title: 'Find a shipment',
    description: 'Find shipments in the live workspace by reference, id, purchase order, place or client name. Returns each match with its route, status, planned delivery and expected delivery (a forecast).',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'A shipment reference, id, purchase order, place or client name', minLength: 1, maxLength: 80 } }, required: ['query'], additionalProperties: false },
    annotations: RO,
  },
  {
    name: 'list_exceptions',
    title: 'List open exceptions',
    description: "Open and acknowledged exceptions on the team's live shipments, most severe first. For team members only; a client user is told exceptions are the team's work.",
    inputSchema: { type: 'object', properties: { client: { type: 'string', description: 'Only this client (id or name)' }, severity: { type: 'string', enum: SEVERITIES, description: 'Only this severity or worse' }, limit: { type: 'integer', minimum: 1, maximum: 50, description: 'How many, default 20' } }, additionalProperties: false },
    annotations: RO,
  },
  {
    name: 'forecast_delivery',
    title: 'Forecast a delivery',
    description: "When one shipment is expected to be delivered, against its plan. The expected time is the app's forecast, not a promise; a delivered shipment shows its actual time.",
    inputSchema: { type: 'object', properties: { shipment: { type: 'string', description: 'The shipment reference or id', minLength: 1, maxLength: 80 } }, required: ['shipment'], additionalProperties: false },
    annotations: RO,
  },
  {
    name: 'client_week',
    title: "Summarise a client's week",
    description: "A client's last seven days in the live workspace: shipments delivered, on time and lead time by the app's own definitions with their ranges, plus what is in transit. A client user always gets their own client.",
    inputSchema: { type: 'object', properties: { client: { type: 'string', description: 'The client id or name (team members only)' } }, additionalProperties: false },
    annotations: RO,
  },
];

/** What the server read for the caller: the team's documents, or the client's copy. */
export type Data = { kind: 'team'; docs: RawDoc[]; archive: RawDoc[] } | { kind: 'client'; events: KernelEvent[] };

export class ToolError extends Error {}

const D = 864e5;
const when = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const span = (h: number) => (Math.abs(h) >= 48 ? `${(Math.abs(h) / 24).toFixed(1)} days` : `${Math.round(Math.abs(h))} hours`);
const versus = (h: number) => (Math.abs(h) < 1 ? 'on plan' : `${span(h)} ${h > 0 ? 'late' : 'early'} against plan`);
const refOf = (s: ShipmentState) => s.plan.ref || s.id;
const clientLabel = (id: string) => CLIENT[id]?.name ?? id;

/** A client named by id, name or short name; null when none matches. */
function clientId(q: string): string | null {
  const t = q.trim().toLowerCase();
  const c = Object.values(CLIENT).find((x) => x.id.toLowerCase() === t || x.name.toLowerCase() === t || (x.short ?? '').toLowerCase() === t);
  return c?.id ?? (Object.values(CLIENT).find((x) => x.name.toLowerCase().includes(t))?.id ?? null);
}

function line(s: ShipmentState, caller: Caller, open: number | null): string {
  const r = trackingView([s], s.plan.clientId)[0];
  const done = s.legs.flatMap((l) => l.milestones).filter((m) => m.act != null).sort((a, b) => b.act! - a.act!)[0];
  return [
    refOf(s),
    caller.kind === 'team' ? clientLabel(s.plan.clientId) : null,
    `${r.from} to ${r.to}`,
    r.mode,
    r.delivered ? 'delivered' : s.status.toLowerCase(),
    `planned delivery ${when(r.plannedDelivery)}`,
    r.delivered ? `delivered ${when(r.expectedDelivery)}, ${versus(r.lateH)}` : `expected ${when(r.expectedDelivery)} (forecast), ${versus(r.lateH)}`,
    done ? `latest step: ${MILESTONE_LABEL[done.code] ?? done.code}, ${when(done.act!)}` : 'not started',
    open ? `${open} open exception${open === 1 ? '' : 's'}` : null,
  ]
    .filter(Boolean)
    .join(' | ');
}

function find(ships: ShipmentState[], q: string): ShipmentState[] {
  const t = q.trim().toLowerCase();
  const exact = ships.filter((s) => s.id.toLowerCase() === t || (s.plan.ref ?? '').toLowerCase() === t);
  if (exact.length) return exact;
  const cid = clientId(q);
  return ships.filter((s) => {
    const hay = [s.id, s.plan.ref, ...Object.values(s.plan.refs ?? {}), ...(s.plan.lines ?? []).map((l) => l.po), ...s.legs.flatMap((l) => [l.from, l.to])].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(t) || (cid != null && s.plan.clientId === cid);
  });
}

const openExc = (xs: ExceptionState[]) => xs.filter((x) => x.state === 'open' || x.state === 'acknowledged');
const rank = (s: Severity) => SEVERITIES.indexOf(s);

/** Runs one tool for a caller on what was read. Synchronous, so a team's settings are held for exactly this call. */
export function runTool(name: string, args: Record<string, unknown>, caller: Caller, data: Data, now: number): string {
  const str = (k: string) => (typeof args[k] === 'string' ? (args[k] as string).trim().slice(0, 80) : '');
  if (!TOOLS.some((t) => t.name === name)) throw new ToolError(`There is no tool called ${name}.`);
  if (name === 'list_exceptions' && caller.kind === 'client') return "Exceptions are your logistics team's working list and are not shared here. Ask about a shipment instead, or ask your account manager.";

  const answer = (book: Book): string => {
    const ships = [...book.shipments.values()].sort((a, b) => b.lastEventAt - a.lastEventAt);
    const excBy = new Map<string, number>();
    if (caller.kind === 'team') for (const x of openExc(book.exceptions)) excBy.set(x.shipmentId, (excBy.get(x.shipmentId) ?? 0) + 1);
    const ln = (s: ShipmentState) => line(s, caller, caller.kind === 'team' ? (excBy.get(s.id) ?? 0) : null);

    if (name === 'find_shipment') {
      const q = str('query');
      if (!q) throw new ToolError('Say what to look for.');
      const hits = find(ships, q);
      if (!hits.length) return `No live shipment matches "${q}".`;
      return `${hits.length} live shipment${hits.length === 1 ? '' : 's'} match${hits.length === 1 ? 'es' : ''} "${q}"${hits.length > 10 ? ', the 10 most recent' : ''}:\n${hits.slice(0, 10).map(ln).join('\n')}`;
    }
    if (name === 'forecast_delivery') {
      const q = str('shipment');
      const s = ships.find((x) => x.id.toLowerCase() === q.toLowerCase() || (x.plan.ref ?? '').toLowerCase() === q.toLowerCase());
      if (!s) return `No live shipment has the reference or id "${q}".`;
      const r = trackingView([s], s.plan.clientId)[0];
      if (r.delivered) return `${refOf(s)} was delivered ${when(r.expectedDelivery)}, ${versus(r.lateH)} (planned ${when(r.plannedDelivery)}).`;
      return `${refOf(s)} is expected to be delivered ${when(r.expectedDelivery)}, ${versus(r.lateH)} (planned ${when(r.plannedDelivery)}). This is the app's forecast from the latest events, not a promise.\n${ln(s)}`;
    }
    if (name === 'list_exceptions') {
      let xs = openExc(book.exceptions);
      const c = str('client');
      if (c) {
        const id = clientId(c);
        if (!id) return `No client matches "${c}".`;
        xs = xs.filter((x) => book.shipments.get(x.shipmentId)?.plan.clientId === id);
      }
      const sev = str('severity') as Severity;
      if (sev && SEVERITIES.includes(sev)) xs = xs.filter((x) => rank(x.severity) >= rank(sev));
      const limit = Number.isInteger(args.limit) ? Math.min(50, Math.max(1, args.limit as number)) : 20;
      xs.sort((a, b) => rank(b.severity) - rank(a.severity) || a.resolveDueAt - b.resolveDueAt);
      if (!xs.length) return 'No open exceptions match.';
      return `${xs.length} open exception${xs.length === 1 ? '' : 's'}${xs.length > limit ? `, the first ${limit}` : ''}:\n${xs
        .slice(0, limit)
        .map((x) => {
          const s = book.shipments.get(x.shipmentId);
          return [`${x.severity}`, s ? refOf(s) : x.shipmentId, s ? clientLabel(s.plan.clientId) : null, x.title, x.state, `opened ${when(x.openedAt)}`, `resolve by ${when(x.resolveDueAt)}`, x.assignee ? 'assigned' : 'unassigned', `id ${x.id}`].filter(Boolean).join(' | ');
        })
        .join('\n')}`;
    }
    // client_week
    const id = caller.kind === 'client' ? caller.clientId : str('client') ? clientId(str('client')) : null;
    if (!id) return caller.kind === 'team' ? 'Name the client, by id or name.' : 'No client.';
    const scope: FeedScope = caller.kind === 'client' ? { kind: 'client', clientId: id } : { kind: 'team', money: false };
    const feed = buildFeed(book, { from: now - 7 * D, to: now, now, scope, client: caller.kind === 'team' ? id : undefined });
    const rows = (feed.tables.measures?.rows ?? []).filter((r) => r.period === 'all');
    const figs = rows
      .filter((r) => r.value != null)
      .map((r) => {
        const isRate = (feed.tables.definitions?.rows ?? []).find((d) => d.measure_id === r.measure_id)?.kind === 'rate';
        const f = (v: unknown) => (typeof v !== 'number' ? '' : isRate ? `${Math.round(v * 100)}%` : `${Math.round(v * 10) / 10}${r.unit ? ` ${r.unit}` : ''}`);
        return `${r.measure}: ${f(r.value)}${r.low != null && r.high != null ? ` (95% range ${f(r.low)} to ${f(r.high)})` : ''}, from ${r.n} shipments${r.estimate ? ', an estimate' : ''}`;
      });
    const moving = ships.filter((s) => s.plan.clientId === id && !s.actualDelivery);
    return [
      `${clientLabel(id)}, ${when(now - 7 * D)} to ${when(now)}, live workspace:`,
      ...(figs.length ? figs : ['Nothing was delivered in these seven days.']),
      `${moving.length} shipment${moving.length === 1 ? '' : 's'} in transit${moving.length ? ':' : '.'}`,
      ...moving.slice(0, 10).map(ln),
    ].join('\n');
  };

  if (data.kind === 'team') {
    if (caller.kind !== 'team') throw new ToolError('Not allowed.');
    const old = archivedEvents(data.archive);
    return withLiveTeam(data.docs, now, (t) => answer(teamBook(t.events, t.shipments, project(old, now), now)));
  }
  if (caller.kind !== 'client') throw new ToolError('Not allowed.');
  // a client's figures rest on the defaults; held so nothing else changes them meanwhile
  holdTeam(`mcp:${caller.team}:${caller.clientId}`, []);
  try {
    return answer(clientBook(data.events, caller.clientId, now));
  } finally {
    releaseTeam();
  }
}
