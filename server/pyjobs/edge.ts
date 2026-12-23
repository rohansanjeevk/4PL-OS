// The "pyjobs" Edge Function (#448 part two): the nightly Python jobs (.github/workflows/python-jobs.yml) send their
// results here, and a run that passes every check is written as events in the sandbox workspace (kernel/pyjobs.ts
// jobEvents). Sandbox only for now: the jobs run on simulated data and their events say so (rules 6, 8).
//
//   POST /functions/v1/pyjobs   header x-job-secret: PYJOBS_SECRET; body { input: { now, workspace, series }, results }
//   GET                         whether it is set up (no secret needed, nothing about any team)
//
// PYJOBS_SECRET is the job's own credential, the only one in CI; the service-role key stays in Supabase. The team the
// results go to is PYJOBS_TEAM when set, otherwise the oldest team (the owner's). Every check runs before anything is
// written and the events go in one insert, so a refused or failed run changes nothing; the same run sent again writes
// nothing new (ids from the run).
import { supa, type Env } from '../ai/handler';
import { checkJobResults, jobEvents, jobRunId, type JobInput } from '../../src/kernel/pyjobs';

export interface PyJobsEnv extends Env {
  PYJOBS_SECRET?: string;
  PYJOBS_TEAM?: string;
}
export interface PyJobsStore {
  team(chosen?: string): Promise<string | null>;
  insert(teamId: string, events: { id: string }[]): Promise<void>;
}

/** the largest body accepted: 200 series of input and 1,200 forecasts with room to spare */
export const PYJOBS_MAX_BYTES = 3_000_000;

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** Compares two secrets in time that does not depend on where they differ. */
export function sameSecret(a: string, b: string) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function restPyJobsStore(env: Env): PyJobsStore {
  return {
    async team(chosen) {
      const q = chosen ? `id=eq.${encodeURIComponent(chosen)}&` : '';
      const r = await supa(env, `/rest/v1/teams?${q}select=id&order=created_at.asc&limit=1`);
      if (!r.ok) throw new Error(`teams ${r.status}`);
      return ((await r.json()) as { id: string }[])[0]?.id ?? null;
    },
    async insert(teamId, events) {
      // sandbox events: the doc id is the event id (kernel/work.ts eventDocId), never live_
      const rows = events.map((e) => ({ team_id: teamId, collection: 'events', id: e.id, data: { kind: 'event', event: e } }));
      const r = await supa(env, '/rest/v1/docs?on_conflict=team_id,collection,id', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(rows) });
      if (!r.ok) throw new Error(`docs insert ${r.status}`);
    },
  };
}

/** Never throws. */
export async function handlePyJobs(request: Request, rawEnv: PyJobsEnv, now = Date.now(), store?: PyJobsStore): Promise<Response> {
  const secret = rawEnv.PYJOBS_SECRET?.trim();
  const configured = !!store || !!(rawEnv.SUPABASE_URL && rawEnv.SUPABASE_SERVICE_ROLE_KEY);
  try {
    if (request.method === 'GET') return reply(200, { ok: configured && !!secret, secret: !!secret });
    if (request.method !== 'POST') return reply(405, { ok: false, reason: 'Use POST.' });
    if (!configured) return reply(503, { ok: false, reason: 'not configured' });
    if (!secret || !sameSecret(request.headers.get('x-job-secret') ?? '', secret)) return reply(401, { ok: false, reason: 'unauthorised' });
    const text = await request.text();
    if (text.length > PYJOBS_MAX_BYTES) return reply(413, { ok: false, reason: 'too large' });
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return reply(400, { ok: false, reason: 'not JSON' });
    }
    const b = body as { input?: Partial<JobInput>; results?: unknown } | null;
    const input = b?.input;
    if (!input || typeof input.now !== 'number' || !Array.isArray(input.series)) return reply(400, { ok: false, reason: 'the input (now and series) is missing' });
    if (!input.series.every((s) => s && typeof s.key === 'string' && Array.isArray(s.weeks) && s.weeks.length > 0 && s.weeks.every((w) => typeof w === 'number'))) return reply(400, { ok: false, reason: 'a series in the input is malformed' });
    const checked = checkJobResults(b?.results, { now: input.now, series: input.series as JobInput['series'], workspace: input.workspace as JobInput['workspace'] });
    if (!checked.ok || !checked.results) return reply(422, { ok: false, reason: 'refused', problems: checked.problems.slice(0, 20) });
    const chosen = rawEnv.PYJOBS_TEAM?.trim();
    if (chosen && !UUID.test(chosen)) return reply(503, { ok: false, reason: 'PYJOBS_TEAM is not a team id' });
    const s = store ?? restPyJobsStore(rawEnv);
    const team = await s.team(chosen || undefined);
    if (!team) return reply(503, { ok: false, reason: 'no team to write to' });
    const events = jobEvents(checked.results, now);
    await s.insert(team, events);
    return reply(200, { ok: true, run: jobRunId(checked.results), events: events.length, forecasts: events.length - 1, workspace: 'sandbox', simulated: true });
  } catch {
    return reply(500, { ok: false, reason: 'not recorded' });
  }
}
