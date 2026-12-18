// What-ifs and worst cases on the automated warehouse (#280): paired on the same seeds, each change with its range,
// and a search that takes each machine out in turn.
import { ok, done } from './_ok';
import { optionsFrom } from '../../src/kernel/flowsim';
import { applyAutoWhatIf, compareAutomated, describeWhatIf, machines, worstOutages } from '../../src/kernel/flowwhatif';

const setup = { site: 'BHW', layout: { docks: 4, staging: 100, aisles: 10, bays: 30, aisleM: 3, bayM: 1.2 }, pace: {}, paceOwn: false, shifts: [{ from: 6, to: 14, people: { pick: 6 } }, { from: 14, to: 22, people: { pick: 4 } }] } as any;
const o = { ...optionsFrom(setup, { lines: 2400 }, 450), ordersPerHour: 200 };
const t0 = Date.now();

const none = compareAutomated(o, {}, 3, 1200);
ok('no change: every seed gives exactly the same figures', none.rows.every((r) => r.change.lo === 0 && r.change.hi === 0 && !r.clear), JSON.stringify(none.rows.map((r) => r.change)));
const peak = compareAutomated(o, { peak: 2 }, 3, 1200);
const row = (r: typeof peak, n: string) => r.rows.find((x) => x.name === n)!;
ok('a peak day picks more lines, clearly, but that follows the orders and is not called better', row(peak, 'Lines picked per hour').clear && row(peak, 'Lines picked per hour').change.lo > 0 && row(peak, 'Lines picked per hour').follows && row(peak, 'Lines picked per hour').better === null, JSON.stringify(row(peak, 'Lines picked per hour')));
ok('each row has baseline, what-if and change with ranges', peak.rows.every((r) => r.base.lo <= r.base.mid && r.base.mid <= r.base.hi && r.alt.lo <= r.alt.hi && r.change.lo <= r.change.hi));
const again = compareAutomated(o, { peak: 2 }, 3, 1200);
ok('the same seeds reproduce the comparison', JSON.stringify(again) === JSON.stringify(peak));
const lift = compareAutomated(o, { outages: [{ target: 'aisle/lift/1', at: 300, duration: 900 }] }, 3, 1200);
ok('taking the lift out leaves work waiting and is called worse', row(lift, 'Order lines waiting for a station').clear && row(lift, 'Order lines waiting for a station').better === false, JSON.stringify(row(lift, 'Order lines waiting for a station')));
ok('what-ifs in plain words', describeWhatIf({ peak: 1.5, stations: 2, outages: [{ target: 'aisle/lift/0', at: 600, duration: 1800 }] }) === 'orders ×1.5, +2 pick stations, Lift in out for 30 min from minute 10');
ok('an outage on a part the layout no longer has is dropped', applyAutoWhatIf(o, { stations: -2, outages: [{ target: 'pick3', at: 0, duration: 60 }] }).outages.length === 0);
ok('every machine is a candidate', machines(o).length === o.stations + 2 + o.levels);
const w = worstOutages(o, {}, 300, 900, 2, 1200);
ok('the search tries every machine and ranks the worst outage first', w.done && w.tried === machines(o).length && w.found.length === 5 && w.found.every((f, i) => i === 0 || w.found[i - 1].waiting.mid >= f.waiting.mid), JSON.stringify(w.found.slice(0, 3).map((f) => [f.name, f.waiting.mid])));
ok('a lift is among the worst outages (every tote passes through one)', w.found.slice(0, 3).some((f) => /^Lift/.test(f.name)), JSON.stringify(w.found.map((f) => f.name)));
console.log('ms', Date.now() - t0);
done();
