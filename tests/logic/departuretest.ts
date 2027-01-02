// When to leave (#2310): departure times for a waiting road order against driving, rest stops
// and city no-entry hours. Suggestions only; nothing is recorded, booked or contacted.
import { ok, done } from './_ok';
import { departureAdvice } from '../../src/kernel/departure';
import type { OrderState } from '../../src/kernel/orders';
import { DEFAULT_ROAD_TIMING, sampleNoEntry } from '../../src/kernel/roadtime';

const H = 3600_000;
// 05:30 in India: a Pune truck leaving at once reaches Mumbai inside the sample no-entry
// window (07:00 to 23:00 for medium and heavy trucks) and waits at the city edge
const now = Date.UTC(2027, 0, 2, 0);

const order = (extra: Record<string, unknown> = {}): OrderState =>
  ({
    id: 'o1',
    ref: 'o1',
    clientId: 'c1',
    origin: 'PNQ',
    destination: 'BOM',
    readyAt: now,
    requiredAt: now + 48 * H,
    incoterm: 'DAP',
    lines: [],
    weightKg: 5000,
    volumeCbm: 12,
    status: 'Open',
    ...extra,
  }) as unknown as OrderState;

const advice = departureAdvice(order(), now, DEFAULT_ROAD_TIMING, sampleNoEntry(now));
ok('a waiting road order gets departure advice', advice != null && advice.orderId === 'o1' && advice.km > 0);
ok('leaving at once waits at the city edge', (advice?.earliest.waitMin ?? 0) > 0 && advice?.earliest.waitForCity != null);
ok(
  'leaving later can arrive at the same time, so nobody leaves early to wait',
  advice?.leaveLaterSameArrival != null &&
    advice.leaveLaterSameArrival.departAt > advice.earliest.departAt &&
    advice.leaveLaterSameArrival.arriveAt <= advice.earliest.arriveAt + 6e4 &&
    advice.leaveLaterSameArrival.waitMin < advice.earliest.waitMin,
);
ok('the latest on-time departure arrives by the required date', advice?.latestOnTime != null && advice.latestOnTime.lateMin === 0 && advice.latestOnTime.slackMin >= 0);
ok(
  'departures are tried every 30 minutes from when the goods are ready',
  advice != null && advice.options.length > 1 && advice.options[1].departAt - advice.options[0].departAt === 30 * 6e4,
);

// with no no-entry windows on file there is no wait to save, so leaving later arrives later
const noWindows = departureAdvice(order(), now, DEFAULT_ROAD_TIMING, []);
ok('with no windows on file nothing waits', noWindows != null && noWindows.options.every((o) => o.waitMin === 0));
ok('with no wait to save, leaving later is never the same arrival', noWindows?.leaveLaterSameArrival === null);

// a required date no departure can meet is said plainly, not rounded into on time
const tooSoon = departureAdvice(order({ requiredAt: now + H }), now, DEFAULT_ROAD_TIMING, sampleNoEntry(now));
ok('when no departure arrives in time, latest on time is null', tooSoon != null && tooSoon.latestOnTime === null && tooSoon.earliest.lateMin > 0);

// refusals: not open, same place, no weight, a place the app does not know
ok('no advice for an order that is not open', departureAdvice(order({ status: 'Planned' }), now, DEFAULT_ROAD_TIMING, []) === null);
ok('no advice where the order starts and ends in the same place', departureAdvice(order({ destination: 'PNQ' }), now, DEFAULT_ROAD_TIMING, []) === null);
ok('no advice with no weight, so no truck size is guessed', departureAdvice(order({ weightKg: 0 }), now, DEFAULT_ROAD_TIMING, []) === null);
ok('no advice for a place the app does not know', departureAdvice(order({ destination: 'NOWHERE' }), now, DEFAULT_ROAD_TIMING, []) === null);

done();
