// A fast start for the standalone app (#368): a first load fetches documents by id, a few requests at a time,
// after listing ids and change times; a load asked for while one runs no longer starts over; a browser copy is
// shown at once and the next load fetches only what is new or changed and drops what is gone; live changes made
// during a load are kept; and a copy is never mistaken for a full one.
import { ok, done } from './_ok';
import { FETCH_CHUNK, fetchDocs, listCollection, supabaseBackend, syncCollection } from '../../src/kernel/providers/supabase';
import { memoryCache, stamp } from '../../src/kernel/providers/doccache';
import type { RawDoc } from '../../src/kernel/store';

const team = 't1';
type Row = { id: string; data: Record<string, unknown>; updated_at: string };
const t0 = '2026-12-19T10:00:00.000001+00:00';
const t1 = '2026-12-19T11:00:00.5+00:00';
const rows = (n: number, at = t0): Row[] => Array.from({ length: n }, (_, i) => ({ id: `bat_${String(i).padStart(5, '0')}`, data: { kind: 'batch', n: i }, updated_at: at }));

interface Call {
  kind: 'list' | 'fetch';
  ids?: string[];
}

/** A fake Supabase over one table of rows, with a fake live channel the test can drive. `delay` holds every request. */
function fakeSb(table: Row[], delay = 0) {
  const calls: Call[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const handlers: { changes?: (p: unknown) => void; system?: (p: unknown) => void } = {};
  const sb = {
    from: () => {
      let cols = '';
      let after: string | null = null;
      let limit = Infinity;
      let ids: string[] | null = null;
      const q = {
        select: (c: string) => ((cols = c), q),
        eq: () => q,
        order: () => q,
        gt: (_c: string, v: string) => ((after = v), q),
        limit: (n: number) => ((limit = n), q),
        in: (_c: string, v: string[]) => ((ids = v), q),
        then: (res: (v: unknown) => void, rej: (e: unknown) => void) => {
          const list = !cols.includes('data');
          calls.push(list ? { kind: 'list' } : { kind: 'fetch', ids: ids ?? [] });
          inFlight++;
          maxInFlight = Math.max(maxInFlight, inFlight);
          const sorted = [...table].sort((a, b) => (a.id < b.id ? -1 : 1));
          const out = list
            ? sorted.filter((r) => after === null || r.id > after).slice(0, limit).map((r) => ({ id: r.id, updated_at: r.updated_at }))
            : sorted.filter((r) => ids!.includes(r.id)).map((r) => ({ ...r }));
          return new Promise((r) => setTimeout(r, delay)).then(() => {
            inFlight--;
            return { data: out, error: null };
          }).then(res, rej);
        },
      };
      return q;
    },
    channel: () => {
      const ch = {
        on: (kind: string, _f: unknown, cb: (p: unknown) => void) => {
          if (kind === 'postgres_changes') handlers.changes = cb;
          else handlers.system = cb;
          return ch;
        },
        subscribe: () => ch,
      };
      return ch;
    },
    removeChannel: async () => {},
  };
  return {
    sb: sb as never,
    calls,
    table,
    maxInFlight: () => maxInFlight,
    confirm: () => handlers.system?.({ extension: 'postgres_changes', status: 'ok' }),
    live: (eventType: 'INSERT' | 'UPDATE' | 'DELETE', row: Row) =>
      handlers.changes?.({ eventType, new: { ...row, team_id: team, collection: 'events' }, old: { ...row, team_id: team, collection: 'events' } }),
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const m = { teamId: team, teamName: 'Team', role: 'contributor' as const };

await (async () => {
  // 1. one time format for updated_at, whichever way it arrives
  ok('PostgREST and realtime spellings of one time read the same', stamp('2026-12-19T12:57:55.083694+00:00') === stamp('2026-12-19 12:57:55.083694+00'));
  ok('a time with fewer decimals is padded, not misread', stamp('2026-12-19T12:57:55.5+00:00') === stamp('2026-12-19T12:57:55.500000Z') && stamp('2026-12-19T12:57:55.5Z') !== stamp('2026-12-19T12:57:55.05Z'));
  ok('another time zone names the same instant', stamp('2026-12-19T18:27:55+05:30') === stamp('2026-12-19T12:57:55Z'));

  // 2. listing ids reads no bodies and ends only on an empty page
  const a = fakeSb(rows(2500));
  const listed = await listCollection(a.sb, team, 'events');
  ok('every id is listed once with its change time', listed.size === 2500 && [...listed.values()].every((v) => v === stamp(t0)));
  ok('a list of 2,500 is three pages and the empty page that ends it', a.calls.length === 4 && a.calls.every((c) => c.kind === 'list'));

  // 3. fetching by id: in chunks, a few at a time, each id once
  const b = fakeSb(rows(1403), 3);
  const want = rows(1403).map((r) => r.id);
  let seen = 0;
  const got = await fetchDocs(b.sb, team, 'events', want, (n) => (seen = n));
  ok('every document comes back once', got.length === 1403 && new Set(got.map((d) => d.id)).size === 1403);
  ok('requests carry at most the chunk size', b.calls.every((c) => (c.ids?.length ?? 0) <= FETCH_CHUNK) && b.calls.length === Math.ceil(1403 / FETCH_CHUNK));
  ok('several requests run at once, not one after another', b.maxInFlight() > 1 && b.maxInFlight() <= 4, String(b.maxInFlight()));
  ok('progress reaches the total', seen === 1403);

  // 4. a sync against a copy fetches only what is new or changed and names what is gone
  const c = fakeSb([...rows(10), { id: 'bat_new', data: { kind: 'batch', n: 99 }, updated_at: t0 }]);
  c.table[3] = { ...c.table[3], data: { kind: 'batch', n: 333 }, updated_at: t1 };
  const have = new Map(rows(10).map((r) => [r.id, { at: stamp(r.updated_at) }]));
  have.set('bat_old', { at: stamp(t0) });
  const r = await syncCollection(c.sb, team, 'events', have);
  ok('only the new and the changed document are fetched', JSON.stringify(r.put.map((d) => d.id).sort()) === JSON.stringify(['bat_00003', 'bat_new']));
  ok('a document gone from the store is named', JSON.stringify(r.gone) === JSON.stringify(['bat_old']) && r.total === 11);

  // 5. a first load with no copy: one load even when the live subscription confirms mid-way, then saved in full
  const cache = memoryCache();
  const d = fakeSb(rows(300), 5);
  const lists: { n: number; fromCache: boolean }[] = [];
  const progress: number[] = [];
  const stopD = supabaseBackend(d.sb, m, {}, { cache }).subscribe('events', (l, meta) => lists.push({ n: l.length, fromCache: meta.fromCache }), () => {}, (n) => progress.push(n));
  await sleep(8);
  d.confirm(); // the live channel says it is ready while the first load is still running
  await sleep(120);
  const fetchedIds = d.calls.filter((x) => x.kind === 'fetch').flatMap((x) => x.ids ?? []);
  ok('the first load is not thrown away and repeated: each document is fetched once', fetchedIds.length === 300, String(fetchedIds.length));
  ok('the load asked for mid-way runs once afterwards and only lists', d.calls.filter((x) => x.kind === 'list').length === 4);
  ok('the screen gets every document, confirmed by the store', lists.length >= 1 && lists.at(-1)!.n === 300 && !lists.at(-1)!.fromCache && lists.every((l) => !l.fromCache));
  ok('a first load reports its progress', progress.length > 1 && progress.at(-1) === 300);
  ok('the whole collection is saved to the browser copy', (await cache.read('events'))?.length === 300);
  stopD();

  // 6. the next visit: the copy is on screen before the store answers, then only changes are fetched
  const e = fakeSb(rows(300), 30);
  e.table.splice(0, 1); // one document compacted away since
  e.table.push({ id: 'bat_zzz', data: { kind: 'batch', n: 1000 }, updated_at: t1 });
  const listsE: { ids: string[]; fromCache: boolean }[] = [];
  const stopE = supabaseBackend(e.sb, m, {}, { cache }).subscribe('events', (l: RawDoc[], meta) => listsE.push({ ids: l.map((x) => x.id), fromCache: meta.fromCache }), () => {}, () => ok('no progress note when a copy is on screen', false));
  await sleep(10);
  ok('the screen shows the copy before the store has answered', listsE.length === 1 && listsE[0].fromCache && listsE[0].ids.length === 300 && e.calls.length <= 1);
  await sleep(150);
  const last = listsE.at(-1)!;
  ok('then the store confirms it with the changes in', !last.fromCache && last.ids.length === 300 && last.ids.includes('bat_zzz') && !last.ids.includes('bat_00000'));
  ok('only the new document is fetched', JSON.stringify(e.calls.filter((x) => x.kind === 'fetch').flatMap((x) => x.ids ?? [])) === JSON.stringify(['bat_zzz']));
  await sleep(1100);
  const saved = await cache.read('events');
  ok('the copy follows: the new one in, the gone one out', !!saved && saved.length === 300 && saved.some((x) => x.id === 'bat_zzz') && !saved.some((x) => x.id === 'bat_00000'));

  // 7. a live change during a load is not undone by the load
  e.table.push({ id: 'bat_late', data: { kind: 'batch', n: 2 }, updated_at: t1 });
  e.confirm(); // a load starts: it will list bat_late and fetch the old body
  await sleep(5);
  e.live('UPDATE', { id: 'bat_late', data: { kind: 'batch', n: 3 }, updated_at: '2026-12-19T12:00:00Z' });
  e.live('DELETE', { id: 'bat_00001', data: {}, updated_at: t0 });
  await sleep(150);
  const ids7 = listsE.at(-1)!.ids;
  ok('a document deleted live stays deleted after the load', !ids7.includes('bat_00001'));
  stopE();
  const late = (await cache.read('events'))?.find((x) => x.id === 'bat_late');
  ok('the live version is the one kept, on screen and in the copy', (late?.data as { n?: number })?.n === 3, JSON.stringify(late));

  // 8. a copy that was never saved in full is never read as the whole collection
  const fresh = memoryCache();
  await fresh.write('events', { put: [{ id: 'x', data: {}, at: '1' }] });
  ok('a partial write to an unsaved collection is dropped', (await fresh.read('events')) === null);
})();

done();
