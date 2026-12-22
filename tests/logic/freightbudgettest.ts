// Freight budget against actual (#496): budget lines as events and from a sheet; actual (approved invoices) and
// accrued (contract cost not yet invoiced) kept apart; the forecast with its range; and the variance split into
// volume, mix and rate adding up to actual less budget exactly.
import { ok, done } from './_ok';
import { budgetErrors, budgetFor, forecastRest, fyMonths, monthFigures, projectBudget, readBudget, variance, type BudgetLine } from '../../src/kernel/budget';
import type { AccrualRow } from '../../src/kernel/audit';
import type { ShipmentState } from '../../src/kernel/types';
import { roleFor } from '../../src/kernel/roles';

// ---------- lines ----------
ok('a good line passes', budgetErrors({ month: '2026-11', scope: 'lane', key: 'BOM>DEL', inr: 500000, shipments: 10 }).length === 0);
ok('bad lines are refused', budgetErrors({ month: '2026-13', scope: 'lane', key: 'BOM', inr: -1 }).length === 3 && budgetErrors({ month: '2026-11', scope: 'book', key: 'x', inr: 1 }).length === 1 && budgetErrors({ month: '2026-11', scope: 'client', key: '', inr: 1, shipments: 1.5 }).length === 2);
ok('only an admin sets the budget', roleFor('FREIGHT_BUDGET_SET') === 'admin');
const sheet = readBudget([
  ['Freight budget FY 2026-27'],
  ['Month', 'Scope', 'Key', 'Budget INR', 'Shipments'],
  ['2026-4', 'book', '', '₹10,00,000', '40'],
  ['2026-04', 'lane', 'BOM>DEL', '600000', '20'],
  ['2026-04', 'lane', 'BOM', '1', ''],
  ['2026-05', '', '', '900000', ''],
]);
ok('a sheet is read, the title line skipped, months and blank scopes tidied', sheet.lines.length === 3 && sheet.lines[0].month === '2026-04' && sheet.lines[0].inr === 1000000 && sheet.lines[0].shipments === 40 && sheet.lines[2].scope === 'book' && sheet.lines[2].shipments === undefined);
ok('a bad row is reported with its row number', sheet.errors.length === 1 && sheet.errors[0].row === 5);
const ev = (lines: BudgetLine[], at: number) => ({ type: 'FREIGHT_BUDGET_SET', lines, label: 'x', actor: 'u1', recordedAt: at });
const proj = projectBudget([ev([{ month: '2026-04', scope: 'book', key: '', inr: 1 }], 1), ev([{ month: '2026-04', scope: 'book', key: '', inr: 2 }, { month: '2026-13', scope: 'book', key: '', inr: 3 }], 2)]);
ok('a later line replaces an earlier one; a bad line in an event is ignored', proj.size === 1 && [...proj.values()][0].inr === 2);

// ---------- actual and accrued ----------
const ship = (id: string, from: string, to: string, client = 'KES', mode = 'road') => ({ id, plan: { origin: from, destination: to, clientId: client, legs: [{ seq: 1, mode }] } }) as unknown as ShipmentState;
const ships = new Map<string, ShipmentState>();
const rows: AccrualRow[] = [];
let n = 0;
const add = (month: string, lane: [string, string], exp: number, inv: number, client = 'KES') => {
  const id = `s${n++}`;
  ships.set(id, ship(id, lane[0], lane[1], client));
  rows.push({ shipmentId: id, legSeq: 1, partyId: 'TCI', month, expectedInr: exp, invoicedInr: inv, state: inv > 0 ? 'invoiced' : 'accrue' });
};
for (let i = 0; i < 12; i++) add('2026-04', ['BOM', 'DEL'], 30000, 31000);
for (let i = 0; i < 8; i++) add('2026-04', ['BOM', 'BLR'], 20000, 19000);
for (let i = 0; i < 5; i++) add('2026-04', ['BOM', 'DEL'], 30000, 0); // delivered, not yet invoiced
add('2026-04', ['MAA', 'DEL'], 25000, 26000, 'AUR');
const figs = monthFigures(rows, ships, { scope: 'book', key: '' });
const apr = figs.get('2026-04')!;
ok('actual is approved invoices only (measured)', apr.actualInr === 12 * 31000 + 8 * 19000 + 26000);
ok('accrued is the contract cost not yet invoiced (an estimate), kept apart', apr.accruedInr === 5 * 30000 && !('totalInr' in apr));
ok('shipments and invoiced shipments are counted', apr.shipments === 26 && apr.invoicedShipments === 21);
ok('a client scope sees only its shipments', monthFigures(rows, ships, { scope: 'client', key: 'AUR' }).get('2026-04')!.actualInr === 26000);
ok('a lane scope sees only its lane', monthFigures(rows, ships, { scope: 'lane', key: 'BOM>BLR' }).get('2026-04')!.invoicedShipments === 8);

// ---------- budget for a scope ----------
const lines: BudgetLine[] = [
  { month: '2026-04', scope: 'lane', key: 'BOM>DEL', inr: 300000, shipments: 10 },
  { month: '2026-04', scope: 'lane', key: 'BOM>BLR', inr: 200000, shipments: 10 },
];
const bBook = budgetFor(lines, { scope: 'book', key: '' }, '2026-04', ships)!;
ok('with no book line the book budget is its lanes', bBook.inr === 500000 && bBook.shipments === 20 && bBook.lanes.size === 2);
ok('an own line wins over the lanes', budgetFor([...lines, { month: '2026-04', scope: 'book', key: '', inr: 450000, shipments: 18 }], { scope: 'book', key: '' }, '2026-04', ships)!.inr === 450000);
ok('no budget gives none', budgetFor(lines, { scope: 'book', key: '' }, '2026-05', ships) === null);

// ---------- variance adds up ----------
const actual = { inr: [...apr.lanes.values()].reduce((a, x) => a + x.inr, 0), shipments: apr.invoicedShipments, lanes: apr.lanes };
const v = variance(bBook, actual);
ok('volume, mix and rate add up to actual less budget', Math.abs(v.volume + v.mix + v.rate - v.total) < 1e-6 && v.total === actual.inr - 500000, JSON.stringify(v));
ok('more shipments than budgeted is a volume variance', v.volume === (21 - 20) * 25000);
ok('the lanes behind it are named, largest first', v.lanes.length === 3 && Math.abs(v.lanes[0].mix) + Math.abs(v.lanes[0].rate) >= Math.abs(v.lanes[2].mix) + Math.abs(v.lanes[2].rate));
const unb = v.lanes.find((l) => l.lane === 'MAA>DEL')!;
ok('a lane with no budget is costed at the budget average', unb.mix === 0 && unb.rate === 26000 - 25000);
let exact = true;
let seed = 5;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (let t = 0; t < 200; t++) {
  const bl = new Map<string, { inr: number; shipments?: number }>();
  const al = new Map<string, { shipments: number; inr: number }>();
  let bi = 0, bs = 0, ai = 0, as = 0;
  for (let l = 0; l < 1 + Math.floor(rnd() * 6); l++) {
    if (rnd() < 0.8) { const s = 1 + Math.floor(rnd() * 30), i = s * (10000 + rnd() * 50000); bl.set(`L${l}`, { inr: i, shipments: s }); bi += i; bs += s; }
    if (rnd() < 0.8) { const s = Math.floor(rnd() * 30), i = s * (10000 + rnd() * 50000); al.set(`L${l}`, { shipments: s, inr: i }); ai += i; as += s; }
  }
  if (!bs) continue;
  const x = variance({ inr: bi, shipments: bs, lanes: bl }, { inr: ai, shipments: as, lanes: al });
  if (Math.abs(x.volume + x.mix + x.rate - x.total) > 1e-6 * Math.max(1, Math.abs(bi))) exact = false;
}
ok('the split adds up on 200 random budgets', exact);
ok('without budgeted shipments only the total is known', variance({ inr: 100, lanes: new Map() }, { inr: 150, shipments: 3, lanes: new Map() }).split === false);

// ---------- forecast ----------
ok('the financial year runs April to March', fyMonths('2027-02').join() === '2026-04,2026-05,2026-06,2026-07,2026-08,2026-09,2026-10,2026-11,2026-12,2027-01,2027-02,2027-03' && fyMonths('2026-04')[0] === '2026-04');
const hist = new Map(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map((m, i) => [m, { month: m, actualInr: 0, accruedInr: 0, expectedInr: 100000 + i * 10000, shipments: 1, invoicedShipments: 0, lanes: new Map() }]));
const fc = forecastRest(hist, '2026-12')!;
ok('the forecast runs the year out at the last three months\' rate', fc.months.join() === '2027-01,2027-02,2027-03' && fc.inr === 3 * 140000);
ok('with a range from the last six months', fc.lo < fc.inr && fc.hi > fc.lo && fc.basis.length === 6);
ok('no forecast with under three months', forecastRest(new Map([...hist].slice(0, 2)), '2026-12') === null);

done();
