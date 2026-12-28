// Whose store the artifact opens (#1623): the team's for whoever may write to it, a copy of their own for everybody else, who
// never read the team's. The stand-in follows the platform's documentation: `can` answers null to somebody outside the team, a
// refused write fails with a code that has varied (`not-found` seen, `invalid_argument` documented), and a read is never refused, it only comes back empty.
import { ok, done } from './_ok';
import { connect, openOwnCopy, type Backend } from '../../src/kernel/store';

const kept = new Map<string, string>();
let room = Infinity;
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => kept.get(k) ?? null, removeItem: (k: string) => kept.delete(k), setItem: (k: string, v: string) => { if (v.length > room) throw new Error('QuotaExceededError'); kept.set(k, v); } },
});
const page = Object.assign(new EventTarget(), { setTimeout: globalThis.setTimeout.bind(globalThis), clearTimeout: globalThis.clearTimeout.bind(globalThis) }) as unknown as Window;
Object.defineProperty(globalThis, 'window', { configurable: true, value: page });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Who { user?: object | null; userMs?: number; db?: boolean; dbMs?: number; writes?: 'yes' | 'no' | 'down'; code?: string | null; throws?: boolean }
let read = 0;
let touched: string[] = [];
function enter(w: Who) {
  read = 0;
  touched = [];
  const refuse = () => (w.writes === 'no' ? Promise.reject(w.code === null ? new TypeError('Failed to fetch') : { code: w.code ?? 'not-found' }) : w.writes === 'down' ? Promise.reject({ code: 'unavailable' }) : Promise.resolve());
  const db = {
    collection: () => ({ onSnapshot: (cb: (s: unknown) => void) => (read++, cb({ docs: [{ id: 'team', data: () => ({ team: true }) }], metadata: { fromCache: false } }), () => {}) }),
    doc: (path: string) => ({ set: () => (touched.push(`set ${path}`), refuse()), delete: () => (touched.push(`delete ${path}`), refuse()) }),
  };
  (window as unknown as { claude: unknown }).claude = {
    use: async (n: string) => {
      if (n === 'user') { await wait(w.userMs ?? 1); if (w.throws) throw new Error('no'); return w.user ?? null; }
      await wait(w.dbMs ?? 1);
      return w.db === false ? null : db;
    },
  };
}
const person = (can: boolean | null, edit = false) => ({ can: async () => can, canEdit: async () => edit, isOwner: async () => false });
const took = async (f: () => Promise<Backend>) => { const t = Date.now(); const b = await f(); return { b, ms: Date.now() - t }; };
const fresh = () => kept.clear();
const own = (b: Backend) => b.mode === 'local' && read === 0;

enter({ user: person(true, true) });
ok('the owner opens the team’s store', (await connect(200)).mode === 'shared' && !touched.length);
fresh(); enter({ user: person(true) });
ok('so does a contributor', (await connect(200)).mode === 'shared' && !touched.length);
fresh(); enter({ user: person(false) });
ok('somebody told they may not write gets their own copy, and the team’s is never read', own(await connect(200)) && !touched.length);
fresh(); enter({ user: person(false), dbMs: 5000 });
{ const r = await took(() => connect(3000)); ok('at once, without waiting for a slow store', own(r.b) && r.ms < 300, `${r.ms} ms`); }
fresh(); enter({ user: person(null), writes: 'no' });
ok('a signed-in stranger the platform says nothing about is refused a write, so gets their own copy', own(await connect(200)) && touched.length === 1 && touched[0].startsWith('delete '), touched.join());
for (const code of ['not-found', 'not_found', 'invalid_argument', 'invalid-argument', 'permission_denied', 'permission-denied', 'something_new']) {
  fresh(); enter({ user: person(null), writes: 'no', code });
  ok(`a write refused with ${code} is a no`, own(await connect(200)));
}
for (const code of ['unavailable', 'resource_exhausted', 'resource-exhausted', 'cancelled', 'revoked', null]) {
  fresh(); enter({ user: person(null), writes: 'no', code });
  ok(`one that fails with ${code ?? 'no code, a lost connection'} settles nothing, so it is as before`, (await connect(200)).mode === 'shared');
}
fresh(); enter({ user: person(null), writes: 'yes' });
ok('a contributor the platform says nothing about still opens the team’s store', (await connect(200)).mode === 'shared');
fresh(); enter({ user: person(null, true), writes: 'no' });
ok('an editor is not asked', (await connect(200)).mode === 'shared' && !touched.length);
fresh(); enter({ user: null, writes: 'no' });
ok('with no answer about the person at all, the write still decides', own(await connect(200)));
fresh(); enter({ throws: true, writes: 'down' });
ok('when nothing answers, it is as before: the team’s store', (await connect(200)).mode === 'shared');
fresh(); enter({ user: null, db: false, dbMs: 20 });
{ const r = await took(() => connect(3000)); ok('somebody not signed in gets their own copy as soon as the store says there is none', own(r.b) && r.ms < 300, `${r.ms} ms`); }
fresh(); enter({ user: null, dbMs: 60_000 });
{ const r = await took(() => connect(150)); ok('or when the wait is over, in a browser that never opened the team’s store', own(r.b) && r.ms >= 140); }
fresh(); enter({ user: null, dbMs: 60_000 });
{ const c = connect(5000); await wait(30); openOwnCopy(); const r = await took(() => c); ok('or at once, by their own choice', own(r.b) && r.ms < 200); }

// ---- the slow line ----
fresh(); enter({ user: person(true) });
await connect(200);
enter({ user: person(true), dbMs: 400, userMs: 350 });
{ const r = await took(() => connect(50)); ok('a team member on a slow line is never put in an empty copy: the wait goes on past its end', r.b.mode === 'shared' && r.ms >= 390, `${r.b.mode} ${r.ms} ms`); }
kept.delete('fourpl.sharedOpened'); kept.set('fourpl.team', '1');
enter({ user: null, db: false });
{ const r = await Promise.race([connect(50).then(() => 'opened'), wait(300).then(() => 'asks')]); ok('the name the first version used still counts', r === 'asks'); }
kept.delete('fourpl.team'); kept.set('fourpl.sharedOpened', '1');
enter({ user: null, db: false });
{ const r = await Promise.race([connect(50).then(() => 'opened'), wait(300).then(() => 'asks')]); ok('nor when the store says no: they are asked first', r === 'asks'); }
enter({ user: person(true), dbMs: 300, userMs: 5 });
{ const c = connect(5000); await wait(20); openOwnCopy(); const b = await c; let told = false; void b.late?.then(() => (told = true)); await wait(500); ok('one who chose the copy is told when the team’s store answers', b.mode === 'local' && told); }
fresh(); enter({ user: person(null), dbMs: 200, writes: 'no' });
{ const b = await connect(50); let told = false; void b.late?.then(() => (told = true)); await wait(400); ok('a stranger is not', b.mode === 'local' && !told); }

// ---- when the browser is full ----
fresh(); enter({ user: person(false) });
{
  const b = await connect(200);
  const said: boolean[] = [];
  b.onFull?.((f) => said.push(f));
  await b.set('events/a', { x: 1 });
  await wait(450);
  const before = kept.get('fourpl-os-local-v1');
  room = 40;
  await b.set('events/b', { x: 'y'.repeat(100) });
  await wait(450);
  ok('a full browser is said, and what was saved before stays', said.join() === 'true' && kept.get('fourpl-os-local-v1') === before && !!before, said.join());
  await b.del('events/b');
  await wait(450);
  ok('and taken back once it fits again', said.join() === 'true,false', said.join());
}
done();
