import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC, PARTY } from '@/kernel/ref';
import { aboutRate, rateMoney } from '@/kernel/intl';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { collectPrices, compareWithCards, filterIndexRows, ownIndex, OWN_INDEX_SOURCE, SERIES, SERIES_LABEL, THIN_MIN_CARRIERS, THIN_MIN_PRICES, unitText, type IndexCell, type IndexRowQueue, type PriceSeries } from '@/kernel/ownindex';
import { cx, Empty, Intro, PageHead } from './bits';
import { Def } from './Explore';

const D = 864e5;
const place = (id: string) => LOC[id]?.name ?? id;
const MODE: Record<string, string> = { ocean: 'Ocean', air: 'Air', road: 'Road' };
const inr = (v: number) => aboutRate(v, 'INR'); // every figure here is a price per unit
const WEEKS = [4, 12, 26] as const;
const MAX_ROWS = 200;

function CellText({ c }: { c?: IndexCell }) {
  if (!c) return <span className="text-muted">none</span>;
  const count = `${c.n} price${c.n === 1 ? '' : 's'}, ${c.carriers} carrier${c.carriers === 1 ? '' : 's'}`;
  if (c.thin)
    return (
      <span className="text-muted" title={`Needs at least ${THIN_MIN_PRICES} prices from at least ${THIN_MIN_CARRIERS} carriers; not used for comparisons`}>
        Too few prices ({count})
      </span>
    );
  return (
    <span className="tnum">
      <b>{inr(c.median)}</b>{' '}
      <span className="text-muted">
        ({c.rangeKind === 'median' ? 'likely range' : 'lowest to highest'} {inr(c.lo)} to {inr(c.hi)}; {count})
      </span>
    </span>
  );
}

/** Analytics → Own index (#405): weekly prices on our own lanes from tender bids, accepted load tenders and paid invoices, kept apart. Internal. */
export function OwnIndexView() {
  const k = useKernel();
  const [series, setSeries] = useState<PriceSeries | 'all'>('all');
  const [weeks, setWeeks] = useState<(typeof WEEKS)[number]>(12);
  const [queue, setQueue] = useState<IndexRowQueue>('all');
  const points = useMemo(() => collectPrices({ rfqs: k.rfqs.values(), loads: k.loads.values(), invoices: k.invoices, shipments: k.shipments }), [k.rfqs, k.loads, k.invoices, k.shipments]);
  const period = useMemo(() => ({ from: k.now - weeks * 7 * D, to: k.now + D }), [k.now, weeks]);
  const cells = useMemo(() => ownIndex(points, period), [points, period]);
  const shown = useMemo(() => (series === 'all' ? SERIES : [series]), [series]);
  const rows = useMemo(() => {
    const m = new Map<string, { lane: string; mode: string; from: string; to: string; unit: string; week: string; weekStart: number; by: Partial<Record<PriceSeries, IndexCell>> }>();
    for (const c of cells) {
      if (!shown.includes(c.series)) continue;
      const key = `${c.lane}§${c.unit}§${c.week}`;
      const r = m.get(key) ?? { lane: c.lane, mode: c.mode, from: c.from, to: c.to, unit: c.unit, week: c.week, weekStart: c.weekStart, by: {} };
      r.by[c.series] = c;
      m.set(key, r);
    }
    return [...m.values()].sort((a, b) => a.lane.localeCompare(b.lane) || a.unit.localeCompare(b.unit) || b.weekStart - a.weekStart);
  }, [cells, shown]);
  const shownRows = useMemo(() => filterIndexRows(rows, queue, shown), [rows, queue, shown]);
  const thin = cells.filter((c) => shown.includes(c.series) && c.thin).length;
  const compared = useMemo(() => shown.map((s) => ({ s, list: compareWithCards(cells, k.rateCards, k.now, s) })), [cells, k.rateCards, k.now, shown]);
  const sim = k.workspace === 'sandbox';
  return (
    <div className="scroll-y h-full text-body" aria-label="Own market index">
      <PageHead
        eyebrow="Internal: never shown to a client"
        title={<>Own market index <Def name={OTHER_DEFINITIONS.ownIndex.name} text={OTHER_DEFINITIONS.ownIndex.definition} /></>}
        sub={
          <>
            <Intro className="" more={<>What transporters asked for and were paid on our own lanes, by lane, unit and week: tender bids are offers, accepted load tenders are agreed prices, and paid invoices are base freight after audit (fuel and extras left out). The three are shown side by side and never added together.</>}>
              What transporters asked for and were paid on our own lanes, by lane, unit and week. A week with fewer than {THIN_MIN_PRICES} prices or from fewer than {THIN_MIN_CARRIERS} carriers is marked too few prices and not used for comparisons.
            </Intro>
            {sim ? <div className="text-small text-amber">Practice workspace: these prices are simulated and stay in the practice workspace.</div> : <div className="text-small">Live workspace prices only.</div>}
          </>
        }
      />
      <div className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Price series">
        {(['all', ...SERIES] as const).map((s) => (
          <button key={s} className={cx('rounded-[4px] px-2 py-1', series === s ? 'bg-ink text-raise' : 'hover:bg-hover')} onClick={() => setSeries(s)} aria-pressed={series === s}>
            {s === 'all' ? 'All three, side by side' : SERIES_LABEL[s]}
          </button>
        ))}
        <span className="ml-3 text-muted">Last</span>
        {WEEKS.map((w) => (
          <button key={w} className={cx('rounded-[4px] px-2 py-1', weeks === w ? 'bg-ink text-raise' : 'hover:bg-hover')} onClick={() => setWeeks(w)} aria-pressed={weeks === w}>
            {w} weeks
          </button>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1" role="group" aria-label="Lane weeks by queue">
        {(
          [
            ['attention', 'Needs attention', 'Queue: lane weeks with no usable series'],
            ['thin', 'Too few prices', 'Queue: lane weeks with a series marked too few prices'],
            ['usable', 'Usable', 'Queue: lane weeks with a usable series'],
            ['all', 'All lane weeks', 'Queue: every lane week'],
          ] as const
        ).map(([v, label, aria]) => (
          <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {label}
          </button>
        ))}
        <span className="ml-auto text-[12px] text-muted" data-testid="ownindex-queue-count">
          {shownRows.length} of {rows.length} shown
        </span>
      </div>
      {rows.length === 0 ? (
        <div className="mt-3">
          <Empty title="No prices in this period">Prices appear here from lane tender bids, load tenders a carrier accepted, and carrier invoices approved in Freight audit.</Empty>
        </div>
      ) : (
        <>
          <p className="tnum mt-2 text-muted" data-testid="ownindex-summary">
            {rows.length} lane weeks from {points.filter((p) => p.at >= period.from && shown.includes(p.series)).length} prices; {thin} marked too few prices. Figures in INR per unit.
          </p>
          {!shownRows.length && <p className="mt-2 text-muted">No lane weeks in this queue.</p>}
          <div className="overflow-x-auto">
          <table className="mt-1 w-full max-w-[1200px]" aria-label="Own index by lane and week">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1 font-medium">Lane</th>
                <th className="font-medium">Per</th>
                <th className="font-medium">Week</th>
                {shown.map((s) => (
                  <th key={s} className="font-medium">
                    {SERIES_LABEL[s]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shownRows.slice(0, MAX_ROWS).map((r) => (
                <tr key={`${r.lane}${r.unit}${r.week}`} className="border-b border-line2 align-top">
                  <td className="py-1 pr-3">
                    {MODE[r.mode] ?? r.mode}: {place(r.from)} → {place(r.to)}
                  </td>
                  <td className="pr-3">{unitText(r.unit)}</td>
                  <td className="tnum pr-3">{r.week}</td>
                  {shown.map((s) => (
                    <td key={s} className="pr-3">
                      <CellText c={r.by[s]} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          {shownRows.length > MAX_ROWS && <p className="mt-1 text-muted">Showing the first {MAX_ROWS} of {shownRows.length} lane weeks.</p>}
        </>
      )}
      <h2 className="mt-5 text-section font-semibold">Contracted rates against the own index</h2>
      <p className="mt-1 max-w-[980px] text-muted">
        Each rate card's base rate against the newest week with enough prices, through the same comparison as typed-in market figures (Freight spend), with the source named "{OWN_INDEX_SOURCE}". Containers and air per kg for now; road trips by truck type follow with the road market units (#398).
      </p>
      <div className="mt-2 space-y-3" data-testid="ownindex-compare">
        {compared.every((x) => x.list.length === 0) ? (
          <p className="text-muted">No lane has both a usable week and a rate card with a rate in the same unit.</p>
        ) : (
          compared.flatMap(({ s, list }) =>
            list.map((b) => (
              <div key={b.entry.ref} className="max-w-[1000px] rounded-[4px] border border-line p-3">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <b>{OWN_INDEX_SOURCE}</b>
                  <span>{SERIES_LABEL[s]}</span>
                  <span className="tnum">
                    {inr(b.entry.value)} per {b.entry.unit}
                  </span>
                  <span className="text-muted">
                    {place(b.entry.from)} → {place(b.entry.to)}; {b.entry.indexLane}
                  </span>
                </div>
                <table className="mt-1 w-full" aria-label={`Contracts against the own index, ${SERIES_LABEL[s]}`}>
                  <tbody>
                    {b.contracts.map((c) => (
                      <tr key={c.carrier} className="tnum border-b border-line2">
                        <td className="py-1">{PARTY[c.carrier]?.name ?? c.carrier}</td>
                        <td className="text-right">{rateMoney(c.rate, c.ccy)}</td>
                        <td className="text-right text-muted">{c.ccy !== 'INR' ? inr(c.inIndexCcy) : ''}</td>
                        <td className={cx('w-[220px] pl-4', c.diffPct > 0.05 ? 'text-red' : c.diffPct < -0.05 ? 'text-ok' : '')}>
                          {Math.abs(c.diffPct) < 0.005 ? 'at the own index' : `${(Math.abs(c.diffPct) * 100).toFixed(1)}% ${c.diffPct > 0 ? 'above' : 'below'} the own index`}
                        </td>
                        <td className="text-muted">{c.valid ? '' : 'card not valid that week'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )),
          )
        )}
      </div>
      </div>
    </div>
  );
}
