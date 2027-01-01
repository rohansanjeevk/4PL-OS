// #1660: reusing scratch buffers must not carry one shipment into another.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { ObsIndex } from '../../src/kernel/radar';

const now = Date.UTC(2026, 11, 28, 12);
const ships = Array.from({ length: 40 }, (_, i) => {
  const { id, plan, createdAt } = makePlan(i, 1660, now, 90);
  const created = creationEvent(id, plan, createdAt);
  const initial = project([created], now).get(id)!;
  const reports = dueEvents(initial, new Set(), now);
  // Alternate between unreported, actual-only, estimate-only and complete logs.
  const selected = reports.filter((e) => i % 4 === 0 ? false : i % 4 === 1 ? e.type === 'MILESTONE' && e.classifier === 'ACT' : i % 4 === 2 ? e.type === 'MILESTONE' && e.classifier === 'EST' : true);
  return project([created, ...selected], now).get(id)!;
});

// JSON normally converts Infinity to null; retain it so readiness and gap
// boundaries cannot silently compare equal to a missing value.
const serial = (v: unknown) => JSON.stringify(v, (_key, value: unknown) =>
  typeof value === 'number' && !Number.isFinite(value) ? String(value) : value);
const rows = (ix: ObsIndex) => [...ix.byKey].flatMap(([key, slots]) =>
  slots.map((slot) => serial([key, slot]))).sort();
const singles = ships.map((s) => new ObsIndex([s]));
const expected = singles.flatMap(rows).sort();
const expectedParties = [...new Set(singles.flatMap((ix) => [...ix.parties]))].sort();
const orders = [ships, [...ships].reverse(), [...ships.filter((_, i) => i % 2), ...ships.filter((_, i) => i % 2 === 0)]];
const indexes = orders.map((order) => new ObsIndex(order));

ok('fixtures include reports, estimates and shipments without reports',
  ships.some((s) => s.events.some((e) => e.type === 'MILESTONE' && e.classifier === 'ACT')) &&
  ships.some((s) => s.events.some((e) => e.type === 'MILESTONE' && e.classifier === 'EST')) &&
  ships.some((s) => !s.events.some((e) => e.type === 'MILESTONE')));
ok('the fixtures include indexed observations and unreported slots',
  singles.some((ix) => [...ix.byKey.values()].some((slots) => slots.some((slot) => slot.obs.length > 0))) &&
  singles.some((ix) => [...ix.byKey.values()].some((slots) => slots.some((slot) => slot.obs.length === 0))));
ok('combined index matches separate indexes in each shipment order',
  indexes.every((ix) => ix.journeys === ships.length && serial(rows(ix)) === serial(expected) && serial([...ix.parties].sort()) === serial(expectedParties)));
const empty = new ObsIndex([]);
ok('an empty index contains no observations', empty.journeys === 0 && empty.byKey.size === 0 && empty.parties.size === 0 && empty.due('missing', 0, now).length === 0);

const ix = indexes[0];
let checkedRanges = 0;
let rangesCorrect = true;
for (const [key, slots] of ix.byKey) {
  const first = slots[0].due;
  const last = slots[slots.length - 1].due;
  for (const [from, to] of [[first - 1, first], [first, last], [first - 1, last], [last, last]]) {
    const wanted = slots.filter((slot) => slot.due > from && slot.due <= to).map(serial).sort();
    if (serial(ix.due(key, from, to).map(serial).sort()) !== serial(wanted)) rangesCorrect = false;
    checkedRanges++;
  }
}
ok('due ranges exclude the lower and include the upper boundary', checkedRanges > 0 && rangesCorrect && ix.due('missing', 0, now).length === 0);
done();
