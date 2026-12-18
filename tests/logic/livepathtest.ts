// #303: the same event written in the sandbox and in live is stored at two paths, each workspace projects its
// own copy, and the browser and the server agree on where a live event is stored.
import { ok, done } from './_ok';
import { eventDocId, eventKey, inWorkspace, LIVE_DOC, stampWorkspace, workspacePath, type Workspace } from '../../src/kernel/work';
import { flatten } from '../../src/kernel/projector';
import { projectOrders, type Order } from '../../src/kernel/orders';
import { evtId, hash } from '../../src/kernel/ids';
import type { RawDoc } from '../../src/kernel/store';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 18, 8);

// A store with the Supabase rule for events: a second write to the same path is ignored.
const store = new Map<string, Record<string, unknown>>();
const docs = (): RawDoc[] => [...store].filter(([p]) => p.startsWith('events/')).map(([p, data]) => ({ id: p.slice('events/'.length), data }));
// what the kernel's put does: the workspace decides the path and the stamp
const put = (path: string, data: Record<string, unknown>, ws: Workspace) => {
  const at = workspacePath(path, ws);
  if (!store.has(at)) store.set(at, stampWorkspace(path, data, ws));
  return at;
};
// what the server handlers do (server/worker/edge.ts, server/notify/edge.ts)
const serverInsert = (events: KernelEvent[]) => {
  for (const e of events) {
    const at = `events/${eventDocId(e)}`;
    if (!store.has(at)) store.set(at, { kind: 'event', event: e });
  }
};
const orders = (ws: Workspace) => projectOrders(flatten(docs()).filter((e) => inWorkspace(e, ws)), new Map(), now).orders;

// 1. paths
ok('a live event document has its own path', workspacePath('events/evt_csv_abc', 'live') === `events/${LIVE_DOC}evt_csv_abc`);
ok('a sandbox event keeps its path', workspacePath('events/evt_csv_abc', 'sandbox') === 'events/evt_csv_abc');
ok('a live batch has its own path', workspacePath('events/bat_x1', 'live') === `events/${LIVE_DOC}bat_x1`);
ok('a live path is not prefixed twice', workspacePath(`events/${LIVE_DOC}bat_x1`, 'live') === `events/${LIVE_DOC}bat_x1`);
ok('other collections keep their path in live', workspacePath('staging/stg_1', 'live') === 'staging/stg_1' && workspacePath('archive/S1', 'live') === 'archive/S1');

// 2. the same CSV order imported in the sandbox, then in live (the path from the issue)
const po = 'PO-4471';
const order: Order = { id: `O${hash(`csv:${po}`).slice(0, 9).toUpperCase()}`, ref: po, clientId: 'C1', origin: 'INNSA', destination: 'DEHAM', readyAt: now, requiredAt: now + 864e5 * 20, incoterm: 'DAP', lines: [{ sku: '', description: 'General cargo', qty: 4, weightKg: 800, volumeCbm: 2 }], weightKg: 800, volumeCbm: 2 };
const created = { id: evtId('csv', 'order', order.id), aggregateId: order.id, shipmentId: order.id, type: 'ORDER_CREATED', order, occurredAt: now, recordedAt: now, source: 'csv', actor: 'u1' } as KernelEvent;
const batch = { kind: 'batch', source: 'csv', label: '1 orders', events: [created] };
const batchPath = `events/bat_${hash(created.id)}`;
const sandboxAt = put(batchPath, batch, 'sandbox');
ok('the sandbox import is stored', store.has(sandboxAt));
ok('live does not see the sandbox order', !orders('live').has(order.id) && orders('sandbox').has(order.id));
const liveAt = put(batchPath, batch, 'live');
ok('the same order in sandbox and live is stored at two paths', sandboxAt !== liveAt && store.has(sandboxAt) && store.has(liveAt), `${sandboxAt} / ${liveAt}`);
ok('live now projects its own copy of the order', orders('live').get(order.id)?.ref === po);
ok('the sandbox keeps its copy', orders('sandbox').get(order.id)?.ref === po);
ok('the sandbox copy is still unstamped', ((store.get(sandboxAt) as { events: KernelEvent[] }).events[0].ws) === undefined);
const both = flatten(docs()).filter((e) => e.id === created.id);
ok('flatten keeps one copy per workspace', both.length === 2 && both.filter((e) => e.ws === 'live').length === 1);

// 3. an invoice written in each workspace as a single event
const inv = { id: evtId('csv', 'inv', 'INV-9'), aggregateId: 'INV-9', shipmentId: 'INV-9', type: 'INVOICE_RECEIVED', invoice: { id: 'INV-9' }, occurredAt: now, recordedAt: now, source: 'csv', actor: 'u1' } as unknown as KernelEvent;
const a = put(`events/${inv.id}`, { kind: 'event', event: inv }, 'sandbox');
const b = put(`events/${inv.id}`, { kind: 'event', event: inv }, 'live');
ok('the same invoice in sandbox and live is stored at two paths', a !== b && store.has(a) && store.has(b));
const invs = flatten(docs()).filter((e) => e.id === inv.id);
ok('each workspace sees its own invoice', invs.filter((e) => inWorkspace(e, 'live')).length === 1 && invs.filter((e) => inWorkspace(e, 'sandbox')).length === 1);

// 4. a repeated write inside one workspace is still harmless
const before = store.size;
put(batchPath, batch, 'live');
put(`events/${inv.id}`, { kind: 'event', event: inv }, 'sandbox');
ok('a repeated write in one workspace adds no document', store.size === before);

// 5. the browser and the server agree on the live path
const plan = { id: evtId('worker', 'plan', 'inc1'), aggregateId: 'inc1', shipmentId: '_ops', type: 'EXC_ACK', exceptionId: 'x', occurredAt: now, recordedAt: now, source: 'system', actor: 'system' } as unknown as KernelEvent;
const fromBrowser = put(`events/${plan.id}`, { kind: 'event', event: plan }, 'live');
const n = store.size;
serverInsert([{ ...plan, ws: 'live' } as KernelEvent]);
ok('a live event written by the browser and the server is stored once', store.size === n && fromBrowser === `events/${eventDocId({ ...plan, ws: 'live' })}`);
const serverOnly = { ...plan, id: evtId('worker', 'plan', 'inc2'), ws: 'live' } as KernelEvent;
serverInsert([serverOnly]);
ok('the server stores a live event under the live id', store.has(`events/${LIVE_DOC}${serverOnly.id}`) && !store.has(`events/${serverOnly.id}`));
ok('a server event with no live stamp keeps the plain id', eventDocId({ id: 'e9' }) === 'e9');

// 6. documents stored before the fix still load, and once
const old = { id: 'evt_manual_old', aggregateId: 'S1', shipmentId: 'S1', type: 'EXC_ACK', exceptionId: 'x', occurredAt: now, recordedAt: now, source: 'manual', actor: 'u1', ws: 'live' } as unknown as KernelEvent;
store.set(`events/${old.id}`, { kind: 'event', event: old }); // a live event under its plain id, as written before #303
ok('an old live document still loads in live', flatten(docs()).some((e) => e.id === old.id && inWorkspace(e, 'live')));
put(`events/${old.id}`, { kind: 'event', event: { ...old, ws: undefined } }, 'live'); // written again after the fix
ok('an old live document and its new copy project once', flatten(docs()).filter((e) => e.id === old.id).length === 1);

// 7. shared events (the code the OS wrote for itself) stay one, whichever workspace wrote them
const mod = { id: 'evt_evo_m1', aggregateId: '_evo', shipmentId: '_evo', type: 'MODULE_PROMOTED', moduleId: 'm', kind: 'eta', expectedLift: 0.1, auto: false, occurredAt: now, recordedAt: now, source: 'manual', actor: 'u1' } as unknown as KernelEvent;
put(`events/${mod.id}`, { kind: 'event', event: mod }, 'sandbox');
put(`events/${mod.id}`, { kind: 'event', event: mod }, 'live');
ok('a shared event written in both workspaces projects once', flatten(docs()).filter((e) => e.id === mod.id).length === 1);
ok('shared events dedupe by their plain id', eventKey({ ...mod, ws: 'live' }) === mod.id);

done();
