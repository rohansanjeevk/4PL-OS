// Supply planning: capacity against demand as a surface (#834). Load by site and period on a one-hue scale, gaps
// raised as red peaks with their range; hover for the gap and its options. Every figure comes from the supply plan
// on this screen (kernel/gapsurface.ts shapes it); the plan grid and gap table below carry the same facts in full.
import { useMemo, useState } from 'react';
import type { SupplyPlan } from '@/kernel/supplyplan';
import { gapSurface, LOAD_STEPS, stepOf, unitsSteps, type ColourBy, type SurfaceCell } from '@/kernel/gapsurface';
import { cx } from './bits';
import { LOC } from '@/kernel/ref';
import { VizFrame } from './viz3d/VizFrame';
import { tokenColor, useTokenColors } from './pagecolour';
import type { SurfaceData } from './viz3d/surfaceScene';

const loadSurface = () => import('./viz3d/surfaceScene').then((m) => m.mountSurface);
const n0 = (v: number) => Math.round(v).toLocaleString('en-IN');
const siteName = (id: string) => LOC[id]?.name ?? id;
const KIND: Record<string, string> = { spot: 'spot capacity', site: 'another site', prebuild: 'build ahead', later: 'a later date' };

export function SupplyGapSurface({ sp, P, simulated }: { sp: SupplyPlan; P: (p: string) => string; simulated: boolean }) {
  const s = useMemo(() => gapSurface(sp), [sp]);
  const [pick, setPick] = useState<ColourBy | null>(null);
  const by: ColourBy = pick ?? (s.hasCapacity ? 'load' : 'units');
  const describe = useMemo(
    () => (c: SurfaceCell) => {
      const head = `${siteName(c.site)} · ${P(c.period)}`;
      const load = c.load != null && c.capacity != null ? `${c.family === 'inbound' ? 'Inbound' : 'Outbound'}: ${n0(c.required)} required against ${n0(c.capacity)} capacity (${Math.round(c.load * 100)}% load)` : `${n0(c.required)} required; nothing on record limits it`;
      if (!c.gaps.length) return `${head}\n${load}\nNo gap`;
      const opts = c.gaps
        .flatMap((g) => g.options.filter((o) => o.feasible).map((o) => `${KIND[o.kind] ?? o.kind}: covers ${n0(o.covers)}, est. ₹${n0(o.costInr)}`))
        .slice(0, 4);
      return `${head}\n${load}\nShort ${n0(c.gap)} units (${n0(c.gapLo)}–${n0(c.gapHi)}), ${c.gaps.map((g) => g.constraint).join(', ')}${c.open < c.gap ? `; ${n0(c.open)} still open after the options chosen` : ''}${opts.length ? `\nOptions: ${opts.join('; ')}` : ''}`;
    },
    [P],
  );
  const colors = useTokenColors(() => ({ q: ['--q1', '--q2', '--q3', '--q4', '--q5'].map((v, i) => tokenColor(v, ['#94bbeb', '#6aa2e6', '#3f88df', '#1c62b8', '#0e3a74'][i])), none: tokenColor('--grid', '#e7e4dc'), red: tokenColor('--red', '#bf2f1c'), line: tokenColor('--line', '#dedbd3') }));
  const data: SurfaceData = useMemo(() => ({ s, by, colors, siteName, period: P, describe }), [s, by, colors, P, describe]);
  if (!s.sites.length || !s.periods.length) return null;
  const cells = s.cells.flat();
  const withGap = cells.filter((c) => c.gap > 0);
  const tight = cells.filter((c) => c.load != null && c.load >= 0.95);
  return (
    <section className="mt-4" aria-label="Capacity against demand surface">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h3 className="text-[13px] font-semibold">Capacity against demand, by site and {sp.grain}</h3>
        {simulated && <span className="rounded-[3px] bg-amber/15 px-1.5 text-[11px] text-amber">Simulated</span>}
      </div>
      <p className="mt-1 max-w-[980px] text-muted">
        Each tile is a site in a {sp.grain}, darker the closer what is required comes to the capacity on record (the tighter of inbound and outbound), or, where no capacity is on record, the more units are required. Gaps rise as red peaks, as tall as the units short at the middle of the demand range, with a faint peak to the top of the range. Hover for the gap and its options.
      </p>
      <p className="mt-1" data-testid="surface-summary">
        {withGap.length ? `${withGap.length} site-${sp.grain}s short, ${n0(withGap.reduce((a, c) => a + c.gap, 0))} units in all (${n0(withGap.reduce((a, c) => a + c.gapLo, 0))}–${n0(withGap.reduce((a, c) => a + c.gapHi, 0))}); ` : `No site-${sp.grain} is short; `}
        {s.hasCapacity ? `${tight.length} at 95% load or more.` : 'no dock or carrier capacity is on record for these sites, so the tiles show units required.'}
      </p>
      <div className="mt-2">
        <VizFrame label="Capacity against demand" testId="supply-surface" load={loadSurface} data={data} height={340} flat={<FlatSurface data={data} />} />
        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px] text-muted">
          <span className="inline-flex overflow-hidden rounded-[4px] border border-line" role="group" aria-label="Colour the tiles by">
            {(
              [
                ['load', 'Load'],
                ['units', 'Units required'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} type="button" aria-pressed={by === v} disabled={v === 'load' && !s.hasCapacity} title={v === 'load' && !s.hasCapacity ? 'No dock or carrier capacity is on record for these sites' : undefined} onClick={() => setPick(v)} className={cx('h-[22px] px-2 disabled:opacity-40', by === v ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
                {l}
              </button>
            ))}
          </span>
          {by === 'load' ? 'Load:' : 'Units required:'}
          {(by === 'load' ? LOAD_STEPS : unitsSteps(s.maxRequired)).map((l, i) => (
            <span key={l} className="flex items-center gap-1">
              <i className="inline-block h-2.5 w-3.5 rounded-sm" style={{ background: `var(--q${i + 1})` }} />
              {l}
            </span>
          ))}
          {by === 'load' && (
            <span className="flex items-center gap-1">
              <i className="inline-block h-2.5 w-3.5 rounded-sm" style={{ background: 'var(--grid)' }} />
              nothing on record limits it
            </span>
          )}
          <span className="flex items-center gap-1">
            <i className="inline-block h-0 w-0 border-x-[5px] border-b-[9px] border-x-transparent" style={{ borderBottomColor: 'var(--red)' }} />
            gap (units short)
          </span>
        </div>
      </div>
      {withGap.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-muted">The peaks as a list</summary>
          <ul className="mt-1 space-y-0.5" aria-label="Gaps on the surface">
            {withGap.map((c) => (
              <li key={`${c.site}|${c.period}`} className="whitespace-pre-line border-b border-line2 py-0.5">
                {describe(c)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** The same grid flat: load as colour, the gap as a red bar inside each tile. */
function FlatSurface({ data }: { data: SurfaceData }) {
  const { s } = data;
  const [hv, setHv] = useState<string | null>(null);
  const cw = Math.max(26, Math.min(60, 720 / Math.max(1, s.periods.length)));
  const ch = 34,
    left = 120,
    top = 18;
  const w = left + cw * s.periods.length + 8,
    h = top + ch * s.sites.length + 22;
  const every = Math.max(1, Math.ceil(s.periods.length / 10));
  return (
    <div className="overflow-x-auto">
      <svg width={w} height={h} role="img" aria-label="Capacity against demand, flat view" onMouseLeave={() => setHv(null)}>
        {s.cells.map((row, i) =>
          row.map((c, j) => {
            const st = stepOf(c, s, data.by);
            const gh = s.maxGap ? (c.gap / s.maxGap) * (ch - 8) : 0;
            const hh = s.maxGap ? (c.gapHi / s.maxGap) * (ch - 8) : 0;
            return (
              <g key={`${i}|${j}`} onMouseEnter={() => setHv(data.describe(c).replace(/\n/g, ' · '))}>
                <rect x={left + j * cw + 1} y={top + i * ch + 1} width={cw - 2} height={ch - 2} rx={3} fill={st < 0 ? 'var(--grid)' : `var(--q${st + 1})`} />
                {hh > 0 && <rect x={left + j * cw + cw / 2 - 4} y={top + (i + 1) * ch - 3 - hh} width={8} height={hh} fill="var(--red)" opacity={0.25} />}
                {gh > 0 && <rect x={left + j * cw + cw / 2 - 4} y={top + (i + 1) * ch - 3 - gh} width={8} height={gh} fill="var(--red)" />}
              </g>
            );
          }),
        )}
        {s.sites.map((site, i) => (
          <text key={site} x={left - 6} y={top + i * ch + ch / 2 + 4} textAnchor="end" fontSize="11" fill="var(--ink)">
            {data.siteName(site)}
          </text>
        ))}
        {s.periods.map((p, j) =>
          j % every === 0 ? (
            <text key={p} x={left + j * cw + cw / 2} y={h - 6} textAnchor="middle" fontSize="10.5" fill="var(--muted)">
              {data.period(p)}
            </text>
          ) : null,
        )}
      </svg>
      <div className="min-h-[18px] text-[11.5px] text-ink">{hv}</div>
    </div>
  );
}
