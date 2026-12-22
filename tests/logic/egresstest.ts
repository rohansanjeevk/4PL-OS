// The worker downloads only what it uses (egress on the free plan): live event documents and live archives, not
// the sandbox's simulator batches; and it prunes the sandbox's GDELT matches after 14 days, keeping any a person
// reviewed. fetch is stubbed: no network.
import { ok, done } from './_ok';
import { restStore, setRetryMs } from '../../server/worker/edge';
import { liveOnly } from '../../server/read/live';
import { newsKept, NEWS_KEEP_DAYS, runAll, type WorkerStore } from '../../server/worker/run';
import { evtId, D } from '../../src/kernel/ids';

setRetryMs(0);
const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_PUBLISHABLE_KEY: 'pub' } as never;
const real = globalThis.fetch;
const calls: { url: string; method: string; prefer?: string }[] = [];
const stub = (answer: (url: string, method: string) => Response) => {
  calls.length = 0;
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ url: decodeURIComponent(url), method, prefer: (init.headers as Record<string, string> | undefined)?.prefer });
    return answer(url, method);
  }) as typeof fetch;
};

// the reads
ok('events: live documents only, by id or by the events in them', liveOnly('events') === '&or=(id.like.live_*,data->event->>ws.eq.live,data->events->0->>ws.eq.live)', liveOnly('events'));
ok('archive: live shipments only', liveOnly('archive') === '&data->events->0->>ws=eq.live', liveOnly('archive'));
stub(() => new Response('[]', { status: 200 }));
await restStore(env).docs('team', 'events');
await restStore(env).docs('team', 'archive');
globalThis.fetch = real;
ok('the worker asks for live event documents', calls[0].url.includes(`collection=eq.events${liveOnly('events')}`), calls[0].url);
ok('and only their id and data', /select=id,data&/.test(calls[0].url));
ok('the worker asks for live archives', /collection=eq\.archive&data->events->0->>ws=eq\.live/.test(calls[1].url), calls[1].url);

// what a review keeps
const kept = newsKept(['story:article:12345', 'story:event:a:b', 'not a story', 'story:article:12345']);
ok('a reviewed story keeps its first signal', kept.includes(evtId('gdelt', 'article', '12345')));
ok('a key with a colon in it is kept whole', kept.includes(evtId('gdelt', 'event', 'a:b')));
ok('each id once, nothing for a malformed id', kept.length === 2, kept.join(','));

// the prune request
const now = Date.UTC(2026, 11, 21);
const cutoff = now - NEWS_KEEP_DAYS * D;
stub((url, method) =>
  method === 'DELETE'
    ? new Response(null, { status: 204, headers: { 'content-range': '*/31' } })
    : new Response(JSON.stringify(/NEWS_STORY_REVIEWED/.test(url) ? [{ data: { event: { review: { storyId: 'story:article:9' } } } }] : []), { status: 200 }),
);
const n = await restStore(env).pruneNews!(cutoff, newsKept);
globalThis.fetch = real;
const del = calls.find((c) => c.method === 'DELETE');
ok('the prune reports how many went', n === 31, String(n));
ok('it deletes from the sandbox only', !!del && /id=not\.like\.live_\*&data->event->>ws=is\.null/.test(del.url), del?.url);
ok('only GDELT signals, attention and their sortings', !!del && /data->event->>type=in\.\(NEWS_SIGNAL,NEWS_ATTENTION,NEWS_TRIAGED\)/.test(del.url));
ok('only before the cutoff', !!del && del.url.includes(`recordedAt=lt.${cutoff}`));
ok('a reviewed story is kept', !!del && del.url.includes(`id=not.in.("${evtId('gdelt', 'article', '9')}")`), del?.url);
ok('the count comes back without the rows', !!del && /return=minimal/.test(del.prefer ?? '') && /count=exact/.test(del.prefer ?? ''));

// the run does it once and says so
let pruned: number | null = null;
const store: WorkerStore = {
  teams: async () => [],
  docs: async () => [],
  insertEvents: async () => {},
  recordRun: async () => {},
  pruneNews: async (c) => ((pruned = c), 4),
};
const rows = (await runAll(store, () => null, { now })) as Awaited<ReturnType<typeof runAll>> & { pruned?: string };
ok('a run prunes with the 14-day cutoff', pruned === cutoff, String(pruned));
ok('and says how many went', rows.pruned === `Pruned 4 GDELT documents older than ${NEWS_KEEP_DAYS} days from the sandbox`, rows.pruned);
const failing = (await runAll({ ...store, pruneNews: async () => Promise.reject(new Error('docs 500')) }, () => null, { now })) as Awaited<ReturnType<typeof runAll>> & { pruned?: string };
ok('a failed prune does not fail the run', failing.every((r) => r.status === 'ok') && /prune failed/.test(failing.pruned ?? ''), failing.pruned);
done();
