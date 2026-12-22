// ML bench watches (#937): a watch belongs to the person who kept it, holds the question and never the model, uses the
// model only when it earned its place, and says only what changed since it was last seen.
import { ok, done } from './_ok';
import { MAX_WATCHES, projectWatches, riskRun, runWatch, volumeRun, watchKey, watchNews, type WatchRecipe, type WatchRun } from '../../src/kernel/mlwatch';
import { buildRisk, judgeRisk, requiredDates, riskJob } from '../../src/kernel/mlrisk';
import { judgeVolume, volumeSeries } from '../../src/kernel/mlvolume';
import { WEEK } from '../../src/kernel/allocation';
import { roleFor } from '../../src/kernel/roles';
import { fitRisk } from '../../src/kernel/work/mlforest';
import { fitVolume } from '../../src/kernel/work/mlets';
import { fitSeries } from '../../src/kernel/work/mlseries';
import { fitUnusual } from '../../src/kernel/work/mliforest';
import type { MlEngine } from '../../src/kernel/mlengine';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import type { KernelEvent } from '../../src/kernel/types';

// ---- the log ----
const risk: WatchRecipe = { q: 'risk', lead: 7 };
const base = { way: 'the trained model', score: { value: 0.5, n: 20 } };
const kept = (r: WatchRecipe, actor: string, at: number, ids: string[]) => ({ type: 'ML_WATCH_KEPT', key: watchKey(r), recipe: r, ...base, seen: { ids }, recordedAt: at, actor });
const log = [kept(risk, 'a', 1, ['x']), kept({ q: 'invoice' }, 'a', 2, []), kept(risk, 'b', 3, ['z']), kept(risk, 'a', 4, ['x', 'y'])];
const mine = projectWatches(log, 'a');
ok('a person sees only their own watches', mine.length === 2 && projectWatches(log, 'b').length === 1 && projectWatches(log, 'c').length === 0);
ok('keeping it again replaces what was seen and keeps its place', mine[0].key === watchKey(risk) && mine[0].at === 4 && JSON.stringify(mine[0].seen) === '{"ids":["x","y"]}');
const stop = { type: 'ML_WATCH_STOPPED', key: watchKey(risk), recordedAt: 5, actor: 'b' };
ok('nobody can stop another person’s watch', projectWatches([...log, stop], 'a').length === 2 && projectWatches([...log, stop], 'b').length === 0);
ok('different settings are different watches', new Set([risk, { q: 'risk', lead: 3 }, { q: 'risk', lead: 7, mode: 'air' }, { q: 'volume', kind: 'site', of: 'x' }, { q: 'volume', kind: 'client', of: 'x' }, { q: 'invoice' }].map((r) => watchKey(r as WatchRecipe))).size === MAX_WATCHES);
ok('a contributor may keep and stop one', roleFor('ML_WATCH_KEPT') === 'contributor' && roleFor('ML_WATCH_STOPPED') === 'contributor');

// ---- what is new ----
const said = (ids: string[]): WatchRun => ({ ...base, model: true, worth: true, seen: { ids }, flagged: ids.map((id) => ({ id, label: id })) });
const n = watchNews({ ids: ['a', 'b'] }, said(['c', 'a']));
ok('only what was not there before is new', n.fresh.map((f) => f.id).join() === 'c' && n.gone === 1 && n.any);
ok('the same list is no news', !watchNews({ ids: ['a', 'b'] }, said(['b', 'a'])).any);
const wk = (from: number, mid: number) => ({ from, mid, lo: mid - 2, hi: mid + 2 });
const vol = (mid: number): WatchRun => ({ ...said([]), seen: { weeks: [wk(3, mid)] } });
const v = watchNews({ weeks: [wk(1, 10), wk(2, 10)] }, vol(10), (w) => (w === 1 ? 11 : undefined));
ok('a forecast is checked only on weeks that have finished', v.volume!.finished === 1 && v.volume!.inside === 1 && v.any);
ok('a changed level is news, the same one is not', watchNews({ weeks: [wk(1, 10)] }, vol(14)).any && !watchNews({ weeks: [wk(1, 10)] }, vol(10.2)).any);

// ---- worked out again ----
const now = Date.UTC(2026, 11, 1);
const ships = new Map(
  Array.from({ length: 300 }, (_, i) => {
    const { id, plan, createdAt } = makePlan(i, 11, now, 180);
    const c = creationEvent(id, plan, createdAt);
    return [id, project([c, ...dueEvents(project([c], now).get(id)!, new Set(), now)], now).get(id)!] as const;
  }),
);
const engine: MlEngine = { id: 't', label: '', volumeLabel: '', unusualLabel: '', risk: fitRisk, volume: fitVolume, unusual: fitUnusual, series: fitSeries };
const data = { ships, invoices: [], now, required: () => undefined, project: (evs: KernelEvent[], asOf: number) => [...project(evs, now, asOf).values()][0] };
const t = buildRisk({ ships: ships.values(), now, leadD: 7, project: data.project });
const fit = await fitRisk(riskJob(t, 936));
const c = judgeRisk(t, fit, ships);
const again = await runWatch(risk, data, engine, 936);
ok('a watch gives the answer the screen gave', 'run' in again && JSON.stringify(again.run) === JSON.stringify(riskRun(t, fit, c)));
const better = riskRun(t, fit, { ...c, change: { ...c.change, verdict: 'better' } });
const unclear = riskRun(t, fit, { ...c, change: { ...c.change, verdict: 'unclear' } });
ok('the model is used only when it is clearly better', better.model && !unclear.model && unclear.way === 'the delay already showing');
const delay = new Map(t.open.map((o) => [o.sid, o.simple]));
ok('the simple rule never points at a shipment with no delay showing', unclear.flagged.every((f) => delay.get(f.id)! > 0));
ok('no better than chance is not worth keeping', !riskRun(t, fit, { ...c, simple: { ...c.simple, late: 0 } }).worth);
const s = volumeSeries(ships.values(), 'client', now)[0];
const vr = volumeRun(s, judgeVolume(await fitVolume(s.y)));
ok('a forecast is kept by the Monday of each week', 'weeks' in vr.seen && vr.seen.weeks.length === 4 && vr.seen.weeks[0].from === s.thisWeek + WEEK);
ok('too little data says so instead of failing', 'short' in (await runWatch({ q: 'invoice' }, data, engine, 1)) && 'short' in (await runWatch({ q: 'volume', kind: 'client', of: 'nobody' }, data, engine, 1)));
ok('what goes in the log is small', JSON.stringify({ ...vr.seen, ...better.seen }).length < 40_000);
ok('the earliest date any order needs it by counts', requiredDates([{ shipmentId: 's', orderIds: ['1', '2', '3'] }, { orderIds: ['1'] }], new Map([['1', { requiredAt: 9 }], ['2', { requiredAt: 5 }], ['3', {}]])).get('s') === 5);
done();
