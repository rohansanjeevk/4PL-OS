// Parts shared by the ML bench's questions (#935): the numbered steps, the practice-history button and small wording.
import { useState } from 'react';
import type { useKernel } from '@/kernel/kernel';
import { WEEK } from '@/kernel/allocation';
import type { Cell, Verdict } from '@/kernel/metrics';
import type { WatchRecipe } from '@/kernel/mlwatch';
import { SERIES_LABEL, unitText, type PriceSeries } from '@/kernel/ownindex';
import type { VolumeKind } from '@/kernel/mlvolume';
import type { Mode } from '@/kernel/types';
import { CLIENT, LOC, MODE_LABEL } from '@/kernel/ref';
import { Btn, cx } from './bits';
import { day } from './format';

export const PRACTICE_N = 400;
export const BAR_MODEL = '#257de0';
export const BAR_SIMPLE = '#f47230';
export const FIELD = 'h-8 rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body';
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
export const ships_ = (n: number) => `${n.toLocaleString('en-IN')} shipment${n === 1 ? '' : 's'}`;
export const DIFFERENCE: Record<Verdict, string> = { better: 'Clearly better', worse: 'Clearly worse', changed: 'Different', unclear: 'No clear difference', few: 'Too few to say', untested: 'Not tested' };

export type Question = 'risk' | 'volume' | 'invoice' | 'rate' | 'carrier';
/** What every question gets: which one is asked, and how to ask another. */
export interface Asked {
  question: Question;
  ask: (q: Question) => void;
  /** the person just switched, so the new screen takes the focus the old one had */
  moved: boolean;
  /** the person's watches, shown on the first step */
  watches: React.ReactNode;
  /** a watch being opened: its settings are the ones chosen */
  start?: WatchRecipe;
}
/** the same data gives the same answer, on the screen and in a watch */
export const ML_SEED: Record<Question, number> = { risk: 936, volume: 938, invoice: 939, rate: 941, carrier: 941 };
export const place = (id: string) => LOC[id]?.name ?? id;
export function seriesName(kind: VolumeKind, key: string): string {
  if (kind === 'client') return CLIENT[key]?.short ?? key;
  if (kind === 'site') return place(key);
  const [m, from, to] = key.split('|');
  return `${place(from)} → ${place(to)}, ${(MODE_LABEL[m as Mode] ?? m).toLowerCase()}`;
}
/** A rate series' key (mlrate.ts rateKey) in words. */
export function rateName(key: string): string {
  const [series, lane, unit] = key.split('§');
  return `${seriesName('lane', lane)}, per ${unitText(unit)} (${SERIES_LABEL[series as PriceSeries].toLowerCase()})`;
}
const QUESTIONS: { id: Question; title: string; body: string }[] = [
  { id: 'risk', title: 'Late shipments', body: 'Which open shipments are likely to arrive late, and why' },
  { id: 'volume', title: 'Shipment volume', body: 'How many shipments to expect on a lane, for a client or into a site' },
  { id: 'invoice', title: 'Unusual invoices', body: 'Which carrier invoices do not look like others for the same lane' },
  { id: 'rate', title: 'Carrier rates', body: 'What a lane is likely to cost per trip, container or kg over the 4 weeks after this one' },
  { id: 'carrier', title: 'Carrier outlook', body: 'What share of each carrier’s legs to expect on time over the same 4 weeks' },
];
export function Questions({ question, ask, moved }: Pick<Asked, 'question' | 'ask' | 'moved'>) {
  return (
    <fieldset className="mt-4">
      <legend className="font-medium">What do you want to predict?</legend>
      <div className="mt-1.5 grid max-w-[960px] gap-2 sm:grid-cols-3">
        {QUESTIONS.map((q) => (
          <label key={q.id} className={cx('flex cursor-pointer items-start gap-2 rounded-card border p-3', q.id === question ? 'border-ink bg-raise' : 'border-line hover:bg-hover')}>
            <input type="radio" name="ml-question" className="mt-1" checked={q.id === question} autoFocus={moved && q.id === question} onChange={() => ask(q.id)} />
            <span>
              <span className="block font-medium">{q.title}</span>
              <span className="block text-muted">{q.body}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Six months of simulated shipments, sandbox only. `after` runs once they are in. */
export function usePractice(k: ReturnType<typeof useKernel>, setNote: (s: string | null) => void, after: () => void) {
  const [adding, setAdding] = useState(false);
  const add = async () => {
    setAdding(true);
    setNote(null);
    try {
      await k.simScale(PRACTICE_N, 180);
      setNote(`${PRACTICE_N} practice shipments added. Look at the data again to use them.`);
      after();
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'The practice history could not be added.');
    } finally {
      setAdding(false);
    }
  };
  const button = (main: boolean, busy: boolean) =>
    k.canSimulate ? (
      <Btn kind={main ? 'solid' : 'line'} disabled={busy || adding || !k.canWrite} onClick={add}>
        {adding ? 'Adding practice history…' : `Add ${PRACTICE_N} practice shipments over 6 months`}
      </Btn>
    ) : null;
  return { adding, button };
}

export function Steps({ steps, at, reach, go }: { steps: readonly string[]; at: number; reach: number; go: (i: number) => void }) {
  return (
    <ol aria-label="Steps" className="flex flex-wrap gap-1 border-b border-line bg-panel px-5 py-2">
      {steps.map((s, i) => (
        <li key={s}>
          <button
            type="button"
            disabled={i > reach}
            aria-current={i === at ? 'step' : undefined}
            onClick={() => go(i)}
            className={cx('inline-flex min-h-7 items-center gap-1.5 rounded-control px-2.5 text-body font-medium', i === at ? 'bg-ink text-bg' : i > reach ? 'text-faint' : 'hover:bg-hover')}
          >
            <span className="tnum">{i + 1}.</span> {s}
          </button>
        </li>
      ))}
    </ol>
  );
}

export const Foot = ({ children }: { children: React.ReactNode }) => <div className="mt-5 flex flex-wrap items-center gap-2">{children}</div>;

/** The average miss of each way of forecasting, closest first. */
export function MissBars({ rows, format }: { rows: { label: string; used: boolean; model: boolean; miss: Cell }[]; format: (v: number) => string }) {
  const top = Math.max(...rows.map((r) => r.miss.value!), 1e-6);
  return (
    <div className="mt-2 grid max-w-[860px] gap-2" role="list" aria-label="Average miss of each way of forecasting">
      {rows.map((r) => (
        <div key={r.label} role="listitem" className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[210px_minmax(0,1fr)_230px] sm:items-center">
          <span>
            {r.label}
            {r.used && <span className="text-muted"> (used)</span>}
          </span>
          <span className="h-3.5 rounded-label bg-sel">
            <span className="block h-full rounded-label" style={{ width: `${(r.miss.value! / top) * 100}%`, background: r.model ? BAR_MODEL : BAR_SIMPLE }} />
          </span>
          <span className="tnum sm:text-right">
            <b>{format(r.miss.value!)}</b> (likely {format(r.miss.lo!)} to {format(r.miss.hi!)})
          </span>
        </div>
      ))}
    </div>
  );
}

/** Past weeks, and the weeks ahead with their range. This week is under way, so there is a gap for it. */
export function WeekChart({ y: all, thisWeek, ahead, label, format, unit = '', zero = true }: { y: (number | null)[]; thisWeek: number; ahead?: { mid: number; lo: number; hi: number }[]; label: string; format: (v: number) => string; unit?: string; zero?: boolean }) {
  const y0 = all.slice(-52);
  const from = thisWeek - y0.length * WEEK;
  const W = 760,
    H = 190,
    L = zero ? 34 : 64,
    R = 10,
    T = 12,
    B = 24;
  const n = y0.length + (ahead ? 1 + ahead.length : 0);
  const seen = [...y0.filter((v): v is number => v != null), ...(ahead ?? []).flatMap((w) => [w.lo, w.hi])];
  const top = Math.max(...seen, zero ? 1 : -Infinity);
  // a price moves by a few per cent, which a scale from zero would hide: it starts just under the lowest, and says so
  const min = zero ? 0 : Math.max(0, Math.min(...seen) - (top - Math.min(...seen) || top * 0.1) * 0.15);
  const max = zero ? top : top + (top - min) * 0.1;
  const x = (i: number) => L + (i / Math.max(1, n - 1)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const at = y0.length + 1; // where the weeks ahead start
  const line = (p: ([number, number] | null)[]) => p.map((q, i) => (q ? `${i && p[i - 1] ? 'L' : 'M'}${q[0].toFixed(1)},${q[1].toFixed(1)}` : '')).join('');
  const ticks = [0, Math.floor(y0.length / 2), ...(ahead ? [at] : []), n - 1].filter((v, i, a) => a.indexOf(v) === i);
  const wk = (i: number) => day(from + i * WEEK);
  return (
    <figure className="mt-3 max-w-[760px]">
      {/* on a phone the chart is wider than the screen: open it at the newest weeks */}
      <div className="scroll-x" ref={(el) => void (el && (el.scrollLeft = el.scrollWidth))}>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-sm:min-w-[600px]" role="img" aria-label={ahead ? `${label}: past weeks and the forecast` : label}>
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line x1={L} x2={W - R} y1={y(min + f * (max - min))} y2={y(min + f * (max - min))} stroke="currentColor" strokeOpacity={f ? 0.08 : 0.2} />
              <text x={L - 6} y={y(min + f * (max - min)) + 4} textAnchor="end" fontSize={11} fill="currentColor" fillOpacity={0.6}>
                {!zero ? format(min + f * (max - min)) : f * max >= 10 || f * max === Math.round(f * max) ? Math.round(f * max) : (f * max).toFixed(1)}
              </text>
            </g>
          ))}
          {ticks.map((i) => (
            <text key={i} x={x(i)} y={H - 6} textAnchor={i === n - 1 ? 'end' : i ? 'middle' : 'start'} fontSize={11} fill="currentColor" fillOpacity={0.6}>
              {wk(i)}
            </text>
          ))}
          {ahead && <path d={`${line([...ahead.map((w, i) => [x(at + i), y(w.hi)] as [number, number]), ...ahead.map((w, i) => [x(at + i), y(w.lo)] as [number, number]).reverse()])}Z`} fill={BAR_SIMPLE} fillOpacity={0.15} />}
          <path d={line(y0.map((v, i) => (v == null ? null : [x(i), y(v)])))} fill="none" stroke={BAR_MODEL} strokeWidth={2} />
          {ahead && <path d={line(ahead.map((w, i) => [x(at + i), y(w.mid)]))} fill="none" stroke={BAR_SIMPLE} strokeWidth={2} />}
          {y0.map((v, i) =>
            v == null ? null : (
              <circle key={i} cx={x(i)} cy={y(v)} r={4} fill={BAR_MODEL} fillOpacity={y0[i - 1] == null && y0[i + 1] == null ? 1 : 0.01}>
                <title>{`Week of ${wk(i)}: ${format(v)}${unit}`}</title>
              </circle>
            ),
          )}
          {ahead?.map((w, i) => (
            <circle key={`a${i}`} cx={x(at + i)} cy={y(w.mid)} r={4} fill={BAR_SIMPLE}>
              <title>{`Week of ${wk(at + i)}: about ${format(w.mid)}, likely ${format(w.lo)} to ${format(w.hi)}`}</title>
            </circle>
          ))}
        </svg>
      </div>
      {!zero && <p className="text-small text-muted">The scale does not start at zero.</p>}
      {ahead && (
        <figcaption className="flex flex-wrap gap-x-4 text-small text-muted">
          <span>
            <span className="mr-1.5 inline-block h-[2px] w-4 align-middle" style={{ background: BAR_MODEL }} />
            Past weeks
          </span>
          <span>
            <span className="mr-1.5 inline-block h-[2px] w-4 align-middle" style={{ background: BAR_SIMPLE }} />
            Forecast, with its likely range
          </span>
        </figcaption>
      )}
    </figure>
  );
}
