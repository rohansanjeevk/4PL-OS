// The automated warehouse (#278): a goods-to-person site sized from our setup, run headless through the seam;
// the same seed repeats exactly, and more stations pick more.
import { ok, done } from './_ok';
import { optionsFrom, goodsToPersonSpec, runAutomated, ENGINE } from '../../src/kernel/flowsim';

const setup = { site: 'BHW', layout: { docks: 4, staging: 100, aisles: 10, bays: 30, aisleM: 3, bayM: 1.2 }, pace: {}, paceOwn: false, shifts: [{ from: 6, to: 14, people: { receive: 2, putaway: 2, pick: 6, pack: 2, load: 2 } }, { from: 14, to: 22, people: { receive: 2, putaway: 2, pick: 4, pack: 2, load: 2 } }] } as any;
const o = optionsFrom(setup, { lines: 2400 }, 450);
ok('the layout is sized from the site: stations from pickers, bays, items and the order rate', o.stations === 3 && o.bays === 30 && o.skus === Math.floor(8 * 30 * 0.85 * 0.9) && o.ordersPerHour === Math.round(2400 / 2.2 / 16), JSON.stringify(o));
const spec = goodsToPersonSpec(o);
ok('the scenario has the aisle, a station per picker pair and the KPIs', spec.nodes.filter((n: any) => n.type === 'station').length === 3 && spec.nodes.some((n: any) => n.type === 'aisle') && (spec as any).kpis.length === 8);
const t0 = Date.now();
const a = runAutomated(spec, 2, 1200);
const b = runAutomated(spec, 2, 1200);
const fig = (r: typeof a, n: string) => r.figures.find((f) => f.name === n)!;
ok('it runs headless and reports each KPI with its range', a.figures.length >= 6 && a.figures.every((f) => f.lo <= f.mid && f.mid <= f.hi), JSON.stringify(a.figures.slice(0, 3)));
ok('the aisle holds a tote for every item', o.skus <= 8 * 30 * 0.85);
ok('the same seeds give the same figures', JSON.stringify(a.figures) === JSON.stringify(b.figures));
ok('orders are completed and stations are busy', fig(a, 'Orders completed').mid > 0 && fig(a, 'pick1 busy').mid > 0);
const big = runAutomated(goodsToPersonSpec({ ...o, stations: 6, ordersPerHour: o.ordersPerHour * 3 }), 2, 1200);
ok('more stations and demand pick more lines', fig(big, 'Lines picked per hour').mid > fig(a, 'Lines picked per hour').mid, `${fig(big, 'Lines picked per hour').mid} vs ${fig(a, 'Lines picked per hour').mid}`);
ok('the engine is named with its licence', ENGINE.licence === 'Apache-2.0' && /openflow3d/.test(ENGINE.url));
console.log('ms', Date.now() - t0);
done();
