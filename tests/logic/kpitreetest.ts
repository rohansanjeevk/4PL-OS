// KPI tree (#208): every node is a catalogue measure with its range and change verdict, children are the
// shipments of their parent, the client version carries no cost, and every node reaches its shipments.
import { ok, done } from './_ok';
import { kpiTree, walk, MAX_CHILDREN } from '../../src/kernel/kpitree';
import { MEASURE } from '../../src/kernel/metrics';

const H = 36e5;
let seed = 5;
const r = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
let id = 0;
const make = (n: number, p: number, mode: string, carriers: string[], lanes: [string, string][]) =>
  Array.from({ length: n }, () => {
    const on = r() < p;
    const [o, d] = lanes[Math.floor(r() * lanes.length)];
    const late = on ? 0 : 20;
    const legs = mode === 'road' ? [{ seq: 1, mode: 'road', milestones: [{ code: 'PICKED_UP', plannedAt: 0, act: 0 }, { code: 'DELIVERED', plannedAt: 10 * H, act: (10 + late) * H }] }] : [];
    return { id: `s${id++}`, s: { plan: { clientId: 'KES', origin: o, destination: d }, legs }, onTime: on, delayH: on ? -1 : late, costInr: 5000 + r() * 1000, revenueInr: 7000, kg: 500, co2Kg: 50, tkm: 400, exceptions: on ? 0 : 1, mode, carrier: carriers[Math.floor(r() * carriers.length)], deliveredAt: 0 };
  }) as any[];
const lanes: [string, string][] = [['BHW', 'GGN'], ['GGN', 'BLR'], ['BLR', 'PNQ']];
const now = [...make(200, 0.7, 'road', ['A', 'B', 'C'], lanes), ...make(60, 0.9, 'ocean', ['M', 'H'], [['BHW', 'DUS']])];
const before = [...make(200, 0.9, 'road', ['A', 'B', 'C'], lanes), ...make(60, 0.9, 'ocean', ['M', 'H'], [['BHW', 'DUS']])];
const L = { carrier: (k: string) => `carrier ${k}`, lane: (k: string) => `lane ${k}` };
const spend = [
  { code: 'BASE', inr: 1000, leakInr: 0, date: 5, sid: 's1' },
  { code: 'OTHER', inr: 200, leakInr: 200, date: 6, sid: 's2' },
  { code: 'BASE', inr: 999, leakInr: 0, date: 50, sid: 's3' },
] as any[];
const tree = kpiTree(now, before, 'internal', L, spend, { from: 0, to: 10 });
const all = walk(tree);
ok('the top measures are on-time, exceptions, cost per kg and emission intensity', tree.map((n) => n.measure).join() === 'onTime,exceptions,costPerKg,intensity');
ok('every node with a catalogue measure shows the catalogue’s own value', all.filter((n) => MEASURE[n.measure]).every((n) => JSON.stringify(n.cell) === JSON.stringify(MEASURE[n.measure].calc(now.filter((x) => n.sids.includes(x.id))))));
ok('rates carry their range', all.filter((n) => n.measure === 'onTime').every((n) => n.cell.lo != null && n.cell.hi != null));
ok('a drop from 90% to 70% on road is called a real decline', tree[0].children.find((c) => c.label === 'Road')!.verdict === 'worse' && tree[0].verdict === 'worse');
ok('ocean, unchanged, is not called a decline', tree[0].children.find((c) => c.label === 'Ocean')!.verdict !== 'worse');
const road = tree[0].children.find((c) => c.label === 'Road')!;
ok('modes split into their carriers, whose shipments add up to the mode', road.children.reduce((a, c) => a + c.sids.length, 0) === road.sids.length && road.children.every((c) => c.label.startsWith('carrier ')));
ok('cost splits by mode into lanes', tree[2].children.find((c) => c.label === 'Road')!.children.every((c) => c.label.startsWith('lane ')));
ok('no node has more than the most children shown', all.every((n) => n.children.length <= MAX_CHILDREN || n.measure === 'group'));
const stages = tree[0].children.find((c) => c.label === 'By journey stage')!;
ok('on-time breaks down into journey stages with hours over plan', stages.children.some((s) => s.label === 'Road transit' && s.measure === 'stage' && s.cell.value != null));
const charges = tree[2].children.find((c) => c.label === 'Approved spend by charge type')!;
ok('cost breaks down into approved spend by charge type in the period', charges.children.length === 2 && charges.children[0].cell.value === 1000 && charges.children[1].note === 'leak:200');
ok('every node reaches the shipments behind it', all.filter((n) => n.measure !== 'group').every((n) => n.sids.length > 0));
const client = walk(kpiTree(now, before, 'client', L, spend, { from: 0, to: 10 }));
ok('the client version carries no cost, margin or charges', client.every((n) => !MEASURE[n.measure]?.internal && n.measure !== 'spend') && !client.some((n) => n.id.startsWith('costPerKg')));
ok('and keeps the rest', client.some((n) => n.measure === 'onTime') && client.some((n) => n.measure === 'intensity'));
ok('an estimate stays marked as one', MEASURE.intensity.estimate === true);
done();
