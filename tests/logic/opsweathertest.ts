// The ops room planning around a weather warning (#456): the warning's assumed delay is in the twin's baseline and
// in every move's future alike, so a move is priced against the same assumption, and the plan says so.
import { ok, done } from './_ok';
import { buildPanel, resetPanel } from '../../src/kernel/panel';
import { ObsIndex, computeRadar } from '../../src/kernel/radar';
import { fitSteps, runTwin, DEFAULT_COST, type Effect } from '../../src/kernel/twin';
import { convene } from '../../src/kernel/ops';
import { LIVE_WORLD as W } from '../../src/kernel/world';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { candidatesFor } from '../../src/kernel/mitigate';
import type { ShipmentState } from '../../src/kernel/types';

const D = 864e5,
  H = 36e5;
const now = Date.UTC(2026, 11, 20, 6);
W.overlays = [{ id: 't1', kind: 'Port strike', loc: 'INNSA', start: now - 2 * H, end: now + 5 * D, magnitudeH: 110, createdAt: now - 2 * H }];
resetPanel();
const panel = await buildPanel(now);
const own = new Map<string, ShipmentState>();
for (let i = 0; i < 140; i++) {
  const { id, plan, createdAt } = makePlan(i, 777, now);
  const evs = [creationEvent(id, plan, createdAt), ...script(id, plan, [], W, [])].sort((a, b) => a.recordedAt - b.recordedAt);
  const s = project(evs.filter((e) => e.recordedAt <= now), now).get(id);
  if (s) own.set(id, s);
}
const radar = computeRadar(new ObsIndex([...panel.ships, ...own.values()]), [...own.values()], now);
const inc = radar.incidents.find((i) => i.loc === 'INNSA') ?? radar.incidents[0];
ok('an incident to work', !!inc && inc.affected.length > 0);
const M = fitSteps([...panel.ships, ...own.values()], now);
const ships = inc.affected.map((a) => own.get(a.sid)!).filter((s) => s && !s.actualDelivery);

// heavy rain at the port for the next ten days: an assumption, as a weather warning gives it
const world: Effect[] = [{ kind: 'port', loc: 'INNSA', start: now - D, end: now + 10 * D, hours: 36 }];

const plain = runTwin(M, ships, now, null, radar.incidents, 200, DEFAULT_COST);
const wet = runTwin(M, ships, now, null, radar.incidents, 200, DEFAULT_COST, undefined, world);
ok('with no move, the weather moves both futures together', wet.ships.every((x) => Math.abs(x.base.p50 - x.scen.p50) < 1e-9) && Math.abs(wet.expBase - wet.expScen) < 1e-9);
ok('the weather makes the baseline later', wet.ships.reduce((a, x) => a + x.base.p50, 0) > plain.ships.reduce((a, x) => a + x.base.p50, 0) + 1, `${plain.ships.reduce((a, x) => a + x.base.p50, 0).toFixed(1)} → ${wet.ships.reduce((a, x) => a + x.base.p50, 0).toFixed(1)} h`);
ok('the radar incident is still counted alongside', wet.expBase >= plain.expBase);

// one move: the weather is in its baseline and its scenario alike
const s = ships.find((x) => candidatesFor(x).length > 0)!;
const c = candidatesFor(s)[0];
const mods = new Map([[s.id, [{ kind: c.kind, legSeq: c.legSeq }]]]);
const dry = runTwin(M, [s], now, null, radar.incidents, 200, DEFAULT_COST, mods).ships[0];
const rain = runTwin(M, [s], now, null, radar.incidents, 200, DEFAULT_COST, mods, world).ships[0];
ok('a move priced around the warning has the weather in its baseline', rain.base.p50 > dry.base.p50, `${dry.base.p50.toFixed(1)} → ${rain.base.p50.toFixed(1)} h`);
ok('and in its scenario', rain.scen.p50 > dry.scen.p50, `${dry.scen.p50.toFixed(1)} → ${rain.scen.p50.toFixed(1)} h`);

// the room, by rule: the plan carries the assumption, and the twin says it is an estimate
const msgs: string[] = [];
const base = { incident: inc, incidents: radar.incidents, own, exceptions: [], model: M, cost: DEFAULT_COST, budgetInr: 80000, me: 'u', ask: null };
const weather = { id: 'wx-test', name: 'Heavy rain (red) on Mumbai', effects: world, assumes: ['The delay is an assumption for heavy rain at red, not measured.'] };
const withWx = await convene({ ...base, weather }, (m) => msgs.push(m.text));
const without = await convene(base, () => {});
ok('the plan records the weather it assumed', withWx.weather?.id === 'wx-test' && withWx.weather.assumes.length === 1 && withWx.weather.effects.length === 1);
ok('a plan without a warning records none', without.weather === undefined);
ok('the twin says the weather is an estimate', msgs.some((t) => /assumes Heavy rain \(red\) on Mumbai: an estimated delay, not measured/.test(t)));
ok('the forecast without moves is later with the weather', withWx.forecast.exposureBase >= without.forecast.exposureBase && withWx.forecast.lateBase >= without.forecast.lateBase, `${without.forecast.lateBase} → ${withWx.forecast.lateBase} late`);
done();
