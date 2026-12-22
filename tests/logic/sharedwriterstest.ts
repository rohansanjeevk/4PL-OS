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
// #918 adds the two risks #906 only wrote down, and their fixes (`kernel/compaction.ts`):
// - part 5: a batch over 256 KB is refused by the store; the kernel's put now splits it into parts that fit (`fitDoc`).
// - part 6: compaction from one browser's snapshot deleted a document holding other shipments' events whole, replaced
//   an archive document rather than adding to it, and left an event written meanwhile in the log without its shipment.
//   `compactionPlan` leaves a mixed document until all its shipments go, merges into the archive (never one holding
//   the other workspace's events), and folds such events in at the next run.
//   Still open (see compaction.ts): two admins compacting one shipment at the same moment from different snapshots.
import { ok, done } from './_ok';
import { connect, WriteQueue, type Backend, type RawDoc } from '../../src/kernel/store';
import { flatten, project } from '../../src/kernel/projector';
import { stampWorkspace, workspacePath, inWorkspace, LIVE_DOC, type Workspace } from '../../src/kernel/work';
import { postingDocs, toEvents, type Candidate, type StagingItem } from '../../src/kernel/intake';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { hash } from '../../src/kernel/ids';
import { compactionPlan, fitDoc, removable, DOC_CAP } from '../../src/kernel/compaction';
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
  archive: RawDoc[];
  fatal: { code: string }[];
  put: (path: string, data: unknown, ws?: Workspace) => Promise<void>;
  /** a put without the kernel's splitting, to show what the store itself does */
  rawPut: (path: string, data: unknown) => Promise<void>;
}
async function browser(store: FakeStore, name: string): Promise<Browser> {
  (globalThis as { window?: unknown }).window = { claude: { use: async (n: string) => (n === 'db' ? store.handle() : null) } };
  const backend = await connect(1000);
  const b: Browser = {
    name,
    backend,
    queue: new WriteQueue(backend),
    seen: [],
    archive: [],
    fatal: [],
    // what the kernel's put does: the workspace decides the path and the stamp, and a batch too big is split
    put: async (path, data, ws = 'sandbox') => {
      await Promise.all(fitDoc(workspacePath(path, ws), stampWorkspace(path, data as Record<string, unknown>, ws)).map((d) => b.queue.put(d.path, d.data)));
    },
    rawPut: (path, data) => b.queue.put(path, data as Record<string, unknown>),
  };
  b.queue.onFatal = (e) => b.fatal.push(e);
  backend.subscribe('events', (d) => (b.seen = d), () => {});
  backend.subscribe('archive', (d) => (b.archive = d), () => {});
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
  // what the store does by itself: just under is kept, just over is refused out loud (the write queue reports it)
  await Promise.all([a.rawPut('events/bat_under', { kind: 'batch', source: 'sim', label: 'big', events: under }), b.put(`events/${ships[4].created.id}`, { kind: 'event', event: ships[4].created })]);
  await settle();
  ok('the store keeps a batch just under 256 KB and both browsers read every event', near > LIMIT - 2048 && idsIn(b.seen).length === under.length && idsIn(a.seen).length === under.length, `${near} bytes, ${under.length} events`);
  let refused: unknown = null;
  await b.rawPut('events/bat_over', { kind: 'batch', source: 'sim', label: 'big', events: over }).catch((e) => (refused = e));
  await settle();
  ok('the store refuses a batch over 256 KB out loud, storing none of it', refused !== null && b.fatal.length === 1 && !store.docs.has('events/bat_over') && idsIn(a.seen).length === under.length, JSON.stringify(b.fatal));

  // what the kernel's put does now (#918): the batch goes as parts that each fit, and a repeat writes the same parts
  const store2 = new FakeStore();
  const c = await browser(store2, 'A');
  const d = await browser(store2, 'B');
  const big = pool.slice(0, under.length * 2 + 7);
  const parts = fitDoc('events/bat_big', { kind: 'batch', source: 'sim', label: 'big', events: big });
  ok('fitDoc splits a big batch into parts under the cap, every event once, in order', parts.length >= 2 && parts.every((x) => bytes(x.data) <= DOC_CAP) && JSON.stringify(parts.flatMap((x) => (x.data.events as KernelEvent[]).map((e) => e.id))) === JSON.stringify(big.map((e) => e.id)), `${parts.length} parts`);
  ok('fitDoc leaves a batch that fits, and anything not an event batch, as it is', fitDoc('events/bat_x', forty)[0].path === 'events/bat_x' && fitDoc('archive/S1', { events: big }).length === 1);
  await Promise.all([c.put('events/bat_big', { kind: 'batch', source: 'sim', label: 'big', events: big }), d.put('events/bat_big', { kind: 'batch', source: 'sim', label: 'big', events: big })]);
  await settle();
  const gotBig = idsIn(d.seen);
  ok('a batch over 256 KB through the kernel is stored as parts: nothing refused, lost or doubled', c.fatal.length === 0 && d.fatal.length === 0 && gotBig.length === big.length && dupes(gotBig) === 0 && store2.docs.size === parts.length && !store2.docs.has('events/bat_big'), `${store2.docs.size} documents`);
  await c.put('events/bat_big', { kind: 'batch', source: 'sim', label: 'big', events: big }, 'live');
  await settle();
  ok('in live, the parts get live paths and stay apart from the sandbox copy', [...store2.docs.keys()].filter((k) => k.startsWith(`events/${LIVE_DOC}bat_big_p`)).length === parts.length && flatten(c.seen).filter((e) => inWorkspace(e, 'live')).length === big.length);
}

// ---------- 6. compaction while someone else writes ----------
// What the kernel's compact does, over one browser's snapshot (`snap`, taken before the other browser writes).
async function compact(b: Browser, snap: { seen: RawDoc[]; archive: RawDoc[] }, open = new Set<string>(), ws: Workspace = 'sandbox') {
  const shipments = project(flatten(snap.seen).filter((e) => inWorkspace(e, ws)), now);
  const plan = compactionPlan({ shipments, docs: snap.seen, archiveDocs: snap.archive, open, ws, now, afterMs: 3 * D });
  const written = new Set<string>();
  let n = 0;
  for (const step of plan.steps) {
    try {
      await b.put(step.archive.path, step.archive.data, ws);
    } catch {
      continue;
    }
    written.add(step.shipmentId);
    n++;
    for (const p of removable(plan, step, written)) await b.queue.remove(p).catch(() => {});
  }
  await settle();
  return n;
}
// What compaction did before #918, kept here only to show the risks it had.
async function oldCompact(b: Browser, snap: { seen: RawDoc[] }, open = new Set<string>()) {
  const shipments = project(flatten(snap.seen), now);
  const index = new Map<string, Set<string>>();
  for (const d of snap.seen) for (const e of (d.data as { events?: KernelEvent[]; event?: KernelEvent }).events ?? [(d.data as { event: KernelEvent }).event]) if (e) index.set(e.shipmentId, (index.get(e.shipmentId) ?? new Set()).add(d.id));
  for (const s of shipments.values()) {
    if (!s.actualDelivery || !s.podUploaded || now - s.actualDelivery < 3 * D || open.has(s.id) || !index.has(s.id)) continue;
    await b.put(`archive/${s.id}`, { shipmentId: s.id, ref: s.plan.ref, archivedAt: now, events: s.events });
    for (const d of index.get(s.id)!) await b.queue.remove(`events/${d}`);
  }
  await settle();
}
const archivedView = (b: Browser, ws: Workspace = 'sandbox') => {
  const m = new Map<string, KernelEvent>();
  for (const d of b.archive) for (const e of (d.data as { events?: KernelEvent[] }).events ?? []) if (inWorkspace(e, ws)) m.set(e.id, e);
  return project([...m.values()].sort((x, y) => x.recordedAt - y.recordedAt), now);
};
/** every event id a browser can still reach, in the log or in an archive, with how often each appears */
const reachable = (b: Browser, ws: Workspace = 'sandbox') => [...new Set(flatten(b.seen).filter((e) => inWorkspace(e, ws)).map((e) => e.id)), ...new Set([...archivedView(b, ws).values()].flatMap((s) => s.events.map((e) => e.id)))];
const snapOf = (b: Browser) => ({ seen: [...b.seen], archive: [...b.archive] });
const seedChunk = (w: Browser, list = ships) => w.put(`events/bat_${hash('scale:' + list.map((s) => s.id).join())}`, { kind: 'batch', source: 'sim', label: 'Scale test', events: list.flatMap((s) => [s.created, ...s.later]) });
ok('every fixture shipment is finished and may be archived', [...project([...everything].sort((x, y) => x.recordedAt - y.recordedAt), now).values()].every((s) => !!s.actualDelivery && s.podUploaded && now - s.actualDelivery > 3 * D));
const keep = new Set([ships[1].id, ships[2].id]); // two with an open exception, so they stay in the log

// 6a. one document holding several shipments (the scale test writes such chunks)
{
  const store = new FakeStore();
  const a = await browser(store, 'A');
  await seedChunk(a);
  await settle();
  await oldCompact(a, snapOf(a), keep);
  const lostOld = everything.length - reachable(a).length;
  ok('before #918: archiving one shipment deleted a shared chunk whole, losing the shipments kept in the log', lostOld > 0 && project(flatten(a.seen), now).size === 0, `${lostOld} events lost`);

  const store2 = new FakeStore();
  const b = await browser(store2, 'A');
  await seedChunk(b);
  await settle();
  const n = await compact(b, snapOf(b), keep);
  const got = reachable(b);
  ok('now: a chunk holding a shipment that stays in the log is left whole, so nothing in it is archived or lost', n === 0 && got.length === everything.length && dupes(got) === 0 && view(b).size === ships.length && store2.docs.size === 1);
  const n2 = await compact(b, snapOf(b));
  const got2 = reachable(b);
  ok('now: once every shipment in the chunk may go, all are archived and the chunk removed, nothing lost or doubled', n2 === ships.length && got2.length === everything.length && dupes(got2) === 0 && view(b).size === 0 && archivedView(b).size === ships.length && ![...store2.docs.keys()].some((k) => k.startsWith('events/')));
  // a chunk with shipments that stay and separate documents for the others: the others are archived, the chunk stays
  const store3 = new FakeStore();
  const c = await browser(store3, 'A');
  await seedChunk(c, ships.slice(0, 3));
  await Promise.all(ships.slice(3).map((s) => c.put(`events/bat_${hash(s.id + ':seed')}`, { kind: 'batch', source: 'sim', label: 's', events: [s.created, ...s.later] })));
  await settle();
  const n3 = await compact(c, snapOf(c), keep);
  ok('now: shipments in their own documents are archived while the shared chunk waits', n3 === 3 && reachable(c).length === everything.length && view(c).size === 3 && archivedView(c).size === 3);
}

// 6b. A compacts from its snapshot while B writes a new event for one of those shipments
{
  const s5 = ships[5];
  const late = { ...s5.later[s5.later.length - 1], id: `${s5.later[s5.later.length - 1].id}_late`, recordedAt: now } as KernelEvent;
  for (const mode of ['old', 'new'] as const) {
    const store = new FakeStore();
    const a = await browser(store, 'A');
    const b = await browser(store, 'B');
    await Promise.all(ships.map((s) => a.put(`events/bat_${hash(s.id + ':seed')}`, { kind: 'batch', source: 'sim', label: 's', events: [s.created, ...s.later] })));
    await settle();
    const snap = snapOf(a); // A's snapshot, taken before B's write lands
    await b.put(`events/${late.id}`, { kind: 'event', event: late });
    if (mode === 'old') await oldCompact(a, snap);
    else await compact(a, snap);
    const inLog = store.docs.has(`events/${late.id}`);
    const shown = view(b).has(s5.id) || [...archivedView(b).values()].some((s) => s.events.some((e) => e.id === late.id));
    if (mode === 'old') ok('the event written meanwhile stays in the store, but no screen shows it (log without its shipment)', inLog && !shown);
    else {
      ok('now too, the first compaction leaves the event written meanwhile where it is', inLog && !shown);
      const n = await compact(b, snapOf(b)); // the next compaction, from either browser, folds it into the archive
      const arch = archivedView(a).get(s5.id);
      ok('the next compaction adds it to the archive, keeping what the archive held', n === 1 && !store.docs.has(`events/${late.id}`) && !!arch?.events.some((e) => e.id === late.id) && arch.events.length === 1 + s5.later.length + 1);
      const got = reachable(a);
      ok('after both compactions, every event is reachable once and both browsers agree', got.length === everything.length + 1 && dupes(got) === 0 && plain(archivedView(a)) === plain(archivedView(b)) && ![...store.docs.keys()].some((k) => k.startsWith('events/')), `${got.length} of ${everything.length + 1}, ${dupes(got)} twice`);
    }
  }
}

// 6c. the two workspaces never share an archive document
{
  const store = new FakeStore();
  const a = await browser(store, 'A');
  const s = ships[0];
  await a.put(`archive/${s.id}`, { shipmentId: s.id, ref: s.plan.ref, archivedAt: now - D, events: [{ ...s.created, ws: 'live' }] });
  await a.put(`events/bat_${hash(s.id + ':seed')}`, { kind: 'batch', source: 'sim', label: 's', events: [s.created, ...s.later] });
  await settle();
  await compact(a, snapOf(a));
  const before = JSON.stringify(store.docs.get(`archive/${s.id}`));
  ok("an archive document holding the other workspace's events is left alone, and the shipment stays in the log", JSON.stringify(store.docs.get(`archive/${s.id}`)) === before && view(a).has(s.id) && archivedView(a, 'live').size === 1 && archivedView(a).size === 0);
}

done();
