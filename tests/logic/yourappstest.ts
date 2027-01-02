// Your own apps (#1388): an app reads only what it asked for, draws only what the host can draw, writes nothing, cannot
// hang the page, and the three apps work on the sample book. The code runs for real, in the sandbox with a stand-in
// worker (_worker.ts); tests/browser/yourapps.spec.ts does the same in Chromium.
import { ok, done } from './_ok';
import { installWorker, reached } from './_worker';
import { appIdOf, clean, defErrors, LIMITS, newReads, projectApps, readDef, readScreen, seesText, versionIdOf, type AppDef, type AppEvent, type Block, type Read, type Screen } from '../../src/kernel/apps/contract';
import { appData, days, type AppFacts } from '../../src/kernel/apps/feed';
import { askOf, COMMANDS, mayOpen, type Hands } from '../../src/kernel/apps/commands';
import { runApp } from '../../src/kernel/apps/run';
import { ordersWithGaps, STARTERS, starterDef } from '../../src/kernel/apps/starters';
import { allows, refused } from '../../src/kernel/roles';
import { deriveExceptions } from '../../src/kernel/rules';
import { project } from '../../src/kernel/projector';
import { projectOrders } from '../../src/kernel/orders';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { CLIENT } from '../../src/kernel/ref';
import type { KernelEvent } from '../../src/kernel/types';

installWorker();
const NOW = Date.UTC(2026, 11, 16, 6);
const D = 864e5;

// ---------- the sample book ----------
const log: KernelEvent[] = [];
for (let i = 0; i < 120; i++) {
  const p = makePlan(i, 11, NOW, i < 40 ? 20 : 0);
  log.push(creationEvent(p.id, p.plan, p.createdAt));
  const s = project(log.filter((e) => e.shipmentId === p.id), NOW).get(p.id)!;
  log.push(...dueEvents(s, new Set(), NOW));
}
const ships = project(log, NOW);
const orderEvents = ordersWithGaps(NOW, 7).map((order, i) => ({ id: `o${i}`, aggregateId: order.id, shipmentId: order.id, type: 'ORDER_CREATED', order, occurredAt: NOW, recordedAt: NOW, source: 'sim', actor: 'sim' }) as unknown as KernelEvent);
const orders = [...projectOrders(orderEvents, ships, NOW).orders.values()];
const exceptions = deriveExceptions(ships, log, NOW);
const facts: AppFacts = { now: NOW, me: 'u1', shipments: ships.values(), exceptions, orders, money: () => ({ costInr: 4242.4, marginInr: 777 }) };
const f = (o: Partial<AppFacts> = {}): AppFacts => ({ ...facts, shipments: ships.values(), ...o });
ok('the sample book has shipments, exceptions and orders', ships.size === 120 && exceptions.length > 5 && orders.length === 7, `${ships.size}, ${exceptions.length}, ${orders.length}`);

const def = (reads: Read[], body: string, o: Partial<AppDef> = {}): AppDef => ({ title: 'Test', about: 'A test.', reads, code: `function app(data) { ${body} }`, ...o });
const text = (s: Screen) => s.blocks.map((b) => (b.kind === 'text' ? b.text : '')).join('|');
const say = async (d: AppDef, x = f()) => {
  const r = await runApp(d, x);
  return r.ok ? text(r.screen) : `REFUSED ${r.why}`;
};

// ---------- it reads only what it asked for ----------
const keys = 'return [{ kind: "text", text: Object.keys(data).sort().join() }]';
const base = 'client,dayEnd,dayStart,filters,now,weekEnd,weekStart';
ok('an app that asks for orders gets orders and nothing else', (await say(def(['orders'], keys))) === 'client,dayEnd,dayStart,filters,now,orders,weekEnd,weekStart');
ok('an app that asks for exceptions is not given shipments', (await say(def(['exceptions'], keys))) === 'client,dayEnd,dayStart,exceptions,filters,now,weekEnd,weekStart');
ok('nothing asked for is not an app', readDef(def([], keys)) === null, base);
const all = JSON.stringify(appData(def(['shipments', 'exceptions', 'orders'], ''), f()).data);
ok('cost and margin are not in the data unless asked for', !/costInr|marginInr|4242|777\b/.test(all.replace(/"\w+":\d{5,}/g, '')));
ok('they are when asked for, rounded', JSON.stringify(appData(def(['shipments', 'money'], ''), f()).data).includes('"costInr":4242,"marginInr":777'));
ok('no person is named', !/u1|assignee|actor|"sim"/.test(all));
const one = appData(def(['shipments', 'exceptions', 'orders'], '', { client: 'KES' }), f());
const kes = new Set([...ships.values()].filter((s) => s.plan.clientId === 'KES').map((s) => s.id));
ok('one client only: every record is that client’s', one.data.shipments!.length === kes.size && kes.size > 5 && one.data.shipments!.every((s) => s.client === CLIENT.KES.short) && one.data.exceptions!.every((x) => kes.has(x.shipment)) && one.data.orders!.every((o) => o.client === CLIENT.KES.short));
const others = ['AUR', 'NWA', 'VEL'].map((c) => CLIENT[c].short);
ok('and no other client is named anywhere in it', !others.some((n) => JSON.stringify(one.data).includes(n)));
const many = appData(def(['shipments'], ''), f({ shipments: Array.from({ length: 2100 }, () => [...ships.values()][0]) }));
ok('a book too large is cut, and the screen says so', many.data.shipments!.length === 2000 && /2,000 of 2,100/.test(many.left.join()));
ok('what it is given is a copy', await (async () => {
  const before = JSON.stringify([...ships.values()].map((s) => s.plan.ref));
  await runApp(def(['shipments'], 'data.shipments.forEach(function (s) { s.ref = "changed"; }); return [{ kind: "text", text: "x" }]'), f());
  return JSON.stringify([...ships.values()].map((s) => s.plan.ref)) === before;
})());

// ---------- it cannot reach out, write or hang ----------
for (const n of ['fetch', 'indexedDB', 'localStorage', 'document', 'window', 'postMessage', 'XMLHttpRequest', 'navigator', 'claude'])
  ok(`an app has no ${n}`, (await say(def(['orders'], `return [{ kind: "text", text: typeof globalThis.${n} }]`))) === 'undefined');
ok('nor through the object it inherits from', (await say(def(['orders'], 'var p = Object.getPrototypeOf(Object.getPrototypeOf(globalThis)); return [{ kind: "text", text: String(p.fetch) }]'))) === 'undefined');
ok('nothing left the sandbox', reached.length === 0, reached.join());
const t0 = Date.now();
const hang = await say(def(['orders'], 'while (true) {}'));
ok('an app that never ends is stopped', /longer than 3 seconds/.test(hang) && Date.now() - t0 < 6000, hang);
ok('an app that sends back too much is stopped', /more than a screen can hold/.test(await say(def(['orders'], 'return [{ kind: "text", text: "x".repeat(2e6) }]'))));
ok('an app that fails says why', /stopped with an error: no luck/.test(await say(def(['orders'], 'throw new Error("no luck")'))));

// ---------- it draws only what the host can draw ----------
const given = { shipments: new Set(['S1']), exceptions: new Set(['X1']) };
const refuse = (x: unknown) => {
  try {
    readScreen(x, given);
  } catch (e) {
    return (e as Error).message;
  }
  return '';
};
ok('HTML is only text', (readScreen([{ kind: 'text', text: '<img src=x onerror=alert(1)>', html: '<b>', style: 'position:fixed' }], given).blocks[0] as { text: string }).text === '<img src=x onerror=alert(1)>');
ok('and nothing but the known fields goes through', Object.keys(readScreen([{ kind: 'text', text: 'a', html: 'b', style: 'c', className: 'd' }], given).blocks[0]).join() === 'kind,text');
for (const kind of ['html', 'iframe', 'link', 'image', '__proto__', 'constructor']) ok(`a part called ${kind} is refused`, /not one of the parts/.test(refuse([{ kind }])));
ok('not a screen, or an empty one, is refused', !!refuse('hello') && !!refuse(null) && !!refuse([]) && !!refuse({ blocks: 3 }));
ok('text that turns the reading direction round is made plain', clean('ab\u202Egnp.exe\u2066', 50) === 'abgnp.exe');
ok('a letter cannot climb out of its line', [...clean('a' + '\u0301'.repeat(400), 50)].length === 3 && clean('नमस्ते', 50) === 'नमस्ते');
ok('text is cut to length', [...clean('x'.repeat(1000), 60)].length === 60 && clean('x'.repeat(1000), 60).endsWith('…'));
const long = readScreen([{ kind: 'table', columns: ['A'], rows: Array.from({ length: 900 }, (_, i) => [i]) }], given);
ok('a long table is cut and the screen says so', (long.blocks[0] as Extract<Block, { kind: 'table' }>).rows.length === LIMITS.rows && /first 200 of 900 rows/.test(long.cut.join()));
const odd = readScreen([{ kind: 'timeline', title: 't', from: NOW, to: NOW + D, rows: [{ label: 'r', points: [{ at: NOW - 9 * D, label: 'before' }, { at: NOW + 99 * D, label: 'after' }, { at: NOW + D / 2, label: 'in' }] }] }], given);
ok('a time outside a timeline is not drawn', (odd.blocks[0] as Extract<Block, { kind: 'timeline' }>).rows[0].points.map((p) => p.label).join() === 'in');
ok('numbers that are not numbers are left empty', JSON.stringify((readScreen([{ kind: 'table', columns: ['A', 'B', 'C'], rows: [[{ n: null }, { at: 1e99 }, NaN]] }], given).blocks[0] as Extract<Block, { kind: 'table' }>).rows[0].cells) === '[{"text":""},{"text":""},{"text":""}]');
const filt = readScreen([{ kind: 'filter', id: 'a', label: 'A', options: ['x', 'y'] }, { kind: 'filter', id: 'a', label: 'again', options: ['x', 'y'] }], given, { a: 'y' });
ok('a filter shows what was chosen, and the same one twice is drawn once', filt.blocks.length === 1 && (filt.blocks[0] as { value: string }).value === 'y');

// ---------- a button can only propose, and only about what the app was given ----------
const press = (propose: unknown) => refuse([{ kind: 'button', label: 'Go', propose }]);
ok('a known command on a given record is kept', press({ do: 'watch', shipment: 'S1' }) === '' && press({ do: 'comment', exception: 'X1', text: 'hello' }) === '');
for (const d of ['cancelOrder', 'approveInvoice', 'sendTender', 'record', 'writeRaw', 'constructor', 'toString', 'email client']) ok(`${d} cannot be proposed`, /cannot do/.test(press({ do: d, shipment: 'S1' })));
ok('a record it was not given cannot be acted on or opened', /not given/.test(press({ do: 'watch', shipment: 'S2' })) && !('open' in (readScreen([{ kind: 'list', items: [{ text: 'a', open: { shipment: 'S2' } }] }], given).blocks[0] as Extract<Block, { kind: 'list' }>).items[0]));
ok('a comment with nothing in it is refused', /nothing to write/.test(press({ do: 'comment', exception: 'X1', text: ' \u200b ' })));

const x0 = exceptions.find((x) => x.state === 'open')!;
const did: string[] = [];
const hands = (o: Partial<Hands> = {}): Hands => ({
  me: 'u1', can: () => true, watching: new Set(), shipments: ships, exceptions,
  ack: async (id) => void did.push(`ack ${id}`), assign: async (id, _s, who) => void did.push(`assign ${id} ${who}`), comment: async (_i, _s, t) => void did.push(`comment ${t}`),
  addNote: async (t, w) => (did.push(`note ${t.id} ${w}`), 'n'), setWatch: async (id) => void did.push(`watch ${id}`), ...o,
});
const ask = askOf({ do: 'acknowledge', exception: x0.id }, hands());
ok('the words to confirm are the host’s, from the log', ask.title === 'Acknowledge an exception' && ask.about.includes(x0.title) && !ask.no);
ok('asking writes nothing', did.length === 0);
await ask.run();
ok('confirming does that one thing', did.join() === `ack ${x0.id}`);
ok('a viewer is told no, and nothing runs', /Your role/.test(askOf({ do: 'watch', shipment: x0.shipmentId }, hands({ can: (t) => allows('viewer', t) })).no ?? ''));
ok('what has changed since the screen was drawn is refused', /since this screen/.test(askOf({ do: 'acknowledge', exception: x0.id }, hands({ exceptions: exceptions.map((x) => ({ ...x, state: 'acknowledged' as const })) })).no ?? ''));
ok('no command contacts a client or spends money', Object.values(COMMANDS).every((c) => ['EXC_ACK', 'EXC_ASSIGN', 'EXC_COMMENT', 'NOTE_ADDED', 'SHIPMENT_WATCH'].includes(c.event)));

// ---------- the log: versions, roles, what is not trusted ----------
let n = 0;
const ev = (e: AppEvent, o: Record<string, unknown> = {}) => ({ ...e, id: `e${++n}`, recordedAt: NOW + n, actor: 'admin', ...o });
const d1 = STARTERS[0].def;
const d2 = { ...d1, reads: ['shipments', 'orders'] as Read[] };
const id = appIdOf(d1, NOW);
const add = (d: AppDef) => ev({ type: 'APP_VERSION_ADDED', appId: id, versionId: versionIdOf(d), def: d });
const use = (d: AppDef) => ev({ type: 'APP_VERSION_USED', appId: id, versionId: versionIdOf(d) });
const v1 = [add(d1), use(d1)];
ok('the first version is in use', projectApps(v1)[0].live?.n === 1 && !projectApps(v1)[0].preview);
// adding an app writes both events at once: in the same millisecond the log orders them by id, so either can come first (#879)
const [added, used] = v1.map((e) => ({ ...e, recordedAt: NOW }));
ok('the first version is in use whichever event comes first', projectApps([used, added])[0].live?.n === 1 && !projectApps([used, added])[0].preview);
const v2 = [...v1, add(d2)];
ok('a new version is a preview beside it', projectApps(v2)[0].live?.n === 1 && projectApps(v2)[0].preview?.n === 2);
ok('what it newly reads is said', newReads(d1, d2, (c) => c).join() === 'orders' && newReads({ ...d1, client: 'KES' }, d1, () => 'Kestrel').join() === 'every client, not only Kestrel');
ok('an admin puts it in use', projectApps([...v2, use(d2)])[0].live?.n === 2 && !projectApps([...v2, use(d2)])[0].preview);
ok('or sets it aside', !projectApps([...v2, ev({ type: 'APP_REMOVED', appId: id, versionId: versionIdOf(d2) })])[0].preview);
ok('the version in use cannot be set aside from under people', projectApps([...v1, ev({ type: 'APP_REMOVED', appId: id, versionId: versionIdOf(d1) })])[0].live?.n === 1);
ok('a removed app is gone', projectApps([...v2, ev({ type: 'APP_REMOVED', appId: id })]).length === 0);
ok('a version whose code was changed afterwards does not count', projectApps([ev({ type: 'APP_VERSION_ADDED', appId: id, versionId: versionIdOf(d1), def: { ...d1, code: 'function app() { return 1 }' } })]).length === 0);
ok('nor does one with a made-up field to read', projectApps([ev({ type: 'APP_VERSION_ADDED', appId: id, versionId: 'x', def: { ...d1, reads: ['invoices'] as unknown as Read[] } })]).length === 0);
ok('nor anything written in the live workspace', projectApps(v1.map((e) => ({ ...e, ws: 'live' }))).length === 0);
for (const type of ['APP_VERSION_ADDED', 'APP_VERSION_USED', 'APP_REMOVED']) ok(`${type} needs an admin`, !!refused('contributor', { kind: 'event', event: { type, actor: 'u1' } }) && !refused('admin', { kind: 'event', event: { type, actor: 'u1' } }));
ok('cost and margin open for an admin only', !mayOpen({ reads: ['shipments', 'money'] }, 'contributor') && mayOpen({ reads: ['shipments', 'money'] }, 'admin') && mayOpen({ reads: ['shipments'] }, 'viewer'));
const told = seesText({ reads: ['shipments'], client: 'KES' }, () => 'Kestrel');
ok('what it may see is said in plain words, and what it may not', /Shipments:/.test(told.sees[0]) && /Only Kestrel/.test(told.sees[1]) && told.not.includes('Cost, revenue or margin') && told.not.includes('Orders'));
ok('a definition that cannot be used says why', defErrors({ title: '', about: '', reads: ['money'], code: 'x' }).length === 4, defErrors({ title: '', about: '', reads: ['money'], code: 'x' }).join(' '));

// ---------- the three apps on the sample book ----------
const run = async (i: number, filters: Record<string, string> = {}, now = NOW) => {
  const r = await runApp(starterDef(STARTERS[i], { id: 'KES', short: CLIENT.KES.short }), f({ now }), filters);
  if (!r.ok) throw new Error(r.why);
  return r.screen;
};
const figure = (s: Screen, label: string) => {
  for (const b of s.blocks) if (b.kind === 'figures') for (const i of b.items) if (i.label === label) return 'n' in i.value ? i.value.n : NaN;
  return NaN;
};
const table = (s: Screen) => s.blocks.find((b) => b.kind === 'table') as Extract<Block, { kind: 'table' }>;
ok('each is a definition that can be used', STARTERS.every((s) => !!readDef(s.def)));

const { dayStart, dayEnd } = days(NOW);
// Both kinds of row (#2354): a recorded cut-off where a person recorded one for the leg, else the
// planned RECEIVED time, marked 'plan, no cut-off recorded' and never called a cut-off.
const dueIn = (from: number, to: number, recordedLegs = new Set<string>()) =>
  [...ships.values()].filter((s) => !s.actualDelivery).flatMap((s) =>
    s.legs.flatMap((l) => l.milestones.filter((m) => m.code === 'RECEIVED' && m.plannedAt >= from && m.plannedAt < to && !recordedLegs.has(`${s.id}|${l.seq}`))));
const planRows = (s: Screen) => table(s).rows.filter((r) => r.cells.some((c) => 'text' in c && /plan, no cut-off recorded/.test(c.text)));
const cutNone3 = await run(0, { span: '3' });
ok('cut-off times: every step due in over three days is there as a plan row', figure(cutNone3, 'Due in') === dueIn(dayStart, dayStart + 3 * D).length && table(cutNone3).rows.length === figure(cutNone3, 'Due in') && figure(cutNone3, 'Due in') > 0, String(figure(cutNone3, 'Due in')));
ok('with none recorded, none is invented: every row is marked plan, no cut-off recorded', figure(cutNone3, 'Recorded cut-offs due') === 0 && figure(cutNone3, 'Plan, no cut-off recorded') === figure(cutNone3, 'Due in') && planRows(cutNone3).length === table(cutNone3).rows.length);
const cutNone1 = await run(0);
ok('and only today’s to start with', figure(cutNone1, 'Due in') === dueIn(dayStart, dayEnd).length && figure(cutNone1, 'Due in') > 0, `${figure(cutNone1, 'Due in')}`);
const openShips = [...ships.values()].filter((s) => !s.actualDelivery && s.legs.length);
const record = (s: (typeof openShips)[number], kind: string, at: number) =>
  s.events.push({ type: 'CUT_OFF_SET', shipmentId: s.id, legSeq: s.legs[0].seq, kind, cutoffAt: at } as unknown as KernelEvent);
record(openShips[0], 'vgm', dayStart + 2 * 3600e3); // today, already past at NOW (06:00 UTC, day start local)
record(openShips[0], 'vgm', dayEnd - 3600e3); // the latest record for the leg and kind stands
record(openShips[1], 'document', dayStart + 2 * D); // within three days, not today
record(openShips[2], 'gate', dayStart + 9 * D); // beyond the span; its leg still gets no plan row
const recordedLegs = new Set(openShips.slice(0, 3).map((s) => `${s.id}|${s.legs[0].seq}`));
const cut3 = await run(0, { span: '3' });
ok('cut-off times: every recorded cut-off due over three days is there, latest record standing', figure(cut3, 'Recorded cut-offs due') === 2, String(figure(cut3, 'Recorded cut-offs due')));
ok('beside the plan rows for legs with none recorded', figure(cut3, 'Plan, no cut-off recorded') === dueIn(dayStart, dayStart + 3 * D, recordedLegs).length && planRows(cut3).length === figure(cut3, 'Plan, no cut-off recorded') && table(cut3).rows.length === figure(cut3, 'Due in') && figure(cut3, 'Due in') === figure(cut3, 'Recorded cut-offs due') + figure(cut3, 'Plan, no cut-off recorded'));
const cut1 = await run(0);
ok('and only today’s recorded cut-off to start with, beside today’s plan rows', figure(cut1, 'Recorded cut-offs due') === 1 && figure(cut1, 'Plan, no cut-off recorded') === dueIn(dayStart, dayEnd, recordedLegs).length, `${figure(cut1, 'Recorded cut-offs due')}/${figure(cut1, 'Plan, no cut-off recorded')}`);
ok('it says the plan stands in only where no cut-off is on record, and is not one', cut1.blocks.some((b) => b.kind === 'text' && /not on record/.test(b.text) && /plan, no cut-off recorded/.test(b.text) && /it is not a cut-off/.test(b.text) && /not checked/.test(b.text)));
const gaps = await run(1);
ok('orders waiting for a detail: the five with one, not the two without', figure(gaps, 'Waiting for a detail') === 5 && table(gaps).rows.length === 5, String(figure(gaps, 'Waiting for a detail')));
ok('the filter keeps one kind', table(await run(1, { gap: 'Incoterm' })).rows.length === 1);

const week = await run(2);
const { weekStart, weekEnd } = days(NOW);
const mineIn = [...ships.values()].filter((s) => s.plan.clientId === 'KES' && s.actualDelivery && s.actualDelivery >= weekStart && s.actualDelivery < weekEnd).length;
ok('one client’s week: deliveries and arrivals are that client’s', figure(week, 'Delivered this week') === mineIn && table(week).rows.length === figure(week, 'Still to arrive this week'));
ok('its open exceptions are listed', figure(week, 'Open exceptions') === exceptions.filter((x) => kes.has(x.shipmentId) && (x.state === 'open' || x.state === 'acknowledged')).length && figure(week, 'Open exceptions') > 0);
ok('none of the three shows cost or margin', STARTERS.every((s) => !s.def.reads.includes('money')));
ok('and none left the sandbox', reached.length === 0);
done();
