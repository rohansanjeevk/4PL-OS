// One carrier invoice from its contract price to its billed price, charge by charge (#1076). Each row is a charge, so
// the drawing reads as its own table. Only differences are drawn as bars; the scale runs between the two prices.
import { useMemo } from 'react';
import { money, type InvoiceState } from '@/kernel/audit';
import { priceSteps, type PriceStep } from '@/kernel/moneyflow';
import { cx } from './bits';
import { scaleStart } from './numberwords';

const KIND: Record<PriceStep['kind'], { colour: string; word: string }> = {
  over: { colour: 'var(--red)', word: 'over contract' },
  under: { colour: 'var(--ok)', word: 'under contract' },
  unproven: { colour: 'var(--amber)', word: 'not proven' },
  accepted: { colour: 'var(--faint)', word: 'accepted' },
  within: { colour: 'var(--faint)', word: 'within tolerance' },
};

export function PriceSteps({ inv }: { inv: InvoiceState }) {
  const p = useMemo(() => priceSteps(inv), [inv]);
  if (!p.steps.some((s) => s.kind !== 'within')) return null;
  let at = p.contract;
  const rows = p.steps.map((s) => ({ ...s, a: at, b: (at += s.delta) }));
  const all = [p.contract, ...rows.flatMap((r) => [r.a, r.b])];
  const lo = Math.min(...all);
  const span = Math.max(...all) - lo || 1;
  const x = (v: number) => ((v - lo) / span) * 100;
  const grid = 'grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_6rem] items-center gap-x-3 sm:gap-x-4 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_7rem]';
  const End = ({ label, v, next }: { label: string; v: number; next: boolean }) => (
    <li className={cx(grid, 'h-8')}>
      <span className="font-semibold">{label}</span>
      <span className="relative h-full" aria-hidden="true">
        <i className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink" style={{ left: `${x(v)}%` }} />
        <i className={cx('absolute w-px -translate-x-1/2', next ? 'bottom-0 top-1/2' : 'bottom-1/2 top-0')} style={{ left: `${x(v)}%`, background: 'var(--axis)' }} />
      </span>
      <b className="tnum text-right font-semibold">{money(v, inv.ccy)}</b>
    </li>
  );
  return (
    <section className="border-b border-line px-4 pb-3 pt-3 text-body" data-testid="price-steps">
      <h3 className="text-body font-semibold">From contract price to billed price</h3>
      <ol className="mt-1">
        <End label="Contract price" v={p.contract} next />
        {rows.map((r, i) => (
          <li key={i} className={cx(grid, 'h-9')} title={r.why}>
            <span className="min-w-0 leading-tight">
              <span className="block truncate">{r.label}</span>
              <span className="block truncate text-small text-muted">{KIND[r.kind].word}</span>
            </span>
            <span className="relative h-full" aria-hidden="true">
              <i className="absolute top-0 h-1/2 w-px -translate-x-1/2" style={{ left: `${x(r.a)}%`, background: 'var(--axis)' }} />
              <i className="absolute bottom-0 h-1/2 w-px -translate-x-1/2" style={{ left: `${x(r.b)}%`, background: 'var(--axis)' }} />
              <i className="absolute top-1/2 h-2.5 -translate-y-1/2 rounded-[2px]" style={{ left: `${x(Math.min(r.a, r.b))}%`, width: `max(2px, ${(Math.abs(r.delta) / span) * 100}%)`, background: KIND[r.kind].colour }} />
            </span>
            <span className="tnum text-right">{r.delta > 0 ? '+' : '−'}{money(Math.abs(r.delta), inv.ccy)}</span>
          </li>
        ))}
        <End label="Billed" v={p.billed} next={false} />
      </ol>
      <p className="mt-1 text-small text-muted">
        {p.same ? `${p.same} other charge${p.same === 1 ? '' : 's'} billed as agreed. ` : ''}{scaleStart(money(lo, inv.ccy), money(0, inv.ccy))}
      </p>
    </section>
  );
}
