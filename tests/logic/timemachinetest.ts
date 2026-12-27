// The time machine (#1379): the past view keeps what had been recorded by its moment, a figure on the Tower on an
// earlier day equals the figure computed that day, nothing can be written there, and a set clock cannot put a
// made-up time on an event the live workspace also sees.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { clockWorkspace, resetClock, setClock } from '../../src/kernel/clock';
import { archivedOpenAt, asOf, backToNow, moments, openPast, pastRefusal, sharedClockRefusal, step, thenAndNow, viewAt, viewNow } from '../../src/kernel/timemachine';
import { creationEvent, makePlan, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { deriveExceptions, isBreached } from '../../src/kernel/rules';
import { isLate } from '../../src/kernel/sla';
import { LIVE_WORLD as W } from '../../src/kernel/world';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const NOW = Date.UTC(2026, 11, 20, 8);
const then = NOW - 30 * D;

// a log as it stood "then", and the same log grown by everything recorded since
function world(n: number, upTo: number): KernelEvent[] {
  const out: KernelEvent[] = [];
  for (let i = 0; i < n; i++) {
    const { id, plan, createdAt } = makePlan(i, 4242, NOW - 20 * D, 40);
    out.push(creationEvent(id, plan, createdAt), ...script(id, plan, [], W, []));
  }
  return out.filter((e) => e.recordedAt <= upTo).sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
}
// the Tower's figures (Overview.tsx), from a log at a moment
function tower(events: KernelEvent[], at: number) {
  const ships = project(events, at);
  const list = [...ships.values()];
  const active = list.filter((s) => !s.actualDelivery);
  const exc = deriveExceptions(ships, events, at).filter((x) => x.state === 'open' || x.state === 'acknowledged');
  const delivered7 = list.filter((s) => s.actualDelivery && at - s.actualDelivery < 7 * D);
  return { active: active.length, late: active.filter(isLate).length, open: exc.length, past: exc.filter((x) => isBreached(x, at)).length, delivered7: delivered7.length };
}

const onThatDay = world(120, then);
const today = world(120, NOW);
ok('the sample log grew after the earlier day', today.length > onThatDay.length && onThatDay.length > 0, `${onThatDay.length} then, ${today.length} now`);
const pastLog = asOf(today, then);
ok('the past view holds exactly what had been recorded by then', pastLog.length === onThatDay.length && pastLog.every((e, i) => e.id === onThatDay[i].id));
const a = tower(onThatDay, then);
const b = tower(pastLog, then);
ok('a figure on the Tower on an earlier day equals the figure computed that day', JSON.stringify(a) === JSON.stringify(b) && a.active > 0, `${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
ok('and differs from today, so the test means something', JSON.stringify(tower(today, NOW)) !== JSON.stringify(a));
ok('recordedAt, not occurredAt: an event about the past recorded later is not in the past view', (() => {
  const late = { ...today[0], id: 'late-report', occurredAt: then - D, recordedAt: then + D };
  return !asOf([...today, late].sort((x, y) => x.recordedAt - y.recordedAt), then).some((e) => e.id === 'late-report');
})());
ok('with no moment the log is untouched', asOf(today, null) === today);

// stepping from event to event
const stops = moments(today);
ok('moments are distinct and in order', stops.every((t, i) => i === 0 || t > stops[i - 1]));
const prev = step(stops, then, -1)!;
const next = step(stops, then, 1)!;
ok('the previous event is before the moment and the next one after', prev < then && next > then && !stops.some((t) => t > prev && t < then) && !stops.some((t) => t > then && t < next));
ok('from a moment that is an event, next moves on', step(stops, stops[3], 1) === stops[4] && step(stops, stops[3], -1) === stops[2]);
ok('there is no event before the first or after the last', step(stops, stops[0], -1) === null && step(stops, stops.at(-1)!, 1) === null);

// one shipment then and now
const sid = today.find((e) => e.type === 'SHIPMENT_CREATED' && e.recordedAt < then - 5 * D)!.shipmentId;
const tn = thenAndNow(today, sid, then);
ok('then and now: the shipment as known then, beside now', !!tn.then && !!tn.now && tn.then.events.length <= tn.now.events.length && tn.then.events.every((e) => e.recordedAt <= then));
const unborn = today.find((e) => e.type === 'SHIPMENT_CREATED' && e.recordedAt > then)!.shipmentId;
ok('a shipment not yet known then has nothing on the left', thenAndNow(today, unborn, then).then === undefined);

// archived shipments that were open then are counted, so the bar can say what the live screens leave out
ok('archived shipments open at the moment are counted', archivedOpenAt(today, then) === [...project(today, then, then).values()].filter((s) => s.status !== 'Delivered').length && archivedOpenAt(today, then) > 0);

// nothing is written in the past
backToNow();
ok('at now, the past view is closed and writes are allowed', viewAt() === null && pastRefusal() === null);
openPast(then);
ok('opened, the view stands at that moment', viewAt() === then && viewNow() === then);
ok('opened, every write is refused', typeof pastRefusal() === 'string');
let future: unknown = null;
try {
  openPast(Date.now() + D);
} catch (e) {
  future = e;
}
ok('a moment after now is refused, and the view stays where it was', future instanceof RangeError && viewAt() === then);
clockWorkspace('live');
ok('the past view opens on live too, without setting the clock', viewAt() === then && typeof pastRefusal() === 'string');
backToNow();
ok('back to now', viewAt() === null && pastRefusal() === null);

// a set clock may not write an event the live workspace also sees
clockWorkspace('sandbox');
setClock(then);
ok('with the clock set, an Evolution event (seen in both workspaces) is refused', typeof sharedClockRefusal([{ type: 'MODULE_PROMOTED' }]) === 'string');
ok('with the clock set, a sandbox-only event is not refused for that', sharedClockRefusal([{ type: 'EXC_ACK' }]) === null);
resetClock();
ok('on the real clock, an Evolution event is allowed', sharedClockRefusal([{ type: 'MODULE_PROMOTED' }]) === null);

// the kernel checks both before anything is written
const kernel = readFileSync(join(import.meta.dirname, '../../src/kernel/kernel.tsx'), 'utf8');
const put = kernel.indexOf('const put = useCallback');
const write = kernel.indexOf('q.put(', put);
ok('put refuses a write in the past before writing', kernel.indexOf('tm.pastRefusal()', put) > put && kernel.indexOf('tm.pastRefusal()', put) < write);
ok('put refuses a shared event on a set clock before writing', kernel.indexOf('tm.sharedClockRefusal(', put) > put && kernel.indexOf('tm.sharedClockRefusal(', put) < write);

// 30 days back on the 10,000-shipment sample: the cost is the filter and one fold of what was known then
const big: KernelEvent[] = [];
for (let i = 0; i < 10_000; i++) {
  const { id, plan, createdAt } = makePlan(i, 99, NOW, 60);
  big.push(creationEvent(id, plan, createdAt), ...script(id, plan, [], W, []).filter((e) => e.recordedAt <= NOW));
}
big.sort((x, y) => x.recordedAt - y.recordedAt);
const t0 = performance.now();
const back = asOf(big, NOW - 30 * D);
const ships = project(back, NOW - 30 * D);
deriveExceptions(ships, back, NOW - 30 * D);
const ms = performance.now() - t0;
console.log(`time machine: 30 days back on ${big.length.toLocaleString()} events of 10,000 shipments took ${Math.round(ms)} ms (${back.length.toLocaleString()} events known then, ${ships.size.toLocaleString()} shipments)`);
ok('going back 30 days on the 10,000-shipment sample takes under 3 seconds', ms < 3000, `${Math.round(ms)} ms`);
done();
