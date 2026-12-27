// The ML bench's watches (#937): questions a person keeps running. What a watch is and what counts as new is
// kernel/mlwatch.ts. They are worked out when the bench opens, one after another, and only while the app is open.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { mlEngine } from '@/kernel/mlengine';
import { INVOICE_FOUND, RATE_MISS, RISK_FOUND, VOLUME_MISS } from '@/kernel/metrics';
import { requiredDates } from '@/kernel/mlrisk';
import { volumeSeries } from '@/kernel/mlvolume';
import { rateSeries } from '@/kernel/mlrate';
import { collectPrices } from '@/kernel/ownindex';
import { money } from '@/kernel/audit';
import { WEEK } from '@/kernel/allocation';
import { MAX_WATCHES, projectWatches, runWatch, watchKey, watchNews, type Watch, type WatchNews, type WatchRecipe, type WatchRun } from '@/kernel/mlwatch';
import { project } from '@/kernel/projector';
import { CLIENT, MODE_LABEL } from '@/kernel/ref';
import type { Mode, ShipmentState } from '@/kernel/types';
import { Btn } from './bits';
import { day } from './format';
import { useUi } from './Shell';
import { ML_SEED, rateName, seriesName } from './mlbits';

type Kernel = ReturnType<typeof useKernel>;
type Answer = { run: WatchRun; news: WatchNews } | { short: string } | { failed: string };
const NEW_SHOWN = 5;

export function watchName(r: WatchRecipe): string {
  if (r.q === 'invoice') return 'Unusual carrier invoices';
  if (r.q === 'volume') return `Shipment volume: ${seriesName(r.kind, r.of)}`;
  if (r.q === 'rate') return `Carrier rate: ${rateName(r.of)}`;
  const scope = [r.client && (CLIENT[r.client]?.short ?? r.client), r.mode && (MODE_LABEL[r.mode as Mode] ?? r.mode).toLowerCase()].filter(Boolean).join(', ');
  return `Late shipments due within ${r.lead === 7 ? 'a week' : r.lead === 1 ? '1 day' : `${r.lead} days`}${scope ? `: ${scope}` : ''}`;
}
const keep = (k: Kernel, recipe: WatchRecipe, run: WatchRun) => {
  const key = watchKey(recipe);
  return k.record({ type: 'ML_WATCH_KEPT', key, recipe, way: run.way, score: run.score, seen: run.seen }, 'mlwatch', `${key}:${Date.now()}`);
};
const useMine = (k: Kernel) => useMemo(() => projectWatches(k.events, k.me), [k.events, k.me]);

/** Each kept question worked out on today's data. Held by the bench, so moving between steps does not train again. */
export function useWatches(ships: Map<string, ShipmentState>) {
  const k = useKernel();
  const list = useMine(k);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [again, setAgain] = useState(0);
  const [doneAt, setDoneAt] = useState<number | null>(null);
  const latest = useRef({ k, ships, list });
  latest.current = { k, ships, list };
  const have = useRef({ gen: '', keys: new Set<string>() });
  const keys = list.map((w) => w.key).join('\n');
  const gen = `${k.workspace}|${k.me}|${again}`; // another workspace or person starts from nothing

  useEffect(() => {
    let off = false;
    if (have.current.gen !== gen) {
      have.current = { gen, keys: new Set() };
      setAnswers({});
    }
    void (async () => {
      for (const key of keys ? keys.split('\n') : []) {
        if (have.current.keys.has(key)) continue;
        await new Promise((r) => setTimeout(r, 50)); // let the screen paint first
        const { k: kn, ships: sh, list: ws } = latest.current;
        const w = ws.find((x) => x.key === key);
        if (off || !w) continue;
        let a: Answer;
        try {
          const now = kn.now;
          const required = requiredDates(kn.loads.values(), kn.orders);
          const prices = () => collectPrices({ rfqs: kn.rfqs.values(), loads: kn.loads.values(), invoices: kn.invoices, shipments: sh });
          const r = await runWatch(w.recipe, { ships: sh, prices, invoices: [...kn.invoices], now, required: (id) => required.get(id), project: (evs, asOf) => [...project(evs, now, asOf).values()][0] }, mlEngine(), ML_SEED[w.recipe.q]);
          if ('short' in r) a = r;
          else {
            const rec = w.recipe;
            const v = rec.q === 'volume' ? volumeSeries(sh.values(), rec.kind, now).find((x) => x.key === rec.of) : undefined;
            const p = rec.q === 'rate' ? rateSeries(prices(), now).find((x) => x.key === rec.of) : undefined;
            const s = v ? { from: v.from, thisWeek: v.thisWeek, y: v.y } : p && { from: p.start, thisWeek: p.thisWeek, y: p.y };
            // a week without enough prices has no actual to check against
            a = { run: r.run, news: watchNews(w.seen, r.run, (week) => (s && week < s.thisWeek ? (s.y[Math.round((week - s.from) / WEEK)] ?? undefined) : undefined)) };
          }
        } catch (e) {
          a = { failed: e instanceof Error ? e.message : 'unknown error' };
        }
        if (off) return;
        have.current.keys.add(key);
        setAnswers((x) => ({ ...x, [key]: a }));
        setDoneAt(Date.now());
      }
    })();
    return () => void (off = true);
  }, [keys, gen]);

  return {
    list,
    answers,
    doneAt,
    refresh: () => setAgain((n) => n + 1),
    seen: async (w: Watch, run: WatchRun) => {
      await keep(k, w.recipe, run);
      setAnswers((x) => ({ ...x, [w.key]: { run, news: watchNews(run.seen, run) } }));
    },
    stop: async (w: Watch) => {
      await k.record({ type: 'ML_WATCH_STOPPED', key: w.key }, 'mlwatch', `${w.key}:${Date.now()}`);
      have.current.keys.delete(w.key);
      setAnswers(({ [w.key]: _, ...rest }) => rest);
    },
  };
}

const n0 = (v: number) => Math.round(v).toLocaleString('en-IN');
function now_(w: Watch, r: WatchRun): string {
  if ('weeks' in r.seen && w.recipe.q === 'rate') return `About ${money(r.seen.weeks.reduce((a, x) => a + x.mid, 0) / Math.max(1, r.seen.weeks.length), 'INR')} over the 4 weeks after this one`;
  if ('weeks' in r.seen) return `About ${n0(r.seen.weeks.reduce((a, x) => a + x.mid, 0) / Math.max(1, r.seen.weeks.length))} shipments a week over the 4 weeks after this one`;
  const n = r.flagged.length;
  return w.recipe.q === 'risk' ? `${n || 'No'} shipment${n === 1 ? '' : 's'} at high risk` : `${n || 'No'} open invoice${n === 1 ? '' : 's'} standing out`;
}
function scoreText(w: Watch, r: WatchRun): string {
  if (w.recipe.q === 'volume') return `From ${r.way}. Past forecasts were off by ${VOLUME_MISS.format(r.score.value)} shipments a week on average.`;
  if (w.recipe.q === 'rate') return `From ${r.way}. Past forecasts were off by ${RATE_MISS.format(r.score.value)} of the price on average.`;
  const share = (w.recipe.q === 'risk' ? RISK_FOUND : INVOICE_FOUND).format(r.score.value);
  return `Ranked by ${r.way}. In the past check, ${share} of the top fifth ${w.recipe.q === 'risk' ? 'were late' : 'had something found'}.`;
}

export function Watches({ w: { list, answers, doneAt, refresh, seen, stop }, open }: { w: ReturnType<typeof useWatches>; open: (r: WatchRecipe) => void }) {
  const k = useKernel();
  const ui = useUi();
  const [note, setNote] = useState<string | null>(null);
  if (!list.length) return null;
  const act = (f: () => Promise<void>) => {
    setNote(null);
    f().catch((e) => setNote(e instanceof Error ? e.message : 'That could not be saved.'));
  };
  const busy = list.some((w) => !answers[w.key]);
  return (
    <section aria-labelledby="ml-watches" className="mb-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id="ml-watches" className="text-section font-semibold">
          Your watches
        </h2>
        <span className="text-small text-muted" role="status">
          {busy ? 'Working them out on today’s data…' : doneAt ? `Worked out at ${new Date(doneAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''}
        </span>
        <Btn disabled={busy} onClick={refresh}>
          Check again
        </Btn>
      </div>
      <p className="text-muted">They are checked when you open the bench, and only while the app is open. Nobody is alerted.</p>
      <ul aria-label="Your watches" className="mt-2 divide-y divide-line2 rounded-card border border-line bg-raise">
        {list.map((w) => {
          const a = answers[w.key];
          const ok = a && 'run' in a ? a : null;
          const v = ok?.news.volume;
          return (
            <li key={w.key} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1 basis-[320px]">
                <div className="font-medium">{watchName(w.recipe)}</div>
                {!a && <div className="text-muted">Working it out…</div>}
                {a && 'short' in a && <div className="text-muted">Not enough history just now: {a.short}</div>}
                {a && 'failed' in a && <div className="text-amber">It could not be worked out: {a.failed}</div>}
                {ok && (
                  <>
                    <div>{now_(w, ok.run)}.</div>
                    {ok.news.fresh.length > 0 && (
                      <div>
                        <b>{ok.news.fresh.length} new</b> since {day(w.at)}:{' '}
                        {ok.news.fresh.slice(0, NEW_SHOWN).map((f, i) => (
                          <span key={f.id} className="tnum">
                            {i > 0 && ', '}
                            {w.recipe.q === 'risk' ? (
                              <button type="button" className="font-medium text-ai hover:underline" onClick={() => ui.select(f.id)}>
                                {f.label}
                              </button>
                            ) : (
                              f.label
                            )}
                          </span>
                        ))}
                        {ok.news.fresh.length > NEW_SHOWN && ` and ${ok.news.fresh.length - NEW_SHOWN} more`}
                      </div>
                    )}
                    {ok.news.gone > 0 && (
                      <div>
                        {ok.news.gone} no longer on the list since {day(w.at)}.
                      </div>
                    )}
                    {v && Math.round(v.was) !== Math.round(v.now) && (
                      <div>
                        <b>Changed</b> from about {w.recipe.q === 'rate' ? money(v.was, 'INR') : `${n0(v.was)} a week`} on {day(w.at)}.
                      </div>
                    )}
                    {v && v.finished > 0 && (
                      <div>
                        {v.inside} of the {v.finished} forecast week{v.finished === 1 ? '' : 's'} finished since {day(w.at)} fell in the range.
                      </div>
                    )}
                    {!ok.news.any && <div className="text-muted">Nothing new since {day(w.at)}.</div>}
                    <div className="text-small text-muted">
                      {scoreText(w, ok.run)}
                      {ok.run.way !== w.way && ` Until now it used ${w.way}.`}
                      {!ok.run.worth && ' That is no better than picking at random, so do not lean on it.'}
                    </div>
                  </>
                )}
              </div>
              <div className="flex flex-wrap gap-1">
                {ok?.news.any && (
                  <Btn kind="line" disabled={!k.canWrite} onClick={() => act(() => seen(w, ok.run))}>
                    Mark as seen
                  </Btn>
                )}
                <Btn onClick={() => open(w.recipe)}>Open</Btn>
                <Btn disabled={!k.canWrite} onClick={() => act(() => stop(w))}>
                  Stop
                </Btn>
              </div>
            </li>
          );
        })}
      </ul>
      {note && (
        <p role="status" className="mt-2 text-amber">
          {note}
        </p>
      )}
    </section>
  );
}

/** Offered beside a result: keep this question running. */
export function KeepWatch({ recipe, run }: { recipe: WatchRecipe; run: WatchRun }) {
  const k = useKernel();
  const mine = useMine(k);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const kept = mine.some((w) => w.key === watchKey(recipe));
  const full = mine.length >= MAX_WATCHES;
  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      await keep(k, recipe, run);
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'The watch could not be kept.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label="Keep it running" className="mt-5 border-t border-line pt-4">
      <h2 className="text-section font-semibold">Keep it running</h2>
      {kept ? (
        <p role="status">Kept as a watch. You will find it on the bench’s first step, checked again on that day’s data.</p>
      ) : !run.worth ? (
        <p className="text-muted">Not offered as a watch: in the past check, ranking by {run.way} did no better than picking at random.</p>
      ) : (
        <>
          <p className="text-muted">
            A watch asks this again each time you open the bench and says what is new. It {recipe.q === 'volume' || recipe.q === 'rate' ? 'forecasts from' : 'ranks by'} {run.way}
            {run.model ? '' : ', because the trained model was not clearly better'}.
          </p>
          <div className="mt-2">
            <Btn kind="line" disabled={busy || full || !k.canWrite} onClick={save}>
              {busy ? 'Keeping…' : 'Keep as a watch'}
            </Btn>
            {full && <span className="ml-2 text-muted">You have {MAX_WATCHES} watches, the most at once. Stop one first.</span>}
          </div>
        </>
      )}
      {note && (
        <p role="status" className="mt-2 text-amber">
          {note}
        </p>
      )}
    </section>
  );
}
