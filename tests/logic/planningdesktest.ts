// Planning desk (#1187): what counts as leaving the range, the false alarm rate, the options and their timing.
import { ok, done } from './_ok';
import { rng } from '../../src/kernel/ids';
import { projectDemand, buildHistory, runEvents, importEvents, PRACTICE_SERIES, PRACTICE_WEEKS, type SalesRow } from '../../src/kernel/demand';
import { forecastAll } from '../../src/kernel/demandfc';
import { chanceBar, checkDemand, cheapest, decisionScenarios, nextMeeting, planningDesk, practicePlanning, PRACTICE_JUMP, scatterShare, type WeekSeen } from '../../src/kernel/planningdesk';
import { projectInventory } from '../../src/kernel/inventory';
import { scenarioProblem } from '../../src/kernel/ibpcycle';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Date.parse('2026-12-23T04:00:00Z');
let n = 0;
const ev = (event: { type: string }, at: number, actor = 'u'): KernelEvent => ({ ...event, id: `e${n++}`, aggregateId: '_x', shipmentId: '_x', occurredAt: at, recordedAt: at, source: 'user', actor }) as unknown as KernelEvent;
const practice = (kind: 'jump' | 'wobble', at = now) => {
  const r = practicePlanning({ canSimulate: true, now: at, kind, by: 'u' });
  if (!r.ok) throw new Error(r.reason);
  return r.events.map((p) => ev(p.event, at - D));
};
const look = (events: KernelEvent[], at = now) => planningDesk(events, at, { positions: projectInventory(events, [], at).positions });

// ---------- the demand check, by hand ----------
const wk = (xs: number[], plan = 100, half = 15): WeekSeen[] => xs.map((actual, i) => ({ week: `w${i}`, actual, plan, lo: plan - half, hi: plan + half }));
const BAR = chanceBar(12);
ok('a lasting jump has left the range', checkDemand(wk([150, 155, 148, 152]), 0.1, BAR).left);
ok('its size is the total against the plan', Math.abs(checkDemand(wk([150, 150, 150, 150]), 0.1, BAR).rate.mid - 1.5) < 1e-9);
ok('a lasting drop has left the range', checkDemand(wk([50, 55, 48, 52]), 0.1, BAR).left);
ok('one odd week is not a change', !checkDemand(wk([100, 100, 100, 300]), 0.1, BAR).left);
ok('a spike that has passed is not a change', !checkDemand(wk([100, 300, 100, 100]), 0.1, BAR).left);
ok('a small wobble is not a change', !checkDemand(wk([108, 94, 112, 109]), 0.1, BAR).left);
ok('inside the plan’s range is not a change, however steady the item', !checkDemand(wk([118, 118, 118, 118], 100, 20), 0.01, BAR).left);
ok('a jump the usual scatter can explain is not a change', !checkDemand(wk([140, 140, 140, 140]), 0.5, BAR).left);
ok('one closed week is not enough', !checkDemand(wk([300]), 0.1, BAR).left);
ok('the bar rises with the number of items watched', chanceBar(100).weeks > chanceBar(10).weeks && chanceBar(10).weeks > chanceBar(10).plan && chanceBar(10).plan > 2.5);
ok('a straight trend is not scatter', scatterShare(Array.from({ length: 30 }, (_, i) => 100 + 5 * i))! < 1e-9);
ok('too little history: no scatter', scatterShare([1, 2, 3]) === null);

// ---------- done when: a jump raises one decision with options, a wobble raises nothing ----------
const jump = look(practice('jump'));
const wobble = look(practice('wobble'));
ok('a demand jump raises one decision', jump.decisions.length === 1, JSON.stringify(jump.decisions.map((d) => [d.sku, d.site, d.timing])));
ok('a small wobble raises nothing', wobble.decisions.length === 0, JSON.stringify(wobble.decisions.map((d) => d.signals)));
const d = jump.decisions[0];
if (process.env.SHOW) console.log(JSON.stringify(d, null, 1), wobble.watched.map((w) => `${w.sku} ${w.site} ${w.state}: ${w.note}`).join('\n'));
ok('it is the item and site that jumped', d?.sku === PRACTICE_JUMP.sku && d?.site === PRACTICE_JUMP.site);
ok('four options, doing nothing first', d?.options.map((o) => o.kind).join() === 'nothing,plan,move,expedite');
ok('every range holds its middle', d.options.every((o) => [o.shortUnits, o.servicePct, o.spendInr, o.totalInr].every((b) => b.lo <= b.mid && b.mid <= b.hi)));
ok('the recommendation is the cheapest feasible option', d.recommended === cheapest(d.options).kind && d.recommended !== 'nothing');
ok('doing nothing and changing the plan spend nothing extra', d.options.slice(0, 2).every((o) => o.spendInr.hi === 0));
ok('expediting is priced as spending', d.options[3].spendInr.mid > 0);
ok('moving names the site that can spare it', d.options[2].from === PRACTICE_JUMP.donor && d.options[2].qty <= 1500);
ok('acting leaves less short than doing nothing', d.options.slice(1).every((o) => o.shortUnits.mid <= d.options[0].shortUnits.mid));
ok('practice results are marked simulated', d.simulated);
ok('the assumed meeting is said', d.meetingAssumed && d.assumptions.some((a) => a.includes('first of next month')));
ok('looking again gives the same id', look(practice('jump')).decisions[0].id === d.id);
ok('looking a day later gives the same id', look(practice('jump'), now + D).decisions[0]?.id === d.id);
ok('practice is refused outside the sandbox', !practicePlanning({ canSimulate: false, now, kind: 'jump', by: 'u' }).ok);
ok('no plan, nothing to say', planningDesk([], now).plan === null);

// ---------- timing: waiting against acting now ----------
const stages = ['data close', 'demand review', 'supply review', 'pre-S&OP', 'executive S&OP'];
const cycle = (due: number) => ev({ type: 'IBP_CYCLE_OPENED', cycleId: 'c1', month: '2027-01', scope: 'team', approver: 'u', simulated: true, stages: stages.map((stage) => ({ stage, owner: 'u', dueAt: due })) } as never, now - D);
const far = look([...practice('jump'), cycle(now + 25 * D)]).decisions[0];
const near = look([...practice('jump'), cycle(now + D / 2)]).decisions[0];
ok('a meeting far off: raised early, with the cost of waiting', far.timing === 'now' && far.waitCostInr >= 25000, `${far.timing} ${far.waitCostInr}`);
ok('a meeting tomorrow: prepared for it', near.timing === 'meeting' && near.waitCostInr < far.waitCostInr, `${near.timing} ${near.waitCostInr}`);
ok('the meeting date comes from the open cycle', !far.meetingAssumed && far.meetingAt === now + 25 * D);
ok('a past meeting is not the next one', nextMeeting([], now).at === Date.parse('2027-01-01T00:00:00Z'));

// ---------- stock that covers it ----------
const covered = [...practice('jump'), ev({ type: 'STOCK_COUNTED', at: now - 1000, counts: [{ site: PRACTICE_JUMP.site, sku: PRACTICE_JUMP.sku, qty: 50000 }] } as never, now - 1000)];
const cv = look(covered);
ok('a jump the stock on hand covers raises nothing, and says why', cv.decisions.length === 0 && cv.watched.some((w) => w.state === 'left its range, no decision needed' && w.note.includes('cover')), JSON.stringify(cv.decisions.map((x) => x.options.map((o) => [o.kind, o.totalInr.mid]))));

// ---------- supply ----------
const w0 = practice('wobble');
const reply = (qty: number, at = now - 1000) => ev({ type: 'SUPPLY_COMMITMENT_SET', cycle: '2026-11', grain: 'month', sku: 'AUR-TAB-500', site: 'BHW', supplier: 'Practice pharma plant', period: '2027-01', asked: 2000, reply: 'proposed', qty, via: 'email', note: 'line down' } as never, at);
const cut = look([...w0, reply(300)]);
ok('a supplier that can send far less raises one decision', cut.decisions.length === 1 && cut.decisions[0].signals[0].kind === 'supply', JSON.stringify(cut.watched.filter((w) => w.state !== 'in range')));
ok('it quotes the supplier’s own reply', !!cut.decisions[0]?.signals[0].text.includes('300'));
ok('a reply already known when the plan was agreed is not news', look([...w0, reply(300, now - 200 * D)]).decisions.length === 0);

// ---------- the scenarios for the monthly cycle ----------
const sc = decisionScenarios(d);
ok('up to three alternatives, each accepted by the monthly cycle', sc.length === 3 && sc.every((s) => scenarioProblem(s) === null), sc.map(scenarioProblem).join());

// ---------- the false alarm rate, measured ----------
// Months where nothing changed: each item's year of history and its next month come from one unchanged process, with
// week-to-week noise from calm to heavy; the plan is the app's own forecast. A desk of 12 items looks each week.
const CELLS = 12;
const TRIALS = 60;
let falseMonths = 0;
const caught: Record<number, number> = { 1.2: 0, 1.5: 0, 1.8: 0 };
let checks = 0;
const from = Date.parse('2025-09-01T00:00:00Z');
const at = (w: number) => new Date(from + w * 7 * D).toISOString().slice(0, 10);
const HIST_W = 60;
for (let t = 0; t < TRIALS; t++) {
  const r = rng(1000 + t);
  const g = () => (r() + r() + r() + r() + r() + r() - 3) * Math.SQRT2; // near normal, sd 1
  const make = (times: number): SalesRow[] => {
    const rows: SalesRow[] = [];
    for (let c = 0; c < CELLS; c++) {
      const base = 40 + 300 * r();
      const noise = 0.05 + 0.3 * (c / CELLS);
      for (let w = 0; w < HIST_W + 4; w++) rows.push({ sku: `I${c}`, customer: 'C', site: 'S', date: at(w), qty: Math.max(0, Math.round(base * (1 + noise * g()) * (c === 2 && w >= HIST_W ? times : 1))) });
    }
    return rows;
  };
  const alarms = (rows: SalesRow[]) => {
    const cutD = at(HIST_W);
    const past = importEvents(rows.filter((x) => x.date < cutD), 'test', false).map((x) => ev(x.event, from));
    const h = buildHistory(projectDemand(past), 'week', from + HIST_W * 7 * D);
    const runEv = runEvents(h, forecastAll(h.series.map((s) => ({ key: s.key, y: s.y })), 'week'), false, 1).map((x) => ev(x.event, from + HIST_W * 7 * D));
    const hit = new Set<string>();
    for (let k = 2; k <= 4; k++) {
      const nowT = from + (HIST_W + k) * 7 * D;
      const more = importEvents(rows.filter((x) => x.date >= cutD && x.date < at(HIST_W + k)), 'test', false).map((x) => ev(x.event, nowT));
      // any signal counts, decision or not: the bar is on the check, before cost is looked at
      for (const w of planningDesk([...past, ...runEv, ...more], nowT).watched) {
        checks++;
        if (w.state === 'decision' || w.state === 'left its range, no decision needed') hit.add(w.sku);
      }
    }
    return hit;
  };
  if (alarms(make(1)).size) falseMonths++;
  for (const k of [1.2, 1.5, 1.8]) if (alarms(make(k)).has('I2')) caught[k]++;
}
ok(`nothing changed: a false alarm in ${falseMonths} of ${TRIALS} months (${checks} checks)`, falseMonths / TRIALS <= 0.1, `${falseMonths}/${TRIALS}`);
ok(`a jump in a fairly calm item is caught: ${Object.entries(caught).map(([k, v]) => `${Math.round((+k - 1) * 100)}% in ${v}`).join(', ')} of ${TRIALS} months`, caught[1.8] / TRIALS >= 0.95 && caught[1.5] / TRIALS >= 0.75, JSON.stringify(caught));

// the sandbox's own practice history, a month closing at each of twelve dates: seasonal and intermittent items too. There
// the forecast itself sometimes misses a season, so an alarm is false only when the level the history is drawn from,
// without its noise, is within 15% of the plan
const level = (sku: string, site: string, week: number, i: number) => {
  const wk = ((new Date(week).getUTCMonth() * 52) / 12 + new Date(week).getUTCDate() / 7) % 52;
  return PRACTICE_SERIES.filter((q) => q.sku === sku && q.site === site).reduce((a, q) => a + q.base * (q.intermittent ?? 1) * (1 + q.trend * i) * (1 + q.season * Math.cos((2 * Math.PI * (wk - q.peak)) / 52)), 0);
};
let practiceFalse = 0;
let practiceTrue = 0;
let practiceMissed = 0;
for (let m = 0; m < 12; m++) {
  const t = Date.UTC(2026, 3 + m, 20, 4);
  for (const q of look(practice('wobble', t), t).decisions) {
    const w = q.weeks.slice(-4);
    const truth = w.reduce((a, z, i) => a + level(q.sku, q.site, Date.parse(z.week), PRACTICE_WEEKS + i), 0);
    const off = truth / w.reduce((a, z) => a + z.plan, 0) - 1;
    if (Math.abs(off) < 0.15) practiceFalse++;
    else practiceTrue++;
  }
  if (!look(practice('jump', t), t).decisions.some((q) => q.sku === PRACTICE_JUMP.sku && q.site === PRACTICE_JUMP.site)) practiceMissed++;
}
ok(`practice months with nothing changed: ${practiceFalse} false alarms in 12, and ${practiceTrue} where the plan really had missed the season`, practiceFalse === 0);
ok(`practice jumps of 70% are caught, except in ${practiceMissed} of 12 months where the plan’s own range is wide`, practiceMissed <= 4);
done();
