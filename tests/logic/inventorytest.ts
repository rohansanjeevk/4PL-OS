// Inventory across sites (#127): positions from counts, receipts and dispatches; the rate of use and days of
// cover with their range; inbound with its arrival range; transfer and replenishment suggestions a person
// approves; site capacity; and sample stock that says it is sample.
import { ok, done } from './_ok';
import { projectInventory, suggest, actionErrors, runOut, shortBy, sampleStock, MIN_COVER_D, TARGET_COVER_D, HORIZON_D } from '../../src/kernel/inventory';
import { allows } from '../../src/kernel/roles';

const D = 864e5;
const H = 36e5;
const now = Date.UTC(2026, 11, 17, 12);
let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: '_inv', shipmentId: '_inv', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', ...x }) as any;
const count = (site: string, sku: string, qty: number, daysAgo: number) => E({ type: 'STOCK_COUNTED', at: now - daysAgo * D, counts: [{ site, sku, qty, description: 'Thing ' + sku }] });
const move = (kind: string, site: string, sku: string, qty: number, daysAgo: number) => E({ type: 'STOCK_MOVED', kind, moves: [{ site, sku, qty, at: now - daysAgo * D }] });
/** `perWeek` units dispatched in each of the last four weeks, oldest last. */
const weekly = (site: string, sku: string, perWeek: number[]) => perWeek.map((q, i) => move('dispatch', site, sku, q, i * 7 + 3));
/** A position of `qty` counted yesterday, with four weeks of dispatches behind it. */
const stock = (site: string, sku: string, qty: number, perWeek: number[]) => [count(site, sku, 99999, 30), ...weekly(site, sku, perWeek), count(site, sku, qty, 1)];
const ship = (id: string, lines: any[], opts: any = {}): any => ({ id, plan: { ref: id.toUpperCase(), clientId: 'KES', destination: 'DC1', lines }, createdAt: now - 20 * D, plannedEta: now + 5 * D, predictedEta: now + 6 * D, lastEventAt: now, modes: ['ocean'], legs: [], events: [], ...opts });
const line = (sku: string, qty: number, site?: string) => ({ sku, description: 'Thing ' + sku, qty, needBy: now + 9 * D, site });
const pos = (inv: any, site: string, sku: string) => inv.positions.find((p: any) => p.site === site && p.sku === sku);

// ---- positions ----
let ev = [count('DC1', 'A', 1000, 30), move('receipt', 'DC1', 'A', 200, 10), move('dispatch', 'DC1', 'A', 50, 40), ...weekly('DC1', 'A', [70, 140, 70, 140])];
let inv = projectInventory(ev, [], now);
let a = pos(inv, 'DC1', 'A');
ok('a position is the count plus receipts less dispatches since the count', a.onHand === 1000 + 200 - 420 && a.received === 200 && a.dispatched === 420 && !a.noCount);
ok('a movement before the count does not touch it', a.dispatched === 420);
ok('a later count replaces the position', pos(projectInventory([...ev, count('DC1', 'A', 500, 1)], [], now), 'DC1', 'A').onHand === 500);
ok('daily use is the dispatches over the last four whole weeks, with the slowest and fastest week as the range', a.weeks === 4 && a.daily === 420 / 28 && a.dailyLo === 10 && a.dailyHi === 20);
ok('days of cover is on hand over daily use, with its range', Math.abs(a.coverD - 780 / 15) < 1e-9 && a.coverLoD === 39 && a.coverHiD === 78 && a.state === 'ok');
const young = pos(projectInventory([count('DC1', 'B', 100, 5), move('dispatch', 'DC1', 'B', 20, 2)], [], now), 'DC1', 'B');
ok('under a week of history gives no rate and no cover', young.daily === undefined && young.coverD === undefined && young.state === 'no rate' && young.onHand === 80);
const nc = pos(projectInventory([move('receipt', 'DC1', 'C', 40, 3)], [], now), 'DC1', 'C');
ok('with no count the position rests on movements and says so', nc.noCount && nc.onHand === 40);
ok('movements beyond the count ask for a recount', pos(projectInventory([count('DC1', 'D', 10, 20), move('dispatch', 'DC1', 'D', 25, 2)], [], now), 'DC1', 'D').state === 'recount');
ok('a bad quantity is ignored', projectInventory([E({ type: 'STOCK_COUNTED', at: now, counts: [{ site: 'DC1', sku: 'Z', qty: -5 }, { site: '', sku: 'Z', qty: 5 }] })], [], now).positions.length === 0);

// ---- shipments: receipts, inbound, awaiting receipt ----
const recv = (qty: number, at: number) => ({ type: 'LINES_RECEIVED', lines: [{ sku: 'A', qty }], recordedAt: at });
const delivered = ship('s1', [line('A', 300)], { actualDelivery: now - 4 * D, events: [recv(290, now - 4 * D + H)] });
const noReceipt = ship('s2', [line('A', 120)], { actualDelivery: now - 2 * D });
const open = ship('s3', [line('A', 400), line('E', 50, 'DC2')]);
const stale = ship('s4', [line('A', 999)], { plannedEta: now - 10 * D, predictedEta: now - 10 * D, createdAt: now - 30 * D, lastEventAt: now - 9 * D });
inv = projectInventory(ev, [delivered, noReceipt, open, stale], now);
a = pos(inv, 'DC1', 'A');
ok('what the site counted in on a delivered shipment is a receipt', a.onHand === 780 + 290);
ok('a delivery with no receipt recorded is listed apart and not counted as stock', a.awaitingReceipt === 120);
ok('order lines on open shipments are inbound at their own site, at the predicted ETA', a.inboundQty === 400 && a.inbound[0].at === now + 6 * D && a.inbound[0].basis === 'eta' && a.inbound[0].lo === undefined && pos(inv, 'DC2', 'E').inboundQty === 50);
ok('a shipment long overdue with no word is not counted as inbound', !a.inbound.some((x: any) => x.sid === 's4'));
const grid = Array.from({ length: 21 }, (_, i) => (i - 10) * 6); // -60 h .. +60 h around plan
const tw = pos(projectInventory(ev, [open], now, new Map([['s3', grid]])), 'DC1', 'A').inbound[0];
ok("with the twin's futures an arrival has its middle and a 10% to 90% range", tw.basis === 'twin' && tw.at === now + 5 * D && tw.lo === now + 5 * D - 48 * H && tw.hi === now + 5 * D + 48 * H);

// ---- running out ----
ok('stock lasts on hand over use when nothing is coming', runOut(100, 10, [], now) === 10);
ok('an arrival before it runs out extends the cover', runOut(100, 10, [{ at: now + 5 * D, qty: 50 }], now) === 15);
ok('an arrival after it runs out does not hide the gap', runOut(100, 10, [{ at: now + 12 * D, qty: 500 }], now) === 10);
ok('cover is capped at the horizon, and no use means it lasts', runOut(1e6, 1, [], now) === HORIZON_D && runOut(5, 0, [], now) === HORIZON_D);
const lowEv = stock('DC1', 'L', 100, [70, 70, 70, 70]);
const lateShip = ship('s5', [line('L', 300)], { plannedEta: now + 8 * D, predictedEta: now + 8 * D });
const g2 = Array.from({ length: 21 }, (_, i) => (i - 10) * 12);
let low = pos(projectInventory(lowEv, [lateShip], now, new Map([['s5', g2]])), 'DC1', 'L');
ok('cover with inbound counts the arrival at the middle of its range', low.coverD === 10 && low.outInD === 40 && low.state === 'ok');
ok('and shows what happens if it lands at the late end', Math.abs(low.outInLateD - 10) < 1e-9);

// ---- suggestions ----
const ev2 = [
  ...stock('DC1', 'L', 60, [70, 70, 70, 70]), // 10 a day, 6 days
  ...stock('DC2', 'L', 2000, [35, 35, 35, 35]), // 5 a day, 400 days: can spare 1850
  count('DC3', 'L', 500, 5), // no history: not a source
  ...stock('DC1', 'M', 30, [70, 70, 70, 70]), // nobody else holds M
];
inv = projectInventory(ev2, [], now);
let ideas = suggest(inv, now);
const tr = ideas.find((x) => x.sku === 'L')!;
ok(`under ${MIN_COVER_D} days of cover, stock held elsewhere beyond ${TARGET_COVER_D} days is moved first`, tr.kind === 'transfer' && tr.from === 'DC2' && tr.to === 'DC1' && tr.qty === 10 * TARGET_COVER_D - 60 && ideas.filter((x) => x.sku === 'L').length === 1);
ok('a site with no count history is never a source', !ideas.some((x) => x.from === 'DC3'));
const rp = ideas.find((x) => x.sku === 'M')!;
ok('where no site can spare it, the rest is a replenishment', rp.kind === 'replenish' && rp.to === 'DC1' && rp.qty === 300 - 30 && /no other site can spare it/.test(rp.why));
const tight = suggest(projectInventory([...stock('DC1', 'L', 60, [70, 70, 70, 70]), ...stock('DC2', 'L', 250, [35, 35, 35, 35])], [], now), now).filter((x) => x.sku === 'L');
ok('a source gives only what it holds beyond its own 30 days; the rest is ordered', tight.length === 2 && tight[0].kind === 'transfer' && tight[0].qty === 100 && tight[1].kind === 'replenish' && tight[1].qty === 140);
ok('an item with enough on its way gets no suggestion', suggest(projectInventory(lowEv, [ship('s6', [line('L', 300)], { predictedEta: now + 2 * D })], now), now).length === 0);

const gap = suggest(projectInventory(stock('DC1', 'L', 30, [70, 70, 70, 70]), [ship('s9', [line('L', 900)], { predictedEta: now + 9 * D })], now), now);
ok('where plenty is coming but too late, the suggestion bridges the gap until it lands', gap.length === 1 && gap[0].qty === 60 && /lasts until what is on its way lands/.test(gap[0].why));
ok('the shortfall is the worst moment before each arrival and at the end of the window', shortBy(30, 10, [{ at: now + 9 * D, qty: 900 }], now, 14) === 60 && shortBy(200, 10, [], now, 14) === 0 && shortBy(0, 10, [], now, 14) === 140);
// ---- approving ----
ok('a transfer of more than the source has free is refused', actionErrors(inv, { ...tr, qty: 5000 }).length === 1 && actionErrors(inv, tr).length === 0);
const approved = [...ev2, E({ type: 'STOCK_ACTION_APPROVED', action: tr })];
inv = projectInventory(approved, [], now);
ok('an approved action is on order at the receiving site and promised at the sending one', inv.actions.length === 1 && inv.actions[0].by === 'u' && pos(inv, 'DC1', 'L').onOrder === tr.qty && pos(inv, 'DC2', 'L').reserved === tr.qty && pos(inv, 'DC1', 'L').onHand === 60);
ok('and is not suggested or approved a second time', !suggest(inv, now).some((x) => x.sku === 'L') && actionErrors(inv, tr).length === 1 && projectInventory([...approved, E({ type: 'STOCK_ACTION_APPROVED', action: { ...tr, qty: 1 } })], [], now).actions[0].qty === tr.qty);
const moved = [...approved, move('dispatch', 'DC2', 'L', tr.qty, 0), move('receipt', 'DC1', 'L', tr.qty, 0), E({ type: 'STOCK_ACTION_CLOSED', actionId: tr.id, outcome: 'moved' })];
inv = projectInventory(moved, [], now);
ok('recorded as moved, the stock changes sites and the action closes', inv.actions.length === 0 && pos(inv, 'DC1', 'L').onHand === 60 + tr.qty && pos(inv, 'DC2', 'L').onHand === 2000 - tr.qty);
ok('cancelling closes it and moves nothing', projectInventory([...approved, E({ type: 'STOCK_ACTION_CLOSED', actionId: tr.id, outcome: 'cancelled' })], [], now).actions.length === 0);
ok('a malformed action is ignored', projectInventory([E({ type: 'STOCK_ACTION_APPROVED', action: { id: 'x', kind: 'transfer', sku: 'L', to: 'DC1', from: 'DC1', qty: 5 } })], [], now).actions.length === 0);
ok('a contributor can approve a stock action; a viewer cannot write at all', allows('contributor', 'STOCK_ACTION_APPROVED') && !allows('viewer', 'STOCK_ACTION_APPROVED'));

// ---- capacity ----
inv = projectInventory([...ev, E({ type: 'SITE_CAPACITY_SET', caps: [{ site: 'DC1', units: 1000 }, { site: 'DC9', units: -3 }] })], [open], now);
const s1 = inv.sites.find((s) => s.site === 'DC1')!;
ok('capacity used is what is held against what the site can hold', s1.units === 1000 && s1.used === 780);
ok('what is booked to arrive and what would leave are shown beside it, not added in', s1.arriving === 400 && s1.leaving === 15 * 14 && s1.used === 780);
ok('a site is tight when what it holds and what is booked to arrive do not fit', s1.tight && !inv.sites.find((s) => s.site === 'DC2')!.tight && inv.sites.find((s) => s.site === 'DC2')!.units === undefined);
ok('removing a capacity returns the site to not set', projectInventory([E({ type: 'SITE_CAPACITY_SET', caps: [{ site: 'DC1', units: 1000 }] }), E({ type: 'SITE_CAPACITY_SET', caps: [{ site: 'DC1', units: null }] }), count('DC1', 'A', 1, 1)], [], now).sites[0].units === undefined);

// ---- sample stock ----
const sample = sampleStock([delivered, open, ship('s7', [line('A', 200, 'DC2'), line('F', 80, 'DC2')])], now, 7);
ok('sample stock covers every item and site on the order lines and says it is sample', sample.length === 3 && sample.every((e: any) => e.sample === true) && (sample[0] as any).counts.length === 4);
ok('the same seed gives the same sample', JSON.stringify(sampleStock([delivered, open], now, 7)) === JSON.stringify(sampleStock([delivered, open], now, 7)));
const sinv = projectInventory(sample.map((e) => E(e)), [delivered, open], now);
ok('projected, the sample gives every position a count, a rate over four weeks and a capacity', sinv.hasSample && sinv.positions.filter((p) => p.sku !== 'F' || true).every((p) => !p.noCount && p.weeks === 4 && p.daily! > 0) && sinv.sites.every((s) => s.units! > 0));
ok('with no order lines there is nothing to sample', sampleStock([ship('s8', [])], now).length === 0 && !projectInventory(ev, [], now).hasSample);
done();
