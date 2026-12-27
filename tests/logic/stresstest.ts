// Stress test: every scenario in the library runs through the twin against today's book, the shock is the
// only difference from the baseline, groups add up to the whole, and the parameters are stated.
import { ok, done } from './_ok';
import { STRESS_LIBRARY, affectedLegs, busiestCarrier, replaysFromWorld, runStress, twinTtrTts } from '../../src/kernel/stress';
import { fitSteps } from '../../src/kernel/twin';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { LIVE_WORLD } from '../../src/kernel/world';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5, now = Date.UTC(2026, 11, 15, 10);
const sim: KernelEvent[] = [];
for (let i = 0; i < 260; i++) {
  const { id, plan, createdAt } = makePlan(i, 2468, now, i < 130 ? 60 : 0);
  const c = creationEvent(id, plan, createdAt);
  sim.push(c);
  let st = project([c], now).get(id)!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    const due = dueEvents(st, posted, now);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    sim.push(...due);
    st = project(sim.filter((e) => e.shipmentId === id), now).get(id)!;
  }
}
sim.sort((a, b) => a.recordedAt - b.recordedAt);
const ships = [...project(sim, now).values()];
const live = ships.filter((s) => !s.actualDelivery);
const model = fitSteps(ships, now);
console.log(`     ${live.length} shipments in flight`);

const results = STRESS_LIBRARY.map((def) => {
  const input = { start: now, party: def.needsParty ? busiestCarrier(ships, def.needsParty) : undefined };
  const r = runStress(model, ships, now, def, input, [], 300);
  console.log(`     ${def.name}: +${r.extraLate.toFixed(1)} late (${r.extraLateRange[0]} to ${r.extraLateRange[1]}), +${r.extraDays.toFixed(1)} days, ${r.affectedLegs} legs pay extra, +${(r.co2ExtraKg / 1000).toFixed(1)} t CO2e, resilience ${r.resilience == null ? '—' : Math.round(r.resilience * 100) + '%'}, ${r.res.ms} ms`);
  return r;
});
ok('every scenario in the library runs', results.length >= 8 && results.every((r) => r.n === live.length));
ok('every scenario states its parameters and assumptions', STRESS_LIBRARY.every((d) => d.params({ start: now, party: 'DLV' }).length >= 2 && d.assumes.length >= 1 && d.shape.length > 0));
ok('a shock never makes things better than the baseline', results.every((r) => r.extraLate >= -0.05 && r.extraDays >= -0.05 && r.exposureInr >= -1));
ok('the range across futures holds the expected figure', results.every((r) => r.extraLateRange[0] <= r.extraLate + 1e-9 && r.extraLate <= r.extraLateRange[1] + 1e-9));
const by = (id: string) => results.find((r) => r.def.id === id)!;
ok('the Nhava Sheva strike makes deliveries late', by('strike-innsa').extraLate > 0.5 && by('strike-innsa').hit > 0);
ok('a canal closure adds distance, CO2e and freight only on the legs it reroutes', by('canal').affectedLegs > 0 && by('canal').co2ExtraKg > 0 && by('canal').extraFreightInr === by('canal').affectedLegs * 150000);
ok('only the canal adds CO2e', results.filter((r) => r.def.id !== 'canal').every((r) => r.co2ExtraKg === 0));
ok('a carrier stopping charges its own legs only', by('carrier-road').affectedLegs > 0 && live.every((s) => affectedLegs(s, by('carrier-road').def.effects(by('carrier-road').input), now).every((a) => s.legs.find((l) => l.seq === a.legSeq)!.partyId === by('carrier-road').input.party)));
for (const r of results) {
  const sum = (g: typeof r.byClient) => [g.reduce((a, x) => a + x.n, 0), g.reduce((a, x) => a + x.extraLate, 0), g.reduce((a, x) => a + x.exposureInr, 0)];
  const [nc, lc, ec] = sum(r.byClient), [nl, ll, el] = sum(r.byLane);
  if (!(nc === r.n && nl === r.n && Math.abs(lc - r.extraLate) < 1e-6 && Math.abs(ll - r.extraLate) < 1e-6 && Math.abs(ec - el) < 1e-3)) {
    ok(`${r.def.name}: clients and lanes add up to the whole`, false, `${nc} ${nl} ${r.n} ${lc} ${ll} ${r.extraLate}`);
  }
}
ok('clients and lanes add up to the whole in every scenario', true);
ok('resilience is a share, and falls when more go late', results.every((r) => r.byLane.every((g) => g.resilience == null || (g.resilience >= 0 && g.resilience <= 1 && (g.extraLate <= 1e-9 ? g.resilience > 0.99 : true)))));
ok('the weakest points are lanes with at least two shipments, worst first', results.every((r) => r.weakest.every((g, i, a) => g.n >= 2 && (!i || a[i - 1].resilience! <= g.resilience!))));
const later = runStress(model, ships, now, by('strike-innsa').def, { start: now + 40 * D }, [], 300);
ok('a shock after everything has landed touches nothing', later.extraLate < 0.05 && later.hit === 0, `+${later.extraLate.toFixed(2)}`);
const again = runStress(model, ships, now, by('monsoon').def, { start: now }, [], 300);
ok('a canal closure delays the sea legs it reroutes', by('canal').affectedLegs === 0 || by('canal').extraLate > 0.2 || by('canal').extraDays > 1, `${by('canal').affectedLegs} legs, +${by('canal').extraDays.toFixed(1)} days`);
ok('the same run gives the same answer', Math.abs(again.extraLate - by('monsoon').extraLate) < 1e-9);
const replays = replaysFromWorld(LIVE_WORLD.shocks(now - 90 * D, now));
ok('past shocks in the simulated world can be replayed against today', replays.every((d) => d.name.startsWith('Replay:') && d.effects({ start: now }).length >= 1));
if (replays[0]) {
  const rr = runStress(model, ships, now, replays[0], { start: now }, [], 300);
  ok('a replay runs like any other scenario', rr.n === live.length && rr.extraLate >= -0.05, `${replays[0].name}: +${rr.extraLate.toFixed(1)} late`);
}
const none = runStress(model, ships, now, { ...STRESS_LIBRARY[6] }, { start: now }, [], 100);
ok('a carrier scenario with no carrier chosen changes nothing', Math.abs(none.extraLate) < 1e-9 && none.affectedLegs === 0);

// TTR/TTS in the twin’s futures (#751): the cover arithmetic’s loss, simulated beside it.
const portNode = { key: 'site:INNSA', scope: 'site' as const, subject: 'INNSA', shipments: 0, clients: 0, coverDays: 9, coverBasis: 'stock cover' as const };
const twinPort = twinTtrTts(model, ships, now, portNode, { shockDays: 14, recoveryDays: 3, assumedCoverDays: 10 }, 9, [], 200)!;
console.log(`     twin TTR/TTS INNSA: median ${twinPort.ttrDays?.median.toFixed(1)} days (${twinPort.ttrDays?.lo.toFixed(1)} to ${twinPort.ttrDays?.hi.toFixed(1)}), ${Math.round((twinPort.runsOutShare ?? 0) * 100)}% of futures run out, ${twinPort.hit} of ${twinPort.shipments} shipments touched`);
ok('twin TTR/TTS is labelled simulated and states TTS is the cover estimate', twinPort.simulated === true && twinPort.basis.includes('Simulated') && twinPort.basis.includes('TTS is the cover estimate, not simulated') && twinPort.ttsDays === 9);
ok('twin TTR range is ordered and the shortfall is the same range past cover', !!twinPort.ttrDays && !!twinPort.shortfallDays && twinPort.ttrDays.lo <= twinPort.ttrDays.median && twinPort.ttrDays.median <= twinPort.ttrDays.hi && Math.abs(twinPort.shortfallDays.median - Math.max(0, twinPort.ttrDays.median - 9)) < 1e-9 && twinPort.shortfallDays.lo <= twinPort.shortfallDays.median && twinPort.shortfallDays.median <= twinPort.shortfallDays.hi);
ok('losing the port for two weeks delays shipments through it and some futures run out', twinPort.shipments > 0 && twinPort.hit > 0 && twinPort.ttrDays!.median > 9 && twinPort.ttrDays!.hi > twinPort.ttrDays!.median && twinPort.runsOutShare! > 0 && twinPort.runsOutShare! <= 1);
const twinAgain = twinTtrTts(model, ships, now, portNode, { shockDays: 14, recoveryDays: 3, assumedCoverDays: 10 }, 9, [], 200)!;
ok('the same twin TTR/TTS run gives the same answer', twinAgain.ttrDays!.median === twinPort.ttrDays!.median && twinAgain.runsOutShare === twinPort.runsOutShare);
const calm = twinTtrTts(model, ships, now, portNode, { shockDays: 0, recoveryDays: 0, assumedCoverDays: 10 }, 9, [], 200)!;
ok('no disruption means nothing is delayed and no futures run out', calm.ttrDays === null && calm.shortfallDays === null && calm.runsOutShare === 0 && calm.hit === 0 && calm.shipments > 0);
const noStock = twinTtrTts(model, ships, now, portNode, { shockDays: 14, recoveryDays: 3, assumedCoverDays: 0 }, 0, [], 200)!;
ok('with no cover at all, at least as many futures run out as with nine days', noStock.runsOutShare! >= twinPort.runsOutShare! && noStock.shortfallDays!.median === noStock.ttrDays!.median);
const carrierId = busiestCarrier(ships, 'ocean')!;
const twinCarrier = twinTtrTts(model, ships, now, { key: `carrier:${carrierId}`, scope: 'carrier', subject: carrierId, shipments: 0, clients: 0, coverDays: null, coverBasis: 'assumption' }, { shockDays: 14, recoveryDays: 3, assumedCoverDays: 10 }, 10, [], 200)!;
ok('a carrier node runs in the twin too, range ordered', twinCarrier.shipments > 0 && twinCarrier.ttrDays!.lo <= twinCarrier.ttrDays!.median && twinCarrier.ttrDays!.median <= twinCarrier.ttrDays!.hi && twinCarrier.runsOutShare! >= 0 && twinCarrier.runsOutShare! <= 1);
ok('a lane node has no twin effect and is not simulated', twinTtrTts(model, ships, now, { key: 'lane:INNSA→NLRTM', scope: 'lane', subject: 'INNSA→NLRTM', shipments: 1, clients: 1, coverDays: null, coverBasis: 'assumption' }, { shockDays: 14, recoveryDays: 3, assumedCoverDays: 10 }, 10, [], 50) === null);
const emptyNode = twinTtrTts(model, ships, now, { ...portNode, key: 'site:ZZZZ', subject: 'ZZZZ' }, { shockDays: 14, recoveryDays: 3, assumedCoverDays: 10 }, 9, [], 50)!;
ok('a node with no shipments through it reports no simulated figure, not zero', emptyNode.shipments === 0 && emptyNode.ttrDays === null && emptyNode.runsOutShare === null && emptyNode.simulated === true);
done();
