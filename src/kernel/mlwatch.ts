// ML bench, watches (#937): a question a person keeps running. The log holds the question, how it scored and what it
// said when last seen; never the model, which is trained again from today's data each time the bench opens.
//
//   whose          the person's own, like saved views: the event's actor owns it
//   way used       whatever today's past check supports. For late shipments the model only when change() calls it
//                  better, otherwise the delay already showing; volume, invoices and rates as their own screens choose
//   worth keeping  only when the way used puts more late shipments, or invoices with something found, at the top than
//                  their share of all. A forecast always has the plain average to fall back on
//   what is new    today's answer against the one last marked as seen
import type { MlEngine } from './mlengine';
import type { FamilyId } from './eventfamily';
import type { InvoiceState } from './audit';
import type { ShipmentState } from './types';
import { judgeRate, rateJob, rateSeries, RATE_WAY, type RateCheck, type RateSeries } from './mlrate';
import type { PricePoint } from './ownindex';
import { WEEK } from './allocation';
import { buildInvoices, judgeInvoices, standouts, type InvoiceCheck, type Standout } from './mlinvoice';
import { bandOf, buildRisk, judgeRisk, riskJob, type RiskArgs, type RiskCheck, type RiskTable } from './mlrisk';
import { judgeVolume, METHOD_TEXT, volumeSeries, type VolumeCheck, type VolumeKind, type VolumeSeries } from './mlvolume';
import type { RiskFit } from './work/mlforest';

export type WatchRecipe = { q: 'risk'; lead: number; client?: string; mode?: string } | { q: 'volume'; kind: VolumeKind; of: string } | { q: 'invoice' } | { q: 'rate'; of: string };
export interface WeekSeen {
  from: number; // the Monday
  mid: number;
  lo: number;
  hi: number;
}
/** What a watch said: the shipments or invoices it pointed at, or the weeks it forecast. */
export type Seen = { ids: string[] } | { weeks: WeekSeen[] };
export type MlWatchEvent =
  | { type: 'ML_WATCH_KEPT'; key: string; recipe: WatchRecipe; way: string; score: { value: number; n: number }; seen: Seen }
  | { type: 'ML_WATCH_STOPPED'; key: string };

/** Security-pack family of each MlWatchEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const ML_WATCH_EVENT_FAMILY: Record<MlWatchEvent['type'], FamilyId> = {
  ML_WATCH_KEPT: 'workspace',
  ML_WATCH_STOPPED: 'workspace',
};

/** each one is trained again whenever the bench opens, so there is a limit */
export const MAX_WATCHES = 6;
const MAX_IDS = 500;
export interface Watch {
  key: string;
  recipe: WatchRecipe;
  way: string;
  score: { value: number; n: number };
  seen: Seen;
  /** when it was last marked as seen, or kept */
  at: number;
}
export const watchKey = (r: WatchRecipe): string => (r.q === 'risk' ? `risk|${r.lead}|${r.client ?? ''}|${r.mode ?? ''}` : r.q === 'volume' ? `volume|${r.kind}|${r.of}` : r.q === 'rate' ? `rate|${r.of}` : 'invoice');

/** A person's watches, oldest first. Keeping the same question again replaces what was seen, not its place. */
export function projectWatches(events: { type: string; recordedAt: number; actor: string }[], owner: string): Watch[] {
  const m = new Map<string, Watch>();
  for (const e0 of events) {
    if (e0.actor !== owner) continue;
    const e = e0 as typeof e0 & MlWatchEvent;
    if (e.type === 'ML_WATCH_STOPPED') m.delete(e.key);
    else if (e.type === 'ML_WATCH_KEPT' && e.recipe) m.set(e.key, { key: e.key, recipe: e.recipe, way: e.way, score: e.score, seen: e.seen, at: e.recordedAt });
  }
  return [...m.values()];
}

/** Today's answer to a kept question. */
export interface WatchRun {
  /** the way used, as it follows "ranked by" or "forecast from" */
  way: string;
  model: boolean;
  worth: boolean;
  /** the past check of the way used: a share, or an average miss for a forecast */
  score: { value: number; n: number };
  seen: Seen;
  /** what it points at, most pressing first */
  flagged: { id: string; label: string }[];
}
export function riskRun(t: RiskTable, fit: RiskFit, c: RiskCheck): WatchRun {
  const model = c.change.verdict === 'better';
  const s = model ? c.model : c.simple;
  const flagged = t.open
    .map((o, i) => ({ o, score: model ? fit.open[i] : o.simple, high: model ? bandOf(c, fit.open[i]) === 'high' : o.simple >= c.simpleLeast }))
    .filter((x) => x.high)
    .sort((a, b) => b.score - a.score || (a.o.sid < b.o.sid ? -1 : 1))
    .map(({ o }) => ({ id: o.sid, label: o.ref }));
  return { way: model ? 'the trained model' : 'the delay already showing', model, worth: s.n > 0 && s.late / s.n > c.testedLate / c.tested, score: { value: s.n ? s.late / s.n : 0, n: s.n }, seen: { ids: flagged.slice(0, MAX_IDS).map((f) => f.id) }, flagged };
}
export function volumeRun(s: VolumeSeries, c: VolumeCheck): WatchRun {
  const weeks = c.best.ahead.map((w, i) => ({ from: s.thisWeek + (i + 1) * WEEK, mid: w.mid, lo: w.lo, hi: w.hi }));
  return { way: METHOD_TEXT[c.best.method].plain, model: c.best.method === 'ets', worth: true, score: { value: c.best.miss.value!, n: c.made }, seen: { weeks }, flagged: [] };
}
export function rateRun(s: RateSeries, c: RateCheck): WatchRun {
  const weeks = c.ahead.map((w, i) => ({ from: s.thisWeek + (i + 1) * WEEK, ...w }));
  return { way: RATE_WAY[c.used.way].plain, model: c.used.way === 'ets', worth: true, score: { value: c.used.miss.value!, n: c.made }, seen: { weeks }, flagged: [] };
}
export function invoiceRun(list: Standout[], c: InvoiceCheck): WatchRun {
  const s = c[c.used];
  const flagged = list.map(({ row }) => ({ id: row.id, label: row.number }));
  return { way: c.used === 'model' ? 'the trained model' : 'how far each bill is above its peers', model: c.used === 'model', worth: s.n > 0 && s.found / s.n > c.found / c.tested, score: { value: s.n ? s.found / s.n : 0, n: s.n }, seen: { ids: flagged.slice(0, MAX_IDS).map((f) => f.id) }, flagged };
}

export interface WatchData {
  ships: Map<string, ShipmentState>;
  invoices: InvoiceState[];
  /** every price on the team's lanes (ownindex.ts); called only for a rate */
  prices?: () => PricePoint[];
  now: number;
  required: RiskArgs['required'];
  project: RiskArgs['project'];
}
/** Train a kept question again on today's data. `short` says why it cannot be answered today. */
export async function runWatch(r: WatchRecipe, d: WatchData, engine: MlEngine, seed: number): Promise<{ run: WatchRun } | { short: string }> {
  if (r.q === 'risk') {
    const t = buildRisk({ ships: d.ships.values(), now: d.now, leadD: r.lead, scope: { client: r.client, mode: r.mode }, required: d.required, project: d.project });
    if (t.short) return { short: t.short };
    const fit = await engine.risk(riskJob(t, seed));
    return { run: riskRun(t, fit, judgeRisk(t, fit, d.ships)) };
  }
  if (r.q === 'volume') {
    const s = volumeSeries(d.ships.values(), r.kind, d.now).find((x) => x.key === r.of);
    if (!s || s.short) return { short: s?.short ?? 'No shipments to count any more.' };
    return { run: volumeRun(s, judgeVolume(await engine.volume(s.y))) };
  }
  if (r.q === 'rate') {
    const s = rateSeries(d.prices?.() ?? [], d.now).find((x) => x.key === r.of);
    if (!s || s.short) return { short: s?.short ?? 'No prices on this lane any more.' };
    return { run: rateRun(s, judgeRate(s, (await engine.series([rateJob(s)]))[0])) };
  }
  const t = buildInvoices(d.invoices, d.ships);
  if (t.short) return { short: t.short };
  const fit = await engine.unusual(t.rows.map((x) => x.x), seed);
  const c = judgeInvoices(t, fit);
  return { run: invoiceRun(standouts(t, fit, c.used), c) };
}

const mean = (ws: WeekSeen[]) => (ws.length ? ws.reduce((a, w) => a + w.mid, 0) / ws.length : 0);
export interface WatchNews {
  /** pointed at now and not when last seen */
  fresh: { id: string; label: string }[];
  /** pointed at when last seen and not now */
  gone: number;
  /** for a forecast: shipments a week then and now, and how the weeks finished since then turned out */
  volume?: { was: number; now: number; finished: number; inside: number };
  any: boolean;
}
/** What changed since the watch was last marked as seen. `actual` counts a finished week, or undefined while it is open. */
export function watchNews(seen: Seen, run: WatchRun, actual: (week: number) => number | undefined = () => undefined): WatchNews {
  if ('weeks' in seen) {
    const now = 'weeks' in run.seen ? mean(run.seen.weeks) : 0;
    const was = mean(seen.weeks);
    const done = seen.weeks.flatMap((w) => {
      const n = actual(w.from);
      return n === undefined ? [] : [n >= w.lo && n <= w.hi];
    });
    return { fresh: [], gone: 0, volume: { was, now, finished: done.length, inside: done.filter(Boolean).length }, any: done.length > 0 || Math.round(was) !== Math.round(now) };
  }
  const before = new Set(seen.ids);
  const nowIds = new Set(run.flagged.map((f) => f.id));
  const fresh = run.flagged.filter((f) => !before.has(f.id));
  const gone = seen.ids.filter((id) => !nowIds.has(id)).length;
  return { fresh, gone, any: fresh.length > 0 || gone > 0 };
}
