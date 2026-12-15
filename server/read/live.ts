// Reading a team's live workspace on a server (groundwork for #12 portals, #23 the MCP connector and #37
// the BI feed). Not served by any route yet; where it runs is the owner's decision on #11.
//
// Two rules this file enforces so the routes built on it need not:
//   - Only the live workspace is ever read (`ws: 'live'`): practice data must never reach a client, a
//     BI tool or an assistant presented as real (CLAUDE.md rules 6 and 8).
//   - Team settings (places, carriers, clients the team added; SLA changes) live in module state inside
//     the kernel (`applyReference`, `applySla`). Both rebuild from the defaults, so a server may use them
//     only inside one synchronous block per request: apply, project, read, put the defaults back. A
//     server worker serves many teams from one module, and anything awaited in between could let one
//     team's settings leak into another's answer. `withLiveTeam` takes care of this and refuses an async reader.
import { flatten, project } from '../../src/kernel/projector';
import { inWorkspace, projectReference } from '../../src/kernel/work';
import { applyReference } from '../../src/kernel/ref';
import { applySla } from '../../src/kernel/sla';
import type { RawDoc } from '../../src/kernel/store';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

export interface LiveTeam {
  /** live-workspace events only, oldest first */
  events: KernelEvent[];
  shipments: Map<string, ShipmentState>;
  now: number;
}

const NO_CUSTOM = { clients: [], parties: [], locations: [] };

/** Project a team's live workspace and hand it to `read`, synchronously. The kernel's reference lists and
 *  SLA thresholds hold this team's settings only while `read` runs. */
export function withLiveTeam<T>(docs: RawDoc[], now: number, read: (team: LiveTeam) => T): T {
  const events = flatten(docs).filter((e) => inWorkspace(e, 'live') && !SHARED_ONLY.has(e.type));
  try {
    applyReference(projectReference(events), false); // a live workspace lists only the clients the team added
    applySla(events);
    const out = read({ events, shipments: project(events, now), now });
    if (out && typeof (out as { then?: unknown }).then === 'function') throw new Error('withLiveTeam: the reader must be synchronous');
    return out;
  } finally {
    applyReference(NO_CUSTOM, true);
    applySla([]);
  }
}
// Evolution's module events are shared by both workspaces in the app; they are code, not business data,
// and have no place in anything read from outside.
const SHARED_ONLY = new Set(['MODULE_PROPOSED', 'MODULE_EVALUATED', 'MODULE_PROMOTED', 'MODULE_REJECTED', 'MODULE_ROLLED_BACK', 'WATCH_CLOSED', 'STRATEGY_PROPOSED', 'STRATEGY_ADOPTED']);

export interface SupabaseRead {
  url: string;
  publishableKey: string;
}

/** A team's event documents, read with the caller's own sign-in, so row-level security decides what they
 *  may see. Pages through PostgREST's row limit (1,000 by default on hosted projects). */
export async function loadTeamDocs(sb: SupabaseRead, token: string, teamId: string, page = 1000): Promise<RawDoc[]> {
  const out: RawDoc[] = [];
  for (let from = 0; ; from += page) {
    const r = await fetch(`${sb.url}/rest/v1/docs?select=id,data&collection=eq.events&team_id=eq.${encodeURIComponent(teamId)}&order=id`, {
      headers: { apikey: sb.publishableKey, authorization: `Bearer ${token}`, range: `${from}-${from + page - 1}`, 'range-unit': 'items' },
    });
    if (!r.ok && r.status !== 206) throw new Error(`docs ${r.status}`);
    const rows = (await r.json()) as { id: string; data: Record<string, unknown> }[];
    for (const x of rows) out.push({ id: x.id, data: x.data } as RawDoc);
    if (rows.length < page) return out;
  }
}
