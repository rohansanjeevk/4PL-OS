// Direct boundary tests for src/kernel/execpulse.ts (#1049): placing figures, never inventing them.
import { done, ok } from './_ok';
import { changeMark, healthRadial, pulseRow, wedgePath } from '../../src/kernel/execpulse';
import type { HeadlineFigure } from '../../src/kernel/exechome';
import type { ProcessDef } from '../../src/kernel/processes';
import type { ProcessStatus } from '../../src/kernel/processstatus';

const near = (a: number | null | undefined, b: number) => a != null && Math.abs(a - b) < 1e-9;
const fig = (num: HeadlineFigure['num'], change?: HeadlineFigure['change']) =>
  ({ id: 'm1', name: 'Measure', definition: '', value: '', range: '', basis: '', change, num, internal: false, estimate: false }) as HeadlineFigure;

// changeMark: an arrow only for a change called real.
const none = changeMark(undefined);
ok('no change tested is a neutral dot with its reason', !none.real && none.dir === 'none' && none.tone === 'neutral' && none.text === 'No change is tested for this figure.');
const better = changeMark({ verdict: 'better', text: 'up, better', delta: 2 });
ok('better with a rise is real, up, better, text passed through', better.real && better.dir === 'up' && better.tone === 'better' && better.text === 'up, better');
const worse = changeMark({ verdict: 'worse', text: 'up, worse', delta: 3 });
ok('worse keeps the delta direction, not the tone', worse.real && worse.dir === 'up' && worse.tone === 'worse');
const changed = changeMark({ verdict: 'changed', text: 'down', delta: -1 });
ok('changed is real but neutral in tone', changed.real && changed.dir === 'down' && changed.tone === 'neutral');
for (const verdict of ['unclear', 'few', 'untested'] as const) {
  const m = changeMark({ verdict, text: verdict, delta: 5 });
  ok(`${verdict} is never marked real however large the delta`, !m.real && m.dir === 'none' && m.tone === 'neutral');
}
ok('a real verdict with zero delta has no direction', changeMark({ verdict: 'better', text: '', delta: 0 }).dir === 'none');
ok('a real verdict with null or NaN delta has no direction', changeMark({ verdict: 'worse', text: '', delta: null }).dir === 'none' && changeMark({ verdict: 'worse', text: '', delta: NaN }).dir === 'none');

// pulseRow: null with nothing finite to show.
ok('no numbers, no row', pulseRow(fig(undefined)) === null);
ok('null, NaN and infinite now values give no row', [null, NaN, Infinity, -Infinity].every((v) => pulseRow(fig({ now: { value: v, n: 1 } })) === null));

const row = pulseRow(fig({ now: { value: 50, n: 10, lo: 40, hi: 60 }, before: { value: 25, n: 10 } }, { verdict: 'better', text: 't', delta: 25 }))!;
ok('strip spans both windows with 8% padding', near(row.min, 22.2) && near(row.max, 62.8), `${row.min}..${row.max}`);
ok('now band placed on the strip', near(row.now.value, 27.8 / 40.6) && near(row.now.lo, 17.8 / 40.6) && near(row.now.hi, 37.8 / 40.6));
ok('before band placed, absent range stays null', near(row.before?.value, 2.8 / 40.6) && row.before?.lo === null && row.before?.hi === null);
ok('id, name and mark pass through', row.id === 'm1' && row.name === 'Measure' && row.mark.real && row.mark.dir === 'up');

const flat = pulseRow(fig({ now: { value: 100, n: 5 } }))!;
ok('a constant figure is centred with 10% padding', near(flat.min, 90) && near(flat.max, 110) && near(flat.now.value, 0.5) && flat.before === null);
const zero = pulseRow(fig({ now: { value: 0, n: 5 } }))!;
ok('a constant zero pads by 1 and never goes below nothing', near(zero.min, 0) && near(zero.max, 1) && near(zero.now.value, 0));
const neg = pulseRow(fig({ now: { value: -50, n: 5 } }))!;
ok('a constant negative is not clamped to zero', near(neg.min, -55) && near(neg.max, -45) && near(neg.now.value, 0.5));
const clamped = pulseRow(fig({ now: { value: 1, n: 5, lo: 0, hi: 2 } }))!;
ok('a non-negative range clamps the strip at zero', near(clamped.min, 0) && near(clamped.max, 2.16) && near(clamped.now.value, 1 / 2.16) && near(clamped.now.lo, 0));
const mixed = pulseRow(fig({ now: { value: 10, n: 5, lo: NaN, hi: Infinity }, before: { value: NaN, n: 5, lo: -999, hi: 999 } }))!;
ok('a non-finite before window is dropped whole, range and all', mixed.before === null && near(mixed.min, 9) && near(mixed.max, 11) && mixed.now.lo === null && mixed.now.hi === null);

// healthRadial: one equal wedge per live process with a status.
const def = (id: string, status: ProcessDef['status']) => ({ id, title: id.toUpperCase(), status }) as ProcessDef;
const st = (id: string, stages: [number, number][], health: ProcessStatus['health'] = 'in hand') =>
  ({ id, stages: stages.map(([overdue, waiting], i) => ({ id: `${id}${i}`, label: '', overdue, waiting })), overdue: 0, waiting: 0, health, line: `${id} line` }) as ProcessStatus;
ok('no processes, no wedges', healthRadial([], new Map()).length === 0);
ok('coming and status-less processes are left out', healthRadial([def('a', 'coming'), def('b', 'live')], new Map([['a', st('a', [[1, 1]])]])).length === 0);
const single = healthRadial([def('a', 'live')], new Map([['a', st('a', [[0, 0]])]]))[0];
ok('a single quiet process fills the circle at minimum reach', near(single.a0, 0) && near(single.a1, Math.PI * 2) && near(single.reach, 0.35) && single.title === 'A' && single.line === 'a line');
const wedges = healthRadial(
  [def('a', 'live'), def('b', 'live'), def('c', 'live')],
  new Map([['a', st('a', [[5, 2], [1, 4]], 'attention')], ['b', st('b', [[1, 0]])], ['c', st('c', [[0, 0]])]]),
);
ok('need is the larger of overdue/waiting per stage, summed over stages', near(wedges[0].reach, 1) && wedges[0].health === 'attention');
ok('reach scales with the square root of need against the busiest', near(wedges[1].reach, 0.35 + 0.65 / 3) && near(wedges[2].reach, 0.35));
ok('wedges are equal with a small gap between them', near(wedges[0].a0, 0.02) && near(wedges[0].a1, (Math.PI * 2) / 3 - 0.02) && near(wedges[1].a0, (Math.PI * 2) / 3 + 0.02) && near(wedges[2].a1, Math.PI * 2 - 0.02));

// wedgePath: clockwise from the top, large-arc only past a half circle.
ok('quarter wedge path', wedgePath(100, 100, 10, 20, 0, Math.PI / 2) === 'M 100.00 90.00 L 100.00 80.00 A 20 20 0 0 1 120.00 100.00 L 110.00 100.00 A 10 10 0 0 0 100.00 90.00 Z', wedgePath(100, 100, 10, 20, 0, Math.PI / 2));
ok('exactly a half circle is not a large arc', wedgePath(0, 0, 5, 9, 0, Math.PI).includes('A 9 9 0 0 1'));
ok('past a half circle is a large arc on both radii', wedgePath(0, 0, 5, 9, 0, 4).includes('A 9 9 0 1 1') && wedgePath(0, 0, 5, 9, 0, 4).includes('A 5 5 0 1 0'));
done();
