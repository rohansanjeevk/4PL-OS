// Loading a collection from Supabase (#274): small pages that follow the last id, a page cut in half when it runs
// past Postgres' time limit, a failed load tried again after a wait until it comes back, no retry after a refusal
// or after the screen unsubscribes, and the note on screen saying whether it is trying again.
import { ok, done } from './_ok';
import { LOAD_PAGE, MIN_PAGE, loadCollection, retryDelay, retryable, storeError, supabaseBackend } from '../../src/kernel/providers/supabase';
import { loadErrorNote, type RawDoc } from '../../src/kernel/store';

const team = 't1';
const ids = (n: number) => Array.from({ length: n }, (_, i) => `e${String(i).padStart(5, '0')}`);
const timeout = { code: '57014', message: 'canceling statement due to statement timeout' };
const refusal = { code: '42501', message: 'permission denied' };
const network = new TypeError('fetch failed');

interface Call {
  after: string | null;
  limit: number;
  range: boolean;
  in?: string[];
}

/** A fake Supabase client over one sorted list of docs. `fail(call)` returns an error for that request, or null. */
function fakeSb(all: string[], fail: (c: Call, i: number) => unknown = () => null) {
  const calls: Call[] = [];
  const channels: { removed: boolean }[] = [];
  const sb = {
    from: () => {
      const c: Call = { after: null, limit: Infinity, range: false };
      const q = {
        select: () => q,
        eq: () => q,
        order: () => q,
        gt: (_col: string, v: string) => ((c.after = v), q),
        limit: (n: number) => ((c.limit = n), q),
        range: () => ((c.range = true), q),
        in: (_col: string, v: string[]) => ((c.in = v), q),
        then: (res: (v: unknown) => void, rej: (e: unknown) => void) => {
          const i = calls.push(c) - 1;
          const err = fail(c, i);
          if (err instanceof Error) return Promise.reject(err).then(res, rej);
          if (err) return Promise.resolve({ data: null, error: err }).then(res, rej);
          const rows = (c.in ? all.filter((id) => c.in!.includes(id)) : all.filter((id) => c.after === null || id > c.after).slice(0, c.limit)).map((id) => ({ id, data: { id }, updated_at: '2026-12-19T00:00:00+00:00' }));
          return Promise.resolve({ data: rows, error: null }).then(res, rej);
        },
      };
      return q;
    },
    channel: () => {
      const ch = { removed: false, on: () => ch, subscribe: () => ch };
      channels.push(ch);
      return ch;
    },
    removeChannel: async (ch: { removed: boolean }) => {
      ch.removed = true;
    },
  };
  return { sb: sb as never, calls, channels };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

await (async () => {
  // 1. small pages that follow the last id
  ok('a page is well under the 1,000 rows that timed out', LOAD_PAGE <= 250 && MIN_PAGE >= 1 && MIN_PAGE < LOAD_PAGE);
  const many = ids(1124);
  const a = fakeSb(many);
  const got = await loadCollection(a.sb, team, 'events');
  ok('every document of 1,124 comes back once', got.size === 1124 && [...got.keys()].every((k, i) => k === many[i]));
  ok('each request asks for one page and none uses an offset', a.calls.length === Math.ceil(1124 / LOAD_PAGE) && a.calls.every((c) => c.limit === LOAD_PAGE && !c.range), JSON.stringify(a.calls.length));
  ok('each page starts after the last id of the one before', a.calls[0].after === null && a.calls.slice(1).every((c, i) => c.after === many[(i + 1) * LOAD_PAGE - 1]));
  const exact = fakeSb(ids(LOAD_PAGE * 2));
  ok('a collection of exactly two pages ends on an empty third', (await loadCollection(exact.sb, team, 'events')).size === LOAD_PAGE * 2 && exact.calls.length === 3);
  const none = fakeSb([]);
  ok('an empty collection is one request', (await loadCollection(none.sb, team, 'events')).size === 0 && none.calls.length === 1);

  // 2. a page that runs past the time limit is asked for again at half the size
  const b = fakeSb(many, (c, i) => (i === 1 ? timeout : null));
  const gotB = await loadCollection(b.sb, team, 'events');
  ok('a timed-out page is asked for again at half the size, from the same place', b.calls[2].limit === LOAD_PAGE / 2 && b.calls[2].after === b.calls[1].after);
  ok('the load still returns every document after a timeout', gotB.size === 1124);
  const c = fakeSb(many, () => timeout);
  const errC = await loadCollection(c.sb, team, 'events').then(() => null, (e: { code: string }) => e);
  ok('a page that times out at the smallest size gives up as unavailable', errC?.code === 'unavailable' && c.calls.at(-1)!.limit === MIN_PAGE);
  const d = fakeSb(many, (_c, i) => (i === 0 ? refusal : null));
  const errD = await loadCollection(d.sb, team, 'events').then(() => null, (e: { code: string }) => e);
  ok('a refusal is not retried and stays a refusal', errD?.code === 'invalid_argument' && d.calls.length === 1);

  // 3. which errors are tried again
  ok('a statement timeout counts as unavailable', storeError(timeout).code === 'unavailable');
  ok('an error mapped once keeps its code when mapped again', storeError(storeError(refusal)).code === 'invalid_argument' && storeError(storeError(network)).code === 'unavailable');
  ok('unavailable and busy are tried again, a refusal is not', retryable('unavailable') && retryable('resource_exhausted') && !retryable('invalid_argument'));
  ok('the wait grows and stops at 30 seconds', retryDelay(0) === 1000 && retryDelay(1) === 2000 && retryDelay(3) === 8000 && retryDelay(10) === 30_000);

  // 4. a subscription keeps trying after the store does not answer, and the screen is told
  const m = { teamId: team, teamName: 'Team', role: 'contributor' as const };
  const fast = { retryDelay: () => 5 };
  const e = fakeSb(ids(30), (_c, i) => (i < 2 ? network : null));
  const errs: { code: string; retrying?: boolean }[] = [];
  let lists: RawDoc[][] = [];
  const stopE = supabaseBackend(e.sb, m, {}, fast).subscribe('events', (l) => lists.push(l), (x) => errs.push(x));
  await sleep(80);
  ok('each failed load is reported as unavailable and retrying', errs.length === 2 && errs.every((x) => x.code === 'unavailable' && x.retrying === true), JSON.stringify(errs));
  // two failed lists, then the list (one page and the empty page that ends it) and one fetch of all 30 by id (#368)
  ok('the load comes back after two failures with every document', lists.length === 1 && lists[0].length === 30 && e.calls.length === 5, String(e.calls.length));
  stopE();
  ok('unsubscribing removes the live channel', e.channels[0].removed);

  // 5. a refusal is reported once and not tried again
  const f = fakeSb(ids(5), () => refusal);
  const errsF: { code: string; retrying?: boolean }[] = [];
  const stopF = supabaseBackend(f.sb, m, {}, fast).subscribe('events', () => {}, (x) => errsF.push(x));
  await sleep(40);
  ok('a refusal is reported once, not retrying', errsF.length === 1 && errsF[0].code === 'invalid_argument' && !errsF[0].retrying && f.calls.length === 1, JSON.stringify({ errsF, n: f.calls.length }));
  stopF();

  // 6. no retry after the screen unsubscribes
  const g = fakeSb(ids(5), () => network);
  lists = [];
  const stopG = supabaseBackend(g.sb, m, {}, { retryDelay: () => 20 }).subscribe('events', (l) => lists.push(l), () => {});
  await sleep(5);
  stopG();
  const before = g.calls.length;
  await sleep(60);
  ok('a retry waiting when the screen unsubscribes never runs', g.calls.length === before && before === 1 && lists.length === 0);

  // 7. the note on screen
  ok('a store that will try again says so', loadErrorNote({ code: 'unavailable', retrying: true }) === 'The shared store did not answer (unavailable). Trying again.');
  ok('a refusal says it refused', loadErrorNote({ code: 'invalid_argument' }) === 'The shared store refused the subscription (invalid_argument).');
  ok('another backend that does not retry keeps the old wording', loadErrorNote({ code: 'unavailable' }) === 'The shared store refused the subscription (unavailable).');
  ok('a revoked connection says it was lost', loadErrorNote({ code: 'revoked' }) === 'Connection to the shared store was lost.');
})();

done();
