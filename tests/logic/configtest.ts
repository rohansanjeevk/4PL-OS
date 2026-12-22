// The learned settings (#1026): every value lives inside hard bounds, so no proposal —
// human or machine — can push a threshold, a lane delay or a weight outside them, and a
// backtest's temporary config is always handed back.
import { ok, done } from './_ok';
import {
  BOUNDS, DEFAULT_CONFIG, active, clampEta, clampRules, clampWeights, setActive, withConfig,
} from '../../src/kernel/config';
import { MODE_SLA } from '../../src/kernel/sla';

// The default config
ok('every learned loop starts at version 0',
  DEFAULT_CONFIG.eta.version === 0 && DEFAULT_CONFIG.rules.version === 0 &&
  DEFAULT_CONFIG.aliases.version === 0 && DEFAULT_CONFIG.weights.version === 0);
ok('the default rule thresholds are the mode SLA drift hours',
  DEFAULT_CONFIG.rules.etaDriftH.ocean === MODE_SLA.ocean.etaDriftH &&
  DEFAULT_CONFIG.rules.etaDriftH.air === MODE_SLA.air.etaDriftH &&
  DEFAULT_CONFIG.rules.etaDriftH.road === 4 &&
  DEFAULT_CONFIG.rules.etaDriftH.warehouse === MODE_SLA.warehouse.etaDriftH);
ok('nothing is learned yet: no lane delays and no aliases',
  Object.keys(DEFAULT_CONFIG.eta.laneDelayH).length === 0 &&
  Object.keys(DEFAULT_CONFIG.aliases.status).length === 0 &&
  Object.keys(DEFAULT_CONFIG.aliases.location).length === 0);
ok('the default weights sum to 1',
  DEFAULT_CONFIG.weights.cost + DEFAULT_CONFIG.weights.onTime + DEFAULT_CONFIG.weights.accept === 1);

// clampRules: half to three times the mode base
const inBounds = { etaDriftH: { ocean: 24, air: 12, road: 2, warehouse: 72 } };
ok('rule thresholds inside the bounds are kept as they are',
  JSON.stringify(clampRules(inBounds)) === JSON.stringify(inBounds));
const wild = { etaDriftH: { ocean: 1, air: 1000, road: 4, warehouse: 0 } };
const clamped = clampRules(wild);
ok('rule thresholds are clamped to half / three times the mode base',
  clamped.etaDriftH.ocean === MODE_SLA.ocean.etaDriftH * BOUNDS.ruleMultMin &&
  clamped.etaDriftH.air === MODE_SLA.air.etaDriftH * BOUNDS.ruleMultMax &&
  clamped.etaDriftH.road === 4 &&
  clamped.etaDriftH.warehouse === MODE_SLA.warehouse.etaDriftH * BOUNDS.ruleMultMin);
ok('clampRules does not mutate its input', wild.etaDriftH.ocean === 1 && wild.etaDriftH.air === 1000);

// clampEta: 0 to 7 days, per lane
const eta = clampEta({ laneDelayH: { 'road|DEL|BOM': 30, 'ocean|NSA|JEA': 9999, 'air|DEL|DXB': -5 } });
ok('lane delays are clamped to 0..7 days, in-bounds values kept',
  eta.laneDelayH['road|DEL|BOM'] === 30 &&
  eta.laneDelayH['ocean|NSA|JEA'] === BOUNDS.etaDelayMaxH &&
  eta.laneDelayH['air|DEL|DXB'] === 0);
ok('clamping no lane delays gives no lane delays',
  Object.keys(clampEta({ laneDelayH: {} }).laneDelayH).length === 0);

// clampWeights: floored, then normalised
ok('the default weights survive clamping unchanged',
  JSON.stringify(clampWeights({ cost: 0.5, onTime: 0.3, accept: 0.2 })) ===
  JSON.stringify({ cost: 0.5, onTime: 0.3, accept: 0.2 }));
const equal = clampWeights({ cost: 2, onTime: 2, accept: 2 });
ok('equal weights normalise to equal shares summing to about 1',
  equal.cost === equal.onTime && equal.onTime === equal.accept &&
  Math.abs(equal.cost + equal.onTime + equal.accept - 1) < 0.02);
const floored = clampWeights({ cost: 0, onTime: 0, accept: 10 });
ok('a zero weight is floored before normalising, never quite switched off',
  floored.cost > 0 && floored.cost === floored.onTime && floored.accept > 0.9 &&
  Math.abs(floored.cost + floored.onTime + floored.accept - 1) < 0.02);

// active / setActive / withConfig
const original = active();
const swapped = structuredClone(DEFAULT_CONFIG);
swapped.weights = { version: 9, cost: 0.34, onTime: 0.33, accept: 0.33 };
ok('withConfig swaps the active config for the callback and hands it back',
  withConfig(swapped, () => active().weights.version) === 9 && active() === original);
let threw = false;
try {
  withConfig(swapped, () => { throw new Error('backtest blew up'); });
} catch {
  threw = true;
}
ok('withConfig restores the previous config even when the callback throws',
  threw && active() === original);
setActive(swapped);
const seen = active();
setActive(original);
ok('setActive replaces the active config', seen === swapped && active() === original);

done();
