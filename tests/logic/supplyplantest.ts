// Supply planning (#713, IBP part 2): the unconstrained and constrained plan on a worked example, gaps with their
// ranges and causes, the four options and their estimated costs, supplier replies moving the plan, the projection,
// the practice sources and the security-pack mapping.
import { ok, done } from './_ok';
import {
  commitmentErrors, disruptedShare, dockPerWeek, openAfterChoice, outboundIn, practiceSources, projectSupplyPlan, sourceErrors, supplyPlan,
  ASSUME, NO_CAPACITY, PRACTICE_TIGHT, type CapacityInputs, type SupplySource,
} from '../../src/kernel/supplyplan';
import { planFor, practiceSales, projectDemand, type Plan, type PlanLine } from '../../src/kernel/demand';
import { EVENT_FAMILY } from '../../src/kernel/securitypack';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const P = ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25'];
const t = (d: string) => Date.parse(`${d}T00:00:00Z`);
const line = (sku: string, customer: string, site: string, period: string, final: number): PlanLine => ({ key: `${sku}|${customer}|${site}`, sku, customer, site, period, method: 'average', stat: final, lo: final - 20, hi: final + 20, final, finalLo: final - 20, finalHi: final + 20 });
// A at S1: two customers, 50 + 50 a week and 100 + 100 in the third week; A at S2: 100 a week
const lines: PlanLine[] = [];
P.forEach((p, i) => {
  const f = i === 2 ? 100 : 50;
  lines.push(line('A', 'c1', 'S1', p, f), line('A', 'c2', 'S1', p, f), line('A', 'c1', 'S2', p, 100));
});
const plan: Plan = { cycle: '2027-01', grain: 'week', asOf: P[0], runId: 'r1', status: 'final', simulated: false, lines };
let n = 0;
const ev = (type: string, body: Record<string, unknown>): KernelEvent => ({ id: `e${++n}`, type, aggregateId: '_supply', shipmentId: '_supply', occurredAt: n, recordedAt: n, source: 'manual', actor: 'u1', ...body }) as unknown as KernelEvent;
const X: SupplySource = { sku: 'A', site: 'S1', supplier: 'X', country: 'IN', leadTimeD: 7, leadSpreadD: 0, moq: 0, perWeek: 150 };
const Y: SupplySource = { sku: 'A', site: 'S2', supplier: 'Y', leadTimeD: 7, leadSpreadD: 0, moq: 0, perWeek: 300 };
const base = [ev('SUPPLY_SOURCE_SET', { supplySource: X }), ev('SUPPLY_SOURCE_SET', { supplySource: Y })];
const now = t('2026-12-01');
const run = (events: KernelEvent[], cap: CapacityInputs = NO_CAPACITY, opts: Partial<Parameters<typeof supplyPlan>[3]> = {}) => supplyPlan(plan, projectSupplyPlan(events), cap, { now, ...opts });

// ---------- checks and projection ----------
ok('a source needs capacity above zero', sourceErrors({ ...X, perWeek: 0 }).some((e) => e.includes('Capacity')));
ok('a good source has no errors', sourceErrors(X).length === 0);
ok('a proposal needs a note', commitmentErrors({ reply: 'proposed', qty: 10, via: 'email', note: '' }).length === 1);
ok('a confirmation needs no note', commitmentErrors({ reply: 'confirmed', qty: 10, via: 'phone', note: '' }).length === 0);
const st0 = projectSupplyPlan([...base, ev('SUPPLY_SOURCE_SET', { supplySource: { ...X, perWeek: -1, supplier: 'Bad' } }), ev('SUPPLY_SOURCE_SET', { supplySource: Y, removed: true })]);
ok('a bad source is ignored and a removed one goes', st0.sources.size === 1 && st0.sources.has('A|S1|X'));
const later = projectSupplyPlan([...base, ev('SUPPLY_SOURCE_SET', { supplySource: { ...X, perWeek: 90 } })]);
ok('a later record of the same source replaces it', later.sources.get('A|S1|X')?.perWeek === 90);

// ---------- the worked example ----------
const sp = run(base);
const inb = (site: string) => sp.lines.filter((l) => l.site === site && l.family === 'inbound');
const outb = (site: string) => sp.lines.filter((l) => l.site === site && l.family === 'outbound');
ok('unconstrained inbound at S1 is the demand', inb('S1').map((l) => l.required).join() === '100,100,200,100', inb('S1').map((l) => l.required).join());
ok('constrained inbound at S1 stops at the supplier’s 150 a week', inb('S1').map((l) => l.constrained).join() === '100,100,150,100', inb('S1').map((l) => l.constrained).join());
ok('outbound ships what arrived', outb('S1').map((l) => l.constrained).join() === '100,100,150,100');
ok('the required range is the demand range (two customers, ±20 each)', inb('S1')[2].requiredLo === 160 && inb('S1')[2].requiredHi === 240);
ok('no capacity on record: none shown', inb('S1')[0].capacity === null && outb('S1')[0].capacity === null);
ok('one gap', sp.gaps.length === 1, JSON.stringify(sp.gaps.map((g) => g.id)));
const g = sp.gaps[0];
ok('the gap: S1, the third week, the supplier, SKU A', g.site === 'S1' && g.period === P[2] && g.constraint === 'supplier' && g.sku === 'A' && g.suppliers?.join() === 'X');
ok('the gap is 50 units, 10 to 90 across the demand range', g.size === 50 && g.lo === 10 && g.hi === 90, `${g.size} ${g.lo} ${g.hi}`);
ok('the cause says capacity against need', g.cause.includes('150') && g.cause.includes('200'), g.cause);
ok('unmet demand at S1 in the third week', sp.unmet.length === 1 && sp.unmet[0].units === 50 && sp.unmet[0].lo === 10 && sp.unmet[0].hi === 90);
const opt = (k: string) => g.options.find((o) => o.kind === k)!;
ok('four options', g.options.map((o) => o.kind).join() === 'spot,site,prebuild,later');
ok('expedite: 50 × ₹150, ranging with the gap', opt('spot').costInr === 7500 && opt('spot').costLo === 1500 && opt('spot').costHi === 13500, JSON.stringify(opt('spot')));
ok('another site: S2 has 200 spare, covers 50 at ₹60', opt('site').feasible && opt('site').covers === 50 && opt('site').costInr === 3000 && opt('site').label.includes('S2'));
const hold = Math.round((50 * ASSUME.unitValueInr * ASSUME.holdingPctYear) / 100 / 52);
ok('build ahead: the week before has 50 spare, a week of holding', opt('prebuild').feasible && opt('prebuild').covers === 50 && opt('prebuild').costInr === hold && opt('prebuild').label.includes(P[1]), JSON.stringify(opt('prebuild')));
ok('later: the week after has 50 spare, a quarter of the margin lost', opt('later').covers === 50 && opt('later').costInr === 10000 && opt('later').label.includes(P[3]));
ok('every option states its assumption', g.options.every((o) => o.assumption.length > 10));
ok('commitments asked of X: what the constrained plan receives', sp.commitments.filter((c) => c.supplier === 'X').map((c) => c.asked).join() === '100,100,150,100');
ok('commitments asked of Y too', sp.commitments.filter((c) => c.supplier === 'Y').length === 4);
ok('no SKU without a source', sp.noSource.length === 0);

// ---------- choosing an option ----------
const chose = run([...base, ev('SUPPLY_OPTION_CHOSEN', { cycle: '2027-01', grain: 'week', gapId: g.id, kind: 'site', covers: 50, costInr: 3000, note: '' })]);
ok('the choice is on the gap and leaves nothing open', chose.gaps[0].chosen?.kind === 'site' && openAfterChoice(chose.gaps[0]) === 0);
const undone = run([...base, ev('SUPPLY_OPTION_CHOSEN', { cycle: '2027-01', grain: 'week', gapId: g.id, kind: 'site', covers: 50, costInr: 3000, note: '' }), ev('SUPPLY_OPTION_CHOSEN', { cycle: '2027-01', grain: 'week', gapId: g.id, kind: null, covers: 0, costInr: 0, note: '' })]);
ok('a choice can be withdrawn', !undone.gaps[0].chosen && openAfterChoice(undone.gaps[0]) === 50);

// ---------- supplier replies ----------
const reply = (period: string, r: 'confirmed' | 'proposed', qty: number, asked: number) => ev('SUPPLY_COMMITMENT_SET', { cycle: '2027-01', grain: 'week', sku: 'A', site: 'S1', supplier: 'X', period, asked, reply: r, qty, via: 'email', note: r === 'proposed' ? 'Line maintenance' : '' });
const prop = run([...base, reply(P[0], 'proposed', 80, 100)]);
const g1 = prop.gaps.find((x) => x.period === P[0]);
ok('a proposal of 80 limits X in the first week: a gap of 20', !!g1 && g1.size === 20 && g1.cause.includes('proposed 80'), JSON.stringify(g1));
const zero = run([...base, reply(P[0], 'proposed', 0, 100)]);
ok('a proposal of nothing stays listed with nothing asked', zero.commitments.find((c) => c.supplier === 'X' && c.period === P[0])?.asked === 0 && zero.commitments.find((c) => c.supplier === 'X' && c.period === P[0])?.reply?.qty === 0);
ok('and the commitment shows the reply', prop.commitments.find((c) => c.supplier === 'X' && c.period === P[0])?.reply?.reply === 'proposed');
const conf = run([...base, reply(P[1], 'confirmed', 100, 100), reply(P[2], 'confirmed', 120, 120)]);
const c1 = conf.commitments.find((c) => c.supplier === 'X' && c.period === P[1])!;
const c2 = conf.commitments.find((c) => c.supplier === 'X' && c.period === P[2])!;
ok('a confirmation of what is asked stands', c1.reply?.reply === 'confirmed' && !c1.askAgain);
ok('a confirmation of another quantity asks again', c2.reply?.qty === 120 && c2.asked === 150 && c2.askAgain);

// ---------- lead time, stock, target, minimum order ----------
const inside = run(base, NO_CAPACITY, { now: t('2027-01-10') });
ok('weeks inside the lead time are assumed on order', inside.lines.filter((l) => l.site === 'S1' && l.family === 'inbound' && l.insideLead).length === 2);
ok('no commitment is asked inside the lead time', !inside.commitments.some((c) => c.period === P[0] || c.period === P[1]));
const stocked = run(base, { ...NO_CAPACITY, stock: new Map([['S1|A', 40]]) });
ok('stock on hand comes off the first week', stocked.lines.find((l) => l.site === 'S1' && l.family === 'inbound')!.required === 60);
const tgt = run(base, NO_CAPACITY, { targetStock: (site, _sku, p) => (site === 'S1' && p === P[0] ? 30 : 0) });
ok('a target stock adds to the week it is for, and comes back after', tgt.lines.filter((l) => l.site === 'S1' && l.family === 'inbound').map((l) => l.required).join() === '130,70,200,100', tgt.lines.filter((l) => l.site === 'S1' && l.family === 'inbound').map((l) => l.required).join());
const moq = run([ev('SUPPLY_SOURCE_SET', { supplySource: { ...X, moq: 120 } })]);
ok('an order is rounded up to the minimum', moq.lines.find((l) => l.site === 'S1' && l.family === 'inbound')!.required === 120);
ok('a SKU at a site without a source is listed', moq.noSource.length === 1 && moq.noSource[0].site === 'S2');

// ---------- disruption, docks, transport ----------
const dis = { id: 'd1', kind: 'fire' as const, supplier: 'X', from: t(P[1]), until: t(P[1]) + 6 * D, source: 'news' };
ok('a disruption takes its days to 14 after it ends', disruptedShare(X, [dis], t(P[1]), t(P[2])).share === 1 && disruptedShare(X, [dis], t(P[0]), t(P[1])).share === 0);
ok('a country-wide disruption reaches a supplier in the country', disruptedShare(X, [{ id: 'd2', kind: 'strike', country: 'IN', from: t(P[0]), until: t(P[0]), source: 's' }], t(P[0]), t(P[1])).share === 1);
const dsp = run(base, { ...NO_CAPACITY, disruptions: [dis] });
const dg = dsp.gaps.find((x) => x.period === P[1] && x.constraint === 'supplier');
ok('a disrupted supplier leaves the week short and says why', !!dg && dg.size === 100 && dg.cause.includes('disrupted'), JSON.stringify(dg));
ok('dock capacity: docks × slots × days × receiving share × units a truck', dockPerWeek({ site: 'S1', docks: 2, slotMin: 60, openFrom: 6, openTo: 22, freeH: 2 }) === 2 * 16 * 6 * 0.5 * 600);
const docked = run(base, { ...NO_CAPACITY, docks: [{ site: 'S1', docks: 1, slotMin: 60, openFrom: 8, openTo: 9, freeH: 2 }] }, { assume: { unitsPerTruck: 20 } });
const dk = docked.gaps.find((x) => x.constraint === 'inbound docks' && x.period === P[0]);
ok('a small dock leaves an inbound gap: 100 against 60', !!dk && dk.size === 40, JSON.stringify(dk));
ok('a dock gap’s spot option counts truckloads', !!dk && dk.options[0].costInr === 2 * ASSUME.spotTruckInr);
ok('docks show as inbound capacity', docked.lines.find((l) => l.site === 'S1' && l.family === 'inbound')!.capacity === 60);
const alloc = { id: 'a', partyId: 'p', laneKey: 'road|S1|C', perWeek: 1, from: t('2026-01-01'), to: t('2028-01-01') };
ok('outbound capacity from allocations on lanes from the site', outboundIn([alloc], 'S1', t(P[0]), t(P[1])) === 600 && outboundIn([alloc], 'S2', t(P[0]), t(P[1])) === null);
const trans = run(base, { ...NO_CAPACITY, allocations: [alloc] }, { assume: { unitsPerTruck: 90 } });
const tg = trans.gaps.find((x) => x.constraint === 'outbound transport' && x.period === P[0]);
ok('carrier space held limits shipping', !!tg && tg.size === 10 && trans.lines.find((l) => l.site === 'S1' && l.family === 'outbound')!.constrained === 90, JSON.stringify(tg));

// ---------- practice and the pack ----------
ok('practice sources are refused outside the sandbox', !practiceSources({ canSimulate: false, plan }).ok);
ok('practice sources need a plan', !practiceSources({ canSimulate: true, plan: null }).ok);
const pr = practiceSales({ canSimulate: true, now: t('2026-12-22') });
ok('practice sales exist', pr.ok);
if (pr.ok) {
  // a month plan straight from the history: one run with the history's own average, to keep the test quick
  const ds = projectDemand([ev('DEMAND_HISTORY_IMPORTED', { batchId: 'b', rows: pr.rows, via: 'practice', simulated: true })]);
  const months = ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06'];
  const keys = [...new Set(pr.rows.map((r) => `${r.sku}|${r.customer}|${r.site}`))];
  const avg = (k: string, m: number) => {
    const rows = pr.rows.filter((r) => `${r.sku}|${r.customer}|${r.site}` === k && r.date.slice(5, 7) === String(m).padStart(2, '0'));
    return (rows.reduce((a, r) => a + r.qty, 0) / Math.max(1, rows.length)) * 4.3;
  };
  const mplan: Plan = { cycle: '2026-11', grain: 'month', asOf: '2026-11', runId: 'p', status: 'draft', simulated: true, lines: keys.flatMap((k) => months.map((m) => { const [sku, customer, site] = k.split('|'); const f = avg(k, +m.slice(5)); return { key: k, sku, customer, site, period: m, method: 'average' as const, stat: f, lo: f * 0.8, hi: f * 1.2, final: f, finalLo: f * 0.8, finalHi: f * 1.2 }; })) };
  ok('demand state projects', ds.rows.size > 0 && planFor(ds, 'month') === null);
  const ps = practiceSources({ canSimulate: true, plan: mplan });
  ok('practice: a source for every SKU and site in the plan', ps.ok && ps.sources.length === new Set(mplan.lines.map((l) => `${l.sku}|${l.site}`)).size);
  if (ps.ok) {
    const sp2 = supplyPlan(mplan, projectSupplyPlan(ps.sources.map((s) => ev('SUPPLY_SOURCE_SET', { supplySource: s, simulated: true }))), NO_CAPACITY, { now: t('2026-12-22') });
    ok('practice: the plan is marked simulated', sp2.simulated);
    const tight = sp2.gaps.filter((x) => x.sku === PRACTICE_TIGHT.sku && x.site === PRACTICE_TIGHT.site && x.size > 0);
    ok('practice: the tight supplier leaves a gap at the peak', tight.length > 0, JSON.stringify(sp2.gaps.map((x) => x.id)));
    ok('practice: another site can help with it', tight.some((x) => x.options.find((o) => o.kind === 'site')?.feasible));
  }
}
ok('the three event types are mapped in the security pack', EVENT_FAMILY.SUPPLY_SOURCE_SET === 'reference' && EVENT_FAMILY.SUPPLY_COMMITMENT_SET === 'orders' && EVENT_FAMILY.SUPPLY_OPTION_CHOSEN === 'automation');
ok('the plan and the gap are defined once', !!OTHER_DEFINITIONS.supplyConstrained && !!OTHER_DEFINITIONS.supplyGap);
done();
