// The plan in money (#716, IBP part 5): pricing the plan by client and lane family on a worked example, chosen gap
// options and target stock, the scenario, an unpriced client, rates from cost-to-serve rows, the plan against the
// freight budget with volume, mix and rate adding up exactly, the practice budget's gate and the IBP stage.
import { ok, done } from './_ok';
import { clientOfSku, clientRates, monthOfPeriod, planAgainstBudget, planMoney, practiceBudget, ASSUMED_UNITS_PER_SHIPMENT, type ClientRates } from '../../src/kernel/planmoney';
import type { Plan, PlanLine } from '../../src/kernel/demand';
import type { SupplyPlan } from '../../src/kernel/supplyplan';
import type { ServeRow, TdabcRow } from '../../src/kernel/costserve';
import type { BudgetLine } from '../../src/kernel/budget';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { PROCESSES } from '../../src/kernel/processes';
import { shown } from '../../src/kernel/teamkind';

const near = (a: number, b: number, e = 0.01) => Math.abs(a - b) < e;
const line = (sku: string, site: string, period: string, final: number, lo: number, hi: number): PlanLine => ({ key: `${sku}|c|${site}`, sku, customer: 'c', site, period, method: 'average', stat: final, lo, hi, final, finalLo: lo, finalHi: hi });
const plan: Plan = { cycle: '2027-01', grain: 'month', asOf: '2027-01', runId: 'r', status: 'final', simulated: false, lines: [line('KES-AC-15', 'S1', '2027-01', 100, 80, 120), line('NWA-TEE-M', 'S1', '2027-01', 200, 160, 240)] };
const rate = (clientId: string, units: number, rev: number, fr: number, act: number): ClientRates => ({ clientId, shipments: 30, revenuePerShipment: rev, freightPerShipment: fr, activityPerShipment: act, unitsPerShipment: units, unitsAssumed: false, source: 'test' });
const rates = new Map([
  ['KES', rate('KES', 10, 1000, 600, 100)],
  ['NWA', rate('NWA', 20, 1500, 800, 200)],
]);
const clientOf = (s: string) => clientOfSku(s);

// ---------- client of a SKU ----------
ok('a sample SKU belongs to its client', clientOfSku('KES-AC-15') === 'KES' && clientOfSku('AUR-TAB-500') === 'AUR');
ok('the product master wins', clientOfSku('X-1', new Map([['X-1', { clientId: 'VEL' }]])) === 'VEL');
ok('an unknown SKU has no client', clientOfSku('ZZZ-1') === undefined);

// ---------- the worked example ----------
const mp = planMoney({ plan, rates, clientOf });
const out = (c: string) => mp.rows.find((r) => r.clientId === c && r.family === 'outbound')!;
ok('Kestrel: 100 units at 10 a shipment is 10 shipments', near(out('KES').shipments.mid, 10));
ok('Kestrel revenue ₹10,000 (₹8,000 to ₹12,000)', near(out('KES').revenue!.mid, 10000) && near(out('KES').revenue!.lo, 8000) && near(out('KES').revenue!.hi, 12000));
ok('Kestrel freight ₹6,000 and activity ₹1,000', near(out('KES').freight!.mid, 6000) && near(out('KES').activity!.mid, 1000));
ok('Kestrel margin ₹3,000 (₹2,400 to ₹3,600)', near(out('KES').margin!.mid, 3000) && near(out('KES').margin!.lo, 2400) && near(out('KES').margin!.hi, 3600));
ok('Northwind margin ₹5,000', near(out('NWA').margin!.mid, 5000));
ok('the period adds up: revenue ₹25,000, cost ₹17,000, margin ₹8,000', near(mp.total.revenue.mid, 25000) && near(mp.total.cost.mid, 17000) && near(mp.total.margin.mid, 8000), JSON.stringify(mp.total));
ok('no supply plan: no inbound rows', mp.rows.every((r) => r.family === 'outbound'));
ok('every client priced', mp.unpriced.length === 0 && mp.unowned.length === 0);

const targeted = planMoney({ plan, rates, clientOf, scenario: { id: 't', label: 'Kestrel +10%', volumePct: 10, clientId: 'KES', source: 'estimated demand' } });
const targetRow = (c: string) => targeted.rows.find(r => r.clientId === c && r.family === 'outbound')!;
ok('client volume scenario changes only its own outbound range', near(targetRow('KES').units.mid, 110) && near(targetRow('KES').units.lo, 88) && near(targetRow('NWA').units.mid, 200));
ok('client volume scenario prices the affected client only', near(targeted.total.revenue.mid, 26000) && near(targeted.total.margin.mid, 8300));

// ---------- an unpriced client ----------
const vel = planMoney({ plan: { ...plan, lines: [...plan.lines, line('VEL-BRK-01', 'S1', '2027-01', 50, 40, 60)] }, rates, clientOf });
const v = vel.rows.find((r) => r.clientId === 'VEL')!;
ok('a client with no rates shows its units and no money', near(v.units.mid, 50) && v.revenue === null && v.margin === null);
ok('it is listed as not priced, and the totals leave it out', vel.unpriced.join() === 'VEL' && near(vel.total.revenue.mid, 25000));

// ---------- scenario ----------
const up = planMoney({ plan, rates, clientOf, scenario: { id: 's', label: 'Volume +10%', volumePct: 10, source: 'test' } });
ok('a +10% scenario scales revenue and margin by 10%', near(up.total.revenue.mid, 27500) && near(up.total.margin.mid, 8800) && up.scenario?.label === 'Volume +10%');

// ---------- supply: inbound, unmet demand, a chosen option; target stock ----------
const sp = {
  cycle: '2027-01', grain: 'month', demandStatus: 'final', simulated: true, periods: ['2027-01'], sites: ['S1'],
  lines: [{ site: 'S1', family: 'inbound', period: '2027-01', required: 300, requiredLo: 240, requiredHi: 360, capacity: null, constrained: 270, insideLead: false }],
  gaps: [{ id: 'g1', site: 'S1', period: '2027-01', constraint: 'supplier', sku: 'KES-AC-15', size: 30, lo: 10, hi: 50, cause: '', options: [{ kind: 'spot', label: 'Spot capacity', covers: 15, costInr: 2250, costLo: 1500, costHi: 3000, assumption: '', feasible: true }], chosen: { kind: 'spot', covers: 15, costInr: 2250, note: '', by: 'u', at: 1, simulated: true } }],
  commitments: [], unmet: [{ site: 'S1', period: '2027-01', units: 30, lo: 10, hi: 50 }], noSource: [], limits: [], assume: {},
} as unknown as SupplyPlan;
const full = planMoney({ plan, supply: sp, rates, clientOf, targetStock: (site, sku) => (site === 'S1' && sku === 'KES-AC-15' ? 50 : 0), stockValue: () => ({ unitValueInr: 1000, holdingRatePct: 24 }) });
const kOut = full.rows.find((r) => r.clientId === 'KES' && r.family === 'outbound')!;
const kIn = full.rows.find((r) => r.clientId === 'KES' && r.family === 'inbound')!;
ok('15 units left unmet after the option, shared by outbound: Kestrel loses 5', near(kOut.units.mid, 95), String(kOut.units.mid));
ok('inbound shared by outbound share: Kestrel a third of 300', near(kIn.units.mid, 100) && near(kIn.units.lo, 80) && near(kIn.units.hi, 120));
ok('revenue not met is counted apart', near(full.total.unmetUnits, 15) && full.total.revenueAtRisk > 0);
ok('the chosen option is costed with its range, on Kestrel', full.options.length === 1 && full.options[0].clientId === 'KES' && near(full.total.options.mid, 2250) && near(full.total.options.lo, 1500) && near(full.total.options.hi, 3000));
ok('holding 50 units at ₹1,000 and 24% a year for a month: ₹1,000', near(full.total.holding, 1000));
ok('working capital is the stock’s value, beside the costs', near(full.workingCapitalInr, 50000));
ok('margin = rows − option − holding', near(full.total.margin.mid, full.rows.reduce((a, r) => a + (r.margin?.mid ?? 0), 0) - 2250 - 1000));
ok('simulated carries from the supply plan', full.simulated);
const targetedSupply = planMoney({ plan, supply: sp, rates, clientOf, scenario: { id: 'target', label: 'Kestrel +10%', volumePct: 10, clientId: 'KES', source: 'assumed' } });
const targetSupplyRow = (c: string, family: string) => targetedSupply.rows.find(r => r.clientId === c && r.family === family)!;
ok('client scenario keeps other client outbound and inbound volumes unchanged when supply follows demand mix', near(targetSupplyRow('NWA', 'outbound').units.mid, 190) && near(targetSupplyRow('NWA', 'inbound').units.mid, 200));
ok('client scenario scales its own option and shared unmet using the demand mix', near(targetedSupply.options[0].cost.mid, 2475) && near(targetedSupply.total.unmetUnits, 15.5));
const unvalued = planMoney({ plan, rates, clientOf, targetStock: () => 10, stockValue: () => ({ unitValueInr: null, holdingRatePct: 20 }) });
ok('no unit value: holding not counted and the units said', unvalued.total.holding === 0 && unvalued.stockUnvalued === 20);

// ---------- against the freight budget: volume, mix and rate ----------
const lines: BudgetLine[] = [
  { month: '2027-01', scope: 'client', key: 'KES', inr: 6600, shipments: 12 },
  { month: '2027-01', scope: 'client', key: 'NWA', inr: 9000, shipments: 10 },
];
const ly = new Map([['2026-01', 12345]]);
const [m] = planAgainstBudget(mp, lines, (x) => ly.get(x) ?? null);
ok('plan freight ₹14,000 (₹11,200 to ₹16,800) against a budget of ₹15,600', near(m.plan.mid, 14000) && near(m.plan.lo, 11200) && near(m.plan.hi, 16800) && m.budgetInr === 15600 && m.budgetShipments === 22);
ok('variance −₹1,600 with its range', near(m.variance!.total, -1600) && near(m.varianceLo!, -4400) && near(m.varianceHi!, 1200));
ok('volume: 2 shipments fewer at the budget average', near(m.variance!.volume, (-2 * 15600) / 22));
ok('mix: more of the dearer client', near(m.variance!.mix, 10 * 550 - (10 * 15600) / 22 + (10 * 900 - (10 * 15600) / 22)));
ok('rate: Kestrel +₹500, Northwind −₹1,000', near(m.variance!.rate, -500));
ok('volume + mix + rate = total exactly', near(m.variance!.volume + m.variance!.mix + m.variance!.rate, m.variance!.total, 1e-6));
ok('last year’s measured actual is shown beside', m.lastYearActualInr === 12345);
const book = planAgainstBudget(mp, [...lines, { month: '2027-01', scope: 'book', key: '', inr: 20000 }])[0];
ok('a book line wins; without budget shipments only the total is known', book.budgetInr === 20000 && book.variance?.split === false && near(book.variance!.total, -6000));
ok('no budget: no variance', planAgainstBudget(mp, [])[0].variance === null);
ok('a week counts in its Monday’s month', monthOfPeriod('2027-02-01', 'week') === '2027-02' && monthOfPeriod('2027-03', 'month') === '2027-03');

// ---------- rates from cost-to-serve rows ----------
const sr = (id: string, clientId: string, rev: number, fr: number, pieces: number) => ({ id, clientId, revenueInr: rev, freightInr: fr, pieces }) as unknown as ServeRow;
const tr = (id: string, est: number) => ({ id, estimatedActivityInr: est }) as unknown as TdabcRow;
const cr = clientRates([sr('a', 'KES', 1000, 600, 10), sr('b', 'KES', 3000, 1000, 30), sr('c', 'AUR', 500, 100, 0)], [tr('a', 100), tr('b', 300), tr('c', 50)]);
ok('averages per shipment: revenue ₹2,000, freight ₹800, activity ₹200, 20 units', cr.get('KES')!.revenuePerShipment === 2000 && cr.get('KES')!.freightPerShipment === 800 && cr.get('KES')!.activityPerShipment === 200 && cr.get('KES')!.unitsPerShipment === 20);
ok('no pieces counted: the stated assumption, said in the source', cr.get('AUR')!.unitsAssumed && cr.get('AUR')!.unitsPerShipment === ASSUMED_UNITS_PER_SHIPMENT && cr.get('AUR')!.source.includes('assumed'));
ok('no rows, no rates', !cr.has('VEL'));

// ---------- practice budget ----------
ok('the practice budget is refused outside the sandbox', !practiceBudget({ canSimulate: false, mp }).ok);
const pb = practiceBudget({ canSimulate: true, mp });
ok('a practice budget: one line per priced client and month, with shipments', pb.ok && pb.lines.length === 2 && pb.lines.every((l) => l.scope === 'client' && l.shipments! > 0));
if (pb.ok) {
  const [pm] = planAgainstBudget(mp, pb.lines);
  ok('the practice budget gives a split with volume, mix and rate all non-zero', pm.variance!.split && pm.variance!.volume !== 0 && pm.variance!.rate !== 0 && pm.variance!.mix !== 0, JSON.stringify(pm.variance));
}

// ---------- definitions, the IBP stage, team kinds ----------
for (const id of ['planRevenue', 'planCost', 'planMargin', 'planBudgetVariance']) ok(`definition ${id}`, !!OTHER_DEFINITIONS[id]?.definition);
const ibp = PROCESSES.find((p) => p.id === 'ibp')!;
const stage = ibp.stages.find((s) => s.id === 'money')!;
ok('IBP’s plan in money stage is live and opens the tab', !stage.coming && stage.click?.join() === 'Plan in money');
ok('the lesson is on the IBP track', ibp.track?.lessons.includes('an-plan-money') === true);
ok('a shipper team does not see the plan in money', !shown('shipper', 'analytics', 'money') && shown('4pl', 'analytics', 'money'));

done();
