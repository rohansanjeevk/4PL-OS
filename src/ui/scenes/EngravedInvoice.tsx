// One carrier invoice, cut like a banknote (#1506, Engraved Ledger): the difference as an engraved figure, and each charge as two
// rulings laid over each other. Where they match the lines are even; where they do not, a dark band stands for each sum over.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { InvoiceState } from '@/kernel/audit';
import { invoiceLevels } from '@/kernel/moneyflow';
import { cx } from '../bits';
import { FIGURE, lines, PITCH, ROW, rulings, type Ruling } from '../viz/rulingLayout';
import { invoiceWords } from './invoicewords';

export default function EngravedInvoice({ inv }: { inv: InvoiceState }) {
  const id = useId().replace(/:/g, '');
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const l = useMemo(() => invoiceLevels(inv), [inv]);
  const { diff, over, say, word, summary } = useMemo(() => invoiceWords(inv, l), [inv, l]);
  const R = useMemo(() => rulings(inv), [inv]);
  const narrow = w < 520;
  const W = Math.max(240, w);
  const figure = say(diff ? Math.abs(diff) : l.billed);
  const size = Math.min(100, (W - 40) / (figure.length * 0.56));
  const strip = Math.floor(Math.max(80, W - 32 - (narrow ? 92 + 76 : 168 + 104)) / PITCH) * PITCH;
  const ink = over ? 'var(--red)' : 'var(--ink)';
  const say2 = (r: Ruling) => {
    if (r.agreed == null) return r.twice ? 'billed twice' : 'not checked';
    const d = r.billed - r.agreed;
    return d === 0 ? 'matches' : `${d > 0 ? '+' : '−'}${say(Math.abs(d))}`;
  };
  const anyOver = R.rows.some((r) => r.agreed != null && r.billed > r.agreed);
  const anyUnder = R.rows.some((r) => r.agreed != null && r.billed < r.agreed);
  const left = [R.more ? `${R.more} more that differ${R.more === 1 ? 's' : ''}` : '', R.rest ? `${R.rest} more billed as agreed` : ''].filter(Boolean).join(', ');

  return (
    <section aria-label="Billed against agreed" data-testid="engraved-invoice" className="border-b border-line">
      <div ref={box} style={{ height: FIGURE }}>
        {w > 0 && (
          <svg role="img" aria-label={summary} width={W} height={FIGURE} className="block">
            <defs>
              <pattern id={`${id}t`} width="8" height="4" patternUnits="userSpaceOnUse">
                <path d="M0 2h8" stroke="var(--ink)" strokeWidth=".5" opacity=".42" />
              </pattern>
              <pattern id={`${id}f`} width="8" height="4" patternUnits="userSpaceOnUse">
                <path d="M0 2h8" stroke={ink} strokeWidth="2.7" />
              </pattern>
            </defs>
            <rect width={W} height={FIGURE} fill={`url(#${id}t)`} />
            <text x={W / 2} y={FIGURE / 2 + size * 0.31} textAnchor="middle" fontSize={size} fill={`url(#${id}f)`} stroke={ink} strokeWidth=".7" style={{ fontFamily: 'var(--font-head)' }}>
              {figure}
            </text>
          </svg>
        )}
      </div>
      <p className="tnum flex min-h-[48px] flex-wrap content-start gap-x-4 border-t border-ink px-4 pt-1.5 sm:min-h-[28px]">
        <span className={cx('font-semibold', over && 'text-red')}>{word}</span>
        <span>Billed {say(l.billed)}</span>
        {l.agreed != null && <span>Agreed {say(l.agreed)}</span>}
      </p>
      {w > 0 && (
        <ul aria-label="Each charge, billed laid over agreed" className="px-4">
          {R.rows.map((r) => (
            <li key={r.n} data-charge={r.n} className="grid grid-cols-[84px_minmax(0,1fr)_68px] items-center gap-x-2 sm:grid-cols-[160px_minmax(0,1fr)_96px]" style={{ height: ROW }}>
              <span className="truncate" title={r.label}>{r.label}</span>
              <Strip id={`${id}r${r.n}`} r={r} unit={R.unit} w={strip} />
              <span className={cx('tnum text-right', r.agreed == null && !r.twice ? 'text-amber' : r.twice || r.billed > r.agreed! ? 'font-semibold text-red' : 'text-muted')}>{say2(r)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="min-h-[60px] px-4 pb-2 pt-1 text-small text-muted sm:min-h-[44px]">
        {inv.source === 'sim' && 'Simulated. '}
        {l.agreed == null && `${l.why}. `}
        {anyOver || anyUnder ? `Even lines are a match. Each ${anyOver ? 'red' : 'green'} band is ${say(R.unit, true)} ${anyOver ? 'more' : 'less'} than agreed${anyOver && anyUnder ? ', each green one that much less' : ''}.` : R.rows.some((r) => r.agreed != null) ? 'Even lines are a match.' : ''}
        {left && ` ${left[0].toUpperCase()}${left.slice(1)}.`}
      </p>
    </section>
  );
}

/** Two rulings, the billed one over the agreed. Their lines fall into step and out of it once for each unit of difference. */
function Strip({ id, r, unit, w }: { id: string; r: Ruling; unit: number; w: number }) {
  const L = useMemo(() => lines(r, unit, w), [r, unit, w]);
  const H = ROW - 8;
  const path = (xs: number[]) => xs.map((x) => `M${(x + PITCH / 4).toFixed(2)} 0V${H}`).join('');
  const tone = r.agreed != null && r.billed < r.agreed ? 'var(--ok)' : 'var(--red)';
  const period = L.bands ? w / L.bands : w;
  const paint = L.bands ? `url(#${id})` : 'var(--ink)';
  return (
    <svg aria-hidden="true" width={w} height={H} className="block" data-bands={L.bands.toFixed(3)}>
      {L.bands > 0 && (
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2={period} y1="0" y2="0" spreadMethod="repeat">
          <stop offset="0" stopColor="var(--ink)" stopOpacity=".5" />
          <stop offset=".3" stopColor={tone} />
          <stop offset=".7" stopColor={tone} />
          <stop offset="1" stopColor="var(--ink)" stopOpacity=".5" />
        </linearGradient>
      )}
      <path d={path(L.agreed)} stroke={paint} strokeWidth={PITCH / 2} opacity={L.bands ? 1 : 0.5} />
      {/* the very same lines again would only darken a match; one ruling alone is set wide and thin, so it cannot pass for one */}
      {(L.bands > 0 || r.agreed == null) && <path d={path(r.agreed == null ? L.billed.filter((_, i) => i % 3 === 0) : L.billed)} stroke={paint} strokeWidth={r.agreed == null ? 0.8 : PITCH / 2} />}
    </svg>
  );
}
