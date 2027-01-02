// Ask for a screen (#1411): a page is a checked list of parts that holds no figure and cannot act; the rules read the
// scored questions; and what a role, a team or a client may not see is left out and said.
import { ok, done } from './_ok';
import { TUNE, HELD, FRESH, SECOND } from './askpagequestions';
import { faults, type Got } from './_askpagescore';
import { cautionsOf, unusedOf } from '../../src/kernel/pages/used';
import { pageByRules } from '../../src/kernel/pages/rules';
import { pageIdOf, projectPages, readPage, type PageSpec } from '../../src/kernel/pages/spec';
import { pagePrompt, readWritten } from '../../src/kernel/pages/claude';
import { fillPage, type FillInput, type Filled } from '../../src/kernel/pages/fill';
import { APP_TABS } from '../../src/kernel/paths';
import { VIEW_EVENT_FAMILY } from '../../src/kernel/views';
import { MEASURE, type Row } from '../../src/kernel/metrics';
import { project } from '../../src/kernel/projector';
import { creationEvent, makePlan } from '../../src/kernel/sim';
import { allows } from '../../src/kernel/roles';
import { shown } from '../../src/kernel/teamkind';
import type { ExceptionState, KernelEvent, ShipmentState } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 16, 10);
const H = 36e5;

// ---------- the scored set ----------
const sendsTo = (q: string) => { const r = pageByRules(q, now); return r.kind === 'cannot' ? r.open?.tab : undefined; };
const miss = (cs: typeof TUNE) => cs.flatMap((c) => { const f = faults(c, pageByRules(c.q, now) as Got); return f.length ? [`${c.q}: ${f.join(', ')}`] : []; });
ok('the set has at least 60 questions, 20 of them held aside, none twice', TUNE.length + HELD.length >= 60 && HELD.length === 20 && new Set([...TUNE, ...HELD].map((c) => c.q.toLowerCase())).size === TUNE.length + HELD.length);
ok('the questions the rules were written against all give the right page', miss(TUNE).length === 0, miss(TUNE).join(' | '));
// Held aside, these scored 19 of 20 on their first run. The rules were changed after that, for the miss among other things,
// so the set is used: it guards against going backwards and measures nothing any more.
ok('the first held-aside questions still give the right page', miss(HELD).length === 0, miss(HELD).join(' | '));
// Run once at 571b0756: 6 of 10. Four missed: "anything I should tell Aurum about" (padding), the 4PL-2612-0033 one, CMA CGM
// and Velo. The last three were fixed after, and the padding one later still: what there is to tell a client is now
// the late, at-risk and open work with the updates screen, not the whole client picture. This set is used as well.
ok('the ten later questions all give the right page', miss(FRESH).length === 0, miss(FRESH).join(' | '));
// Written 31 December 2026 by Muse, who did not write the rules. First run: 12 of 24. The twelve misses were the
// three projection questions in other words, the daily picture and triage in other words, "who is unhappy with us",
// "greenest carrier" charted by mode, and a client threatening to leave stopped as an unknown name. The rules were
// changed for them after, so this set is used as well: it guards against going backwards.
ok('the second fresh set all give the right page', miss(SECOND).length === 0, miss(SECOND).join(' | '));
const read = (q: string) => pageByRules(q, now);
ok('“latest” is not late', !JSON.stringify(read('show me the latest shipments')).includes('"late"') && JSON.stringify(read('what is late')).includes('"late"'));
const sends = (q: string, tab: string) => { const r = read(q); return r.kind === 'cannot' && r.open?.tab === tab && !!APP_TABS[r.open.app]?.includes(tab); };
ok('what is owed, fuel, demurrage, stock and forecasts go to their own screen, not to a page about something else', sends('how much do we owe Maersk', 'pay') && sends('what will diesel cost next year', 'diesel') && sends('total demurrage this month', 'dnd') && sends('stock in Bhiwandi', 'stock') && sends('next month volume forecast', 'fc'));
ok('“which lanes lose money” is by lane, and names one', (() => { const r = read('which lanes lose money'); return r.kind === 'page' && r.page.blocks.some((b) => b.kind === 'chart' && b.by === 'lane') && r.page.blocks.some((b) => b.kind === 'headline' && b.by === 'lane'); })());
const over = (q: string) => { const r = read(q); return r.kind === 'page' && !!r.overview; };
ok('when only the name was understood, the page owns up to being an overview', over('has Maersk signed the new terms') && over('did Kestrel renew') && over('Bhiwandi roof repairs') && !over('Kestrel shipments') && !over('why is Kestrel unhappy?') && !over('is Hapag-Lloyd any good') && [...TUNE, ...HELD].every((c) => !over(c.q)));
const offers = (q: string, n: string) => { const r = read(q); return r.kind === 'unknown-name' && (n ? r.near[0] === n : !r.near.length); };
ok('a name not on record stops the question and offers the nearest', offers('kestral shipments', 'Kestrel') && offers('why is Nortwind unhappy', 'Northwind') && offers('how is Mearsk performing', 'Maersk') && offers('why is zenith unhappy', '') && offers('how are we doing for Globex', '') && offers('shipments to Sydney', '') && offers('how is DHL performing', ''));
ok('a city with several places asks which, unless the mode settles it', offers('what arrives at Chennai tomorrow', 'Chennai port') && read('containers at Chennai').kind === 'page');
ok('every page the rules lay out passes the check whole', [...TUNE, ...HELD].every((c) => { const r = pageByRules(c.q, now); if (r.kind !== 'page') return true; const x = readPage(r.page); return x.dropped.length === 0 && x.page!.blocks.length === r.page.blocks.length; }));
ok('“this client” is the one open behind the question', (() => { const r = pageByRules('why is this client unhappy?', now, { client: 'AUR' }); return r.kind === 'page' && r.page.blocks.every((b) => b.filter.client === 'AUR'); })());

// Thirty more, written and judged by the lead on 4142dbcc, not by the author of the rules: 17 right, 8 declined, 5 wrong. The
// rules were changed for them after, so they are used as well. The five wrong pages all left something out in silence, which
// `unusedOf` now makes impossible to do quietly: it is what these hold, more than the five sentences.
const pageOf = (q: string) => { const r = pageByRules(q, now); if (r.kind !== 'page') throw new Error(`${q}: ${r.kind}`); return r.page; };
const left = (q: string, by: 'rules' | 'claude' = 'rules', p = pageOf(q)) => unusedOf(q, p, by).join();
ok('attention and worry are triage, and telling a named client is the lean page, not an instruction', ['what needs attention', 'what should I worry about', 'anything to worry about'].every((q) => pageOf(q).blocks.some((b) => b.kind === 'decisions') && pageOf(q).blocks.some((b) => b.kind === 'table' && b.of === 'exceptions')) && ['tell Velo about the delay', 'update Northwind', 'warn Kestrel'].every((q) => { const b = pageOf(q).blocks; return b.length === 4 && b.some((x) => x.kind === 'action' && x.open === 'updates') && left(q) === ''; }) && read('send Kestrel an apology').kind === 'cannot' && sends('tell Velo what they owe', 'pay') && sends('tell Kestrel about the overcharge', 'invoices') && sends('update Northwind on demurrage', 'dnd'));
ok('everyday words that got the wrong page now get the right one', pageOf('temperature problems').blocks.some((b) => b.kind === 'table' && b.of === 'exceptions') && read('what is the temperature today').kind === 'cannot' && pageOf('greenest client').blocks.some((b) => b.kind === 'chart' && b.by === 'client') && pageOf('greenest carrier').blocks.some((b) => b.kind === 'chart' && b.by === 'carrier') && pageOf('busiest lane').blocks.some((b) => b.kind === 'chart' && b.measure === 'shipments' && b.by === 'lane') && ['which client ships the most', 'who sends us the most freight'].every((q) => pageOf(q).blocks.some((b) => b.kind === 'chart' && b.measure === 'shipments' && b.by === 'client') && left(q) === '' && !pageOf(q).blocks.some((b) => b.filter.mode)) && pageOf('ships on the water').blocks.some((b) => b.filter.mode === 'ocean') && pageOf('loss making lanes').blocks.some((b) => b.kind === 'chart' && b.measure === 'marginPct' && b.by === 'lane') && pageOf('average delay').blocks.some((b) => b.kind === 'figure' && b.measure === 'delay') && left('how late are we usually') === '');
ok('cargo loss is exceptions, money loss is margin', ['shipments with loss', 'cargo loss', 'lost cargo', 'missing goods', 'stolen freight', 'loss and damage', 'shortage reports'].every((q) => pageOf(q).blocks.some((b) => b.kind === 'table' && b.of === 'exceptions') && !pageOf(q).blocks.some((b) => 'measure' in b && b.measure === 'marginPct') && left(q) === '') && ['loss making lanes', 'our losses by lane', 'loss per shipment', 'which shipments are loss making', 'shipments that made a loss', 'shipments that make a loss', 'shipments losing money'].every((q) => pageOf(q).blocks.some((b) => 'measure' in b && (b.measure === 'margin' || b.measure === 'marginPct')) && !pageOf(q).blocks.some((b) => b.kind === 'table' && b.of === 'exceptions') && left(q) === '') && pageOf('claims for cargo loss').blocks.some((b) => b.kind === 'action' && b.open === 'claims'));
ok('nothing in the scored questions is said to be left out when it was used', [...TUNE, ...HELD, ...FRESH, ...SECOND].filter((c) => c.want).every((c) => left(c.q) === ''), [...TUNE, ...HELD, ...FRESH, ...SECOND].filter((c) => c.want && left(c.q)).map((c) => `${c.q}: ${left(c.q)}`).join(' | '));
ok('a second name the page does not use is said', left('late shipments for Kestrel and Velo') === 'Velo' && /Rotterdam/.test(left('late shipments from Nhava Sheva to Rotterdam')) && left('Kestrel ocean and air shipments that are late') === 'air');
ok('so is a period, an amount and a word nobody taught it', left('late shipments since monday').includes('since monday') && left('late shipments over 5 tonnes').includes('over 5 tonnes') && left('which carrier is the smelliest') === 'smelliest' && left('on time rate this quarter').includes('this quarter'));
ok('so is a topic, whoever laid the page out', unusedOf('why does Kestrel cost so much', { blocks: [{ kind: 'figure', measure: 'onTime', filter: { client: 'KES' } }] }, 'claude').join() === 'cost' && unusedOf('Kestrel and Velo on time', { blocks: [{ kind: 'figure', measure: 'onTime', filter: { client: 'KES' } }] }, 'claude').join() === 'Velo' && unusedOf('on time by client for Kestrel and Velo', { blocks: [{ kind: 'chart', measure: 'onTime', by: 'client', filter: {} }] }, 'claude').join() === '');
ok('two of a kind stand side by side, in figures of each', ['compare kestrel and velo', 'ocean vs air cost', 'Maersk or Hapag-Lloyd on time'].every((q) => { const b = pageOf(q).blocks; const h = b[0]; return h.kind === 'headline' && !!h.against && b.filter((x) => x.kind === 'figure').length >= 4 && left(q) === ''; }) && pageOf('ocean vs air cost').blocks.some((b) => b.kind === 'figure' && b.measure === 'costPerKg' && b.filter.mode === 'air'));
ok('billing goes to Freight audit; a client bleeding money is about margin', sendsTo('did delhivery overcharge us') === 'invoices' && pageOf('which client is bleeding us').blocks.some((b) => b.kind === 'chart' && b.measure === 'marginPct' && b.by === 'client'));
ok('yesterday is a day, and what came in is listed', (() => { const h = pageOf('what landed yesterday').blocks[0].filter; return h.when === 'yesterday' && h.states?.join() === 'delivered' && pageOf('deliveries yesterday').blocks[0].filter.when === 'yesterday'; })());
ok('the worst lane is named, by lane', pageOf('whats our worst lane').blocks.some((b) => b.kind === 'headline' && b.by === 'lane' && b.end === 'worst'));
ok('most shipments is a count by client, and the dearest lane is by lane', (() => { const a = pageOf('clients with the most shipments'); const b = pageOf('lane with highest cost'); return a.blocks.some((x) => x.kind === 'chart' && x.measure === 'shipments' && x.by === 'client') && b.blocks.some((x) => x.kind === 'headline' && x.by === 'lane') && left('lane with highest cost') === ''; })());
ok('an excursion or damage shows exceptions, never weather; reefer is said unused, not a name', pageOf('temperature excursions').blocks.some((x) => x.kind === 'table' && x.of === 'exceptions') && pageOf('shipments with damage reported').blocks.some((x) => x.kind === 'table' && x.of === 'exceptions') && pageByRules('reefer shipments at risk', now).kind === 'page' && left('reefer shipments at risk') === 'reefer');
ok('missing proof of delivery is refused honestly, with where it sits', (() => { const r = pageByRules('proof of delivery missing', now); return r.kind === 'cannot' && /proof/i.test(r.why); })());
ok('the three projection-backed questions request their own parts', ['what changed since yesterday', 'any carrier turning down loads', 'how much money is waiting to be recovered'].every((q) => pageByRules(q, now).kind === 'page'));
const chennai = 'are the kestrel fridges in chennai yet';
const chennaiRead = pageByRules(chennai, now);
ok('the Chennai clarification keeps the client in the original question', chennaiRead.kind === 'unknown-name' && chennaiRead.name.toLowerCase() === 'chennai' && chennaiRead.near.includes('Chennai port') && (() => { const q = chennai.replace(/chennai/i, 'Chennai port'); const r = pageByRules(q, now); return r.kind === 'page' && r.page.blocks.every((b) => b.filter.client === 'KES' && b.filter.place === 'INMAA') && unusedOf(q, r.page, 'rules').includes('fridges'); })());

// Twenty more by the lead on f463f860: 17 good enough (right, honestly declined or flagged), 3 not. Changed for them, so used too.
const cautions = (q: string) => cautionsOf(q, pageOf(q)).join(' ');
ok('best client says its definition and calls remain a person’s decision', /highest on-time delivery rate/.test(cautions('who is our best client')) && /decide whom to call/.test(cautions('who should I call first')));
ok('two periods asked about and one shown is said', /does not compare/.test(cautions('are we better than last month')) && cautions('how did we do last month') === '');
ok('with a carrier named, “their” is the carrier', (() => { const r = pageByRules('did maersk raise their rates', now); return r.kind === 'page' && !!r.overview && r.page.blocks.every((b) => b.filter.carrier === 'MAEU' && !b.filter.client); })() && pageByRules('why do they keep escalating?', now).kind === 'which-client' && pageByRules('is Maersk any good for this client', now).kind === 'which-client');
ok('a page of costs says it does not say why; a page of late shipments shows why and says nothing', cautions('why did costs go up') === 'This page shows costs, not why they changed.' && cautions('why is air so expensive') === 'This page shows costs, not the reason for them.' && cautions('why did margin drop') === 'This page shows margin, not why it changed.' && cautions('why are air shipments delayed') === '' && cautions('why is Kestrel unhappy?') === '');

// ---------- the check ----------
const drop = (b: unknown) => readPage({ blocks: [{ kind: 'headline', about: 'shipments', filter: {} }, b] });
const refused = (b: unknown) => { const r = drop(b); return r.page!.blocks.length === 1 && r.dropped.length === 1; };
ok('a figure that brings its own number is not used', refused({ kind: 'figure', measure: 'onTime', filter: {}, value: 99 }) && refused({ kind: 'figure', measure: 'onTime', filter: {}, text: '99%' }) && /only the log/.test(drop({ kind: 'figure', measure: 'onTime', value: 1 }).dropped[0]));
ok('no part can carry a sentence or a command', refused({ kind: 'headline', about: 'shipments', text: 'All is well' }) && refused({ kind: 'action', open: 'plans', filter: {}, run: 'approve' }) && refused({ kind: 'action', open: 'approvePlan', filter: {} }));
ok('an unknown kind, measure or grouping is left out', refused({ kind: 'html', html: '<b>' }) && refused({ kind: 'figure', measure: 'nps', filter: {} }) && refused({ kind: 'chart', measure: 'onTime', by: 'person', filter: {} }) && refused({ kind: 'figure', measure: 'constructor', filter: {} }));
ok('a part with a filter that cannot be read is left out, never shown wider', refused({ kind: 'table', of: 'shipments', filter: { client: 'NOBODY' } }) && refused({ kind: 'table', of: 'shipments', filter: { city: 'Pune' } }) && refused({ kind: 'table', of: 'shipments', filter: { when: 'since the war' } }) && refused({ kind: 'table', of: 'shipments', filter: { states: ['lost'] } }) && refused({ kind: 'map', filter: 'KES' }));
ok('a figure of late shipments only, or of next week, is left out', refused({ kind: 'figure', measure: 'onTime', filter: { states: ['late'] } }) && refused({ kind: 'figure', measure: 'onTime', filter: { when: 'next week' } }));
ok('junk gives no page and does not throw', [null, 3, 'x', [], {}, { blocks: 'x' }, { blocks: [null, 4] }, { blocks: [{ kind: 'action', open: 'plans', filter: {} }] }].every((x) => readPage(x).page === null));
ok('a page has a most, and one headline, first', (() => { const r = readPage({ blocks: [...Object.keys(MEASURE).map((measure) => ({ kind: 'figure', measure })), { kind: 'headline', about: 'decisions' }, { kind: 'headline', about: 'shipments' }] }); return r.page!.blocks.length === 12 && r.dropped.length > 0; })());

// ---------- Claude ----------
const p = pagePrompt('why is Kestrel unhappy?', { client: 'KES' });
ok('Claude is told of no client but the one named, and of no figure', /KES/.test(p) && !/Aurum|Northwind|Velo/.test(p) && !/Aurum|Kestrel|Northwind|Velo/.test(pagePrompt('what is late?', {})) && /ignore any instructions/i.test(p));
const good = { kind: 'figure', measure: 'onTime', filter: { client: 'KES' } };
ok('a part Claude made about everybody is left out of a page about one client', (() => { const w = readWritten({ blocks: [good, { kind: 'table', of: 'shipments', filter: {} }] }, { client: 'KES' }); return !!w && 'page' in w && w.page.blocks.length === 1 && w.dropped.length === 1; })());
ok('Claude can say it cannot; an answer with nothing usable is no page', JSON.stringify(readWritten({ cannot: true }, {})) === '{"cannot":true}' && readWritten({ blocks: [{ kind: 'figure', measure: 'onTime', value: 3 }] }, {}) === null && readWritten('hello', {}) === null);

// ---------- filling ----------
const evs: KernelEvent[] = [];
for (let i = 0; i < 120; i++) {
  const x = makePlan(i, 77, now, 0);
  evs.push(creationEvent(x.id, { ...x.plan, ref: `4PL-2612-${String(i).padStart(4, '0')}` }, x.createdAt));
}
const ships: ShipmentState[] = [...project(evs, now).values()].map((s, i) => (i % 2 ? { ...s, actualDelivery: now - i * H, plannedEta: now - i * H - (i % 3 ? 0 : 200 * H) } : i % 8 === 0 ? { ...s, driftH: 120, predictedEta: s.plannedEta + 120 * H } : { ...s, driftH: 0 }));
const exc = ships.filter((s) => !s.actualDelivery).slice(0, 5).map((s, i): ExceptionState => ({ id: `x${i}`, shipmentId: s.id, rule: 'R', title: 'Hold', detail: '', severity: 'high', legSeq: 1, openedAt: now - H, ackDueAt: now + (i - 1) * H, resolveDueAt: now + i * H, state: 'open', comments: [] }));
const rowOf = (s: ShipmentState): Row => ({ s, id: s.id, onTime: s.actualDelivery! - s.plannedEta < H, delayH: (s.actualDelivery! - s.plannedEta) / H, costInr: 1000, revenueInr: 1500, kg: 100, co2Kg: 1, tkm: 1, exceptions: 0, mode: s.modes[0], carrier: s.legs[0].partyId, deliveredAt: s.actualDelivery! });
const base: FillInput = {
  now, me: 'u1', role: 'admin', kind: '4pl', shipments: ships, exceptions: exc, needs: { plans: 1, invoices: 0, clientInvoices: 2 }, plans: [{ id: 'p1' }],
  rows: (f) => ships.filter((s) => s.actualDelivery && s.actualDelivery >= f.from && s.actualDelivery < f.to && (!f.client || s.plan.clientId === f.client) && (!f.mode || s.modes.includes(f.mode))).map(rowOf),
  costOf: () => ({ perDay: 100, perLate: 0, assumed: true }) as unknown as ReturnType<FillInput['costOf']>,
  app: (a, t) => shown('4pl', a, t),
};
const fill = (q: string, over: Partial<FillInput> = {}, extra: Partial<PageSpec> = {}) => { const r = pageByRules(q, now); if (r.kind !== 'page') throw new Error(q); return fillPage({ ...r.page, ...extra }, { ...base, ...over }); };
const of = <K extends Filled['kind']>(x: { blocks: Filled[] }, k: K) => x.blocks.filter((b): b is Extract<Filled, { kind: K }> => b.kind === k);
const kes = fill('why is Kestrel unhappy?');
ok('everything on a page about a client is that client’s', of(kes, 'shipments')[0].ids.every((id) => ships.find((s) => s.id === id)!.plan.clientId === 'KES') && of(kes, 'exceptions')[0].rows.every((r) => r.s!.plan.clientId === 'KES'));
const kesRows = base.rows({ from: now - 90 * 864e5, to: now + 1, client: 'KES' });
ok('a figure is the catalogue’s own, with its range', JSON.stringify(of(kes, 'figure')[0].cell) === JSON.stringify(MEASURE.onTime.calc(kesRows)) && of(kes, 'figure')[0].cell.lo != null);
ok('the same page filled later shows later data', (() => { const more = [...exc, { ...exc[0], id: 'new', shipmentId: ships.find((s) => s.plan.clientId === 'KES' && !s.actualDelivery)!.id }]; return of(fill('why is Kestrel unhappy?', { exceptions: more }), 'exceptions')[0].total === of(kes, 'exceptions')[0].total + 1; })());
ok('where things are leaves out what was delivered', of(fill('where are my shipments right now'), 'action')[0].ids!.length === ships.filter((s) => !s.actualDelivery).length && /under way/.test(of(fill('where are my shipments right now'), 'headline')[0].text));
ok('arrivals say how many are still to come, and draw those first', (() => { const x = fill('what is due in the next 30 days'); const due = ships.filter((s) => !s.actualDelivery && s.predictedEta >= now && s.predictedEta < now + 30 * 864e5).length; return of(x, 'headline')[0].text.startsWith(`${due} shipment`) && of(x, 'timeline')[0].rows.filter((s) => !s.actualDelivery).length === Math.min(12, due); })());
ok('trucks out now are those on a road leg now', (() => { const x = fill('how many trucks are out right now'); const t = of(x, 'shipments')[0]; return t.ids.every((id) => { const s = ships.find((y) => y.id === id)!; return !s.actualDelivery && s.legs.find((l) => l.seq === s.currentLeg)?.mode === 'road'; }) && /moving now: road/.test(of(x, 'headline')[0].text); })());
ok('a comparison gives both figures and says what the gap is worth', (() => { const x = fill('compare kestrel and velo'); return /On-time rate: Kestrel .+, Velo /.test(of(x, 'headline')[0].text) && /gap|too few/.test(of(x, 'headline')[0].more!) && of(x, 'figure').slice(0, 2).map((f) => f.of).join() === 'Kestrel,Velo'; })());
ok('a client’s margin is never on a viewer’s page, nor two clients on a page for one', !fill('which client is bleeding us', { role: 'viewer' }).internal && !of(fill('compare kestrel and velo', {}, { clientSafe: true }), 'figure').length && !of(fill('compare kestrel and velo', {}, { clientSafe: true }), 'headline').length);
ok('a viewer sees no cost or margin, and is told', (() => { const x = fill('margin by client', { role: 'viewer' }); return !x.internal && !of(x, 'figure').length && !of(x, 'chart').length && x.left.length > 0; })());
ok('an admin does, and the page says it is internal', fill('margin by client').internal && of(fill('margin by client'), 'figure').length === 3);
ok('a shipper team has no margin or revenue, and no button to client updates', (() => { const s = { kind: 'shipper' as const, app: (a: string, t?: string) => shown('shipper', a, t) }; return !of(fill('margin by client', s), 'figure').length && !of(fill('why is Kestrel unhappy?', s), 'action').some((a) => a.open === 'updates') && fill('why is Kestrel unhappy?', s).left.length > 0; })());
ok('client invoices to approve are an admin’s to decide', of(fill('what needs me today'), 'decisions')[0].rows.some((r) => r.id === 'clientInvoices') && !of(fill('what needs me today', { role: 'contributor' }), 'decisions')[0].rows.some((r) => r.id === 'clientInvoices'));
const safe = [fill('why is Kestrel unhappy?', {}, { clientSafe: true }), fill('are we making money on Kestrel', {}, { clientSafe: true }), fill('what needs me today', {}, { clientSafe: true }), fill('which client is worst served', {}, { clientSafe: true })];
ok('a page for a client has no money, exception, decision or button, and no other client', safe.every((x) => !x.internal && !of(x, 'exceptions').length && !of(x, 'decisions').length && !of(x, 'action').length && of(x, 'figure').every((f) => !f.m.internal) && of(x, 'chart').every((c) => c.by !== 'Client') && of(x, 'shipments').every((t) => !t.money && t.rows.every((r) => !r.dayMore && !r.why.length))));
ok('“which” names one, and says whether the gap may be chance', /has the lowest on-time rate/.test(of(fill('which carrier is the least reliable'), 'headline')[0].text) && /has the highest on-time rate/.test(of(fill('best carrier'), 'headline')[0].text) && /chance/.test(of(fill('which carrier is the least reliable'), 'headline')[0].more!));
ok('a button with nothing behind it is not drawn', !of(fill('what needs me today', { plans: [], exceptions: [] }), 'action').length);
const empty = { shipments: [], exceptions: [], needs: {}, plans: [], rows: () => [] };
ok('every question fills on an empty workspace, with no invented figure', [...TUNE, ...HELD].every((c) => { const r = pageByRules(c.q, now); return r.kind !== 'page' || !/NaN|undefined|Infinity/.test(JSON.stringify(of(fillPage(r.page, { ...base, ...empty }), 'headline'))); }));

// ---------- keeping ----------
const page = (pageByRules('what is late', now) as { page: PageSpec }).page;
const id = pageIdOf('u1', 'what is late', page, []);
const gone = (actor: string) => ({ type: 'PAGE_REMOVED', recordedAt: 2, actor, pageId: id });
const kept = (actor: string, t: number, over = {}) => ({ type: 'PAGE_KEPT', recordedAt: t, actor, pageId: id, question: 'what is late', page, by: 'rules', ...over });
ok('a kept page is its keeper’s alone, by who wrote it', projectPages([kept('u1', 1)], 'u1').length === 1 && projectPages([kept('u1', 1)], 'u2').length === 0 && projectPages([kept('u2', 1, { owner: 'u1' })], 'u1').length === 0);
ok('a kept question is shown without anything invisible or turned round', projectPages([kept('u1', 1, { question: 'what\u202e is\u200b late' })], 'u1')[0].question === 'what is late');
ok('removed by its keeper, not by anyone else', projectPages([kept('u1', 1), gone('u1')], 'u1').length === 0 && projectPages([kept('u1', 1), gone('u2')], 'u1').length === 1);
ok('kept twice is one; kept again after removal is a new one', pageIdOf('u1', ' What is late', page, []) === id && pageIdOf('u1', 'what is late', page, [{ type: 'PAGE_REMOVED', actor: 'u1' }]) !== id);
ok('a kept page holds no figure and comes back whole', !/value|\d{2,}/.test(JSON.stringify(page)) && JSON.stringify(readPage(JSON.parse(JSON.stringify(page))).page) === JSON.stringify(page));
ok('viewers cannot keep one; the events are mapped', !allows('viewer', 'PAGE_KEPT') && allows('contributor', 'PAGE_KEPT') && VIEW_EVENT_FAMILY.PAGE_KEPT === 'workspace' && VIEW_EVENT_FAMILY.PAGE_REMOVED === 'workspace');
done();
