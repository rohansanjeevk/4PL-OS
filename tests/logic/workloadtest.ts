// Team workload (#132): shifts, practice credit, open and expected per person and shift, response times, staffing and the rebalance.
import { ok, done } from './_ok';
import { workload, shiftOf, shiftStart, creditTo, ownerOf, PRACTICE_TEAM, isPractice, ASSUMED_PACE, SHIFTS } from '../../src/kernel/workload';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { weekStart, WEEK } from '../../src/kernel/allocation';
import type { ExceptionState, ShipmentState } from '../../src/kernel/types';

const H = 36e5, D = 864e5;
// 10:00 IST on 17 Dec 2026 = 04:30 UTC: the morning shift
const now = Date.UTC(2026, 11, 17, 4, 30);
const ist = (day: number, hour: number) => Date.UTC(2026, 11, day, hour) - 5.5 * H;

// 1. shifts in team time
ok('10 am IST is the morning shift', shiftOf(now) === 'morning');
ok('3 pm IST is the afternoon shift', shiftOf(ist(16, 15)) === 'afternoon');
ok('11 pm IST is the night shift', shiftOf(ist(16, 23)) === 'night');
ok('3 am IST is still the night shift', shiftOf(ist(17, 3)) === 'night');
ok('morning shift starts at 6 am IST', shiftStart(now) === ist(17, 6));
ok('a 3 am IST night shift began at 10 pm the day before', shiftStart(ist(17, 3)) === ist(16, 22));
ok('three shifts cover the day', SHIFTS.length === 3);

// 2. credit for a step
ok('a person keeps their own step', creditTo('x1', 'u1', now, true) === 'u1');
ok('a simulator step goes to nobody outside the sandbox', creditTo('x1', 'sim', now, false) === undefined);
const c = creditTo('x1', 'sim', now, true);
ok('a simulator step in the sandbox goes to a practice name on that shift', isPractice(c) && PRACTICE_TEAM.find((p) => p.id === c)!.shift === 'morning', String(c));
ok('the practice credit is the same every time', creditTo('x1', 'sim', now + H, true) === c);
ok('system steps go to nobody', creditTo('x1', 'system', now, true) === undefined);

// fixtures
let n = 0;
const exc = (o: Partial<ExceptionState>): ExceptionState => ({
  id: `x${++n}`, shipmentId: `S${n}`, rule: 'ETA_DRIFT', title: `Exception ${n}`, detail: '', severity: 'medium', legSeq: 0,
  openedAt: now - 2 * H, ackDueAt: now + H, resolveDueAt: now + 8 * H, state: 'open', comments: [], ...o,
});
const hist: ExceptionState[] = [];
// u1 works mornings: acknowledges after 1, 2, ... 8 hours and resolves after 10 ... 17 hours, across 8 days
for (let d = 1; d <= 8; d++) {
  const opened = ist(17 - d, 7);
  hist.push(exc({ openedAt: opened, state: 'resolved', ackedAt: opened + d * H * 0.5, ackedBy: 'u1', resolvedAt: opened + (6 + d * 0.5) * H, resolvedBy: 'u1' }));
}
// u2 works afternoons, three resolved
for (let d = 1; d <= 3; d++) {
  const opened = ist(17 - d, 15);
  hist.push(exc({ openedAt: opened, state: 'resolved', ackedAt: opened + H, ackedBy: 'u2', resolvedAt: opened + 3 * H, resolvedBy: 'u2' }));
}
const openNow = [
  exc({ assignee: 'u1', ackDueAt: now - H }), // past the clock
  exc({ assignee: 'u1' }),
  exc({ assignee: 'u1' }),
  exc({ assignee: 'u1' }),
  exc({ assignee: 'u1' }),
  exc({ assignee: 'u2' }),
  exc({ state: 'acknowledged', ackedAt: now - H, ackedBy: 'u3', assignee: 'u3' }),
  exc({}), // nobody owns these two
  exc({ severity: 'critical', ackDueAt: now + 10 * 60000 }),
];
// u3 also works mornings
hist.push(exc({ openedAt: ist(16, 8), state: 'resolved', ackedAt: ist(16, 9), ackedBy: 'u3', resolvedAt: ist(16, 11), resolvedBy: 'u3' }));
const all = [...hist, ...openNow];

const w = workload({ exceptions: all, ships: [], now, me: 'u1', practice: false });
const p = (id: string) => w.people.find((x) => x.id === id)!;

// 3. open per person and the team queue
ok('the shift now is the morning', w.shift === 'morning');
ok('u1 has five open', p('u1').open === 5, String(p('u1').open));
ok('one of u1\'s is past the clock', p('u1').pastClock === 1);
ok('two sit in the team queue', w.queue.length === 2);
ok('the queue is most urgent first', w.queue[0].severity === 'critical');
ok('no practice names outside the sandbox', !w.people.some((x) => isPractice(x.id)));

// 4. shifts people belong to
ok('u1 belongs to the morning', p('u1').shift === 'morning');
ok('u2 belongs to the afternoon', p('u2').shift === 'afternoon');
ok('people are listed by shift, not by load or speed', w.people.map((x) => x.id).join() === 'u1,u3,u2', w.people.map((x) => x.id).join());

// 5. response times with ranges
ok('u1 has 8 acknowledgements', p('u1').ack.n === 8);
ok('u1\'s median time to acknowledge is 2.25 h', Math.abs(p('u1').ack.median! - 2.25) < 1e-9, String(p('u1').ack.median));
ok('a median of 8 has a range around it', !!p('u1').ack.range && p('u1').ack.range![0] <= 2.25 && p('u1').ack.range![1] >= 2.25);
ok('a median of 3 has no range', p('u2').resolve.n === 3 && p('u2').resolve.range === null);
const morning = w.shifts.find((s) => s.shift === 'morning')!;
ok('the morning shift counts exceptions that opened in it', morning.resolve.n === 9, String(morning.resolve.n));

// 6. expected incoming, pace and staffing
ok('with no shipments the expectation falls back to history', w.basis === 'history' && w.scale === 1);
ok('the fallback is said', w.notes.some((t) => t.includes('no volume forecast')));
ok('the morning expects the 18 opened in it over 28 days, a day', Math.abs(morning.expected.mean - 18 / 28) < 1e-9, String(morning.expected.mean));
ok('the range holds the mean', morning.expected.lo <= morning.expected.mean && morning.expected.hi >= morning.expected.mean);
ok('people on the morning: two', morning.people === 2);
ok('each morning person takes half the expected', Math.abs(p('u1').incoming!.mean - morning.expected.mean / 2) < 1e-9);
ok('pace is measured from 12 person-shifts', w.shifts[0].pace.basis === 'measured' && w.shifts[0].pace.n === 12 && w.shifts[0].pace.perPerson === 1);
ok('people needed is expected over pace', Math.abs(morning.needed.mean - morning.expected.mean / morning.pace.perPerson) < 1e-9);
const thin = workload({ exceptions: openNow, ships: [], now, me: 'u1', practice: false });
ok('too little history assumes the pace and says so', thin.shifts[0].pace.basis === 'assumed' && thin.shifts[0].pace.perPerson === ASSUMED_PACE && thin.notes.some((t) => t.includes('assumed')));

// 7. the forecast scales the expectation
const lane = (t: number) => ({ legs: [{ mode: 'ocean', from: 'CNSHA', to: 'INNSA', partyId: 'MAEU', milestones: [{ plannedAt: t }] }] }) as unknown as ShipmentState;
const ships: ShipmentState[] = [];
const wk = weekStart(now);
for (let i = 1; i <= 8; i++) for (let j = 0; j < (i <= 4 ? 10 : 30); j++) ships.push(lane(wk - i * WEEK + D)); // 10 a week lately, 30 before
const wf = workload({ exceptions: all, ships, now, me: 'u1', practice: false });
ok('with a forecast the basis is the forecast', wf.basis === 'forecast');
ok('the scale is the forecast over the recent weekly legs (20 / 10)', Math.abs(wf.scale - 2) < 1e-9, String(wf.scale));
ok('expected doubles with it', Math.abs(wf.shifts[0].expected.mean - 2 * morning.expected.mean) < 1e-9);

// 8. the rebalance
ok('every queued exception gets a suggested owner', w.queue.every((x) => w.moves.some((m) => m.excId === x.id && !m.from)));
ok('queued work goes to whoever on the shift has least (u3)', w.moves.filter((m) => !m.from).every((m) => m.to === 'u3'), w.moves.map((m) => m.to).join());
ok('only people on the shift now receive work', w.moves.every((m) => p(m.to).shift === 'morning'));
const evened = w.moves.filter((m) => m.from);
ok('an uneven shift gets a move from the busiest', evened.length === 0 || evened.every((m) => m.from === 'u1'));
ok('a rebalance never moves to the same person', w.moves.every((m) => m.from !== m.to));
const uneven = workload({ exceptions: [...hist, ...Array.from({ length: 7 }, () => exc({ assignee: 'u1' })), exc({ assignee: 'u3' })], ships: [], now, me: 'u1', practice: false });
const moved = uneven.moves.filter((m) => m.from === 'u1');
ok('7 against 1 moves until the gap is under 3', moved.length === 2 && moved.every((m) => m.to === 'u3'), uneven.moves.map((m) => `${m.from}>${m.to}`).join());
ok('the move says why', moved.every((m) => m.why.startsWith('Evens the load')));
ok('the rebalance writes nothing: it is a list of suggestions', Array.isArray(w.moves) && !('events' in w));

// 9. the sandbox and its practice team
const simHist = hist.map((x) => ({ ...x, ackedBy: 'sim', resolvedBy: 'sim' }));
const simOpen = exc({ state: 'acknowledged', ackedBy: 'sim', ackedAt: now - H });
const ws = workload({ exceptions: [...simHist, simOpen, exc({})], ships: [], now, me: 'u9', practice: true });
ok('the sandbox lists all six practice names', PRACTICE_TEAM.every((q) => ws.people.some((x) => x.id === q.id)));
ok('simulator steps are credited to practice names', ws.people.filter((x) => isPractice(x.id)).reduce((a, x) => a + x.resolve.n, 0) === simHist.length);
ok('a simulator-acknowledged open exception has a practice owner', isPractice(ownerOf(simOpen, true)) && ownerOf(simOpen, false) === undefined);
ok('the sandbox says the names are practice', ws.notes[0].startsWith('Sandbox:'));
ok('the person viewing, with no history, has no shift yet', ws.people.find((x) => x.id === 'u9')!.shift === null);
ok('suggested owners in the sandbox are on the morning roster', ws.moves.every((m) => PRACTICE_TEAM.find((q) => q.id === m.to)?.shift === 'morning'));

// 10. one definition per figure
for (const k of ['teamOpen', 'teamResponse', 'teamStaffing', 'teamRebalance']) ok(`${k} is defined in metrics.ts`, !!OTHER_DEFINITIONS[k]?.definition);
ok('the definitions say team leads only and never a client', OTHER_DEFINITIONS.teamResponse.definition.includes('never shown to a client'));

done();
