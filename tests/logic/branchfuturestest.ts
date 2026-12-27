// Branch futures (#1493): the shipments still open in a branch and as things stand, played many times on the same draws.
// Same draws means the same book gives no difference at all, whatever its order; taking the riskiest shipments out of
// the branch is better in at least 9 of 10 futures, and putting them back is worse. A moved-on branch is not played.
import './_clock';
import { ok, done } from './_ok';
import { branchFutures, futuresRefusal } from '../../src/kernel/branchfutures';
import { fitSteps, runTwin, DEFAULT_COST } from '../../src/kernel/twin';
import { LIVE_WORLD as W } from '../../src/kernel/world';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import type { ShipmentState } from '../../src/kernel/types';

const now = Date.now();
const all: ShipmentState[] = [];
for (let i = 0; i < 120; i++) {
  const { id, plan, createdAt } = makePlan(i, 4242, now);
  const s = project([creationEvent(id, plan, createdAt), ...script(id, plan, [], W, [])].filter((e) => e.recordedAt <= now), now).get(id);
  if (s) all.push(s);
}
const open = all.filter((s) => !s.actualDelivery);
const model = fitSteps(all, now);
ok('the sample has shipments still open to play', open.length >= 20, `${open.length} open`);

const same = branchFutures(model, all, all, now, [], 200, DEFAULT_COST);
ok('the same book on the same draws: no difference in any future', same.lateDiff === 0 && same.lateRange[0] === 0 && same.lateRange[1] === 0 && same.fewer === 0 && same.more === 0, JSON.stringify(same.lateRange));
ok('and it is not called better or worse', same.verdict === 'unclear');
const shuffled = branchFutures(model, all, [...all].reverse(), now, [], 200, DEFAULT_COST);
ok('the draws follow the shipment, not its place in the list', shuffled.lateDiff === 0 && shuffled.lateRange[1] === 0);
const byPlace = [runTwin(model, open, now, null, [], 200), runTwin(model, [...open].reverse(), now, null, [], 200)];
ok('played by place instead, the same book reversed meets other luck: the shared order is what makes the draws the same', byPlace[0].lateBase.some((v, i) => v !== byPlace[1].lateBase[i]));

// the riskiest open shipments, by the twin: in the branch they are not there (as if decided away)
const risk = runTwin(model, open, now, null, [], 200).ships.sort((a, b) => b.base.pLate - a.base.pLate);
const worst = new Set(risk.slice(0, 8).map((t) => t.sid));
const without = all.filter((s) => !worst.has(s.id));
const better = branchFutures(model, all, without, now, [], 200, DEFAULT_COST);
ok('the riskiest taken out of the branch: fewer late deliveries in at least 9 of 10 futures', better.verdict === 'better' && better.lateRange[1] < 0 && better.lateDiff < 0, `${better.lateDiff} ${JSON.stringify(better.lateRange)}`);
ok('never more late in any future, as every shipment left meets the same luck', better.more === 0);
ok('the first line says so, in plain words', /^In at least 9 of 10 simulated futures the branch has fewer late deliveries/.test(better.first));
ok('the cost of lateness falls with them', better.costDiff < 0);
const worse = branchFutures(model, without, all, now, [], 200, DEFAULT_COST);
ok('and the other way round it is worse', worse.verdict === 'worse' && worse.lateRange[0] > 0 && /more late deliveries/.test(worse.first));
ok('the counts of open shipments are each book’s own', better.todayN === open.length && better.branchN === open.length - worst.size);

const empty = branchFutures(model, [], [], now);
ok('with nothing open there is nothing to play', empty.verdict === 'none' && /Nothing is still open/.test(empty.first));
ok('a branch moved on is not played: it stands at another time', futuresRefusal(864e5) !== null && futuresRefusal(0) === null);
done();
