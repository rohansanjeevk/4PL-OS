// The Python jobs' ingest function (#448 part two): secret, checks before any write, sandbox events marked simulated,
// one insert, and the same run sent twice writing nothing new.
import { ok, done } from './_ok';
import { handlePyJobs, sameSecret, type PyJobsStore } from '../../server/pyjobs/edge';
import { jobEvents, jobRunId, jobWeekOf, PYJOB_EVENT_FAMILY, type JobResults } from '../../src/kernel/pyjobs';
import { EVENT_FAMILY } from '../../src/kernel/securitypack';

const W = 7 * 864e5;
const now = Date.UTC(2026, 11, 21, 12);
const end = jobWeekOf(now);
const weeks = Array.from({ length: 26 }, (_, i) => end - (26 - i) * W);
const input = { now, workspace: 'sandbox' as const, series: [{ key: 'lane:INNSA>DEHAM', kind: 'lane' as const, label: 'INNSA to DEHAM', weeks, values: weeks.map(() => 3) }] };
const ahead = Array.from({ length: 8 }, (_, j) => end + j * W);
const fc = (model: 'seasonal_naive' | 'AutoETS') => ({ series: 'lane:INNSA>DEHAM', model, weeks: ahead, point: ahead.map(() => 3), lo80: ahead.map(() => 1), hi80: ahead.map(() => 5), backtestMae: 0.8, holdoutWeeks: 8 });
const results: JobResults = {
  version: 1, workspace: 'sandbox', simulated: true, inputNow: now, ranAt: now + 60_000, seconds: 12.5,
  engines: { forecast: ['builtin', 'statsforecast'], mining: 'builtin' },
  forecasts: [fc('seasonal_naive'), fc('AutoETS')],
  conformance: { cases: 10, meanFitness: 0.9, exact: 7, deviations: [], waits: [], variants: [], engine: 'builtin' },
};

function memory(team: string | null = 't1') {
  const docs = new Map<string, unknown>();
  let inserts = 0;
  const store: PyJobsStore = {
    async team() { return team; },
    async insert(t, events) { inserts++; for (const e of events) if (!docs.has(`${t}/${e.id}`)) docs.set(`${t}/${e.id}`, e); },
  };
  return { store, docs, inserts: () => inserts };
}
const env = { PYJOBS_SECRET: 'job-secret', SUPABASE_URL: 'http://x', SUPABASE_SERVICE_ROLE_KEY: 'k' };
const post = (body: unknown, secret = 'job-secret') => new Request('http://x/pyjobs', { method: 'POST', headers: { 'x-job-secret': secret }, body: JSON.stringify(body) });

// the events
const evs = jobEvents(results, now + 120_000);
ok('one event per forecast and one for the run', evs.length === 3 && evs.filter((e) => e.type === 'PYJOB_FORECAST').length === 2 && evs[2].type === 'PYJOB_RUN');
ok('sandbox events, marked simulated (rules 6, 8)', evs.every((e) => !('ws' in e) && e.simulated === true && !e.id.startsWith('live_')));
ok('ids come from the run, so a repeat is harmless', jobEvents(results, now + 999_999).map((e) => e.id).join() === evs.map((e) => e.id).join() && evs.every((e) => e.id.startsWith(jobRunId(results))));
ok('the run event carries the process report and the note', evs[2].type === 'PYJOB_RUN' && evs[2].conformance.cases === 10 && /Simulated/.test(evs[2].note));
ok('both event types have a security-pack family', Object.keys(PYJOB_EVENT_FAMILY).every((t) => !!(EVENT_FAMILY as Record<string, unknown>)[t]));
ok('secrets compare equal only when equal', sameSecret('abc', 'abc') && !sameSecret('abc', 'abd') && !sameSecret('abc', 'abcd') && !sameSecret('', 'a'));

const run = async () => {
  let m = memory();
  let r = await handlePyJobs(post({ input, results }), env, now, m.store);
  let j = await r.json();
  ok('good results are written: 200, three events', r.status === 200 && j.ok && j.events === 3 && j.simulated === true && m.docs.size === 3 && m.inserts() === 1);
  r = await handlePyJobs(post({ input, results }), env, now + 5000, m.store);
  ok('the same run again adds nothing', r.status === 200 && m.docs.size === 3);

  m = memory();
  r = await handlePyJobs(post({ input, results }, 'wrong'), env, now, m.store);
  ok('a wrong secret is refused and writes nothing', r.status === 401 && m.docs.size === 0);
  r = await handlePyJobs(post({ input, results }), { ...env, PYJOBS_SECRET: '' }, now, m.store);
  ok('no secret set: everything is refused', r.status === 401 && m.docs.size === 0);
  r = await handlePyJobs(post({ input, results: { ...results, workspace: 'live' } }), env, now, m.store);
  j = await r.json();
  ok('live results are refused with the reason, nothing written', r.status === 422 && j.problems.some((p: string) => /sandbox/.test(p)) && m.docs.size === 0);
  r = await handlePyJobs(post({ input, results: { ...results, simulated: false } }), env, now, m.store);
  ok('results that do not say simulated are refused', r.status === 422 && m.docs.size === 0);
  const bad = { ...results, forecasts: [{ ...fc('AutoETS'), lo80: ahead.map(() => 4) }] };
  r = await handlePyJobs(post({ input, results: bad }), env, now, m.store);
  ok('a range that does not hold its forecast refuses the whole run', r.status === 422 && m.docs.size === 0);
  r = await handlePyJobs(post({ results }), env, now, m.store);
  ok('results without their input are refused', r.status === 400 && m.docs.size === 0);
  r = await handlePyJobs(new Request('http://x/pyjobs', { method: 'POST', headers: { 'x-job-secret': 'job-secret' }, body: 'not json' }), env, now, m.store);
  ok('a body that is not JSON is refused', r.status === 400);
  r = await handlePyJobs(new Request('http://x/pyjobs', { method: 'POST', headers: { 'x-job-secret': 'job-secret' }, body: 'x'.repeat(3_000_001) }), env, now, m.store);
  ok('a body over the limit is refused', r.status === 413);
  r = await handlePyJobs(post({ input, results }), { ...env, PYJOBS_TEAM: 'not-a-uuid' }, now, m.store);
  ok('a team setting that is not a team id writes nothing', r.status === 503 && m.docs.size === 0);
  r = await handlePyJobs(post({ input, results }), env, now, memory(null).store);
  ok('no team to write to: refused', r.status === 503);
  const failing: PyJobsStore = { async team() { return 't1'; }, async insert() { throw new Error('down'); } };
  r = await handlePyJobs(post({ input, results }), env, now, failing);
  ok('a failed write answers 500 without detail', r.status === 500 && (await r.json()).reason === 'not recorded');
  r = await handlePyJobs(new Request('http://x/pyjobs'), env, now, m.store);
  j = await r.json();
  ok('GET says only whether it is set up', r.status === 200 && j.ok === true && Object.keys(j).sort().join() === 'ok,secret');
  r = await handlePyJobs(new Request('http://x/pyjobs', { method: 'PUT' }), env, now, m.store);
  ok('other methods are refused', r.status === 405);
  done();
};
await run();
