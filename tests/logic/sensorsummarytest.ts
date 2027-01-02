// Cargo sensor operator summary (#2285): recorded readings only; unjudged shipments stay unjudged.
import { ok, done } from './_ok';
import { OTHER_DEFINITIONS, sensorSummary } from '../../src/kernel/metrics';

let s = sensorSummary([]);
ok('no readings: zeroes and no invented share', s.shipments === 0 && s.trackers === 0 && s.readings === 0 && s.judgedShare === null);
s = sensorSummary([
  { readings: 10, devices: ['SIM-1'], judged: true, excursions: 2 },
  { readings: 5, devices: ['SIM-1', 'SIM-2'], judged: true, excursions: 0 },
  { readings: 3, devices: ['SIM-3'], judged: false, excursions: 0 },
  { readings: 0, devices: ['SIM-4'], judged: true, excursions: 0 },
]);
ok('shipments, distinct trackers and readings', s.shipments === 3 && s.trackers === 3 && s.readings === 18);
ok('judged and unjudged split, with share', s.judged === 2 && s.unjudged === 1 && Math.abs((s.judgedShare ?? 0) - 2 / 3) < 1e-9);
ok('excursions and the shipments they touch', s.excursions === 2 && s.shipmentsWithExcursions === 1);
s = sensorSummary([{ readings: 4, devices: [''], judged: false, excursions: -1 }]);
ok('bad excursion counts and blank trackers are not counted', s.excursions === 0 && s.trackers === 0 && s.unjudged === 1);
ok('the summary is defined in the catalogue', /no outage/.test(OTHER_DEFINITIONS.sensorSummary.definition) && /never guessed/.test(OTHER_DEFINITIONS.sensorSummary.definition));
done();
