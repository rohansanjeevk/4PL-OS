// The market beside contracted rates (#398): small pieces the rate cards, container choice, freight audit and lane
// tenders show. Every figure comes through the market sources (kernel/sources.ts → sources.market.load()) and is compared
// by kernel/market.ts. Internal: none of this is in anything a client sees.
import { useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { sources } from '@/kernel/sources';
import { bidGap, cardMarket, invoiceMarketNotes, marketFigures, marketSeries, projectMarketSettings, trendFor, type MarketFigure, type MarketProvider, type MarketSeries, type MarketSettings } from '@/kernel/market';
import { aboutRate, rateMoney } from '@/kernel/intl';
import { money, type CardState, type InvoiceState } from '@/kernel/audit';
import type { LoadState } from '@/kernel/orders';
import type { RfqLane } from '@/kernel/rfq';
import type { Ccy } from '@/kernel/orders';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { PARTY } from '@/kernel/ref';
import { cx } from './bits';
import { Def } from './Explore';

export const shortDay = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const gapText = (d: number) => (Math.abs(d) < 0.005 ? 'at market' : `${(Math.abs(d) * 100).toFixed(1)}% ${d > 0 ? 'above' : 'below'} market`);
export const unitText = (f: Pick<MarketFigure, 'unit' | 'truck'>) => (f.unit === 'index' ? 'index' : `per ${f.unit}${f.truck ? ` (${f.truck})` : ''}`);
const viaText = (f: MarketFigure) => (f.via === 'sample' ? ', practice figure' : f.via === 'feed' ? ', from a feed' : f.via === 'link' ? ", a transporter's quote by link" : '');

type Market = { figures: MarketFigure[]; series: MarketSeries[]; settings: MarketSettings & { by?: string; at?: number } };
// one reading per state of the log and clock, shared by every row that shows the market
const cache = new WeakMap<object, { now: number; m: Market }>();
// the providers load on demand through the sources seam (#2123), once; until they arrive a screen
// shows no market line, then the figures appear
let loadedProviders: MarketProvider[] | null = null;
let providersPromise: Promise<MarketProvider[]> | null = null;
const loadProviders = () => (providersPromise ??= sources.market.load().then((p) => (loadedProviders = p)));
/** Every market figure, its series and the admin's settings, read through the sources seam. */
export function useMarket(): Market {
  const k = useKernel();
  const [providers, setProviders] = useState<MarketProvider[] | null>(loadedProviders);
  useEffect(() => {
    if (!providers) void loadProviders().then(setProviders);
  }, [providers]);
  return useMemo(() => {
    const settings = projectMarketSettings(k.events);
    if (!providers) return { figures: [], series: [], settings };
    const hit = cache.get(k.events);
    if (hit && hit.now === k.now) return hit.m;
    const figures = marketFigures(providers, { events: k.events, now: k.now });
    const m = { figures, series: marketSeries(figures, k.now, settings), settings };
    cache.set(k.events, { now: k.now, m });
    return m;
  }, [k.events, k.now, providers]);
}

/** Rate cards: the market under the base rate, and what the rate would be at today's market by any trend index. */
export function CardMarketLine({ c }: { c: CardState }) {
  const k = useKernel();
  const { series, settings } = useMarket();
  const rows = useMemo(() => cardMarket(c, series, k.now, settings), [c, series, k.now, settings]);
  const trends = useMemo(() => trendFor(c, series, k.now, settings), [c, series, k.now, settings]);
  if (!rows.length && !trends.length) return null;
  return (
    <div className="mt-1 space-y-0.5 text-[11.5px]" data-testid="card-market">
      {rows.map((r) => (
        <div key={r.series.key} className={cx(r.stale && 'opacity-60')}>
          <span className="text-muted">Market </span>
          {rateMoney(r.figure.value, r.figure.ccy)} {unitText(r.figure)} <span className="text-muted">({r.figure.source}, {shortDay(r.figure.asOf)}{viaText(r.figure)})</span>{' '}
          <span className={cx(!r.stale && !r.estimate && r.diffPct > settings.marginPct / 100 ? 'text-red' : 'text-muted')}>
            {r.estimate ? `card ${rateMoney(r.rate, c.ccy)} per tonne, an estimate: ${r.estimate}; ` : r.anyTruck ? 'card has one rate for any truck; ' : ''}
            {gapText(r.diffPct)}
          </span>
          {r.stale && <span className="ml-1 text-amber">out of date</span>}
        </div>
      ))}
      {trends.map((t) => (
        <div key={t.series.key} className={cx(t.stale && 'opacity-60')} title={t.assumption}>
          <span className="text-muted">At today’s market (estimate, {t.series.source}) </span>
          {t.missing ? (
            <span className="text-muted">none: {t.missing}</span>
          ) : (
            <>
              {t.rates.map((x) => `${aboutRate(x.atMarket, c.ccy)}${x.key === '*' ? '' : ` ${x.key}`}`).join(', ')}{' '}
              <span className="text-muted">({t.factor! >= 1 ? '+' : '−'}{(Math.abs(t.factor! - 1) * 100).toFixed(1)}% since the card started)</span>
            </>
          )}
          {t.stale && <span className="ml-1 text-amber">out of date</span>}
        </div>
      ))}
    </div>
  );
}

/** Lane tenders: the bid's gap to the latest market figure for the lane. */
export function BidMarketCell({ lane, bid }: { lane: RfqLane; bid: { rate: number; ccy: Ccy } }) {
  const k = useKernel();
  const { series, settings } = useMarket();
  const g = useMemo(() => bidGap(lane, bid, series, k.now, settings), [lane, bid, series, k.now, settings]);
  if (!g) return <span className="text-muted">no figure</span>;
  return (
    <span className={cx(g.stale ? 'text-muted' : g.diffPct > settings.marginPct / 100 ? 'text-red' : g.diffPct < 0 ? 'text-ok' : '')} title={`${g.figure.source}: ${rateMoney(g.figure.value, g.figure.ccy)} ${unitText(g.figure)} for ${shortDay(g.figure.asOf)}${g.stale ? ', out of date' : ''}`}>
      {g.diffPct > 0 ? '+' : '−'}
      {(Math.abs(g.diffPct) * 100).toFixed(0)}%{g.stale && <span className="ml-1 text-[11px] text-amber">out of date</span>}
    </span>
  );
}
export const BidMarketHead = () => (
  <span className="inline-flex items-center gap-1">
    vs market <Def name={OTHER_DEFINITIONS.marketGap.name} text={OTHER_DEFINITIONS.marketGap.definition} />
  </span>
);

/** Freight audit: base freight billed well above the market, as context. Never a dispute reason on its own. */
export function InvoiceMarketNotes({ inv }: { inv: InvoiceState }) {
  const k = useKernel();
  const { series, settings } = useMarket();
  const byShipment = useMemo(() => {
    const m = new Map<string, LoadState>();
    for (const l of k.loads.values()) if (l.shipmentId) m.set(l.shipmentId, l);
    return m;
  }, [k.loads]);
  const notes = useMemo(() => invoiceMarketNotes(inv, k.shipments, byShipment, series, settings), [inv, k.shipments, byShipment, series, settings]);
  if (!notes.length) return null;
  return (
    <div className="mx-4 my-3 rounded-[4px] border border-line bg-panel p-3 text-[12.5px]" data-testid="invoice-market">
      <div className="font-medium">
        Market context <Def name={OTHER_DEFINITIONS.marketGap.name} text={OTHER_DEFINITIONS.marketGap.definition} />
      </div>
      <p className="text-muted">Billed well above the market figure for the lane on the invoice date. Context only: it is not a reason to dispute on its own, and the contract check above decides.</p>
      <ul className="mt-1 list-disc pl-5">
        {notes.map((n) => (
          <li key={n.n} className="tnum">
            Line {n.n}: about {(n.diffPct * 100).toFixed(0)}% above market ({money(n.marketTotal, inv.ccy as Ccy)} for {n.unit === 'kg' ? `${Math.round(n.units).toLocaleString('en-IN')} kg` : `${n.units} × ${n.unit}`} at {rateMoney(n.figure.value, n.figure.ccy)} {unitText(n.figure)}, {n.figure.source}, {shortDay(n.figure.asOf)})
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Container choice: the market per box on the sea leg, beside the contract rates. */
export function BoxMarketLine({ from, to, cards }: { from: string; to: string; cards: CardState[] }) {
  const k = useKernel();
  const { series, settings } = useMarket();
  const rows = useMemo(() => {
    const out: { key: string; figure: MarketFigure; stale: boolean; gaps: string[] }[] = [];
    for (const sr of series.filter((x) => x.from === from && x.to === to && (x.unit === '40ft container' || x.unit === '20ft container'))) {
      const gaps = cards.flatMap((c) => cardMarket(c, [sr], k.now, settings).map((r) => `${PARTY[c.partyId]?.name ?? c.partyId} ${r.equipment} ${gapText(r.diffPct)}`));
      out.push({ key: sr.key, figure: sr.latest, stale: sr.stale, gaps });
    }
    return out;
  }, [series, from, to, cards, k.now, settings]);
  if (!rows.length) return null;
  return (
    <div className="mt-2 space-y-0.5 text-[12px]" data-testid="box-market">
      {rows.map((r) => (
        <div key={r.key} className={cx(r.stale && 'opacity-60')}>
          <span className="text-muted">Market </span>
          {rateMoney(r.figure.value, r.figure.ccy)} {unitText(r.figure)} <span className="text-muted">({r.figure.source}, {shortDay(r.figure.asOf)}{viaText(r.figure)})</span>
          {r.gaps.length > 0 && <span className="text-muted">: {r.gaps.join('; ')}</span>}
          {r.stale && <span className="ml-1 text-amber">out of date</span>}
        </div>
      ))}
    </div>
  );
}
