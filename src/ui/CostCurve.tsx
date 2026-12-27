// The decarbonisation programme's strong picture (#1079): the marginal abatement cost curve you can pick from, and what
// the picks do to the estimated series against its pathway. Picking is a try-out that writes nothing; a person records
// the plan. Savings are estimates, so they move the estimated series only; the measured series is drawn on its own.
// Cost is internal (rule 11): this file is for staff screens only.
import { useEffect, useMemo, useState } from 'react';
import { money } from '@/kernel/audit';
import { planOutlook, type MaccLever, type MaccLeverId, type Programme } from '@/kernel/decarbon';
import { Btn, Stat, cx } from './bits';
import { useWidth } from './useWidth';

const t = (v: number) => `${v.toLocaleString('en-IN', { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 1 })} t`;
const inr = (v: number) => money(Math.abs(v), 'INR');
const lakh = (v: number) => (v === 0 ? '₹0' : `${v < 0 ? '−' : ''}₹${Math.abs(v) >= 1e5 ? `${+(Math.abs(v) / 1e5).toFixed(1)} lakh` : `${+(Math.abs(v) / 1e3).toFixed(1)}k`}`);
export const perTonne = (l: MaccLever) => (l.inrPerTonne == null ? 'no rate' : l.inrPerTonne < 0 ? `saves ${inr(l.inrPerTonne)} a tonne` : `${inr(l.inrPerTonne)} a tonne`);
const pc = (x: number) => `${Math.round(x * 100)}%`;
const same = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((x) => b.has(x));

export function CostCurve({ prog, recorded, canChoose, now, onRecord }: { prog: Programme; recorded: ReadonlySet<MaccLeverId>; canChoose: boolean; now: number; onRecord: (picks: ReadonlySet<MaccLeverId>) => Promise<void> }) {
  const [tried, setTried] = useState<ReadonlySet<MaccLeverId> | null>(null);
  const [hot, setHot] = useState<MaccLeverId | null>(null);
  const [busy, setBusy] = useState(false);
  // a recorded change, here or in the table below, is what the picture shows next
  const key = [...recorded].sort().join();
  useEffect(() => setTried(null), [key, prog.scope]);
  const picks = tried ?? recorded;
  const changed = !same(picks, recorded);
  const toggle = (id: MaccLeverId) => {
    const next = new Set(picks);
    if (!next.delete(id)) next.add(id);
    setTried(next);
  };
  const out = useMemo(() => planOutlook(prog, picks, now), [prog, picks, now]);
  const levers = prog.curve.filter((l) => l.tonnesPerYear.kg > 0);
  if (!levers.length) return <p className="text-body text-muted">No lever saves anything yet: the curve needs deliveries in the last 90 days.</p>;
  const on = levers.filter((l) => picks.has(l.id));
  const saved = on.reduce((a, l) => a + l.tonnesPerYear.kg, 0);
  const focus = levers.find((l) => l.id === hot);
  const target = prog.target;

  return (
    <div data-testid="decarbon-picker">
      <div className="grid gap-x-8 gap-y-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div>
          <h5 className="text-body font-semibold">Pick levers, cheapest tonne first</h5>
          <p className="text-small text-muted">Width: tonnes saved a year. Height: cost a tonne, internal; below the line it saves money.</p>
          <Curve levers={levers} picks={picks} hot={hot} setHot={setHot} toggle={toggle} />
          <p className="mt-1 min-h-[36px] text-small" aria-live="polite" data-testid="decarbon-focus">
            {focus ? (
              <>
                <span className="font-medium">{focus.label}</span>
                <span className="tnum text-muted">
                  {' '}· {t(focus.tonnesPerYear.kg)} a year, likely {t(focus.tonnesPerYear.lo)} to {t(focus.tonnesPerYear.hi)} · {perTonne(focus)} · full effect after {focus.rampMonths} month{focus.rampMonths === 1 ? '' : 's'}
                </span>
              </>
            ) : (
              <span className="text-muted">Point at a block for its range and cost; click it to pick it.</span>
            )}
          </p>
          <div role="group" aria-label="Try levers" className="mt-1 grid gap-x-3 sm:grid-cols-2">
            {levers.map((l) => {
              const is = picks.has(l.id);
              return (
                <button
                  key={l.id}
                  type="button"
                  aria-pressed={is}
                  aria-label={`Try ${l.label}`}
                  onClick={() => toggle(l.id)}
                  onMouseEnter={() => setHot(l.id)}
                  onMouseLeave={() => setHot(null)}
                  onFocus={() => setHot(l.id)}
                  onBlur={() => setHot(null)}
                  className={cx('flex min-h-9 items-center gap-2 rounded-control border-b border-line2 px-1.5 text-left text-body', hot === l.id && 'bg-hover')}
                >
                  <span aria-hidden className={cx('grid h-4 w-4 shrink-0 place-items-center rounded-label border', is ? 'border-transparent text-white' : '')} style={{ background: is ? 'var(--s1)' : undefined, borderColor: is ? undefined : 'var(--axis)' }}>
                    {is && (
                      <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M2 6.5l2.6 2.6L10 3.4" />
                      </svg>
                    )}
                  </span>
                  <span className="min-w-0 truncate">{l.label}</span>
                  <span className="tnum ml-auto shrink-0 text-muted">{t(l.tonnesPerYear.kg)}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col">
          <h5 className="text-body font-semibold">
            {!target || !out
              ? 'Set a target to see the pathway'
              : !on.length
                ? out.gapTonnes.mid > 0 ? `With no lever picked, ${t(out.gapTonnes.mid)} over the pathway in ${target.targetYear}` : `Already within the ${target.targetYear} allowance`
                : out.gapTonnes.mid > 0
                  ? `${on.length} of ${levers.length} levers: still ${t(out.gapTonnes.mid)} over in ${target.targetYear}`
                  : out.gapTonnes.hi > 0
                    ? `${on.length} of ${levers.length} levers: under the ${target.targetYear} allowance, if the savings hold`
                    : `${on.length} of ${levers.length} levers: under the ${target.targetYear} allowance across the likely range`}
          </h5>
          {out && target ? (
            <>
              <p className="text-small text-muted">Estimated series only, tonnes CO2e a year, against its own pathway.</p>
              <Outlook prog={prog} out={out} />
              <div className="mt-3 grid grid-cols-2 border-y border-line sm:grid-cols-3 [&>*:first-child]:pl-0 max-sm:[&>*:nth-child(2)]:border-r-0 max-sm:[&>*:nth-child(3)]:col-span-2 max-sm:[&>*:nth-child(3)]:border-t max-sm:[&>*:nth-child(3)]:pl-0">
                <Stat label="Cut from picks" value={pc(out.share.mid)} sub={on.length ? `likely ${pc(out.share.lo)} to ${pc(out.share.hi)}` : 'none picked'} />
                <Stat label={`In ${target.targetYear}`} value={t(out.end.mid)} sub={`${on.length ? `${t(out.end.lo)} to ${t(out.end.hi)}; ` : ''}allowed ${t(out.end.allowed)}`} />
                <Stat
                  label={on.length && out.costInrPerYear != null && out.costInrPerYear < 0 ? 'Saved a year (internal)' : 'Cost a year (internal)'}
                  value={!on.length ? '–' : out.costInrPerYear == null ? 'No rate' : lakh(Math.abs(out.costInrPerYear))}
                  sub={!on.length ? 'none picked' : out.costInrPerYear == null ? 'a picked lever has no price' : 'estimate'}
                />
              </div>
            </>
          ) : (
            <p className="mt-1 text-body text-muted">The levers and their cost work without a target. An admin sets one at the foot of this section.</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Btn
              kind="solid"
              disabled={!changed || !canChoose || busy}
              title={canChoose ? undefined : 'Recording the plan needs contributor access'}
              onClick={async () => {
                setBusy(true);
                try {
                  await onRecord(picks);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Record these levers
            </Btn>
            {changed && <Btn onClick={() => setTried(null)}>Back to the recorded plan</Btn>}
            <span className="text-small text-muted">{changed ? 'A try-out: nothing is recorded yet.' : on.length ? 'This is the recorded plan.' : 'No lever is recorded yet.'}</span>
          </div>
        </div>
      </div>
      <p className="mt-3 max-w-[110ch] text-small text-muted">
        The levers’ tonnes are worked out on the last 90 days as a yearly pace{on.length && out ? `; the picks save ${t(saved)} a year, ${pc(out.share.mid)} of that pace` : ''}, and the pathway takes the same share off the estimated series. Assumes volume and lanes stay as they are and every picked lever starts now. Each lever is worked out on what the ones before it leave, so a part pick is approximate.
      </p>
    </div>
  );
}

/** A round step for an axis with about `n` marks. */
const step = (span: number, n: number) => {
  const raw = span / n,
    p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((x) => x >= raw)!;
};

function Curve({ levers, picks, hot, setHot, toggle }: { levers: MaccLever[]; picks: ReadonlySet<MaccLeverId>; hot: MaccLeverId | null; setHot: (id: MaccLeverId | null) => void; toggle: (id: MaccLeverId) => void }) {
  const [host, w] = useWidth(640);
  const H = 268,
    L = 58,
    T = 12,
    B = 30;
  const total = levers.reduce((a, l) => a + l.tonnesPerYear.kg, 0);
  const costs = levers.map((l) => l.inrPerTonne ?? 0);
  const lo = Math.min(0, ...costs),
    hi = Math.max(0, ...costs);
  const dy = step(hi - lo || 1, 4);
  // the ends of the data with a little air, not rounded out to a mark: most levers sit close to the line
  const air = (hi - lo || 1) * 0.08;
  const y0 = lo - air,
    y1 = hi + air;
  const x = (v: number) => L + (v / total) * (w - L - 6);
  const y = (v: number) => T + ((y1 - v) / (y1 - y0)) * (H - T - B);
  const marks: number[] = [];
  for (let i = Math.ceil(y0 / dy); i * dy <= y1; i++) marks.push(i * dy || 0);
  const dx = step(total, w < 460 ? 3 : 5);
  const xs: number[] = [];
  for (let v = 0; v <= total * 0.97; v += dx) xs.push(v);
  let at = 0;
  return (
    <div ref={host} className="mt-3">
      <svg width={w} height={H} className="block" role="img" aria-label="Marginal abatement cost curve: levers cheapest first, block width tonnes saved a year, height cost a tonne. The buttons below pick the same levers." onMouseLeave={() => setHot(null)}>
        {marks.map((v) => (
          <g key={v}>
            <line x1={L} x2={w} y1={y(v)} y2={y(v)} stroke={v === 0 ? 'var(--axis)' : 'var(--grid)'} />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--muted)" className="tnum">
              {lakh(v)}
            </text>
          </g>
        ))}
        {xs.map((v) => (
          <text key={v} x={x(v)} y={H - 8} textAnchor={v ? 'middle' : 'start'} fontSize="11" fill="var(--muted)" className="tnum">
            {v ? v.toLocaleString('en-IN') : '0 t a year'}
          </text>
        ))}
        {levers.map((l) => {
          const x0 = x(at);
          at += l.tonnesPerYear.kg;
          const bw = Math.max(1, x(at) - x0 - 2);
          const v = l.inrPerTonne;
          const top = v == null ? y(0) - 4 : Math.min(y(0), y(v));
          const h = v == null ? 4 : Math.max(3, Math.abs(y(v) - y(0)));
          const is = picks.has(l.id),
            lit = hot === l.id;
          const words = l.label.replace(/ \(.*/, '');
          const fits = bw > words.length * 6.6 + 8;
          const above = (v ?? 0) >= 0;
          return (
            <g key={l.id} onMouseEnter={() => setHot(l.id)} onClick={() => toggle(l.id)} style={{ cursor: 'pointer' }} data-lever={l.id} data-picked={is}>
              {/* the whole column answers the pointer: a cheap lever's block is only a few pixels high */}
              <rect x={x0} y={T} width={bw + 2} height={H - T - B} fill={is ? 'var(--s1)' : 'var(--ink)'} fillOpacity={is ? (lit ? 0.16 : 0.1) : lit ? 0.05 : 0} style={{ transition: 'fill-opacity .2s' }} />
              <rect x={x0} y={above && v != null ? y(0) - h : top} width={bw} height={h} rx={Math.min(2, h / 2)} fill={is ? 'var(--s1)' : 'var(--axis)'} strokeDasharray={v == null ? '3 2' : undefined} style={{ transition: 'fill .2s' }} />
              {fits && (
                <text x={x0 + 5} y={above ? y(0) + 15 : y(0) - 6} fontSize="11" fontWeight={is ? 600 : 400} fill="var(--ink)">
                  {words}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function Outlook({ prog, out }: { prog: Programme; out: NonNullable<ReturnType<typeof planOutlook>> }) {
  const [host, w] = useWidth(520);
  const target = prog.target!;
  const H = 236,
    L = 48,
    R = 12,
    T = 14,
    B = 26;
  const from = Date.UTC(target.baseYear, 0, 1),
    to = Math.max(Date.UTC(target.targetYear, 0, 1), out.end.at);
  const now = out.points[0];
  const top = Math.max(1, target.baseEstimatedTonnes, now.mid) * 1.08;
  const dy = step(top, 4);
  const x = (at: number) => L + ((at - from) / (to - from)) * (w - L - R);
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const years = target.targetYear - target.baseYear;
  const every = Math.max(1, Math.ceil(years / (w < 420 ? 3 : 5)));
  const line = (pick: (p: (typeof out.points)[number]) => number) => out.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.at).toFixed(1)} ${y(pick(p)).toFixed(1)}`).join('');
  const band = `${line((p) => p.hi)}${[...out.points].reverse().map((p) => `L${x(p.at).toFixed(1)} ${y(p.lo).toFixed(1)}`).join('')}Z`;
  const picked = out.pickedTonnes.kg > 0;
  const ease = { transition: 'd .35s ease-out' } as React.CSSProperties;
  return (
    <div ref={host} className="mt-3">
      <svg
        width={w}
        height={H}
        className="block"
        role="img"
        aria-label={`Pathway: allowed tonnes a year for the estimated series, ${t(target.baseEstimatedTonnes)} in ${target.baseYear} to ${t(out.end.allowed)} in ${target.targetYear}; with the picked levers it reaches ${t(out.end.mid)}, likely ${t(out.end.lo)} to ${t(out.end.hi)}`}
      >
        {Array.from({ length: Math.floor(top / dy) + 1 }, (_, i) => i * dy).map((v) => (
          <g key={v}>
            <line x1={L} x2={w - R} y1={y(v)} y2={y(v)} stroke={v ? 'var(--grid)' : 'var(--axis)'} />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--muted)" className="tnum">
              {v.toLocaleString('en-IN')}
            </text>
          </g>
        ))}
        {prog.pathway
          .filter((_, i) => i === years || (i % every === 0 && years - i >= every * 0.7))
          .map((p) => (
            <text key={p.year} x={x(Date.UTC(p.year, 0, 1))} y={H - 7} textAnchor={p.year === target.targetYear ? 'end' : p.year === target.baseYear ? 'start' : 'middle'} fontSize="11" fill="var(--muted)" className="tnum">
              {p.year}
            </text>
          ))}
        {picked && <line x1={x(now.at)} x2={x(out.end.at)} y1={y(now.mid)} y2={y(now.mid)} stroke="var(--axis)" strokeDasharray="2 4" />}
        {picked && <path d={band} fill="var(--s1)" fillOpacity="0.14" style={ease} />}
        <line x1={x(from)} y1={y(target.baseEstimatedTonnes)} x2={x(Date.UTC(target.targetYear, 0, 1))} y2={y(out.end.allowed)} stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="5 4" />
        <path d={line((p) => p.mid)} fill="none" stroke="var(--s1)" strokeWidth="2.5" strokeLinejoin="round" style={ease} />
        <circle cx={x(now.at)} cy={y(now.mid)} r="4.5" fill="var(--s1)" stroke="var(--bg)" strokeWidth="2" />
        <circle cx={x(out.end.at)} cy={y(out.end.mid)} r="4.5" fill="var(--bg)" stroke="var(--s1)" strokeWidth="2" style={{ transition: 'cy .35s ease-out' }} />
      </svg>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-small text-muted" aria-hidden>
        <Key dash>Pathway: allowed</Key>
        <Key>{picked ? 'With the picked levers, likely range shaded' : 'If nothing changes'}</Key>
      </div>
    </div>
  );
}
const Key = ({ dash, children }: { dash?: boolean; children: React.ReactNode }) => (
  <span className="inline-flex items-center gap-1.5">
    <svg width="18" height="6">
      <line x1="0" x2="18" y1="3" y2="3" stroke={dash ? 'var(--ink)' : 'var(--s1)'} strokeWidth={dash ? 1.5 : 2.5} strokeDasharray={dash ? '5 3' : undefined} />
    </svg>
    {children}
  </span>
);
