// Several people writing to the shared artifact store at once (#906). Each "browser" is its own provider instance
// (`connect()` over `window.claude.use('db')`) with its own write queue, writing the way the kernel's `put` does
// (`workspacePath` + `stampWorkspace`). The store is an in-memory stand-in for the db capability.
//
// What the stand-in assumes about the real capability (from its documentation where it says so, otherwise a guess):
// - `doc(path).set(data)` replaces the whole document; there is no merge and no transaction (documented). Two sets on
//   one path keep whichever reached the store last: last writer wins, per document.
// - `collection(name).onSnapshot` sends every document of the collection after each change, to every subscriber.
// - A document over 256 KB is refused with an error, not truncated or stored in part. The size is counted here as
//   the UTF-8 bytes of its JSON, and the error code is a guess ('invalid_argument'); what matters is that it is not
//   'unavailable' or 'resource_exhausted', so the write queue treats it as final and the caller sees the refusal.
//
// What this shows: a document whose key is a hash of its own event ids (single events, putBatch, the simulator, sample
// seeds) is safe under any interleaving, because two writers racing on it write the same ids and `flatten` keeps one
// copy of each. A key that is not taken from the content loses the earlier writer's events. Posting a staging item
// used such a key (item id + shipment) until #906; it is now keyed by its event ids (`postingDocs` in intake.ts).
//
// Not covered, written down here: compaction (admins) deletes the event documents it saw for a finished shipment after
// writing its archive. An event someone writes for that shipment in a new document meanwhile is not deleted, but stays
// in the log without the shipment's earlier events until it is compacted too. Nothing in the kernel caps a batch at
// 256 KB either; its batches are 40 events or one shipment's rows, far below it (checked in part 5).
import { ok, done } from './_ok';
import { connect, WriteQueue, type Backend, type RawDoc } from '../../src/kernel/store';
import { flatten, project } from '../../src/kernel/projector';
import { stampWorkspace, workspacePath, inWorkspace, LIVE_DOC, type Workspace } from '../../src/kernel/work';
import { postingDocs, toEvents, type Candidate, type StagingItem } from '../../src/kernel/intake';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { hash } from '../../src/kernel/ids';
import type { KernelEvent } from '../../src/kernel/types';

const LIMIT = 256 * 1024;
const D = 864e5;
const now = Math.floor(Date.UTC(2026, 11, 22) / D) * D;
const settle = () => new Promise((r) => setTimeout(r, 0));
const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v), 'utf8');

// ---------- the stand-in for window.claude.use('db') ----------
type Held = { path: string; data: Record<string, unknown> | null; resolve: () => void; reject: (e: unknown) => void };
class FakeStore {
  docs = new Map<string, Record<string, unknown>>();
  subs = new Set<{ col: string; cb: (snap: unknown) => void }>();
  held: Held[] | null = null; // while holding, writes wait so the test chooses the order they land in
  private emit(col: string) {
    const list = [...this.docs].filter(([p]) => p.slice(0, p.lastIndexOf('/')) === col);
    const snap = { docs: list.map(([p, d]) => ({ id: p.slice(p.lastIndexOf('/') + 1), data: () => structuredClone(d) })), metadata: { fromCache: false } };
    for (const s of this.subs) if (s.col === col) queueMicrotask(() => s.cb(snap));
  }
  private apply(w: Held) {
    if (w.data && bytes(w.data) > LIMIT) return w.reject({ code: 'invalid_argument', message: 'document is larger than 256 KB' });
    if (w.data) this.docs.set(w.path, structuredClone(w.data));
    else this.docs.delete(w.path);
    w.resolve();
    this.emit(w.path.slice(0, w.path.lastIndexOf('/')));
  }
  private write(path: string, data: Record<string, unknown> | null) {
    return new Promise<void>((resolve, reject) => {
      const w = { path, data, resolve, reject };
      if (this.held) this.held.push(w);
      else this.apply(w);
    });
  }
  hold() {
    this.held = [];
  }
  /** Land the held writes, in the order `pick` sorts them, and stop holding. */
  release(pick: (ws: Held[]) => Held[] = (ws) => ws) {
    const ws = pick(this.held ?? []);
    this.held = null;
    ws.forEach((w) => this.apply(w));
  }
  /** One handle per browser, as `use('db')` gives each page its own. */
  handle() {
    return {
      collection: (col: string) => ({
        onSnapshot: (cb: (snap: unknown) => void) => {
          const s = { col, cb };
          this.subs.add(s);
          this.emit(col);
          return () => this.subs.delete(s);
        },
      }),
      doc: (path: string) => ({ set: (d: Record<string, unknown>) => this.write(path, d), delete: () => this.write(path, null) }),
    };
  }
}

interface Browser {
  name: string;
  backend: Backend;
  queue: WriteQueue;
  seen: RawDoc[];
  fatal: { code: string }[];
  put: (path: string, data: unknown, ws?: Workspace) => Promise<void>;
}
async function browser(store: FakeStore, name: string): Promise<Browser> {
  (globalThis as { window?: unknown }).window = { claude: { use: async (n: string) => (n === 'db' ? store.handle() : null) } };
  const backend = await connect(1000);
  const b: Browser = {
    name,
    backend,
    queue: new WriteQueue(backend),
    seen: [],
    fatal: [],
    // what the kernel's put does: the workspace decides the path and the stamp
    put: (path, data, ws = 'sandbox') => b.queue.put(workspacePath(path, ws), stampWorkspace(path, data as Record<string, unknown>, ws)),
  };
  b.queue.onFatal = (e) => b.fatal.push(e);
  backend.subscribe('events', (d) => (b.seen = d), () => {});
  return b;
}

const idsIn = (docs: RawDoc[]) => flatten(docs).map((e) => e.id);
const dupes = (xs: string[]) => xs.length - new Set(xs).size;
const plain = (m: Map<string, unknown>) => JSON.stringify([...m].sort(([a], [b]) => (a < b ? -1 : 1)));
const view = (b: Browser, ws: Workspace = 'sandbox') => project(flatten(b.seen).filter((e) => inWorkspace(e, ws)), now);

// ---------- the fixture: six simulated shipments ----------
const ships = Array.from({ length: 6 }, (_, i) => {
  const { id, plan, createdAt } = makePlan(i, 906, now, 20);
  const created = creationEvent(id, plan, createdAt);
  const later = script(id, plan, []).filter((e) => e.recordedAt <= now);
  return { id, plan, created, later };
});
const everything = ships.flatMap((s) => [s.created, ...s.later]);
ok('the fixture has shipments with events after creation', ships.every((s) => s.later.length > 0), `${everything.length} events`);

// ---------- 1. two browsers, interleaved writes to different documents and the same events ----------
{
  const store = new FakeStore();
  const a = await browser(store, 'A');
  const b = await browser(store, 'B');
  ok('each browser is its own shared provider', a.backend.mode === 'shared' && b.backend.mode === 'shared' && a.backend !== b.backend);
  const writes: Promise<void>[] = [];
  ships.forEach((s, i) => {
    const w = i % 2 ? b : a;
    // the sample seed's document (kernel: `bat_${hash(id + ':seed')}`), one browser each
    writes.push(w.put(`events/bat_${hash(s.id + ':seed')}`, { kind: 'batch', source: 'sim', label: `Simulated shipment ${s.plan.ref}`, events: [s.created] }));
    // then both browsers write every later event as its own document, interleaved, so each event is written twice
    s.later.forEach((e, j) => {
      const [first, second] = j % 2 ? [a, b] : [b, a];
      writes.push(first.put(`events/${e.id}`, { kind: 'event', event: e }), second.put(`events/${e.id}`, { kind: 'event', event: e }));
    });
  });
  await Promise.all(writes);
  await settle();
  const want = new Set(everything.map((e) => e.id));
  for (const w of [a, b]) {
    const got = idsIn(w.seen);
    ok(`${w.name}: no event lost after both wrote`, got.length === want.size && got.every((id) => want.has(id)), `${got.length} of ${want.size}`);
    ok(`${w.name}: no event twice, though each was written by both`, dupes(got) === 0);
  }
  ok('one document per event written twice, not two', store.docs.size === ships.length + ships.reduce((n, s) => n + s.later.length, 0));
  ok('both browsers project the same shipments', plain(view(a)) === plain(view(b)) && view(a).size === ships.length);
  ok('and the same as projecting the events directly', plain(view(a)) === plain(project([...everything].sort((x, y) => x.recordedAt - y.recordedAt || (x.id < y.id ? -1 : 1)), now)));
}

// ---------- 2. two browsers racing on one batch document ----------
// Shipment 0's leg 1, rows of one staging item that both people have open.
const s0 = ships[0];
const leg = s0.plan.legs[0];
const codes = leg.milestones.map((m) => m.code);
const cand = (row: number): Candidate => ({ row, classifier: 'ACT', code: codes[row % codes.length], at: now - row * 3600e3, location: leg.from, shipmentId: s0.id, legSeq: leg.seq, include: true, errors: [], warnings: [] });
const item: StagingItem = { id: 'stg_906', source: 'csv', label: 'Carrier update.csv', createdAt: now, createdBy: 'u1', status: 'pending', candidates: [1, 2, 3].map(cand) };
const evA = toEvents(item, [cand(1), cand(2)], 'uA'); // A ticks rows 1 and 2
const evB = toEvents(item, [cand(1), cand(3)], 'uB'); // B ticks rows 1 and 3
const row2 = evA[1].id;

for (const order of ['A lands first', 'B lands first'] as const) {
  // 2a. the key the kernel used before #906: item and shipment, not the content
  const store = new FakeStore();
  const a = await browser(store, 'A');
  const b = await browser(store, 'B');
  const oldKey = `events/bat_${hash(item.id + ':' + s0.id)}`;
  store.hold();
  const pa = a.put(oldKey, { kind: 'batch', source: 'csv', label: item.label, events: evA });
  const pb = b.put(oldKey, { kind: 'batch', source: 'csv', label: item.label, events: evB });
  await settle();
  store.release((ws) => (order === 'A lands first' ? ws : [...ws].reverse()));
  await Promise.all([pa, pb]);
  await settle();
  const got = new Set(idsIn(a.seen));
  const lost = [...evA, ...evB].filter((e) => !got.has(e.id)).length;
  ok(`a key not taken from the content keeps only the later writer's rows (${order}; why the staging key changed)`, store.docs.size === 1 && lost === 1 && plain(view(a)) === plain(view(b)), `${lost} lost`);

  // 2b. the same race through postingDocs, as the kernel posts now
  const store2 = new FakeStore();
  const c = await browser(store2, 'A');
  const d = await browser(store2, 'B');
  const docsA = postingDocs(item, evA);
  const docsB = postingDocs(item, evB);
  store2.hold();
  const ps = [...docsA.map((x) => c.put(x.path, x.doc)), ...docsB.map((x) => d.put(x.path, x.doc))];
  await settle();
  store2.release((ws) => (order === 'A lands first' ? ws : [...ws].reverse()));
  await Promise.all(ps);
  await settle();
  const got2 = idsIn(c.seen);
  const want2 = new Set([...evA, ...evB].map((e) => e.id));
  ok(`postingDocs: two people posting different rows both keep theirs (${order})`, got2.length === want2.size && got2.every((id) => want2.has(id)) && got2.includes(row2), `${got2.length} of ${want2.size}`);
  ok(`postingDocs: the row both ticked is there once (${order})`, dupes(got2) === 0 && dupes(idsIn(d.seen)) === 0);
  ok(`postingDocs: both browsers project the same (${order})`, plain(view(c)) === plain(view(d)));
}
{
  // the same rows posted twice go to the same document with the same ids: a repeat is harmless
  const p1 = postingDocs(item, evA);
  const p2 = postingDocs(item, toEvents(item, [cand(2), cand(1)], 'uB'));
  ok('the same rows give the same document key, whoever posts them and in any order', p1.length === 1 && p1[0].path === p2[0].path && p1[0].path.startsWith('events/bat_'));
  ok('one row for a shipment is stored as a single event', postingDocs(item, [evA[0]])[0].path === `events/${evA[0].id}`);
  const two = postingDocs(item, [...evA, { ...evA[0], id: 'evt_other', shipmentId: ships[1].id, aggregateId: ships[1].id }]);
  ok('one document per shipment touched', two.length === 2);
}

// ---------- 3. a content-keyed batch raced by two browsers (putBatch, sensor readings, the simulator) ----------
{
  const store = new FakeStore();
  const a = await browser(store, 'A');
  const b = await browser(store, 'B');
  const chunk = ships[2].later.slice(0, 40);
  const path = `events/bat_${hash(chunk.map((e) => e.id).join(','))}`;
  store.hold();
  const ps = [a.put(path, { kind: 'batch', source: 'sim', label: 'A', events: chunk }), b.put(path, { kind: 'batch', source: 'sim', label: 'B', events: chunk })];
  await settle();
  store.release((ws) => [...ws].reverse());
  await Promise.all(ps);
  await settle();
  ok('a content-keyed batch written by both at once is one document with every event', store.docs.size === 1 && idsIn(a.seen).length === chunk.length && plain(view(a)) === plain(view(b)));
}

// ---------- 4. the live workspace ----------
{
  const store = new FakeStore();
  const a = await browser(store, 'A');
  const b = await browser(store, 'B');
  const s = ships[3];
  await Promise.all([
    a.put(`events/${s.created.id}`, { kind: 'event', event: s.created }, 'live'),
    b.put(`events/${s.created.id}`, { kind: 'event', event: s.created }, 'live'),
    ...s.later.map((e, i) => (i % 2 ? a : b).put(`events/${e.id}`, { kind: 'event', event: e }, 'live')),
    ...postingDocs(item, evA).map((x) => a.put(x.path, x.doc, 'live')),
    ...postingDocs(item, evB).map((x) => b.put(x.path, x.doc, 'live')),
    a.put(`events/${s.created.id}`, { kind: 'event', event: s.created }, 'sandbox'),
  ]);
  await settle();
  const live = flatten(b.seen).filter((e) => inWorkspace(e, 'live'));
  ok('live: every document has its live path', [...store.docs.keys()].filter((p) => p !== `events/${s.created.id}`).every((p) => p.startsWith(`events/${LIVE_DOC}`)));
  ok('live: no event lost or twice', live.length === 1 + s.later.length + 3 && dupes(live.map((e) => e.id)) === 0, `${live.length}`);
  ok('live: both browsers project the same', plain(view(a, 'live')) === plain(view(b, 'live')) && view(a, 'live').has(s.id));
  ok('live: the sandbox copy stays apart', flatten(a.seen).filter((e) => inWorkspace(e, 'sandbox')).length === 1);
}

// ---------- 5. batches near the 256 KB limit ----------
{
  const store = new FakeStore();
  const a = await browser(store, 'A');
  const b = await browser(store, 'B');
  // the kernel's biggest regular batch is 40 events (putBatch, orders); how big is that here?
  const forty = { kind: 'batch', source: 'sim', label: '40 events', events: everything.slice(0, 40) };
  ok('a 40-event batch is far below 256 KB', bytes(forty) < LIMIT / 4, `${Math.round(bytes(forty) / 1024)} KB`);
  // fill a batch with real events until it is just under the limit, then one more event over it
  const pool = [...everything];
  while (pool.length < 4000) pool.push(...everything.map((e) => ({ ...e, id: `${e.id}_${pool.length}` })));
  const under: KernelEvent[] = [];
  for (const e of pool) {
    if (bytes({ kind: 'batch', source: 'sim', label: 'big', events: [...under, e] }) > LIMIT) break;
    under.push(e);
  }
  const over = [...under, pool[under.length]];
  const near = bytes({ kind: 'batch', source: 'sim', label: 'big', events: under });
  // B writes, at the same time, an event that is also inside A's big batch: it is read once
  await Promise.all([a.put('events/bat_under', { kind: 'batch', source: 'sim', label: 'big', events: under }), b.put(`events/${ships[4].created.id}`, { kind: 'event', event: ships[4].created })]);
  await settle();
  ok('a batch just under 256 KB is stored and both browsers read every event', near > LIMIT - 2048 && idsIn(b.seen).length === under.length && idsIn(a.seen).length === under.length, `${near} bytes, ${under.length} events`);
  let refused: unknown = null;
  await b.put('events/bat_over', { kind: 'batch', source: 'sim', label: 'big', events: over }).catch((e) => (refused = e));
  await settle();
  ok('a batch over 256 KB is refused out loud, not stored in part', refused !== null && b.fatal.length === 1 && !store.docs.has('events/bat_over') && idsIn(a.seen).length === under.length, JSON.stringify(b.fatal));
}

done();
