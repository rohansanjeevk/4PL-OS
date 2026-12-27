// Branches (#1380): a branch reads the workspace it left from as it stood, keeps every write in its own layer, has
// none of the backend's outward parts, takes no model or connectors, and never writes to the original: a simulated
// event written in a branch of live never reaches live.
import { ok, done } from './_ok';

// the browser's storage, for the branch list and the open branch
const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
};
Object.assign(globalThis, { localStorage: mem(), sessionStorage: mem() });

const { branchBackend, copyEvents, memoryLayer, OUTWARD } = await import('../../src/kernel/providers/branch');
const { makeBranch, openBranch, currentBranch, inBranch, runForward, wrapBackend, removeBranch, listBranches } = await import('../../src/kernel/branches');
const { clockState, resetClock, clockWorkspace } = await import('../../src/kernel/clock');
type Backend = import('../../src/kernel/store').Backend;
type RawDoc = import('../../src/kernel/store').RawDoc;
type KernelEvent = import('../../src/kernel/types').KernelEvent;

const T = Date.UTC(2026, 11, 20, 8);
const H = 36e5;
const ev = (id: string, at: number, ws?: 'live', source: KernelEvent['source'] = 'manual'): KernelEvent =>
  ({ id, aggregateId: 's1', shipmentId: 's1', type: 'EXC_ACK', exceptionId: 'x', occurredAt: at, recordedAt: at, source, actor: 'u1', ...(ws ? { ws } : {}) }) as KernelEvent;

// a base backend with every capability, which records any write that reaches it
const baseDocs: RawDoc[] = [
  { id: 'live_a', data: { kind: 'event', event: ev('a', T - 2 * H, 'live') } },
  { id: 'live_b', data: { kind: 'event', event: ev('b', T + 2 * H, 'live') } }, // recorded after the branch left
  { id: 'c', data: { kind: 'event', event: ev('c', T - H) } }, // the sandbox's
  { id: 'bat_1', data: { kind: 'batch', source: 'manual', label: 'x', events: [ev('d', T - H, 'live'), ev('e', T + H, 'live')] } },
];
const reached: string[] = [];
const stub = () => ({}) as never;
const base: Backend = {
  mode: 'shared',
  subscribe(col, onDocs) {
    queueMicrotask(() => onDocs(col === 'events' ? baseDocs : [], { fromCache: false }));
    return () => {};
  },
  async set(path) {
    reached.push(`set ${path}`);
  },
  async del(path) {
    reached.push(`del ${path}`);
  },
  ...Object.fromEntries(OUTWARD.map((k) => [k, stub()])),
};
ok('the stand-in original has every outward part', OUTWARD.every((k) => k in base));

const info = { id: 'br_t', name: 'Try', maker: 'u1', leftAt: T, from: 'live' as const, colour: '#7c3aed', createdAt: T };
const br = branchBackend(base, info, memoryLayer());
ok('a branch has none of the outward parts: no links, alerts, webhooks, pooled data or marketplace', OUTWARD.every((k) => !(k in br) || (br as unknown as Record<string, unknown>)[k] === undefined), OUTWARD.filter((k) => k in br).join());
ok('a branch carries its name, maker, moment and colour', br.branch.name === 'Try' && br.branch.maker === 'u1' && br.branch.leftAt === T && !!br.branch.colour);

const seen = async (): Promise<RawDoc[]> => new Promise((r) => { const off = br.subscribe('events', (d) => { off(); r(d); }, () => {}); });
const ids = (docs: RawDoc[]) => docs.flatMap((d) => { const x = d.data as { event?: KernelEvent; events?: KernelEvent[] }; return x.event ? [x.event] : (x.events ?? []); });
let evs = ids(await seen());
ok('a branch of live reads live as it stood: only events recorded by the moment it left', evs.map((e) => e.id).sort().join() === 'a,d', evs.map((e) => e.id).join());
ok('the sandbox is not in a branch of live', !evs.some((e) => e.id === 'c'));
ok('a branch of live keeps the live stamp, so inside it the kernel runs as live: no practice data, no simulator', evs.every((e) => e.ws === 'live'));
ok('copyEvents: the same rule as a function', copyEvents(baseDocs.flatMap((d) => ids([d])), { leftAt: T, from: 'sandbox' }).map((e) => e.id).join() === 'c');

// writes stay in the branch, simulated ones included
await br.set('events/sim1', { kind: 'event', event: ev('sim1', T + 5 * H, undefined, 'sim') });
await br.set('events/m1', { kind: 'event', event: ev('m1', T + 6 * H) });
await br.del('events/live_a');
await new Promise((r) => setTimeout(r, 20));
evs = ids(await seen());
ok('a write in the branch shows in the branch', evs.some((e) => e.id === 'sim1') && evs.some((e) => e.id === 'm1'));
ok('a removal in the branch hides the original’s copy in the branch only', !evs.some((e) => e.id === 'a') && baseDocs.some((d) => d.id === 'live_a'));
ok('nothing written in a branch reaches the original, simulated events included', reached.length === 0, reached.join());

// the list, the open branch, the model and the clock
clockWorkspace('live');
ok('outside a branch, moving on is refused: the workspaces run on the real clock', (() => { try { runForward(10); return false; } catch { return true; } })());
const b = makeBranch({ name: '  Friday truck  ', maker: 'u1', from: 'live' });
ok('a new branch is listed with its name tidied', listBranches()[0].id === b.id && b.name === 'Friday truck' && b.from === 'live');
ok('a branch needs a name', (() => { try { makeBranch({ name: ' ', maker: 'u1', from: 'live' }); return false; } catch { return true; } })());
openBranch(b.id);
ok('the tab is now in the branch', currentBranch()?.id === b.id && inBranch());
const wrapped = wrapBackend(base) as Backend & { branch?: unknown };
ok('the kernel’s backend is the branch over the original', !!wrapped.branch && OUTWARD.every((k) => (wrapped as unknown as Record<string, unknown>)[k] === undefined));
const ai = await import('../../src/kernel/ai');
ok('no model inside a branch: every feature takes its rule fallback', (await ai.getSample()) === null);
ok('no connectors inside a branch: no mail is read or drafted', ai.connectorsHere() === false && (await ai.getMcp()) === null);
const ahead = runForward(10);
const c = clockState();
ok('moving a branch on ten days runs its clock ten days ahead', ahead === 10 * 864e5 && c.set && Math.abs(c.at - (Date.now() + ahead)) < 5000);
removeBranch(b.id);
ok('a branch thrown away is gone, and the tab is out of it', !listBranches().some((x) => x.id === b.id) && !inBranch());
resetClock();
done();
