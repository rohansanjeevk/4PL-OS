// #834: data shaping behind the uncertainty and risk visuals (futures fan, risk cascade, supply gap surface), and
// the worker task that reruns one shipment's futures with levers on the same draws as the run on screen.
import { ok, done } from './_ok';
import { dayShares, daysIn, fanChange, fanOf, fanSpan, leverSteps, shownPaths, standsAtH } from '../../src/kernel/futuresfan';
import { cascade, cascadeSuppliers, keyDays, outAt, statusAt, supplierCascade } from '../../src/kernel/cascade';
import { gapSurface, loadStep, stepOf, unitsStep } from '../../src/kernel/gapsurface';
import { resilienceNodes, resilienceStress, type RiskState } from '../../src/kernel/risk';
import { fitSteps, runTwin, type Quant } from '../../src/kernel/twin';
import { twinShip } from '../../src/kernel/work/tasks';
import { candidatesFor } from '../../src/kernel/mitigate';
import { LIVE_WORLD as W } from '../../src/kernel/world';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import { projectSupply, type Stake } from '../../src/kernel/suppliers';
import type { Position } from '../../src/kernel/inventory';
import { drawLand } from '../../src/ui/viz/coast';
import type { SupplyPlan } from '../../src/kernel/supplyplan';

const H = 36e5,
  D = 864e5;
const now = Date.UTC(2026, 11, 22, 6);

// ---- futures fan ----
const grid = Array.from({ length: 21 }, (_, i) => -10 + i * 4); // -10 h to +70 h
const q: Quant = { pLate: 0.4, p50: grid[10], p90: grid[18], grid };
const planned = now + 5 * D;
const fan = fanOf(q, { now, plannedEta: planned, startH: 3, lateH: 24 });
ok('fan: 21 paths, one per 5% of futures', fan.paths.length === 21 && fan.paths[0].q === 0 && fan.paths[20].q === 1 && Math.abs(fan.paths[1].q - 0.05) < 1e-9);
ok('fan: each path ends at plan plus its delay', fan.paths.every((p, i) => p.at === planned + grid[i] * H));
ok('fan: median is the 50% path, band the 10% and 90% paths', fan.median.delayH === grid[10] && fan.lo.delayH === grid[2] && fan.hi.delayH === grid[18]);
ok('fan: late means past the allowance', fan.paths.filter((p) => p.late).every((p) => p.delayH > 24) && fan.paths.filter((p) => !p.late).every((p) => p.delayH <= 24));
ok('fan: chance late is the twin’s own', fan.pLate === 0.4);
const total = fan.days.reduce((a, d) => a + d.share, 0);
ok('fan: day shares add up to 100%', Math.abs(total - 1) < 1e-9, String(total));
ok('fan: day shares are whole days in order', fan.days.every((d, i) => d.day % D === 0 && (i === 0 || d.day > fan.days[i - 1].day)));
const flat = dayShares(grid.map((_, i) => ({ q: i / 20, delayH: 0, at: planned, late: false })));
ok('fan: futures all on one moment fall on one day', flat.length === 1 && Math.abs(flat[0].share - 1) < 1e-9);
ok('fan: the drawn paths leave out the single earliest and latest', shownPaths(fan).length === 19 && shownPaths(fan)[0].q === 0.05);
const span = fanSpan(fan);
ok('fan: span runs from now past the 95% path and the late allowance', span.from === now && span.to > fan.paths[19].at && span.to > planned + 24 * H);
const overdue = fanOf(q, { now, plannedEta: now - 2 * D, startH: 50, lateH: 24 });
ok('fan: a planned delivery already passed is inside the span', fanSpan(overdue).from === now - 2 * D);
const di = daysIn(fan, span);
ok('fan: days inside the span plus those after make 100%', Math.abs(di.days.reduce((a, d) => a + d.share, 0) + di.after - 1) < 1e-9);
const better = fanOf({ pLate: 0.1, p50: grid[10] - 12, p90: grid[18] - 12, grid: grid.map((g) => g - 12) }, { now, plannedEta: planned, startH: 3, lateH: 24 });
const ch = fanChange(fan, better);
ok('fan: a lever’s change is read from the two fans', Math.abs(ch.pLate + 0.3) < 1e-9 && ch.medianH === -12 && ch.hiH === -12);
const s0 = { legs: [{ milestones: [{ plannedAt: now - 10 * H, act: now - 4 * H }, { plannedAt: now, act: undefined }] }] } as unknown as ShipmentState;
ok('fan: starts from the delay at the last reported step', standsAtH(s0) === 6);
const steps = leverSteps([
  { id: 'a', kind: 'EXPRESS_ROAD', sid: 's', ref: 'R', clientId: 'c', legSeq: 2, costInr: 9000, where: 'A → B', co2Kg: 1, uses: [] },
  { id: 'b', kind: 'PRIORITY_CUSTOMS', sid: 's', ref: 'R', clientId: 'c', legSeq: 1, costInr: 5000, where: 'Nhava Sheva', co2Kg: 0, uses: [] },
]);
ok('levers: none first, then cheapest added first, cumulative', steps.length === 3 && steps[0].levers.length === 0 && steps[1].levers[0].kind === 'PRIORITY_CUSTOMS' && steps[2].levers.length === 2 && steps[2].costInr === 14000, JSON.stringify(steps.map((x) => x.costInr)));

// ---- the worker task: same draws as the run on screen ----
const ships: ShipmentState[] = [];
for (let i = 0; i < 160 && ships.length < 40; i++) {
  const { id, plan, createdAt } = makePlan(i, 4242, now);
  const evs = [creationEvent(id, plan, createdAt), ...script(id, plan, [], W, [])].sort((a, b) => a.recordedAt - b.recordedAt);
  const s = project(evs.filter((e) => e.recordedAt <= now), now).get(id);
  if (s) ships.push(s);
}
const M = fitSteps(ships, now);
const live = ships.filter((s) => !s.actualDelivery);
const run = runTwin(M, ships, now, null, [], 120);
const idx = live.findIndex((s) => candidatesFor(s).length > 0 && run.ships.some((x) => x.sid === s.id));
ok('task: the sample has a live shipment with a lever open', idx >= 0, `${live.length} live`);
if (idx >= 0) {
  const s = live[idx];
  const onScreen = run.ships.find((x) => x.sid === s.id)!;
  const alone = twinShip(M, { ...s, events: [] }, now, null, [], 120, [], idx);
  ok('task: one shipment rerun alone with no lever gives the futures it had on screen', !!alone && alone.grid.every((g, i) => Math.abs(g - onScreen.base.grid[i]) < 1e-6) && alone.pLate === onScreen.base.pLate);
  const lev = leverSteps(candidatesFor(s))[1].levers;
  const withLever = twinShip(M, { ...s, events: [] }, now, null, [], 120, lev, idx)!;
  const wide = runTwin(M, ships, now, null, [], 120, undefined, new Map([[s.id, lev]])).ships.find((x) => x.sid === s.id)!;
  ok('task: with a lever it matches the wide run with the same lever', withLever.grid.every((g, i) => Math.abs(g - wide.scen.grid[i]) < 1e-6));
  ok('task: a lever never makes the median later', withLever.p50 <= onScreen.base.p50 + 1e-6, `${withLever.p50} vs ${onScreen.base.p50}`);
}

// ---- risk cascade ----
const state: RiskState = { entries: [], playbooks: [] } as unknown as RiskState;
const nodes = resilienceNodes(live);
const results = resilienceStress(nodes, state, { shockDays: 14, recoveryDays: 3, assumedCoverDays: 10 });
const top = results.find((r) => r.node.scope === 'site' && r.node.shipments >= 2)!;
const c = cascade(top.node.key, live, results, { shockDays: 14, ttrDays: 17 }, 6)!;
ok('cascade: the lost node is at the centre with the shipments through it', c.failed.key === top.node.key && c.failed.hop === 0 && c.shipments === top.node.shipments, `${c.shipments} vs ${top.node.shipments}`);
ok('cascade: at most the asked number of exposed nodes are drawn, the rest counted', c.nodes.filter((n) => n.hop === 1).length <= 6 && c.hidden >= 0);
ok('cascade: every exposed node shares shipments and has the table’s TTS', c.nodes.filter((n) => n.hop === 1).every((n) => n.shared > 0 && n.ttsDays === results.find((r) => r.node.key === n.key)!.ttsDays));
ok('cascade: clients are those of the shipments through the lost node', c.nodes.filter((n) => n.hop === 2).reduce((a, n) => a + n.shared, 0) === c.shipments);
ok('cascade: every node but the centre is reached by an edge', c.nodes.filter((n) => n.hop > 0).every((n) => c.edges.some((e) => e.to === n.key)));
const n1 = c.nodes.find((n) => n.hop === 1)!;
ok('cascade: an exposed node with 10 days of assumed cover runs out on day 10 of 17', n1.runsOutDay === 10 && statusAt(c, n1, 9.5) === 'drawing' && statusAt(c, n1, 10) === 'out' && statusAt(c, n1, 17) === 'recovered');
ok('cascade: the lost node is lost through the shock, then recovering', statusAt(c, c.failed, 0) === 'lost' && statusAt(c, c.failed, 14) === 'recovering' && statusAt(c, c.failed, 17) === 'recovered');
const cl = c.nodes.find((n) => n.hop === 2 && c.edges.some((e) => e.to === n.key && e.from !== c.failed.key));
if (cl) ok('cascade: a client runs out when a node it depends on does', statusAt(c, cl, 9) === 'drawing' && statusAt(c, cl, 10) === 'out');
ok('cascade: nothing has run out on day 0, all exposed have by day 10', outAt(c, 0).length === 0 && outAt(c, 10).length >= c.nodes.filter((n) => n.hop === 1).length);
ok('cascade: key days include the loss, each run-out, shock end and recovery', JSON.stringify(keyDays(c)) === JSON.stringify([0, 10, 14, 17]), JSON.stringify(keyDays(c)));
const longCover = resilienceStress(nodes, state, { shockDays: 2, recoveryDays: 1, assumedCoverDays: 10 });
const c2 = cascade(top.node.key, live, longCover, { shockDays: 2, ttrDays: 3 })!;
ok('cascade: with cover longer than recovery nothing runs out', c2.nodes.every((n) => n.runsOutDay == null) && outAt(c2, 2.5).length === 0);
ok('cascade: an unknown node gives nothing', cascade('site:NOPE', live, results, { shockDays: 1, ttrDays: 2 }) === null);

// ---- a supplier as the node lost (#1033) ----
const T1 = 'KES|PNQ';
const ev = (i: number, x: Record<string, unknown>) => ({ id: `e${i}`, aggregateId: 'x', shipmentId: '_suppliers', occurredAt: i, recordedAt: i, source: 'manual', actor: 'u', ...x }) as unknown as KernelEvent;
const sNode = (i: number, id: string) => ev(i, { type: 'SUPPLIER_NODE_SET', node: { id, clientId: 'KES', name: id, country: 'IN' } });
const sLink = (i: number, from: string, to: string, skus: string[]) => ev(i, { type: 'SUPPLIER_LINK_SET', link: { clientId: 'KES', from, to, skus } });
const smap = projectSupply([sNode(1, 'mill'), sNode(2, 'cast'), sNode(3, 'idle'), sLink(4, 'cast', T1, ['A', 'B']), sLink(5, 'mill', 'cast', [])]);
const stake = (id: string, inDays: number, site: string, skus: string[]): Stake => ({ kind: 'shipment', id, ref: id, clientId: 'KES', origin: 'PNQ', handover: now + inDays * D, lines: skus.map((sku) => ({ sku, description: sku, qty: 10, needBy: now + 30 * D, site })) }) as Stake;
const held = new Map([[T1, [stake('s1', 2, 'BHW', ['A', 'B', 'Z']), stake('s2', -1, 'GGN', ['A']), stake('s3', 40, 'BHW', ['A'])]]]);
const cov = (site: string, sku: string, coverD?: number) => ({ site, sku, onHand: 1, ...(coverD != null ? { coverD, coverLoD: coverD - 1, coverHiD: coverD + 1 } : {}) }) as unknown as Position;
const at = { shockDays: 14, ttrDays: 17, now };
ok('supplier: those linked to a site can be lost, with the tier 1 site; one linked to nothing cannot', cascadeSuppliers(smap).join() === [T1, 'cast', 'mill'].join());
const sc = supplierCascade('mill', smap, held, [cov('BHW', 'A', 6), cov('GGN', 'A')], at)!;
const by = (key: string) => sc.nodes.find((n) => n.key === key)!;
ok('supplier: only the items that depend on it, on lines due before it is back, overdue ones included', sc.unit === 'order lines' && sc.lines!.map((l) => l.ref + l.sku).join() === 's2A,s1A,s1B' && sc.failed.shared === 3 && sc.shipments === 2, JSON.stringify(sc.lines));
ok('supplier: the chain, the receiving sites and the client are behind it', sc.nodes.map((n) => n.key).sort().join() === ['client:KES', 'site:BHW', 'site:GGN', `supplier:${T1}`, 'supplier:cast', 'supplier:mill'].sort().join());
ok('supplier: every join ends at a drawn node, and every node but the lost one is reached', sc.edges.every((e) => by(e.from) && by(e.to)) && sc.nodes.filter((n) => n.hop > 0).every((n) => sc.edges.some((e) => e.to === n.key)));
ok('supplier: a site survives on its lowest recorded cover and counts what is not recorded', by('site:BHW').ttsDays === 6 && by('site:BHW').runsOutDay === 6 && by('site:BHW').items === 2 && by('site:BHW').unrecorded === 1);
ok('supplier: with no rate on record there is no survival time, never the assumed one', by('site:GGN').ttsDays === null && by('site:GGN').coverBasis === null && statusAt(sc, by('site:GGN'), 16) === 'unknown');
ok('supplier: the client is not known before a site runs out, then out', statusAt(sc, by('client:KES'), 5) === 'unknown' && statusAt(sc, by('client:KES'), 6) === 'out' && statusAt(sc, by('client:KES'), 17) === 'recovered');
ok('supplier: a line’s cover keeps its range', sc.lines![1].coverLoD === 5 && sc.lines![1].coverHiD === 7 && sc.lines![0].coverD === undefined);
const lasting = supplierCascade(T1, smap, held, ['A', 'B', 'Z'].flatMap((s) => [cov('BHW', s, 30), cov('GGN', s, 30)]), at)!;
ok('supplier: a tier 1 site lost takes all its items, and full cover on record lasts', lasting.lines!.length === 4 && lasting.nodes.filter((n) => n.hop === 1).every((n) => statusAt(lasting, n, 16) === 'drawing') && outAt(lasting, 16).length === 0);
ok('supplier: nothing waiting draws the chain and no client; an unknown one gives nothing', supplierCascade('mill', smap, new Map(), [], at)!.nodes.length === 3 && supplierCascade('nope', smap, held, [], at) === null);

// ---- the land outline on the flat maps (#1033) ----
const rings: [number, number][][] = [];
drawLand({ beginPath: () => {}, moveTo: (x, y) => void rings.push([[x, y]]), lineTo: (x, y) => void rings[rings.length - 1].push([x, y]), fill: () => {}, stroke: () => {} }, (lon, lat) => [lon, lat]);
const onLand = (lon: number, lat: number) => rings.reduce((n, r) => n + (r.reduce((c2, [x, y], i) => { const [px, py] = r[(i + r.length - 1) % r.length]; return y > lat !== py > lat && lon < ((px - x) * (lat - y)) / (py - y) + x ? !c2 : c2; }, false) ? 1 : 0), 0) % 2 === 1;
ok('coast: Nagpur and Berlin are on land, the Arabian Sea and the mid-Atlantic are not', onLand(79.1, 21.1) && onLand(13.4, 52.5) && !onLand(65, 15) && !onLand(-35, 30));

// ---- supply gap surface ----
const gap = (site: string, period: string, size: number, lo: number, hi: number, chosen = 0) => ({ id: `${site}${period}${size}`, site, period, constraint: 'supplier' as const, size, lo, hi, cause: '', options: [], ...(chosen ? { chosen: { covers: chosen } as never } : {}) });
const line = (site: string, family: 'inbound' | 'outbound', period: string, required: number, capacity: number | null) => ({ site, family, period, required, requiredLo: required * 0.9, requiredHi: required * 1.1, capacity, constrained: required, insideLead: false });
const sp = {
  sites: ['A', 'B'],
  periods: ['2027-01', '2027-02'],
  lines: [line('A', 'inbound', '2027-01', 80, 100), line('A', 'outbound', '2027-01', 90, 100), line('A', 'inbound', '2027-02', 50, null), line('A', 'outbound', '2027-02', 40, null), line('B', 'inbound', '2027-01', 10, 100), line('B', 'outbound', '2027-01', 10, null), line('B', 'inbound', '2027-02', 120, 100), line('B', 'outbound', '2027-02', 0, null)],
  gaps: [gap('B', '2027-02', 20, 10, 40, 5), gap('B', '2027-02', 5, 0, 8), gap('A', '2027-01', 0, 0, 0)],
} as unknown as SupplyPlan;
const surf = gapSurface(sp);
ok('surface: a cell per site and period', surf.cells.length === 2 && surf.cells.every((r) => r.length === 2));
const a1 = surf.cells[0][0],
  a2 = surf.cells[0][1],
  b2 = surf.cells[1][1];
ok('surface: load is the tighter family', a1.family === 'outbound' && Math.abs(a1.load! - 0.9) < 1e-9 && a1.capacity === 100);
ok('surface: no capacity on record leaves load empty', a2.load === null && a2.required === 50);
ok('surface: gaps at one site and period add up, with their range', b2.gap === 25 && b2.gapLo === 10 && b2.gapHi === 48 && b2.gaps.length === 2);
ok('surface: units still open after the options chosen', b2.open === 20);
ok('surface: a gap of nothing at the top of its range is no peak', a1.gaps.length === 0 && a1.gap === 0);
ok('surface: maxima and gap count', surf.maxGap === 48 && Math.abs(surf.maxLoad - 1.2) < 1e-9 && surf.gapCount === 2 && surf.hasCapacity && surf.maxRequired === 120);
ok('surface: load in five steps, none where nothing limits', loadStep(null) === -1 && loadStep(0.5) === 0 && loadStep(0.9) === 2 && loadStep(1) === 3 && loadStep(1.3) === 4);
ok('surface: units in five equal steps of the largest', unitsStep(0, 100) === 0 && unitsStep(100, 100) === 4 && unitsStep(45, 100) === 2 && unitsStep(5, 0) === -1);
ok('surface: colour by load or by units', stepOf(a1, surf, 'load') === 2 && stepOf(a1, surf, 'units') === unitsStep(90, 120));

done();
