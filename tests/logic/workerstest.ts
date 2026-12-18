// Background work (#311): with no workers (as here, in Node) a task runs on the main thread and gives exactly what
// the function gives when called directly; the parallel outage search ranks as the one-by-one search does.
import { ok, done } from './_ok';
import { runTask, parallel } from '../../src/kernel/workers';
import { TASKS } from '../../src/kernel/work/tasks';
import { simulate, sampleDay, sampleSetup } from '../../src/kernel/whtwin';
import { optionsFrom, goodsToPersonSpec, runAutomated } from '../../src/kernel/flowsim';
import { machines, outageBase, outageOne, rankOutages, worstOutages } from '../../src/kernel/flowwhatif';

const setup = sampleSetup('BHW', 2400, 300);
const day = sampleDay(2400, 300);
const viaTask = await runTask('twin', setup, day, {}, 6);
ok('a twin day through runTask equals calling simulate', JSON.stringify(viaTask) === JSON.stringify(simulate(setup, day, {}, 6)));
const o = { ...optionsFrom(setup, { lines: 2400 }, 300), ordersPerHour: 200 };
const spec = goodsToPersonSpec(o);
ok('automated hours through runTask equal the direct call', JSON.stringify(await runTask('automated', spec, 2, 900)) === JSON.stringify(runAutomated(spec, 2, 900)));
// the screen's parallel search: baseline once, then each machine; same ranking as the generator
const base = outageBase(o, {}, 2, 900);
const each = await Promise.all(machines(o).map((target) => runTask('outageOne', o, {}, { target, at: 300, duration: 300 }, base, 900)));
const serial = worstOutages(o, {}, 300, 300, 2, 900);
ok('machines out in parallel rank as the one-by-one search does', JSON.stringify(rankOutages(each)) === JSON.stringify(serial.found), JSON.stringify(rankOutages(each).map((f) => f.name)));
ok('one machine out is a plain function of its inputs', JSON.stringify(outageOne(o, {}, { target: 'aisle/lift/0', at: 300, duration: 300 }, base, 900)) === JSON.stringify(each.find((f) => f.outage.target === 'aisle/lift/0')));
ok('without workers one task runs at a time', parallel() === 1);
ok('every task is a function', Object.values(TASKS).every((f) => typeof f === 'function'));
let failed = false;
try {
  await runTask('outageOne', o, {}, { target: 'pick1', at: 0, duration: 60 }, null as any, 60);
} catch {
  failed = true;
}
ok('a task that throws rejects its promise', failed);
done();
