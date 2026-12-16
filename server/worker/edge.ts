// The worker's HTTP entry point, served by the Supabase Edge Function in supabase/functions/worker.
//
//   POST /functions/v1/worker   one run over every team. Needs the header x-worker-secret: WORKER_SECRET
//                               (pg_cron sends it from the Vault; see README "Scheduled worker").
//   GET  /functions/v1/worker   health, with no sign-in: when the last run was and whether it failed. No team,
//                               shipment or error text, so it is safe to leave open for the health check.
//
// Settings (Edge Function secrets): SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase;
// WORKER_SECRET is required; ANTHROPIC_API_KEY switches Claude on (rules without it);
// WORKER_DAILY_BUDGET_USD is the per-team daily limit for unattended Claude calls (default 5); APP_URL switches
// on alerts about drafted plans (server/notify); CARRIER_<SCAC>_KEY switches on a carrier's tracking.
import { callClaude, clean, logCall, maxCost, MODEL, parseJson, settle, supa, type AiRequest, type Env } from '../ai/handler';
import type { KernelEvent } from '../../src/kernel/types';
import type { RawDoc } from '../../src/kernel/store';
import { carrierClients, type CarrierEnv } from '../carriers/carriers';
import { restNotifyStore, senderFrom } from '../notify/edge';
import { runAll, type Ask, type RunRow, type WorkerOptions, type WorkerStore } from './run';

export interface WorkerEnv extends Env {
  WORKER_SECRET?: string;
  WORKER_DAILY_BUDGET_USD?: string;
  /** the app's address, for the links in alerts (https://4pl-os.pages.dev); no alerts without it */
  APP_URL?: string;
}

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export function restStore(env: Env): WorkerStore {
  const ok = async (r: Response, what: string) => {
    if (!r.ok && r.status !== 206) throw new Error(`${what} ${r.status}`);
    return r;
  };
  return {
    async teams() {
      const r = await ok(await supa(env, '/rest/v1/teams?select=id&order=created_at'), 'teams');
      return ((await r.json()) as { id: string }[]).map((t) => t.id);
    },
    async docs(teamId, collection) {
      const out: RawDoc[] = [];
      const page = 1000;
      for (let from = 0; ; from += page) {
        const r = await ok(
          await supa(env, `/rest/v1/docs?select=id,data&collection=eq.${collection}&team_id=eq.${encodeURIComponent(teamId)}&order=id`, { headers: { range: `${from}-${from + page - 1}`, 'range-unit': 'items' } }),
          collection,
        );
        const rows = (await r.json()) as RawDoc[];
        out.push(...rows);
        if (rows.length < page) return out;
      }
    },
    async insertEvents(teamId, events: KernelEvent[]) {
      const rows = events.map((e) => ({ team_id: teamId, collection: 'events', id: e.id, data: { kind: 'event', event: e } }));
      await ok(await supa(env, '/rest/v1/docs?on_conflict=team_id,collection,id', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(rows) }), 'docs insert');
    },
    async recordRun(row: RunRow) {
      await ok(await supa(env, '/rest/v1/worker_runs', { method: 'POST', headers: { prefer: 'return=minimal' }, body: JSON.stringify(row) }), 'worker_runs insert');
    },
  };
}

async function unattendedSpentToday(env: Env, teamId: string, now: Date): Promise<number> {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const r = await supa(env, `/rest/v1/ai_calls?select=cost_micro_usd&unattended=is.true&team_id=eq.${encodeURIComponent(teamId)}&at=gte.${encodeURIComponent(day)}`);
  if (!r.ok) throw new Error(`ai_calls ${r.status}`);
  return ((await r.json()) as { cost_micro_usd: number }[]).reduce((s, x) => s + Number(x.cost_micro_usd), 0);
}

/** Claude for one team's unattended run: every call is reserved against the team's daily budget before it
 *  runs, then settled, as the proxy does for a person. Null when there is no key: the room uses its rules.
 *  A call over budget throws, and the room carries on by its rules. */
export function unattendedAsk(env: WorkerEnv, teamId: string): Ask | null {
  if (!env.ANTHROPIC_API_KEY) return null;
  const limit = Math.round(Number(env.WORKER_DAILY_BUDGET_USD ?? '5') * 1e6);
  const model = env.AI_MODEL ?? MODEL;
  return async (prompt, signal) => {
    const req: AiRequest = { kind: 'json', prompt, tier: 'default', maxTokens: 8000, images: [] };
    const id = await logCall(env, { team_id: teamId, user_id: null, unattended: true, kind: 'json', tier: 'default', model, prompt_chars: prompt.length, images: 0, status: 'reserved', cost_micro_usd: maxCost(req) });
    if ((await unattendedSpentToday(env, teamId, new Date())) > limit) {
      await settle(env, id, { status: 'error', cost_micro_usd: 0 });
      throw new Error('budget_exceeded');
    }
    try {
      const r = await callClaude(env, req, model, signal);
      await settle(env, id, { status: r.status, input_tokens: r.input_tokens, output_tokens: r.output_tokens, cost_micro_usd: r.cost });
      if (r.status === 'refused') throw new Error('refused');
      return parseJson(r.text);
    } catch (e) {
      if ((e as Error)?.message !== 'refused') await settle(env, id, { status: 'error', cost_micro_usd: 0 }).catch(() => {});
      throw e;
    }
  };
}

/** A run cut off by the platform can leave a call reserved at its maximum cost, counted against the day's
 *  budget. Anything still reserved after ten minutes did not finish: release it. */
export async function releaseStale(env: Env, now = Date.now()) {
  const before = new Date(now - 10 * 60_000).toISOString();
  await supa(env, `/rest/v1/ai_calls?unattended=is.true&status=eq.reserved&at=lt.${encodeURIComponent(before)}`, { method: 'PATCH', body: JSON.stringify({ status: 'error', cost_micro_usd: 0 }) });
}

function sameSecret(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function health(env: Env): Promise<Response> {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const r = await supa(env, `/rest/v1/worker_runs?select=started_at,status&started_at=gte.${encodeURIComponent(since)}&order=started_at.desc&limit=500`);
  if (!r.ok) return reply(503, { ok: false, reason: `worker_runs ${r.status}` });
  const rows = (await r.json()) as { started_at: string; status: string }[];
  const last = rows[0];
  return reply(200, {
    ok: !!last && last.status === 'ok',
    lastRunAt: last?.started_at ?? null,
    minutesSinceLastRun: last ? Math.round((Date.now() - Date.parse(last.started_at)) / 60_000) : null,
    failuresIn24h: rows.filter((x) => x.status === 'error').length,
    runsIn24h: rows.length,
  });
}

/** Never throws. */
export async function handleWorker(request: Request, rawEnv: WorkerEnv, opts: WorkerOptions = {}): Promise<Response> {
  const env = { ...clean(rawEnv), WORKER_SECRET: rawEnv.WORKER_SECRET?.trim(), WORKER_DAILY_BUDGET_USD: rawEnv.WORKER_DAILY_BUDGET_USD };
  try {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return reply(503, { ok: false, reason: 'not configured' });
    if (request.method === 'GET') return await health(env);
    if (request.method !== 'POST') return reply(405, { ok: false, reason: 'method not allowed' });
    const given = request.headers.get('x-worker-secret') ?? '';
    if (!env.WORKER_SECRET || !sameSecret(given, env.WORKER_SECRET)) return reply(401, { ok: false, reason: 'unauthorised' });
    await releaseStale(env);
    const appUrl = rawEnv.APP_URL?.trim();
    const notify = appUrl ? { store: restNotifyStore(env), appUrl, sender: senderFrom(rawEnv as Record<string, string | undefined>) } : undefined;
    const rows = await runAll(restStore(env), (team) => unattendedAsk(env, team), { carriers: carrierClients(rawEnv as CarrierEnv), notify, ...opts });
    return reply(200, {
      ok: rows.every((r) => r.status === 'ok'),
      teams: rows.length,
      raised: rows.reduce((s, r) => s + r.raised, 0),
      plans: rows.reduce((s, r) => s + r.plans, 0),
      claude: !!env.ANTHROPIC_API_KEY,
      tracked: rows.reduce((s, r) => s + (r.tracked ?? 0), 0),
      notified: rows.reduce((s, r) => s + (r.notified ?? 0), 0),
    });
  } catch (e) {
    return reply(500, { ok: false, reason: String((e as Error)?.message ?? e).replace(/(sb_[a-z]+_|eyJ)[A-Za-z0-9._-]+/g, '[key]').slice(0, 200) });
  }
}
