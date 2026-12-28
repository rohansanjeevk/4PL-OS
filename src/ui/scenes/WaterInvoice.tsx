// One carrier invoice as a ship and its load line (#1506, The Waterline): loaded over what was agreed, the line is under
// water. A flat drawing of viz/hullLayout.ts. The figures stand in words beside it, and they are those of the price steps.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { InvoiceState } from '@/kernel/audit';
import { invoiceLevels } from '@/kernel/moneyflow';
import { numberFormat } from '@/kernel/intl';
import { cx } from '../bits';
import { layoutHull } from '../viz/hullLayout';
import { WaterDefs } from './waterparts';

const H = 172;

export default function WaterInvoice({ inv }: { inv: InvoiceState }) {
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
  const L = useMemo(() => layoutHull(l, H), [l]);
  // paise are shown on all of them or on none, so the three always add up as written
  const diff = l.agreed == null ? null : l.billed - l.agreed;
  const parts = [l.billed, l.agreed ?? 0].some((c) => c % 100 !== 0);
  const say = (c: number, whole = false) => numberFormat(inv.ccy === 'INR' ? 'en-IN' : 'en-GB', { style: 'currency', currency: inv.ccy, minimumFractionDigits: parts && !whole ? 2 : 0, maximumFractionDigits: parts && !whole ? 2 : 0 }).format(c / 100);

  const narrow = w < 520;
  const W = Math.max(240, w);
  const bow = W - (narrow ? 34 : 90); // the hull runs in from the left and ends at its bow
  const hull = `M0 0H${bow + 26}C${bow + 14} ${H * 0.35} ${bow} ${H * 0.6} ${bow - 8} ${H}H0Z`;
  const markX = narrow ? 14 : 24;
  const discX = narrow ? W * 0.52 : W * 0.4;
  const over = diff != null && diff > 0;
  const word = diff == null ? 'No agreed price to check against' : diff === 0 ? 'Billed as agreed' : `${say(Math.abs(diff))} ${over ? 'over' : 'under'} what was agreed`;
  const summary = `Billed ${say(l.billed)}. ${diff == null ? `${word}: ${l.why}.` : `Agreed ${say(l.agreed!)}. ${word}.`}`;
  // the band between the two, named when there is room for it
  const top = L.load == null ? 0 : Math.min(L.load, L.water);
  const band = L.load == null ? 0 : Math.abs(L.load - L.water);

  return (
    <section aria-label="Billed against agreed" data-testid="water-invoice" className="water-scene border-b border-line pb-2">
      <div ref={box} className="water-sky">
        {w > 0 && (
          <svg role="img" aria-label={summary} width={W} height={H} className="block">
            <WaterDefs id="wi" />
            <defs><clipPath id="wi-hull"><path d={hull} /></clipPath></defs>
            <rect x={0} width={W} y={L.water - 14} height={15} fill="url(#wi-far)" />
            <g clipPath="url(#wi-hull)">
              <rect width={W} height={H} fill="var(--scene-topside)" />
              {/* below the load line a ship is painted red; without an agreement there is no line to paint to */}
              {L.load != null && <rect y={L.load} width={W} height={H} fill="var(--scene-antifoul)" />}
              {/* a bill under its agreement leaves some of that red dry: dull there, since it is good news */}
              {L.load != null && L.water > L.load && <rect y={L.load} width={W} height={L.water - L.load} fill="var(--scene-dry)" />}
              <path d={`M0 ${H * 0.3}H${W}M0 ${H * 0.72}H${W}M${W * 0.27} 0V${H}M${W * 0.62} 0V${H}`} stroke="#000" strokeWidth="1" opacity=".28" />
            </g>
            <rect x={0} width={W} y={L.water} height={Math.max(0, H - L.water)} fill="url(#wi-sea)" opacity=".52" />
            <path d={`M0 ${L.water}H${W}`} stroke="var(--scene-line)" strokeWidth="1.5" />
            <g fontSize="11" fontWeight="600" fill="#fff" className="tnum">
              {L.marks.map((m) => (
                <g key={m.cents}>
                  <path d={`M${markX - 10} ${m.y}h7`} stroke="#fff" strokeWidth="1.5" />
                  <text x={markX} y={m.y + 4}>{say(m.cents, true)}</text>
                </g>
              ))}
            </g>
            {L.load != null && (
              <g fill="none" stroke="#fff" strokeWidth="3">
                <circle cx={discX} cy={L.load} r={narrow ? 11 : 14} />
                <path d={`M${discX - (narrow ? 20 : 26)} ${L.load}h${narrow ? 40 : 52}`} />
              </g>
            )}
            {L.load != null && <text x={discX + (narrow ? 26 : 34)} y={band < 10 ? Math.min(L.load, L.water) - 6 : L.load + 4} fontSize="12" fontWeight="600" fill="#fff">Agreed</text>}
            {L.load != null && band > 34 && (
              <g>
                <path d={`M${bow - (narrow ? 18 : 40)} ${top + 3}V${top + band - 3}`} stroke="#fff" strokeWidth="1.5" />
                <text x={bow - (narrow ? 25 : 48)} y={top + band / 2 + 4} textAnchor="end" fontSize="12" fontWeight="600" fill="#fff" className="tnum">{say(Math.abs(diff!))} {over ? 'over' : 'under'}</text>
              </g>
            )}
          </svg>
        )}
      </div>
      <div className="min-h-[84px] px-4 pt-2 sm:min-h-[46px]">
        <p className="tnum flex flex-wrap gap-x-4">
          <span className={cx('font-semibold', over && 'text-red')}>{word}</span>
          <span>Billed {say(l.billed)}</span>
          {l.agreed != null && <span>Agreed {say(l.agreed)}</span>}
        </p>
        <p className="text-small text-muted">
          {inv.source === 'sim' && 'Simulated. '}
          {l.agreed == null ? `${l.why}, so the hull has no load line.` : 'The water is what was billed, the load line what was agreed. The scale does not start at zero.'}
        </p>
      </div>
    </section>
  );
}
