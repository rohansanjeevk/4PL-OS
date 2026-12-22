// Visuals for processes, the Executive pulse and the control room (#835): the data shaping behind the drawings.
// The flow's dots are the hub's own counts on one scale (overdue first, then waiting, never more than the stage holds);
// the particles match the dots; the pulse places the catalogue's own cells and marks only a change change() called
// real; the radial view has one wedge per live process; the control room's counts are the exceptions' own clocks and
// the hub's decisions waiting, worst first.
import { ok, done } from './_ok';
import { FLOW_DOT_CAP, PARTICLE, PARTICLE_STRIDE, flowModel, particleAt, particleField, stageText } from '../../src/kernel/processflow';
import { changeMark, healthRadial, pulseRow, wedgePath } from '../../src/kernel/execpulse';
import { controlRoomModel, latLonOf, TICKER_MAX } from '../../src/kernel/controlroom';
import { headlineMeasures } from '../../src/kernel/exechome';
import { MEASURE, change, type Row } from '../../src/kernel/metrics';
import { PROCESSES } from '../../src/kernel/processes';
import type { ProcessStatus } from '../../src/kernel/processstatus';
import { toV } from '../../src/kernel/geo';
import type { ExceptionState } from '../../src/kernel/types';
import type { Incident } from '../../src/kernel/radar';

// 1. the flow: one scale, overdue then waiting, nothing invented
const st: ProcessStatus = {
  id: 'control-tower',
  stages: [
    { id: 'detect', label: 'Detect', count: 12, unit: 'not acknowledged', overdue: 3, waiting: 12 },
    { id: 'act', label: 'Act', count: 5, unit: 'being worked', overdue: 2, waiting: 0 },
    { id: 'plan', label: 'Decide', count: 0, unit: 'plans to decide', overdue: 0, waiting: 0 },
    { id: 'review', label: 'Review', note: 'run on the screen', overdue: 0, waiting: 0 },
    { id: 'later', label: 'Later', coming: 999, overdue: 0, waiting: 0 },
  ],
  current: 'detect',
  overdue: 5,
  waiting: 12,
  health: 'attention',
  line: '',
};
const f = flowModel(st);
ok('flow: one dot per item while counts are small', f.perDot === 1 && f.legend === 'Each dot is one item.', f.legend);
ok('flow: a stage has as many dots as items', f.stages[0].dots === 12 && f.stages[1].dots === 5 && f.stages[2].dots === 0);
ok('flow: overdue dots are the overdue count', f.stages[0].overdueDots === 3 && f.stages[1].overdueDots === 2);
ok('flow: waiting dots never exceed what is left in the stage', f.stages[0].overdueDots + f.stages[0].waitingDots <= f.stages[0].dots, JSON.stringify(f.stages[0]));
ok('flow: a note-only stage has no dots and keeps its note', f.stages[3].dots === 0 && f.stages[3].count === null && f.stages[3].text === 'run on the screen');
ok('flow: a coming stage has no dots and no count', f.stages[4].dots === 0 && f.stages[4].count === null && f.stages[4].coming === 999);
ok('flow: the current stage is the hub’s', f.stages[0].current && !f.stages[1].current);
ok('flow: the stage text carries the same counts', stageText(st.stages[0]) === '12 not acknowledged · 3 overdue · 12 waiting on a decision', stageText(st.stages[0]));
ok('flow: the summary names the busiest stage and the totals', f.summary.includes('“Detect”') && f.summary.includes('5 overdue') && f.summary.includes('12 decisions waiting'), f.summary);

const big = flowModel({ ...st, stages: [{ id: 'a', label: 'A', count: 1000, unit: 'items', overdue: 10, waiting: 0 }, { id: 'b', label: 'B', count: 7, unit: 'items', overdue: 0, waiting: 1 }] });
ok('flow: past the cap each dot stands for several items, the same in every stage', big.perDot === Math.ceil(1000 / FLOW_DOT_CAP) && big.stages[0].dots <= FLOW_DOT_CAP, `${big.perDot} ${big.stages[0].dots}`);
ok('flow: the legend states the scale', big.legend === `Each dot is up to ${big.perDot} items.`, big.legend);
ok('flow: a small non-zero count still shows one dot', big.stages[1].dots === 1 && big.stages[1].waitingDots === 1);
ok('flow: a few overdue among many still shows', big.stages[0].overdueDots === 1);
const empty = flowModel({ ...st, stages: [{ id: 'a', label: 'A', count: 0, overdue: 0, waiting: 0 }] });
ok('flow: nothing in it, no dots and says so', empty.stages[0].dots === 0 && empty.summary.includes('No stage holds items now'));

// 2. particles: one per dot, kinds match, streams only between live stages
const boxes = f.stages.map((_, i) => ({ cx: 50 + i * 100, cy: 50, rx: 30, ry: 20 }));
const p = particleField(f, boxes, 4);
const n = p.length / PARTICLE_STRIDE;
const kinds = [0, 0, 0, 0];
for (let o = 0; o < p.length; o += PARTICLE_STRIDE) kinds[p[o + 5]]++;
const dots = f.stages.reduce((a, s) => a + s.dots, 0);
ok('particles: one per dot, plus the streams', kinds[PARTICLE.item] + kinds[PARTICLE.waiting] + kinds[PARTICLE.overdue] === dots && n === dots + kinds[PARTICLE.stream], `${n} ${dots}`);
ok('particles: overdue particles are the overdue dots', kinds[PARTICLE.overdue] === f.stages.reduce((a, s) => a + s.overdueDots, 0));
ok('particles: waiting particles are the waiting dots', kinds[PARTICLE.waiting] === f.stages.reduce((a, s) => a + s.waitingDots, 0));
ok('particles: streams on the joins between live stages only (3 joins here)', kinds[PARTICLE.stream] === 3 * 4, String(kinds[PARTICLE.stream]));
let inside = true;
for (let o = 0; o < p.length; o += PARTICLE_STRIDE) {
  if (p[o + 5] === PARTICLE.stream) continue;
  const i = Math.floor((p[o] + 0) / 100);
  const b = boxes[i];
  for (const t of [0, 1.7, 9.3]) {
    const [x, y] = particleAt(p, o, t);
    if (Math.abs(x - b.cx) > b.rx + 6 || Math.abs(y - b.cy) > b.ry + 6) inside = false;
  }
}
ok('particles: piles stay in their stage’s box as they move', inside);
ok('particles: the same counts lay out the same way', particleField(f, boxes, 4).every((v, i) => v === p[i]));
const so = p.length - PARTICLE_STRIDE;
const [sx0] = particleAt(p, so, 0);
const [sx1] = particleAt(p, so, 1);
ok('particles: a stream particle moves along its join', sx0 !== sx1 && sx0 >= p[so] && sx0 <= p[so + 2]);

// 3. the pulse: the catalogue's own cells, a marker only for a real change
let seed = 835;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const mk = (k: number, pOn: number): Row[] =>
  Array.from({ length: k }, (_, i) => {
    const late = rnd() > pOn;
    return { id: `s${i}`, onTime: !late, delayH: late ? 10 + rnd() * 40 : -rnd() * 5, costInr: 20000 + rnd() * 30000, revenueInr: 30000 + rnd() * 30000, recoveredInr: 0, kg: 2000, co2Kg: 100, tkm: 2000, exceptions: late ? 1 : 0, mode: 'road', carrier: 'c1', deliveredAt: 0 } as unknown as Row;
  });
const now = mk(220, 0.95);
const before = mk(220, 0.7);
const heads = headlineMeasures(now, before, { role: 'admin', teamKind: '4pl' });
const on = heads.find((h) => h.id === 'onTime')!;
ok('pulse: the numbers are the measure’s own cells', on.num?.now.value === MEASURE.onTime.calc(now).value && on.num?.before?.value === MEASURE.onTime.calc(before).value);
ok('pulse: the change carries change()’s delta', on.change?.delta === change(MEASURE.onTime, now, before).delta);
const row = pulseRow(on)!;
ok('pulse: every position is on the strip', [row.now.value, row.now.lo, row.now.hi, row.before?.value, row.before?.lo, row.before?.hi].every((v) => v != null && v >= 0 && v <= 1), JSON.stringify(row));
ok('pulse: the range brackets the value', row.now.lo! <= row.now.value! && row.now.value! <= row.now.hi!);
ok('pulse: a rate does not go below nothing', row.min >= 0);
ok('pulse: a real improvement is marked up and better', row.mark.real && row.mark.dir === 'up' && row.mark.tone === 'better', JSON.stringify(row.mark));
ok('pulse: an unclear change gets no arrow', !changeMark({ verdict: 'unclear', text: 'x', delta: 0.4 }).real && changeMark({ verdict: 'unclear', text: 'x', delta: 0.4 }).dir === 'none');
ok('pulse: a change moving with volume is not called real', !changeMark({ verdict: 'untested', text: 'x', delta: 3 }).real);
ok('pulse: a real decline is marked worse', changeMark({ verdict: 'worse', text: 'x', delta: -0.1 }).tone === 'worse' && changeMark({ verdict: 'worse', text: 'x', delta: -0.1 }).dir === 'down');
ok('pulse: nothing to show, no row', pulseRow({ ...on, num: { now: { value: null, n: 0 } } }) === null);
const flat = pulseRow({ ...on, num: { now: { value: 5, n: 3 } } })!;
ok('pulse: a single value with no range still sits on the strip', flat.now.value != null && flat.now.value > 0 && flat.now.value < 1 && flat.before === null);

// 4. the radial view: a wedge per live process, reach by what needs a person
const live = PROCESSES.filter((d) => d.status === 'live');
const status = new Map<string, ProcessStatus>(live.map((d, i) => [d.id, { id: d.id, stages: [{ id: 's', label: 'S', overdue: i === 0 ? 4 : 0, waiting: i === 0 ? 4 : i === 1 ? 16 : 0 }], overdue: i === 0 ? 4 : 0, waiting: i === 0 ? 4 : i === 1 ? 16 : 0, health: i < 2 ? 'attention' : 'in hand', line: `line ${i}` }]));
const w = healthRadial(PROCESSES, status);
ok('radial: one wedge per live process', w.length === live.length);
ok('radial: wedges go round once without overlapping', w.every((x, i) => x.a1 > x.a0 && (i === 0 || x.a0 >= w[i - 1].a1)) && w[w.length - 1].a1 <= Math.PI * 2 + 1e-9);
ok('radial: the most needing a person reaches furthest', w[1].reach === 1 && w[0].reach < 1 && w[0].reach > 0.35 && w[2].reach === 0.35);
ok('radial: an item both overdue and waiting is not counted twice', Math.abs(w[0].reach - (0.35 + 0.65 * 0.5)) < 1e-9, String(w[0].reach));
ok('radial: health and line are the hub’s', w[0].health === 'attention' && w[2].line === 'line 2');
ok('radial: a wedge path is closed', /^M .* Z$/.test(wedgePath(120, 120, 40, 100, 0, 1)));

// 5. the control room: the exceptions' own clocks, worst first, the hub's decisions
const T = 1_000_000_000_000;
const ex = (id: string, sev: ExceptionState['severity'], state: ExceptionState['state'], dueIn: number): ExceptionState =>
  ({ id, shipmentId: `sh-${id}`, rule: 'r', title: `t ${id}`, detail: '', severity: sev, legSeq: 0, openedAt: T - 1e6, ackDueAt: T + dueIn, resolveDueAt: T + dueIn, state, comments: [] }) as ExceptionState;
const exceptions = [ex('a', 'medium', 'open', -1000), ex('b', 'critical', 'acknowledged', 5000), ex('c', 'critical', 'open', -50), ex('d', 'low', 'resolved', -9999)];
const inc = { id: 'inc:port:X', severity: 'high', title: 'Port slow', place: 'X', startedAt: T - 5000 } as unknown as Incident;
const decisions = [{ processId: 'p', process: 'P', stageId: 's', stage: 'S', waiting: 3, overdue: 1, route: 'ops' }];
const cr = controlRoomModel({ exceptions, incidents: [inc], decisions, now: T, refOf: (id) => (id === 'sh-a' ? 'REF-A' : undefined) });
ok('control room: open counts only open and acknowledged', cr.counts.open === 3);
ok('control room: past the clock is isBreached', cr.counts.pastClock === 2);
ok('control room: high or critical counted', cr.counts.highOrCritical === 2);
ok('control room: decisions are the hub’s', cr.counts.decisions === 3 && cr.counts.overdueDecisions === 1 && cr.decisions.length === 1);
ok('control room: worst first (critical past the clock, then critical, then the radar warning)', cr.ticker.map((t) => t.id).join() === 'c,b,inc:port:X,a', cr.ticker.map((t) => t.id).join());
ok('control room: a resolved exception is not on the ticker', !cr.ticker.some((t) => t.id === 'd'));
ok('control room: the ticker names the shipment by its reference', cr.ticker.find((t) => t.id === 'a')?.where === 'REF-A');
ok('control room: the summary carries the counts', cr.summary === '3 open exceptions, 2 past the clock, 1 radar warnings, 3 decisions waiting across processes.', cr.summary);
const many = controlRoomModel({ exceptions: Array.from({ length: 80 }, (_, i) => ex(`m${i}`, 'low', 'open', i)), incidents: [], decisions: [], now: T, refOf: () => undefined });
ok('control room: the ticker is capped', many.ticker.length === TICKER_MAX && many.counts.open === 80);
const ll = latLonOf(toV(18.95, 72.95));
ok('control room: a globe point maps back to its place for the flat map', Math.abs(ll.lat - 18.95) < 1e-6 && Math.abs(ll.lon - 72.95) < 1e-6, JSON.stringify(ll));

done();
