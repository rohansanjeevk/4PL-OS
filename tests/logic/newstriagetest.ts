// Sorting the GDELT matches with a free model (#736), without the network: what the prompt sends (public fields
// only), how a reply is checked, how sorted matches change the leads (set aside, never dropped), and the worker step
// (ids only when nothing is new, deterministic ids, the per-run cap, the daily ceiling, the fallback on a failure).
import { ok, done } from './_ok';
import { groupStories, newsLeads, projectNews, setAsideStories, triageFromReply, triagePrompt, TRIAGE_BATCH, type NewsSignal, type NewsTriage, type PlaceNews } from '../../src/kernel/worldnews';
import { triageDocId, triageNews, TRIAGE_DAY_CEILING, type TriageStore } from '../../server/gdelt/triage';
import { newsTriageFrom, restStore } from '../../server/worker/edge';
import { runAll, type WorkerStore } from '../../server/worker/run';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 22, 6);
const sig = (key: string, title: string, over: Partial<NewsSignal> = {}): NewsSignal => ({ key, kind: 'article', at: now - 3600_000, url: `https://news.example/${key}`, domain: 'news.example', title, places: ['L-SECRET-PLACE'], parties: ['P-SECRET-CARRIER'], tone: -4.26, ...over });

// the prompt: public fields only
const batch = [sig('1', 'port workers strike in mumbai'), sig('2', 'cricket team wins series', { kind: 'event', code: '145', what: 'protest' })];
const p = triagePrompt(batch);
ok('the prompt carries the headline and source', p.includes('port workers strike in mumbai') && p.includes('news.example'));
ok('it never carries the team’s places or carriers', !p.includes('L-SECRET-PLACE') && !p.includes('P-SECRET-CARRIER'));
ok('it carries the GDELT event and tone', p.includes('"event":"protest"') && p.includes('"tone":-4.3'));
ok('a batch is small', TRIAGE_BATCH <= 10);

// a reply, checked
const got = triageFromReply(
  { items: [{ n: 1, freight: true, impact: 'strike', line: 'Dock workers at <b>Mumbai</b> port on strike' }, { n: 1, freight: false }, { n: 2, freight: 'no' }, { n: 3, freight: true }, { n: 2, freight: false, impact: 'meteor', line: 'x'.repeat(300) }] },
  batch,
  'free/model',
);
ok('only numbers asked, once each', got.length === 2 && got[0].signal === 'article:1' && got[1].signal === 'event:2', JSON.stringify(got.map((g) => g.signal)));
ok('markup is stripped from the line', got[0].line === 'Dock workers at  b Mumbai /b  port on strike'.replace(/\s+/g, ' '), got[0].line);
ok('an unknown impact becomes "other", a long line is cut', got[1].impact === 'other' && got[1].line.length <= 140);
ok('a reply that is not the shape asked gives nothing', triageFromReply('nonsense', batch, 'm').length === 0 && triageFromReply({ items: 'x' }, batch, 'm').length === 0);

// the leads: a story the model set aside is listed apart, not dropped; a partly sorted story stays a lead
const signals = [sig('a', 'port workers strike in mumbai'), sig('b', 'cricket team wins series in pune', { places: ['P2'] }), sig('c', 'highway blocked near nashik', { places: ['P3'] }), sig('d', 'fashion week opens in nashik', { places: ['P3'], at: now - 2 * 864e5 })];
const places: PlaceNews[] = ['L-SECRET-PLACE', 'P2', 'P3'].map((placeId) => ({ placeId, n: 0, stories: groupStories(signals.filter((s) => s.places.includes(placeId))) }));
const t = (key: string, freight: boolean, line = ''): [string, NewsTriage] => [`article:${key}`, { signal: `article:${key}`, freight, impact: freight ? 'strike' : 'other', line, model: 'free/model' }];
const triage = new Map([t('a', true, 'Dock workers strike at Mumbai port'), t('b', false), t('d', false)]);
const leads = newsLeads(places, new Map(), triage);
const titles = leads.map((l) => l.story.title);
ok('a story the model kept is a lead, with its line', leads.some((l) => l.note === 'Dock workers strike at Mumbai port' && l.impact === 'strike'));
ok('a story it set aside is not a lead', !titles.some((x) => /cricket/.test(x)));
ok('a story not yet sorted is still a lead', titles.some((x) => /highway/.test(x)));
const aside = setAsideStories(places, new Map(), triage);
ok('the set-aside stories are listed apart, not deleted', aside.length === 2 && aside.some((s) => /cricket/.test(s.title)) && aside.some((s) => /fashion/.test(s.title)), aside.map((s) => s.title).join(' | '));
ok('with no sorting, every story is a lead (the rules)', newsLeads(places, new Map()).length === 4);

// the projection
const ev = (id: string, tr: NewsTriage) => ({ id, aggregateId: '_news', shipmentId: '_news', occurredAt: now, recordedAt: now, source: 'system', actor: 'system', type: 'NEWS_TRIAGED', triage: tr }) as KernelEvent;
ok('the projection collects the sortings', projectNews([ev('x_t', triage.get('article:a')!)]).triage.get('article:a')?.freight === true);

// the worker step
type Doc = { team: string; id: string; event: KernelEvent & { signal: NewsSignal } };
const sigEvent = (id: string, s: NewsSignal, live = false) => ({ id, aggregateId: '_news', shipmentId: '_news', occurredAt: s.at, recordedAt: now - 3600_000, source: 'system', actor: 'system', type: 'NEWS_SIGNAL', signal: s, ...(live ? { ws: 'live' } : {}) }) as KernelEvent & { signal: NewsSignal };
const docs: Doc[] = [
  ...Array.from({ length: 25 }, (_, i) => ({ team: 'T1', id: `evt_gdelt_${i}`, event: sigEvent(`evt_gdelt_${i}`, sig(String(i), `headline ${i}`)) })),
  { team: 'T2', id: 'live_evt_gdelt_L', event: sigEvent('evt_gdelt_L', sig('L', 'live headline'), true) },
];
const fakeStore = (sorted: string[] = []) => {
  const written: { team: string; events: KernelEvent[] }[] = [];
  let read: string[] = [];
  const store: TriageStore = {
    newsIds: async () => ({ signals: docs.map((d) => ({ team: d.team, id: d.id })), sorted }),
    signalDocs: async (ids) => ((read = ids), docs.filter((d) => ids.includes(d.id))),
    insertEvents: async (team, events) => void written.push({ team, events }),
  };
  return { store, written, read: () => read };
};
const answerAll = async (prompt: string) => ({ json: { items: [...prompt.matchAll(/^(\d+)\. /gm)].map((m) => ({ n: Number(m[1]), freight: Number(m[1]) % 2 === 1, impact: 'closure', line: `item ${m[1]}` })) }, model: 'free/model' });

{
  const f = fakeStore(docs.map((d) => triageDocId(d.id)));
  let asked = 0;
  const r = await triageNews(f.store, { ask: async (q) => (asked++, answerAll(q)), usedToday: async () => 10 }, now, 80_000);
  ok('nothing new: no request and no documents read', asked === 0 && f.read().length === 0 && /nothing new/.test(r.note), r.note);
}
{
  const f = fakeStore();
  let asked = 0;
  const r = await triageNews(f.store, { ask: async (q) => (asked++, answerAll(q)), usedToday: async () => 10 }, now, 80_000);
  ok('at most two requests a run, ten matches each', asked === 2 && r.sorted === 20 && f.read().length === 20, `${asked} requests, ${r.sorted} sorted`);
  ok('the note says how many are left', /6 left for later runs/.test(r.note), r.note);
  const all = f.written.flatMap((w) => w.events);
  ok('each sorting has its match’s id with _t, so a rerun cannot write it twice', all.every((e) => /^evt_gdelt_\d+_t$/.test(e.id)) && all.length === 20);
  ok('sandbox matches get sandbox sortings (no ws)', all.every((e) => !(e as { ws?: string }).ws));
}
{
  const f = fakeStore(docs.filter((d) => d.team === 'T1').map((d) => triageDocId(d.id)));
  await triageNews(f.store, { ask: async (q) => answerAll(q), usedToday: async () => 10 }, now, 80_000);
  const e = f.written[0]?.events[0] as KernelEvent & { ws?: string };
  ok('a live match gets a live sorting, in its own team', f.written[0]?.team === 'T2' && e?.ws === 'live' && e.id === 'evt_gdelt_L_t', JSON.stringify(f.written[0]?.events[0]));
}
{
  const f = fakeStore();
  let asked = 0;
  const r = await triageNews(f.store, { ask: async (q) => (asked++, answerAll(q)), usedToday: async () => TRIAGE_DAY_CEILING }, now, 80_000);
  ok('past the daily ceiling it waits', asked === 0 && /paused/.test(r.note), r.note);
  const short = await triageNews(f.store, { ask: async (q) => (asked++, answerAll(q)), usedToday: async () => 0 }, now, 10_000);
  ok('with too little time left it waits', asked === 0 && /not enough time/.test(short.note), short.note);
}
{
  const f = fakeStore();
  let asked = 0;
  const r = await triageNews(f.store, { ask: async () => (asked++, Promise.reject(new Error('openrouter 429 rate limit exceeded: free-models-per-day'))), usedToday: async () => null }, now, 80_000);
  ok('the daily limit stops the run, writes nothing and says the rules apply', asked === 1 && f.written.length === 0 && /daily limit/.test(r.note) && /rules apply/.test(r.note), r.note);
  const g = fakeStore();
  const late = await triageNews(g.store, { ask: (_q, signal) => new Promise((_res, rej) => signal.addEventListener('abort', () => rej(new Error('aborted')))), usedToday: async () => 0 }, now, 25_000);
  ok('a late reply is given up on, and the rules apply', g.written.length === 0 && /did not answer in time/.test(late.note), late.note);
}

// the store and the setting
ok('off without the key', newsTriageFrom({}) === undefined && newsTriageFrom({ OPENROUTER_API_KEY: '  ' }) === undefined);
ok('on with it', !!newsTriageFrom({ OPENROUTER_API_KEY: 'k' }));
const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_PUBLISHABLE_KEY: 'pub' } as never;
const urls: string[] = [];
const real = globalThis.fetch;
globalThis.fetch = (async (u: string) => (urls.push(decodeURIComponent(u)), new Response('[]', { status: 200 }))) as typeof fetch;
const s = restStore(env);
await s.newsIds!(now - 7 * 864e5);
await s.signalDocs!(['evt_gdelt_1', 'live_evt_gdelt_2']);
globalThis.fetch = real;
ok('the id reads ask for ids only', /select=team_id,id&/.test(urls[0]) && /select=id&/.test(urls[1]) && !urls[0].includes('data&') && !urls[1].includes('data&'), urls.slice(0, 2).join(' '));
ok('they ask for one type each, since the window', /type=eq\.NEWS_SIGNAL/.test(urls[0]) && /type=eq\.NEWS_TRIAGED/.test(urls[1]) && urls[0].includes(`recordedAt=gte.${now - 7 * 864e5}`));
ok('the full read asks for the named documents only', /id=in\.\("evt_gdelt_1","live_evt_gdelt_2"\)/.test(urls[2]), urls[2]);

// in a run, after everything else
const store: WorkerStore & TriageStore = { teams: async () => [], docs: async () => [], recordRun: async () => {}, ...fakeStore().store };
const rows = (await runAll(store, () => null, { now, newsTriage: { ask: answerAll, usedToday: async () => 0 } })) as Awaited<ReturnType<typeof runAll>> & { newsSorting?: string };
ok('a run sorts the news and says so', /matches sorted by the free model/.test(rows.newsSorting ?? ''), rows.newsSorting);
const quiet = (await runAll(store, () => null, { now })) as Awaited<ReturnType<typeof runAll>> & { newsSorting?: string };
ok('without the setting a run does not sort', quiet.newsSorting === undefined);
done();
