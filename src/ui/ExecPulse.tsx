// The Executive home's pulse (#835): the headline measures as compact range bands (this window against the one
// before, each with its likely range) with a marker only where change() called the change real, and a radial view of
// process health from the Processes hub. Loaded after the home itself. Every figure is the one exechome.ts read from
// metrics.ts; kernel/execpulse.ts only places them. The tiles and the process lines below carry the same facts in words.
import { useMemo, useState } from 'react';
import { MEASURE } from '@/kernel/metrics';
import type { HeadlineFigure } from '@/kernel/exechome';
import { HEALTH_TEXT } from '@/kernel/exechome';
import { PROCESSES } from '@/kernel/processes';
import type { Health, ProcessStatus } from '@/kernel/processstatus';
import { filterPulseRows, healthRadial, pulseRow, wedgePath, type PulseQueue, type PulseRow } from '@/kernel/execpulse';
import { EXEC_WINDOW_D } from '@/kernel/exechome';
import { cx } from './bits';
import { reducedMotion } from './viz/particles';

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const fmt = (id: string, v: number) => (MEASURE[id] ? MEASURE[id].format(v) : pct(v));
const HEALTH_FILL: Record<Health, string> = { attention: 'var(--amber)', 'in hand': 'var(--ok)', 'not started': 'var(--faint)', coming: 'var(--faint)' };

export function ExecPulse({ figures, status, simulated, onProcess }: { figures: HeadlineFigure[]; status: ReadonlyMap<string, ProcessStatus>; simulated: boolean; onProcess: (id: string) => void }) {
  const rows = useMemo(
    () =>
      figures.flatMap((f) => {
        const r = pulseRow(f);
        return r ? [{ f, r, mark: r.mark }] : [];
      }),
    [figures],
  );
  const [queue, setQueue] = useState<PulseQueue>('all');
  const shown = filterPulseRows(rows, queue);
  const wedges = useMemo(() => healthRadial(PROCESSES, status), [status]);
  const need = wedges.filter((w) => w.health === 'attention').length;
  return (
    <section aria-label="Pulse" className="rounded-card border border-line bg-raise p-3" data-testid="exec-pulse">
      <style>{`@keyframes pulse-sweep { to { transform: rotate(360deg) } } @keyframes pulse-glow { 50% { opacity: .35 } }`}</style>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-section font-semibold">Pulse</h2>
        <span className="flex flex-wrap items-center gap-x-3 text-small text-muted">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-3 rounded-[2px]" style={{ background: 'var(--s1)' }} aria-hidden /> now, with its likely range
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-3 rounded-[2px]" style={{ background: 'var(--s2)' }} aria-hidden /> the {EXEC_WINDOW_D} days before
          </span>
          <span>▲▼ a change called real; · no real change</span>
        </span>
      </div>
      {simulated && <p className="text-small text-amber">Simulated shipments, not real results.</p>}
      <div className="mt-2 grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div>
          {rows.length > 0 && (
            <div className="mb-2 flex flex-wrap items-center gap-1">
              {(
                [
                  ['attention', 'Needs attention', 'Queue: pulse measures needing attention'],
                  ['improved', 'Improved', 'Queue: pulse measures that improved'],
                  ['steady', 'No better or worse', 'Queue: pulse measures no better or worse'],
                  ['all', 'All measures', 'Queue: every pulse measure'],
                ] as const
              ).map(([v, label, aria]) => (
                <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-raise' : 'hover:bg-hover')}>
                  {label}
                </button>
              ))}
              <span className="ml-auto text-[12px] text-muted">
                {shown.length} of {rows.length} shown
              </span>
            </div>
          )}
          <ul className="space-y-1.5" aria-label="Measures with their ranges">
            {shown.map(({ f, r }) => (
              <Strip key={f.id} f={f} r={r} />
            ))}
            {!rows.length && <li className="text-small text-muted">Nothing to measure yet.</li>}
            {rows.length > 0 && !shown.length && <li className="text-small text-muted">No measures in this queue.</li>}
          </ul>
        </div>
        <figure className="m-0" aria-label="Process health" data-testid="exec-radial">
          <svg viewBox="0 0 240 240" className="mx-auto block w-full max-w-[240px]" role="group" aria-label={`Process health: ${wedges.length} live processes, ${need} needing a person`}>
            <defs>
              <linearGradient id="pulse-sweep-g" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor="var(--ai)" stopOpacity="0" />
                <stop offset="1" stopColor="var(--ai)" stopOpacity="0.28" />
              </linearGradient>
              <filter id="pulse-soft" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="3" result="b" />
                <feMerge>
                  <feMergeNode in="b" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
            {[50, 80, 110].map((r) => (
              <circle key={r} cx="120" cy="120" r={r} fill="none" stroke="var(--grid)" />
            ))}
            {/* a slow sweep, as on a radar screen; none with reduced motion */}
            <g className="motion-reduce:hidden" style={{ transformOrigin: '120px 120px', animation: 'pulse-sweep 9s linear infinite' }} aria-hidden>
              <path d={wedgePath(120, 120, 50, 112, 0, 0.7)} fill="url(#pulse-sweep-g)" />
            </g>
            {wedges.map((w) => (
              <g
                key={w.id}
                role="button"
                tabIndex={0}
                aria-label={`${w.title}: ${HEALTH_TEXT[w.health]}. ${w.line}`}
                onClick={() => onProcess(w.id)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onProcess(w.id))}
                className="cursor-pointer outline-none [&:focus-visible>path]:stroke-[var(--ai)] [&:hover>path]:opacity-100"
                data-testid={`radial-${w.id}`}
              >
                <title>{`${w.title}: ${HEALTH_TEXT[w.health]}. ${w.line}`}</title>
                <path d={wedgePath(120, 120, 50, 50 + w.reach * 60, w.a0, w.a1)} fill={HEALTH_FILL[w.health]} opacity={0.75} stroke="var(--raise)" strokeWidth={1} filter={w.health === 'attention' ? 'url(#pulse-soft)' : undefined} />
              </g>
            ))}
            <text x="120" y="116" textAnchor="middle" className="tnum" style={{ fontSize: 26, fontWeight: 600, fill: 'var(--ink)' }}>
              {need.toLocaleString('en-IN')}
            </text>
            <text x="120" y="134" textAnchor="middle" style={{ fontSize: 11, fill: 'var(--muted)' }}>
              need{need === 1 ? 's' : ''} a person
            </text>
          </svg>
          <figcaption className="mt-1 text-center text-small text-muted">
            One wedge per live process; longer where more is overdue or waiting. Amber needs a person, green is in hand, grey has not started. Click one to open Processes.
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

function Strip({ f, r }: { f: HeadlineFigure; r: PulseRow }) {
  const still = reducedMotion();
  const P = (u: number) => `${(u * 100).toFixed(2)}%`;
  const band = (b: PulseRow['now'], top: number, color: string, label: string) => (
    <>
      {b.lo != null && b.hi != null && (
        <span className="absolute h-[7px] rounded-full" style={{ left: P(b.lo), width: `max(2px, ${P(b.hi - b.lo)})`, top, background: color, opacity: 0.3 }} title={label} />
      )}
      {b.value != null && (
        <span className="absolute h-2 w-2 -translate-x-1/2 rounded-full" style={{ left: P(b.value), top: top - 0.5, background: color, boxShadow: `0 0 0 1.5px var(--raise), 0 0 8px ${color}` }} title={label} />
      )}
    </>
  );
  const m = r.mark;
  const markCls = !m.real ? 'text-muted' : m.tone === 'better' ? 'text-ok' : m.tone === 'worse' ? 'text-red' : 'text-ink';
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto_1.5ch] items-center gap-x-2 sm:grid-cols-[minmax(120px,1fr)_auto_minmax(150px,2fr)_auto] text-small" data-testid={`pulse-${f.id}`}>
      <span className="min-w-0" title={f.definition}>
        {f.name}
        {f.estimate && <span className="text-label text-muted"> · an estimate</span>}
        {f.internal && <span className="text-label text-muted"> · internal</span>}
      </span>
      <span className="tnum font-semibold">{f.value}</span>
      <span className="relative order-last col-span-3 mx-1 block h-[22px] sm:order-none sm:col-span-1 sm:mx-0" role="img" aria-label={`${f.name}: ${f.value}, ${f.range}`}>
        <span className="absolute inset-x-0 top-[10.5px] h-px" style={{ background: 'var(--axis)' }} />
        {r.before && band(r.before, 3, 'var(--s2)', `The ${EXEC_WINDOW_D} days before`)}
        {band(r.now, r.before ? 12 : 7.5, 'var(--s1)', `${f.value}, ${f.range}; ${f.basis}`)}
      </span>
      <span className={cx('w-[1.5ch] text-center text-section leading-none', markCls)} title={m.text} aria-label={m.text} role="img" data-real={m.real || undefined} style={m.real && !still ? { animation: 'pulse-glow 2.4s ease-in-out infinite' } : undefined}>
        {m.dir === 'up' ? '▲' : m.dir === 'down' ? '▼' : '·'}
      </span>
      <span className="tnum order-last col-span-3 -mt-0.5 flex sm:order-none sm:col-span-1 sm:col-start-3 justify-between text-label text-faint" aria-hidden>
        <span>{fmt(f.id, r.min)}</span>
        <span>{fmt(f.id, r.max)}</span>
      </span>
    </li>
  );
}

export default ExecPulse;
