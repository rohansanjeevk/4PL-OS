// ML bench, rates and carrier outlook (#941): weeks without enough prices stay gaps and are never scored, a past
// forecast sees only earlier weeks, the model is used only when it is clearly closer than the closest simple way, and
// on-time shares follow the carrier scorecard's rule.
import { ok, done } from './_ok';
import { judgeRate, MIN_PRICED, rateJob, rateSeries } from '../../src/kernel/mlrate';
import { carrierJob, carrierSeries, judgeCarriers, MIN_LEGS, periodsOf } from '../../src/kernel/mlcarrier';
import { fitSeries, pastDates, weeksAhead } from '../../src/kernel/work/mlseries';
import { practicePrices } from '../../src/kernel/mlratepractice';
import { rateRun, runWatch, watchNews, type WatchData } from '../../src/kernel/mlwatch';
import type { MlEngine } from '../../src/kernel/mlengine';
import { collectPrices, type PricePoint } from '../../src/kernel/ownindex';
import { projectRfqs } from '../../src/kernel/rfq';
import { scoreCarriers, DEFAULT_WEIGHTS } from '../../src/kernel/carrierscore';
import { weekStart, WEEK } from '../../src/kernel/allocation';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import type { ShipmentState } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 2, 9); // a Wednesday
const thisWeek = weekStart(now);

// ---- weekly prices ----
const evs = practicePrices(now);
ok('the same week gives the same practice prices', JSON.stringify(evs) === JSON.stringify(practicePrices(now + 3600_000)));
ok('practice prices are simulated and in the past', evs.every((e) => e.source === 'sim' && e.recordedAt < now) && new Set(evs.map((e) => e.id)).size === evs.length);
const prices = collectPrices({ rfqs: projectRfqs(evs).values(), loads: [], invoices: [], shipments: new Map() });
const [level, rising] = rateSeries(prices, now).sort((a, b) => (a.to < b.to ? -1 : 1));
ok('two lanes, both long enough', !level.short && !rising.short && rising.to === 'GGN');
ok('the last week used is the one before this one', rising.start + rising.y.length * WEEK === thisWeek);
const at = (w: number) => thisWeek - w * WEEK;
const cut = prices.filter((p) => !(p.to === 'GGN' && weekStart(p.at) === at(3)));
const thin = prices.filter((p) => !(p.to === 'GGN' && weekStart(p.at) === at(3) && p.carrier !== 'TCI'));
const gap = (ps: PricePoint[]) => rateSeries(ps, now).find((s) => s.to === 'GGN')!;
ok('a week with no price, or too few, is a gap', gap(cut).y.at(-3) === null && gap(thin).y.at(-3) === null && gap(thin).y.at(-2) !== null);
ok('kinds of price are never mixed', rateSeries([...prices, ...prices.map((p) => ({ ...p, series: 'quote' as const, inr: p.inr * 9 }))], now).length === 4 && gap([...prices, ...prices.map((p) => ({ ...p, series: 'quote' as const, inr: p.inr * 9 }))]).y.at(-1) === rising.y.at(-1));
ok('few weeks say so', !!gap(prices.filter((p) => p.at > at(MIN_PRICED - 1))).short);
ok('old prices say so', /too long/.test(gap(prices.filter((p) => p.at < at(7))).short ?? ''));

// ---- the forecast ----
const [fr, fl, again] = await fitSeries([rateJob(rising), rateJob(level), rateJob(rising)]);
ok('the same prices give the same forecast', JSON.stringify(fr) === JSON.stringify(again));
ok('three ways, 4 weeks ahead, from 12 past dates', fr.ways.length === 3 && fr.ways.every((w) => w.ahead.length === 4 && w.past.length === 12));
const last = fr.ways[0].past.at(-1)!;
ok('a past forecast leaves the same gap as today’s', weeksAhead(last.at)[0] === last.at + 1 && weeksAhead(last.at)[3] === rising.y.length - 1);
ok('the simple way is the latest price before the date', last.mid[0] === rising.y[last.at - 1]);
const [later] = await fitSeries([{ ...rateJob(rising), y: rising.y.map((v, i) => (i >= last.at ? 1 : v)) }]);
ok('a past forecast does not see later weeks', JSON.stringify(later.ways.map((w) => w.past.at(-1))) === JSON.stringify(fr.ways.map((w) => w.past.at(-1))));
const cr = judgeRate(rising, fr);
const cl = judgeRate(level, fl);
ok('a steady rise is followed, and the model is used', cr.change.verdict === 'better' && cr.used.way === 'ets', JSON.stringify(cr.scores));
ok('on a level lane the simple way is used', cl.change.verdict !== 'better' && cl.used.way !== 'ets', cl.change.verdict);
ok('the model is judged against the closest simple way', [cr, cl].every((c) => c.scores.filter((s) => s.way !== 'ets').every((s) => c.simple.miss.value! <= s.miss.value!)));
ok('each week sits inside its range', [cr, cl].every((c) => c.ahead.every((w) => w.lo <= w.mid && w.mid <= w.hi)));
const g = gap(cut);
const cg = judgeRate(g, (await fitSeries([rateJob(g)]))[0]);
ok('a gap is not scored as a price of nothing', cg.scores.every((s) => s.miss.value! < 0.2));
ok('dates with nothing to check are skipped', pastDates([...Array(12).fill(5), ...Array(6).fill(null)] as (number | null)[], 1).join() === '8,9,10');

// ---- a rate as a watch ----
const engine = { series: fitSeries } as unknown as MlEngine;
const data = { ships: new Map(), invoices: [], now, prices: () => prices, required: () => undefined, project: () => undefined } as WatchData;
const w = await runWatch({ q: 'rate', of: rising.key }, data, engine, 1);
ok('a watch gives the answer the screen gave', 'run' in w && JSON.stringify(w.run) === JSON.stringify(rateRun(rising, cr)));
ok('a lane with no prices says so', 'short' in (await runWatch({ q: 'rate', of: 'bid§road|A|B§kg' }, data, engine, 1)));
ok('a week without enough prices is not counted as finished', 'run' in w && watchNews(w.run.seen, w.run, () => undefined).volume!.finished === 0);

// ---- carriers ----
const ships = Array.from({ length: 900 }, (_, i) => {
  const { id, plan, createdAt } = makePlan(i, 14, now, 200);
  const c = creationEvent(id, plan, createdAt);
  return project([c, ...dueEvents(project([c], now).get(id)!, new Set(), now)], now).get(id)!;
});
const all = carrierSeries(ships, now);
const use = all.filter((s) => !s.short);
ok('carriers with little history are left out, and say why', use.length > 2 && use.every((s) => s.legs >= MIN_LEGS) && !!carrierSeries(ships.slice(0, 60), now)[0].short);
const from = use[0].thisWeek - 8 * WEEK;
const card = scoreCarriers({ ships, invoices: [], tenders: [], from, to: thisWeek, weights: DEFAULT_WEIGHTS });
ok('the last 8 weeks match the carrier scorecard', use.every((s) => { const p = card.find((c) => c.partyId === s.partyId)?.parts.onTime; return !p || (p.k === s.recent.k && p.n === s.recent.n); }));
const fits = await fitSeries(use.map(carrierJob));
const cc = judgeCarriers(use, fits)!;
ok('every carrier gets a share between 0 and 1, inside its range', cc.ahead.length === use.length && cc.ahead.every((a) => a.lo >= 0 && a.hi <= 1 && a.lo <= a.mid && a.mid <= a.hi));
ok('every scored period had enough legs', cc.made > 8 && cc.made <= periodsOf(use));
ok('the model is used only when clearly better', (cc.used.way === 'ets') === (cc.change.verdict === 'better'));
ok('no carriers, no outlook', judgeCarriers([], []) === null && carrierSeries([] as ShipmentState[], now).length === 0);
done();
