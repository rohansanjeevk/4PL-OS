// Reading a team's live workspace on a server (groundwork for #12 portals, #23 the MCP connector and #37
// the BI feed). Not served by any route yet; where it runs is the owner's decision on #11.
//
// Two rules this file enforces so the routes built on it need not:
//   - Only the live workspace is ever read (`ws: 'live'`): practice data must never reach a client, a
//     BI tool or an assistant presented as real (CLAUDE.md rules 6 and 8).
//   - Team settings (places, carriers, clients the team added; SLA changes; finance's exchange rates) live in
//     module state inside the kernel (`applyReference`, `applySla`, `setFx`). Both rebuild from the defaults, so a server may use them
//     only inside one synchronous block per request: apply, project, read, put the defaults back. A
//     server worker serves many teams from one module, and anything awaited in between could let one
//     team's settings leak into another's answer. `withLiveTeam` takes care of this and refuses an async reader.
import { flatten, project } from '../../src/kernel/projector';
import { inWorkspace, LIVE_DOC, projectReference } from '../../src/kernel/work';
import { applyReference } from '../../src/kernel/ref';
import { applyLanes } from '../../src/kernel/lanes';
import { applySla } from '../../src/kernel/sla';
import { fxFromEvents, setFx } from '../../src/kernel/orders';
import type { RawDoc } from '../../src/kernel/store';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

export interface LiveTeam {
  /** live-workspace events only, oldest first */
  events: KernelEvent[];
  shipments: Map<string, ShipmentState>;
  now: number;
}

const NO_CUSTOM = { clients: [], parties: [], locations: [], lanes: [] };

/** A team's live-workspace events, oldest first: practice data and Evolution's code events left out. */
export function liveEvents(docs: RawDoc[]): KernelEvent[] {
  return flatten(docs).filter((e) => inWorkspace(e, 'live') && !SHARED_ONLY.has(e.type));
}

// Whose settings the kernel holds right now. Only one team at a time, in one isolate.
let holding: string | null = null;
/** Put one team's settings into the kernel. Pair every call with `releaseTeam()` in a `finally`. The scheduled
 *  worker holds them across awaits (the ops room calls Claude), so it serialises teams itself (server/worker). */
export function holdTeam(owner: string, events: KernelEvent[]) {
  if (holding) throw new Error(`team settings are already held by ${holding}`);
  holding = owner;
  try {
    const ref = projectReference(events);
    applyReference(ref, false); // a live workspace lists only the clients the team added
    applyLanes(ref.lanes, false); // and plans only on the lanes the team defined (#370)
    applySla(events);
    setFx(fxFromEvents(events));
  } catch (e) {
    releaseTeam();
    throw e;
  }
}
export function releaseTeam() {
  applyReference(NO_CUSTOM, true);
  applyLanes([], true);
  applySla([]);
  setFx({});
  holding = null;
}

/** Project a team's live workspace and hand it to `read`, synchronously. The kernel's reference lists and
 *  SLA thresholds hold this team's settings only while `read` runs. */
export function withLiveTeam<T>(docs: RawDoc[], now: number, read: (team: LiveTeam) => T): T {
  const events = liveEvents(docs);
  holdTeam('withLiveTeam', events);
  try {
    const out = read({ events, shipments: project(events, now), now });
    if (out && typeof (out as { then?: unknown }).then === 'function') throw new Error('withLiveTeam: the reader must be synchronous');
    return out;
  } finally {
    releaseTeam();
  }
}
// Evolution's module events are shared by both workspaces in the app; they are code, not business data,
// and have no place in anything read from outside.
const SHARED_ONLY = new Set(['MODULE_PROPOSED', 'MODULE_EVALUATED', 'MODULE_PROMOTED', 'MODULE_REJECTED', 'MODULE_ROLLED_BACK', 'WATCH_CLOSED', 'STRATEGY_PROPOSED', 'STRATEGY_ADOPTED']);

export interface SupabaseRead {
  url: string;
  publishableKey: string;
}

/** The part of a docs query that keeps only live documents, so a server that uses live events alone does not
 *  download the sandbox (simulator batches run to tens of MB; the worker read them every 15 minutes and threw them
 *  away). A live document is one whose id starts `live_` (`eventDocId`, `workspacePath`), or whose event, or first
 *  event of a batch, carries `ws: 'live'`: some database functions (the portal's quote requests and answers) write
 *  live events under other ids, and a batch is written from one workspace. An archive is one shipment, and a live
 *  shipment's events all carry `ws: 'live'`. Callers still filter with `inWorkspace`, so this only narrows the
 *  download. */
export function liveOnly(collection: 'events' | 'archive'): string {
  return collection === 'events' ? `&or=(id.like.${LIVE_DOC}*,data->event->>ws.eq.live,data->events->0->>ws.eq.live)` : '&data->events->0->>ws=eq.live';
}

/** A team's event documents, read with the caller's own sign-in, so row-level security decides what they
 *  may see. Pages through PostgREST's row limit (1,000 by default on hosted projects). */
export async function loadTeamDocs(sb: SupabaseRead, token: string, teamId: string, page = 1000, collection: 'events' | 'archive' = 'events'): Promise<RawDoc[]> {
  const out: RawDoc[] = [];
  for (let from = 0; ; from += page) {
    const r = await fetch(`${sb.url}/rest/v1/docs?select=id,data&collection=eq.${collection}${liveOnly(collection)}&team_id=eq.${encodeURIComponent(teamId)}&order=id`, {
      headers: { apikey: sb.publishableKey, authorization: `Bearer ${token}`, range: `${from}-${from + page - 1}`, 'range-unit': 'items' },
    });
    if (!r.ok && r.status !== 206) throw new Error(`docs ${r.status}`);
    const rows = (await r.json()) as { id: string; data: Record<string, unknown> }[];
    for (const x of rows) out.push({ id: x.id, data: x.data } as RawDoc);
    if (rows.length < page) return out;
  }
}

/** Live events of archived shipments (compacted out of the live views, still in analytics), oldest first. */
export function archivedEvents(docs: RawDoc[]): KernelEvent[] {
  return docs
    .flatMap((d) => (d.data as { events?: KernelEvent[] }).events ?? [])
    .filter((e) => inWorkspace(e, 'live') && !SHARED_ONLY.has(e.type))
    .sort((a, b) => a.recordedAt - b.recordedAt);
}

/** One client's copy of the event log (client_events: live only, built from an allowlist with no money in it),
 *  read with the caller's own sign-in: a portal user reads only their own client, a team member any. */
export async function loadClientEvents(sb: SupabaseRead, token: string, teamId: string, clientId: string, page = 1000): Promise<KernelEvent[]> {
  const out: KernelEvent[] = [];
  for (let from = 0; ; from += page) {
    const r = await fetch(`${sb.url}/rest/v1/client_events?select=data&team_id=eq.${encodeURIComponent(teamId)}&client_id=eq.${encodeURIComponent(clientId)}&order=recorded_at,id`, {
      headers: { apikey: sb.publishableKey, authorization: `Bearer ${token}`, range: `${from}-${from + page - 1}`, 'range-unit': 'items' },
    });
    if (!r.ok && r.status !== 206) throw new Error(`client events ${r.status}`);
    const rows = (await r.json()) as { data: KernelEvent }[];
    for (const x of rows) if (x.data?.ws === 'live') out.push(x.data);
    if (rows.length < page) return out;
  }
}
