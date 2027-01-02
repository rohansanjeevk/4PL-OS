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
// GDELT_GCP_KEY (a Google Cloud service account key, as JSON) switches on the world news scan (server/gdelt, #440);
// optional: GDELT_GCP_PROJECT (the project billed, default the key's), GDELT_EVERY_HOURS (default 6),
// GDELT_MAX_GB_PER_SCAN (default 2) and GDELT_MAX_GB_PER_MONTH (default 200, against BigQuery's free 1 TiB);
// GDELT_SANDBOX=off stops the scan also watching each team's sandbox (the simulator's sample places, #532).
// Weather forecasts from Open-Meteo (server/weather, #425) need no key: on unless OPEN_METEO=off. Free plan, for
// non-commercial use only; it must move to a paid plan or another source before any commercial use.
// OPENROUTER_API_KEY switches on sorting the GDELT matches with a free model (server/gdelt/triage.ts, #736): only the
// articles' public fields are sent; NEWS_SORT_MODEL picks the model (default openrouter/free).
import { callClaude, clean, failedUsage, logCall, maxCost, modelFor, parseJson, release, settle, supa, type AiRequest, type Env } from '../ai/handler';
import type { KernelEvent } from '../../src/kernel/types';
import { eventDocId } from '../../src/kernel/work';
import { liveOnly } from '../read/live';
import type { RawDoc } from '../../src/kernel/store';
import { carrierClients, type CarrierEnv } from '../carriers/carriers';
import { restChannelStore, restNotifyStore, senderFrom } from '../notify/edge';
import { fetchPoster } from '../notify/channels';
import type { EdiStore } from '../edi/drop';
import type { OutboxStore } from '../edi/booking';
import { restHookStore } from '../hooks/edge';
import { fetchHookPoster } from '../hooks/hooks';
import { bigQueryFromEnv } from '../gdelt/bigquery';
import type { GdeltOptions } from '../gdelt/scan';
import { DEFAULT_SCAN_POLICY, type NewsSignal } from '../../src/kernel/worldnews';
import { openRouterAsk, openRouterUsed, type TriageOptions } from '../gdelt/triage';
import { gdeltNote, purgeNote, runAll, weatherNote, type Ask, type RunRow, type WorkerOptions, type WorkerStore } from './run';
import type { WeatherOptions } from '../weather/pass';

export interface WorkerEnv extends Env {
  WORKER_SECRET?: string;
  WORKER_DAILY_BUDGET_USD?: string;
  /** `off` stops the scheduled purge of personal data (#392) */
  PURGE?: string;
  /** the app's address, for the links in alerts (https://4pl-os.pages.dev); no alerts without it */
  APP_URL?: string;
  /** our EDI interchange id, agreed with the carriers; no booking messages without it */
  EDI_SENDER_ID?: string;
  GDELT_GCP_KEY?: string;
  /** switches on sorting the GDELT matches with a free model (#736); NEWS_SORT_MODEL picks the model */
  OPENROUTER_API_KEY?: string;
  NEWS_SORT_MODEL?: string;
  GDELT_GCP_PROJECT?: string;
  GDELT_EVERY_HOURS?: string;
  GDELT_MAX_GB_PER_SCAN?: string;
  GDELT_MAX_GB_PER_MONTH?: string;
  /** 'off' stops watching the sandbox's sample network (#532) */
  GDELT_SANDBOX?: string;
  /** 'off' stops the Open-Meteo weather forecasts for every team (#425); on otherwise, with no key */
  OPEN_METEO?: string;
}

/** The world news scan's settings from the secrets. With no key the scan is off and says why; a cap that is not a
 *  positive number keeps its default, and no setting can raise a cap past BigQuery's free 1 TiB a month. */
/** Open-Meteo forecasts (#425): on unless the secret OPEN_METEO is 'off'. Free plan, non-commercial use only; each team
 *  can also switch it off, or say it uses the OS commercially, which stops it for that team. */
export function weatherFrom(env: WorkerEnv): WeatherOptions | undefined {
  return env.OPEN_METEO?.trim().toLowerCase() === 'off' ? undefined : {};
}

export function gdeltFrom(env: WorkerEnv): GdeltOptions {
  const num = (v: string | undefined, d: number, max: number) => {
    const n = Number(v);
    return v?.trim() && Number.isFinite(n) && n > 0 ? Math.min(n, max) : d;
  };
  const bq = bigQueryFromEnv(env);
  const policy = {
    everyH: num(env.GDELT_EVERY_HOURS, DEFAULT_SCAN_POLICY.everyH, 24 * 7),
    maxBytesPerScan: num(env.GDELT_MAX_GB_PER_SCAN, DEFAULT_SCAN_POLICY.maxBytesPerScan / 1e9, 50) * 1e9,
    maxBytesPerMonth: num(env.GDELT_MAX_GB_PER_MONTH, DEFAULT_SCAN_POLICY.maxBytesPerMonth / 1e9, 900) * 1e9,
  };
  const sandbox = env.GDELT_SANDBOX?.trim().toLowerCase() !== 'off';
  return typeof bq === 'string' ? { bq: null, off: bq, policy, sandbox } : { bq, policy, sandbox };
}

/** Sorting the news with a free model, when the owner has set OPENROUTER_API_KEY (#736); off otherwise. */
export function newsTriageFrom(env: WorkerEnv): TriageOptions | undefined {
  const key = env.OPENROUTER_API_KEY?.trim();
  if (!key) return undefined;
  return { ask: openRouterAsk(key, env.NEWS_SORT_MODEL?.trim() || undefined), usedToday: openRouterUsed(key) };
}

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** Documents per read of a collection, and the wait before trying a page again after a server error (#573). */
export const DOCS_PAGE = 200;
export let RETRY_MS = 1000;
/** For tests only. */
export const setRetryMs = (ms: number) => (RETRY_MS = ms);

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
      // event documents run to several KB each, so a page of 1,000 could reach the database API's statement
      // timeout and come back as a 500 (#573): read smaller pages, and try a page once more after a server error
      const page = DOCS_PAGE;
      for (let from = 0; ; from += page) {
        const get = () => supa(env, `/rest/v1/docs?select=id,data&collection=eq.${collection}${liveOnly(collection)}&team_id=eq.${encodeURIComponent(teamId)}&order=id`, { headers: { range: `${from}-${from + page - 1}`, 'range-unit': 'items' } });
        let res = await get();
        if (res.status >= 500) {
          await new Promise((done) => setTimeout(done, RETRY_MS));
          res = await get();
        }
        const r = await ok(res, collection);
        const rows = (await r.json()) as RawDoc[];
        out.push(...rows);
        if (rows.length < page) return out;
      }
    },
    async insertEvents(teamId, events: KernelEvent[]) {
      // the same document id the browser uses for a live event (#303), so one written by both is stored once
      const rows = events.map((e) => ({ team_id: teamId, collection: 'events', id: eventDocId(e), data: { kind: 'event', event: e } }));
      await ok(await supa(env, '/rest/v1/docs?on_conflict=team_id,collection,id', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(rows) }), 'docs insert');
    },
    async pruneNews(cutoff, keep) {
      // stories people reviewed keep their signals; reviews are a handful of small documents
      const r = await ok(await supa(env, `/rest/v1/docs?select=data&collection=eq.events&data->event->>type=eq.NEWS_STORY_REVIEWED`), 'reviews');
      const ids = keep(((await r.json()) as { data: { event?: { review?: { storyId?: string } } } }[]).map((d) => d.data.event?.review?.storyId ?? '').filter(Boolean));
      // sandbox only (live ids start live_, and a live event carries ws); recordedAt is milliseconds, 13 digits until the year 2286, so comparing
      // the text compares the numbers
      const not = ids.length ? `&id=not.in.(${ids.map((x) => `"${x}"`).join(',')})` : '';
      const del = await ok(
        await supa(env, `/rest/v1/docs?collection=eq.events&id=not.like.live_*&data->event->>ws=is.null&data->event->>type=in.(NEWS_SIGNAL,NEWS_ATTENTION,NEWS_TRIAGED)&data->event->>recordedAt=lt.${Math.floor(cutoff)}${not}`, { method: 'DELETE', headers: { prefer: 'return=minimal,count=exact' } }),
        'news prune',
      );
      return Number((del.headers.get('content-range') ?? '').split('/')[1]) || 0;
    },
    async newsIds(since) {
      // ids only: a few dozen per scan, so a run with nothing to sort reads a few KB (egress, #650)
      const filter = (type: string) => `collection=eq.events&data->event->>type=eq.${type}&data->event->>recordedAt=gte.${Math.floor(since)}&order=id&limit=1000`;
      const s = await ok(await supa(env, `/rest/v1/docs?select=team_id,id&${filter('NEWS_SIGNAL')}`), 'news ids');
      const t = await ok(await supa(env, `/rest/v1/docs?select=id&${filter('NEWS_TRIAGED')}`), 'news sorted ids');
      return {
        signals: ((await s.json()) as { team_id: string; id: string }[]).map((r) => ({ team: r.team_id, id: r.id })),
        sorted: ((await t.json()) as { id: string }[]).map((r) => r.id),
      };
    },
    async signalDocs(ids) {
      if (!ids.length) return [];
      const list = ids.map((x) => `"${x.replace(/"/g, '')}"`).join(',');
      const r = await ok(await supa(env, `/rest/v1/docs?select=team_id,id,data&collection=eq.events&id=in.(${encodeURIComponent(list)})&order=id`), 'news docs');
      return ((await r.json()) as { team_id: string; id: string; data: { event?: KernelEvent & { signal: NewsSignal } } }[])
        .filter((d) => d.data?.event?.type === 'NEWS_SIGNAL' && d.data.event.signal)
        .map((d) => ({ team: d.team_id, id: d.id, event: d.data.event! }));
    },
    async purgeSignups() {
      const r = await ok(await supa(env, '/rest/v1/rpc/purge_empty_signups', { method: 'POST', body: '{}' }), 'purge_empty_signups');
      return (await r.json()) as { team_id: string; team_name: string; signed_up_at: string }[];
    },
    async recordRun(row: RunRow) {
      await ok(await supa(env, '/rest/v1/worker_runs', { method: 'POST', headers: { prefer: 'return=minimal' }, body: JSON.stringify(row) }), 'worker_runs insert');
    },
  };
}

/** What the purge of personal data needs beyond the worker's store (#392): documents rewritten in place and files
 *  deleted from the private "pod" bucket, with the service role. `PURGE=off` turns the purge off. */
export function restPurgeStore(env: Env): { updateDocs(teamId: string, collection: 'events' | 'archive', docs: RawDoc[]): Promise<void>; removeFiles(paths: string[]): Promise<void> } {
  const ok = async (r: Response, what: string) => {
    if (!r.ok) throw new Error(`${what} ${r.status}`);
    return r;
  };
  return {
    async updateDocs(teamId, collection, docs) {
      for (const d of docs)
        await ok(
          await supa(env, `/rest/v1/docs?team_id=eq.${encodeURIComponent(teamId)}&collection=eq.${collection}&id=eq.${encodeURIComponent(d.id)}`, { method: 'PATCH', headers: { prefer: 'return=minimal' }, body: JSON.stringify({ data: d.data }) }),
          'docs purge',
        );
    },
    async removeFiles(paths) {
      // Storage deletes up to 1,000 objects a call and answers 200 for those already gone
      for (let i = 0; i < paths.length; i += 1000) await ok(await supa(env, '/storage/v1/object/pod', { method: 'DELETE', body: JSON.stringify({ prefixes: paths.slice(i, i + 1000) }) }), 'pod files delete');
    },
  };
}

/** The EDI drop through Supabase Storage and PostgREST (server/edi/drop.ts). */
export function restEdiStore(env: Env): EdiStore & OutboxStore {
  const ok = async (r: Response, what: string) => {
    if (!r.ok) throw new Error(`${what} ${r.status}`);
    return r;
  };
  const enc = (path: string) => path.split('/').map(encodeURIComponent).join('/');
  return {
    async inbox(teamId, max) {
      const r = await ok(await supa(env, '/storage/v1/object/list/edi', { method: 'POST', body: JSON.stringify({ prefix: `${teamId}/inbox/`, limit: max, offset: 0, sortBy: { column: 'created_at', order: 'asc' } }) }), 'edi list');
      const rows = (await r.json()) as { name: string; id: string | null }[];
      return rows.filter((x) => x.id && !x.name.startsWith('.')).map((x) => `${teamId}/inbox/${x.name}`);
    },
    async read(path) {
      const r = await ok(await supa(env, `/storage/v1/object/edi/${enc(path)}`), 'edi read');
      return new Uint8Array(await r.arrayBuffer());
    },
    async seen(teamId, sha) {
      const r = await ok(await supa(env, `/rest/v1/edi_files?select=id&team_id=eq.${encodeURIComponent(teamId)}&sha256=eq.${sha}`), 'edi log');
      return ((await r.json()) as unknown[]).length > 0;
    },
    async move(from, to) {
      await ok(await supa(env, '/storage/v1/object/move', { method: 'POST', body: JSON.stringify({ bucketId: 'edi', sourceKey: from, destinationKey: to }) }), 'edi move');
    },
    async log(row) {
      await ok(await supa(env, '/rest/v1/edi_files?on_conflict=team_id,sha256', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(row) }), 'edi log insert');
    },
    insertEvents: (teamId, events) => restStore(env).insertEvents(teamId, events),
    async put(path, text) {
      await ok(await supa(env, `/storage/v1/object/edi/${enc(path)}`, { method: 'POST', headers: { 'content-type': 'text/plain; charset=utf-8', 'x-upsert': 'true' }, body: text }), 'edi outbox write');
    },
    async insertStaging(teamId, item) {
      const row = { team_id: teamId, collection: 'staging', id: item.id, data: item };
      await ok(await supa(env, '/rest/v1/docs?on_conflict=team_id,collection,id', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(row) }), 'staging insert');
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
  const model = modelFor(env, 'default');
  return async (prompt, signal) => {
    const req: AiRequest = { kind: 'json', prompt, tier: 'default', maxTokens: 8000, images: [] };
    const id = await logCall(env, { team_id: teamId, user_id: null, unattended: true, kind: 'json', tier: 'default', model, prompt_chars: prompt.length, images: 0, status: 'reserved', cost_micro_usd: maxCost(req, model) });
    if ((await unattendedSpentToday(env, teamId, new Date())) > limit) {
      await release(env, id);
      throw new Error('budget_exceeded');
    }
    try {
      const r = await callClaude(env, req, model, signal);
      await settle(env, id, { status: r.status, input_tokens: r.input_tokens, output_tokens: r.output_tokens, cost_micro_usd: r.cost });
      if (r.status === 'refused') throw new Error('refused');
      return parseJson(r.text);
    } catch (e) {
      if ((e as Error)?.message !== 'refused') await settle(env, id, { status: 'error', ...failedUsage(e) }).catch(() => {});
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

/** Constant-time comparison: the time taken says nothing about the secret, its length included (#487). */
export function sameSecret(a: string, b: string) {
  const n = Math.max(a.length, b.length);
  let d = a.length ^ b.length;
  for (let i = 0; i < n; i++) d |= (a.charCodeAt(i) | 0) ^ (b.charCodeAt(i) | 0);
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
    const notify = appUrl ? { store: restNotifyStore(env), appUrl, sender: senderFrom(rawEnv as Record<string, string | undefined>), channels: { store: restChannelStore(env), post: fetchPoster } } : undefined;
    const edi = restEdiStore(env);
    // booking messages are written only once the owner has set our interchange id (up to 35 characters)
    const sender = rawEnv.EDI_SENDER_ID?.trim();
    const outbox = sender && /^[A-Za-z0-9 ._-]{1,35}$/.test(sender) ? { store: edi, sender } : undefined;
    const hooks = { store: restHookStore(env), post: fetchHookPoster };
    const rows = await runAll(restStore(env), (team) => unattendedAsk(env, team), { carriers: carrierClients(rawEnv as CarrierEnv), edi, outbox, notify, hooks, gdelt: gdeltFrom(rawEnv), newsTriage: newsTriageFrom(rawEnv), weather: weatherFrom(rawEnv), purge: rawEnv.PURGE === 'off' ? undefined : restPurgeStore(env), ...opts });
    return reply(200, {
      ok: rows.every((r) => r.status === 'ok'),
      teams: rows.length,
      raised: rows.reduce((s, r) => s + r.raised, 0),
      plans: rows.reduce((s, r) => s + r.plans, 0),
      claude: !!env.ANTHROPIC_API_KEY,
      tracked: rows.reduce((s, r) => s + (r.tracked ?? 0), 0),
      notified: rows.reduce((s, r) => s + (r.notified ?? 0), 0),
      channel_posts: rows.reduce((s, r) => s + (r.channel_posts ?? 0), 0),
      edi_files: rows.reduce((s, r) => s + (r.edi_files ?? 0), 0),
      booking_messages: rows.reduce((s, r) => s + (r.booking_messages ?? 0), 0),
      gdelt: gdeltNote(rows) ?? null,
      weather: weatherNote(rows) ?? null,
      pruned: (rows as RunRow[] & { pruned?: string }).pruned ?? null,
      signup_purge: purgeNote(rows) ?? null,
      news_sorting: (rows as RunRow[] & { newsSorting?: string }).newsSorting ?? null,
    });
  } catch (e) {
    return reply(500, { ok: false, reason: String((e as Error)?.message ?? e).replace(/(sb_[a-z]+_|eyJ)[A-Za-z0-9._-]+/g, '[key]').slice(0, 200) });
  }
}
