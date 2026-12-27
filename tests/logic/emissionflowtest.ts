// Emissions opened level by level (#1079): every level adds up to the one above, both trees to the figures already on
// Analytics → Emissions, measured and estimated apart; the levers against the pathway; the origin to destination matrix.
import { ok, done } from './_ok';
import { emissions } from '../../src/kernel/carbon';
import { applyFactors } from '../../src/kernel/carbonfactors';
import { clientReport } from '../../src/kernel/carbonreport';
import { MACC_LEVER_IDS, cutShare, decarbonProgramme, exampleTarget, planOutlook, splitEmissions, type MaccLeverId } from '../../src/kernel/decarbon';
import { emissionFlow, flowBlocks, followPath, type FlowNode } from '../../src/kernel/emissionflow';
import { odKey, odMatrix, odStep } from '../../src/kernel/odmatrix';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 22, 6);
let n = 0;
const leg = (seq: number, partyId: string, mode: string, from: string, to: string, start: number, days: number) => ({
  seq, partyId, mode, from, to, details: {},
  milestones: [{ code: 'A', plannedAt: start, act: start }, { code: 'B', plannedAt: start + days * D, act: start + days * D }],
});
const ship = (clientId: string, at: number | undefined, legs: ReturnType<typeof leg>[], weightKg: number) =>
  ({ id: `S${++n}`, plan: { clientId, weightKg, ref: `R${n}`, origin: legs[0].from, destination: legs[legs.length - 1].to }, actualDelivery: at, legs, modes: [...new Set(legs.map((l) => l.mode))], mitigations: [] }) as unknown as ShipmentState;
const ships: ShipmentState[] = [];
for (let i = 0; i < 9; i++) ships.push(ship('AUR', now - (5 + i * 3) * D, [leg(1, 'LH', 'air', 'MAA', 'FRA', now - 40 * D, 1), leg(2, 'DLV', 'road', 'FRA', 'DUS', now - 39 * D, 1)], 1200 + i * 37));
for (let i = 0; i < 7; i++) ships.push(ship('NWA', now - (4 + i * 4) * D, [leg(1, 'MAEU', 'ocean', 'INNSA', 'NLRTM', now - 40 * D, 22), leg(2, 'EUR', 'warehouse', 'NLRTM', 'NLRTM', now - 18 * D, 3), leg(3, 'EUR', 'road', 'NLRTM', 'DUS', now - 15 * D, 1)], 9000 + i * 311));
for (let i = 0; i < 8; i++) ships.push(ship('AUR', now - (3 + i * 5) * D, [leg(1, 'TCI', 'road', 'BHW', 'GGN', now - 40 * D, 3)], 8000));
ships.push(ship('AUR', undefined, [leg(1, 'TCI', 'road', 'BHW', 'GGN', now - D, 3)], 8000));
ships.push(ship('AUR', now - 200 * D, [leg(1, 'TCI', 'road', 'BHW', 'GGN', now - 203 * D, 3)], 8000));
const f = { from: now - 90 * D, to: now };
// carbon.ts rounds each leg to 0.1 kg before it adds; the screen then rounds to a kilogram
const near = (a: number, b: number) => Math.abs(a - b) <= 4;
const walk = (x: FlowNode, visit: (n: FlowNode) => void) => (visit(x), x.children.forEach((c) => walk(c, visit)));
const adds = (root: FlowNode) => {
  let good = true;
  walk(root, (x) => {
    if (x.children.length) for (const k of ['kg', 'lo', 'hi'] as const) if (Math.abs(x.children.reduce((a, c) => a + c.est[k], 0) - x.est[k]) > 1e-6) good = false;
  });
  return good;
};

for (const sourced of [false, true]) {
  const tag = sourced ? 'with a carrier figure' : 'with no sourced factor';
  applyFactors(sourced ? [{ id: 'e1', actor: 'u1', recordedAt: 1, occurredAt: 1, type: 'EMISSION_FACTOR_SET', row: { mode: 'road', partyId: 'TCI', source: 'carrier sheet', version: '1', month: '2026-11', grams: 80 } } as unknown as KernelEvent] : []);
  const flow = emissionFlow(ships, f);
  const em = emissions(ships, f);
  const split = splitEmissions(ships, 'team', f.from, f.to);
  ok(`${tag}: every level adds up to the one above, range included`, adds(flow.estimated) && adds(flow.measured));
  ok(`${tag}: each tree is its own series of the decarbonisation programme`, near(flow.estimated.est.kg, split.estimatedKg) && near(flow.measured.est.kg, split.measuredKg), `${flow.estimated.est.kg}/${split.estimatedKg} ${flow.measured.est.kg}/${split.measuredKg}`);
  ok(`${tag}: measured tonnes appear only with a sourced factor`, flow.measured.est.kg > 0 === sourced);
  const of = (t: FlowNode, id: string, level: 'client' | 'mode') => {
    let kg = 0;
    walk(t, (x) => void (x.level === level && x.id === id && (kg += x.est.kg)));
    return kg;
  };
  ok(`${tag}: each tree is its own headline figure`, near(flow.estimated.est.kg, em.estimatedKg) && near(flow.measured.est.kg, em.measuredKg), `${em.estimatedKg} ${em.measuredKg}`);
  ok(`${tag}: client blocks match the client figures, part by part`, em.byClient.every((c) => near(of(flow.estimated, c.clientId, 'client'), c.estimatedKg) && near(of(flow.measured, c.clientId, 'client'), c.measuredKg)));
  ok(`${tag}: mode blocks match the mode figures on the screen, part by part`, em.byMode.every((m) => near(of(flow.estimated, m.mode, 'mode'), m.estimatedKg) && near(of(flow.measured, m.mode, 'mode'), m.measuredKg)));
  const rep = clientReport(ships, 'AUR', f.from, f.to);
  const one = emissionFlow(ships, { ...f, client: 'AUR' });
  ok(`${tag}: a client’s blocks and range match their emissions report`, (['kg', 'lo', 'hi'] as const).every((k) => near(one.estimated.est[k], rep.estimated[k]) && near(one.measured.est[k], rep.measured[k])), JSON.stringify([one.estimated.est, one.measured.est, rep.estimated, rep.measured]));
  ok(`${tag}: the range contains the figure at every level`, [flow.estimated, flow.measured].every((t) => { let g = true; walk(t, (x) => void (x.est.lo <= x.est.kg + 1e-6 && x.est.kg <= x.est.hi + 1e-6 || (g = false))); return g; }));
}
applyFactors([]);

const flow = emissionFlow(ships, f).estimated;
ok('open and older shipments are left out', flow.shipments === 24);
ok('the mode filter keeps whole shipments, as the screen does', near(emissionFlow(ships, { ...f, mode: 'air' }).estimated.est.kg, emissions(ships, { ...f, mode: 'air' }).estimatedKg));
const path = followPath(flow, ['AUR', 'air', 'MAA>FRA']);
ok('a path opens client, mode and lane, down to the shipments', path.map((x) => x.level).join() === 'all,client,mode,lane' && path[3].children.length === 9 && path[3].children[0].level === 'shipment');
ok('a path that is no longer there stops where it can', followPath(flow, ['AUR', 'ocean', 'x']).length === 2);
const blocks = flowBlocks(flow.children.find((c) => c.id === 'NWA')!, 300, 20);
ok('blocks fill the column, each as tall as its share', Math.abs(blocks.reduce((a, b) => a + b.h, 0) + 2 * (blocks.length - 1) - 300) < 1e-6 && Math.abs(blocks[0].h / (300 - 2 * (blocks.length - 1)) - blocks[0].kg / blocks.reduce((a, b) => a + b.kg, 0)) < 1e-9);
const many: FlowNode = { ...flow, children: [100, 60, 1, 1, 1].map((kg, i) => ({ id: String(i), level: 'client' as const, est: { kg, lo: kg, hi: kg }, shipments: 1, children: [] })) };
const grouped = flowBlocks(many, 200, 20);
ok('blocks too small to read are drawn as one, with nothing lost', grouped.length === 3 && grouped[2].nodes.length === 3 && grouped[2].kg === 3);
ok('nothing delivered draws nothing', flowBlocks(emissionFlow([], f).estimated, 300, 20).length === 0);

// ---------- the levers against the pathway ----------
const prog = decarbonProgramme({ ships, scope: 'team', clientIds: ['AUR', 'NWA'], now, cards: new Map(), loads: new Map(), target: exampleTarget(ships, 'team', now), example: true });
const none = planOutlook(prog, new Set(), now)!;
ok('with no lever picked the estimated series holds where it is', none.points.every((p) => p.mid === prog.progress!.estimated.tonnesPerYear) && none.pickedTonnes.kg === 0);
const all = new Set<MaccLeverId>(MACC_LEVER_IDS);
const full = planOutlook(prog, all, now)!;
ok('all levers save the whole curve', Math.abs(full.pickedTonnes.kg - prog.curve[prog.curve.length - 1].cumulativeTonnes) < 0.2);
ok('levers never cut more than there is', cutShare(prog.curve, all, 1).mid === 1 && full.end.lo >= 0 && full.end.mid < none.end.mid);
ok('savings build up month by month and hold', full.points[0].mid === none.end.mid && full.points.every((p, i) => i === 0 || p.mid <= full.points[i - 1].mid));
ok('the outlook ends on the target-year allowance', full.end.allowed === prog.pathway[prog.pathway.length - 1].estimatedTonnes);
ok('the gap on the screen is the outlook’s', prog.estimatedGapTonnes === none.gapTonnes.mid);
// two months of deliveries: a year of savings at that pace must not be set against two months of tonnes
ok('a short history is compared like for like', prog.paceTonnesPerYear > prog.progress!.estimated.tonnesPerYear * 1.5 && full.share.mid < 1 && full.end.mid > 0);
ok('no target, no outlook', planOutlook({ ...prog, target: null }, all, now) === null);

// ---------- origin to destination ----------
const od = odMatrix(ships);
ok('every shipment is counted once, door to door', od.total === ships.length && [...od.cells.values()].reduce((a, c) => a + c.sids.length, 0) === od.total);
ok('rows and columns add up to the total', od.origins.reduce((a, r) => a + r.n, 0) === od.total && od.destinations.reduce((a, r) => a + r.n, 0) === od.total);
ok('domestic freight sits on its own country, open shipments counted', od.cells.get(odKey('IN', 'IN'))?.sids.length === 10 && od.cells.get(odKey('IN', 'IN'))?.open === 1);
ok('a place the catalogue does not know is left out and counted', odMatrix([ship('AUR', undefined, [leg(1, 'TCI', 'road', 'NOWHERE', 'GGN', now, 1)], 1)]).unplaced === 1);
ok('colour steps run one to five, none for an empty cell', odStep(0, 10) === 0 && odStep(1, 10) === 1 && odStep(10, 10) === 5);
done();
