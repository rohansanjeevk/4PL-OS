import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { conv, legContract } from '@/kernel/audit';
import { sources } from '@/kernel/sources';
import { dutyTable } from '@/kernel/tariff';
import { laneHistory } from '@/kernel/lanecost';
import { laneFrom, laneTo, type Lane } from '@/kernel/lanes';
import type { Ccy } from '@/kernel/orders';
import type { ShipmentState } from '@/kernel/types';
import { DEFAULT_ASSUMPTIONS } from '@/kernel/lanecost';
import { FREIGHT_LABEL, INCOTERMS, INCOTERM_LABEL, MAX_OPTIONS, MIN_OPTIONS, compareLanded, type FreightSource, type Incoterm, type LandedOption, type OptionResult } from '@/kernel/landedcompare';
import { Btn, cx, Empty, PageHead } from './bits';
import { useCostInputs } from './costinputs';
import { useMarket } from './MarketBeside';
import { Def } from './Explore';

const D = 864e5;
const place = (id: string) => LOC[id]?.name ?? id;
const inr = (v: number | null) => (v == null ? '—' : Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(2)} cr` : Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(2)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
const d1 = (v: number | null) => (v == null ? '—' : `${v.toFixed(1)} d`);
const sel = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[16px] sm:text-[12.5px] text-ink';
const num = cx(sel, 'w-[90px] text-right');
const CCYS: Ccy[] = ['INR', 'USD', 'EUR'];
const SOURCES: FreightSource[] = ['contract', 'market', 'should-cost', 'entered'];
const laneName = (l: Lane) => `${place(laneFrom(l))} → ${place(laneTo(l))} (${[...new Set(l.legs.map((x) => x.mode))].join(', ')})`;

type Row = { label: string; laneId: string; incoterm: Incoterm; price: string; ccy: Ccy; hs: string; preference: boolean; loads: string; freight: FreightSource; entered: string };
type Order = { qty: string; weightKg: string; holding: string; service: string; dailyUse: string };
const blank = (laneId: string): Row => ({ label: '', laneId, incoterm: 'FOB', price: '', ccy: 'USD', hs: '', preference: false, loads: '1', freight: 'contract', entered: '' });
const toNum = (s: string) => (s.trim() === '' ? NaN : Number(s.replace(/[,\s₹$€]/g, '')));

/** Orders → Compare landed cost (#499): two to five ways of buying one item, costed to the buyer's site. */
export function LandedCompareView() {
  const k = useKernel();
  const now = k.now;
  const live = k.workspace === 'live';
  const lanes = sources.lanes.all();
  // the default options: lanes from abroad into the country most lanes import into, so the two compare like for like
  const pick = useMemo(() => {
    const into = new Map<string, Lane[]>();
    for (const l of lanes) {
      const from = LOC[laneFrom(l)]?.country ?? '';
      const to = LOC[laneTo(l)]?.country ?? '';
      if (from && to && from !== to) into.set(to, [...(into.get(to) ?? []), l]);
    }
    const best = [...into.values()].sort((x, y) => y.length - x.length)[0];
    return best && best.length >= 2 ? best : lanes;
  }, [lanes]);
  // practice options in the sandbox only; in live every figure is the buyer's own
  const [rows, setRows] = useState<Row[]>(() =>
    !live && pick.length >= 2
      ? [
          { ...blank(pick[0].id), label: `Supplier near ${place(laneFrom(pick[0]))}`, price: '10', hs: '84818090', loads: '1' },
          { ...blank(pick[1].id), label: `Supplier near ${place(laneFrom(pick[1]))}`, price: '11', hs: '84818090', incoterm: 'CIF', loads: '1' },
        ]
      : [blank(pick[0]?.id ?? ''), blank(pick[1]?.id ?? pick[0]?.id ?? '')],
  );
  const [order, setOrder] = useState<Order>({ qty: live ? '' : '1000', weightKg: live ? '' : '12000', holding: String(DEFAULT_ASSUMPTIONS.holdingRatePct), service: String(DEFAULT_ASSUMPTIONS.serviceLevelPct), dailyUse: '' });
  const market = useMarket();
  const ships = useMemo(() => [...k.archived.values(), ...k.shipments.values()], [k.archived, k.shipments]);
  const legCost = useMemo(() => (s: ShipmentState, seq: number) => {
    const lc = legContract(s, seq, k.rateCards, k.loads);
    return lc.source === 'none' ? null : lc.expected.reduce((t, x) => t + conv(x.amount, x.ccy, 'INR'), 0);
  }, [k.rateCards, k.loads]);
  const history = useMemo(() => laneHistory(ships, now - 180 * D, now, legCost), [ships, now, legCost]);
  const duty = useMemo(() => dutyTable({ events: k.events, live }), [k.events, live]);
  const costInputs = useCostInputs();

  const options: LandedOption[] = rows.map((r) => ({ label: r.label, laneId: r.laneId, incoterm: r.incoterm, unitPrice: toNum(r.price), ccy: r.ccy, hs: r.hs, preference: r.preference, loads: toNum(r.loads), freight: r.freight, ...(r.freight === 'entered' ? { enteredFreightInr: toNum(r.entered) } : {}) }));
  const inputs = { qty: toNum(order.qty), weightKg: order.weightKg.trim() === '' ? 0 : toNum(order.weightKg), holdingRatePct: toNum(order.holding), serviceLevelPct: toNum(order.service), dailyUse: order.dailyUse.trim() === '' ? null : toNum(order.dailyUse) };
  const cmp = compareLanded(options, inputs, {
    cards: k.rateCards.values(),
    series: market.series,
    marketSettings: market.settings,
    costInputs,
    now,
    lane: sources.lanes.byId,
    planned: sources.lanes.duration,
    history,
    duty,
    live,
  });
  const set = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const def = OTHER_DEFINITIONS.landedCompare;
  const simulated = !live || cmp.results.some((r) => r.freight?.simulated) || duty.simulated;

  if (!lanes.length)
    return (
      <Empty title="No lanes in the lane book yet">
        Add the lanes you buy on (Network → Lanes) to compare landed cost by supplier and origin.
      </Empty>
    );
  return (
    <div className="text-body" data-testid="landed-compare">
      <PageHead
        title={
          <>
            Compare landed cost <Def name={def.name} text={def.definition} />
          </>
        }
        sub={
          <>
            <div>Which way of buying one item is cheapest at your site, not only ex-works. Every total is an estimate for a future order.</div>
            {simulated && (
        <div className="text-small text-amber" data-testid="landed-simulated">
          {!live ? 'Practice data: the lanes, rate cards and market figures here are simulated. ' : ''}
          {duty.simulated ? 'Duties use sample rates by HS chapter, not the customs tariff.' : ''}
        </div>
      )}
          </>
        }
      />
      <div className="space-y-3 px-5 pb-6 pt-4">
      <fieldset className="flex flex-wrap items-end gap-3">
        <legend className="sr-only">The order</legend>
        {(
          [
            ['qty', 'Quantity, units'],
            ['weightKg', 'Chargeable weight, kg'],
            ['holding', 'Holding, % a year'],
            ['service', 'Service level, %'],
            ['dailyUse', 'Daily use, units (optional)'],
          ] as [keyof Order, string][]
        ).map(([f, l]) => (
          <label key={f} className="flex flex-col gap-0.5 text-muted">
            {l}
            <input className={num} inputMode="decimal" aria-label={l} value={order[f]} onChange={(e) => setOrder({ ...order, [f]: e.target.value })} />
          </label>
        ))}
      </fieldset>
      {cmp.errors.length > 0 && (
        <ul className="text-red" role="alert">
          {cmp.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px]">
          <thead className="text-left text-[11.5px] text-muted">
            <tr>
              <th className="py-1 font-medium">Option</th>
              <th className="font-medium">Lane</th>
              <th className="font-medium">Incoterm</th>
              <th className="font-medium">Price a unit</th>
              <th className="font-medium">HS code</th>
              <th className="font-medium">Containers or trips</th>
              <th className="font-medium">Freight from</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const res = cmp.results[i];
              return (
                <tr key={i} className="border-t border-line align-top" data-testid="landed-option">
                  <td className="py-1 pr-2">
                    <input className={cx(sel, 'w-[150px]')} aria-label={`Option ${i + 1} name`} placeholder="Supplier" value={r.label} onChange={(e) => set(i, { label: e.target.value })} />
                  </td>
                  <td className="pr-2">
                    <select className={cx(sel, 'max-w-[230px]')} aria-label={`Option ${i + 1} lane`} value={r.laneId} onChange={(e) => set(i, { laneId: e.target.value })}>
                      {lanes.map((l) => (
                        <option key={l.id} value={l.id}>
                          {laneName(l)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="pr-2">
                    <select className={sel} aria-label={`Option ${i + 1} incoterm`} value={r.incoterm} onChange={(e) => set(i, { incoterm: e.target.value as Incoterm })} title={INCOTERM_LABEL[r.incoterm]}>
                      {INCOTERMS.map((t) => (
                        <option key={t} value={t} title={INCOTERM_LABEL[t]}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="whitespace-nowrap pr-2">
                    <input className={cx(num, 'w-[80px]')} inputMode="decimal" aria-label={`Option ${i + 1} price a unit`} value={r.price} onChange={(e) => set(i, { price: e.target.value })} />{' '}
                    <select className={sel} aria-label={`Option ${i + 1} currency`} value={r.ccy} onChange={(e) => set(i, { ccy: e.target.value as Ccy })}>
                      {CCYS.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </td>
                  <td className="pr-2">
                    <input className={cx(sel, 'w-[96px]')} aria-label={`Option ${i + 1} HS code`} value={r.hs} onChange={(e) => set(i, { hs: e.target.value })} />
                    <label className="mt-0.5 flex items-center gap-1 text-[11.5px] text-muted">
                      <input type="checkbox" checked={r.preference} onChange={(e) => set(i, { preference: e.target.checked })} /> Qualifies for a trade agreement
                    </label>
                  </td>
                  <td className="pr-2">
                    <input className={cx(num, 'w-[60px]')} inputMode="numeric" aria-label={`Option ${i + 1} containers or trips`} value={r.loads} onChange={(e) => set(i, { loads: e.target.value })} />
                  </td>
                  <td className="pr-2">
                    <select className={sel} aria-label={`Option ${i + 1} freight from`} value={r.freight} onChange={(e) => set(i, { freight: e.target.value as FreightSource })}>
                      {SOURCES.map((s) => (
                        <option key={s} value={s} disabled={s !== 'entered' && !!res && res.lane != null && !res.freightOffered.includes(s)}>
                          {FREIGHT_LABEL[s]}
                          {s !== 'entered' && res?.lane && !res.freightOffered.includes(s) ? ' (not on every leg)' : ''}
                        </option>
                      ))}
                    </select>
                    {r.freight === 'entered' && <input className={cx(num, 'mt-0.5 block w-[110px]')} inputMode="decimal" aria-label={`Option ${i + 1} freight quote in rupees`} placeholder="₹ for the lane" value={r.entered} onChange={(e) => set(i, { entered: e.target.value })} />}
                  </td>
                  <td>
                    <Btn kind="line" disabled={rows.length <= MIN_OPTIONS} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                      Remove
                    </Btn>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Btn kind="line" disabled={rows.length >= MAX_OPTIONS} onClick={() => setRows((rs) => [...rs, blank(pick[0]?.id ?? '')])}>
        Add an option
      </Btn>

      <Results results={cmp.results} cheapest={cmp.cheapest} spreadCounted={cmp.spreadCounted} />
      <div className="text-[11.5px] text-muted">
        <div className="font-medium text-ink">Assumptions</div>
        <ul className="list-disc pl-4">
          {cmp.assumptions.map((a) => (
            <li key={a}>{a}</li>
          ))}
          <li>Freight base rates only, before surcharges; the leg inside India is left out of the assessable value.</li>
        </ul>
      </div>
      </div>
    </div>
  );
}

function Results({ results, cheapest, spreadCounted }: { results: OptionResult[]; cheapest: number | null; spreadCounted: boolean }) {
  const lines: [string, (r: OptionResult) => React.ReactNode][] = [
    ['Goods (quote)', (r) => inr(r.goodsInr)],
    ['Freight paid by you', (r) => (r.freightPaidInr == null ? '—' : r.freightPaidInr === 0 ? 'In the price' : `${inr(r.freightPaidInr)} · ${FREIGHT_LABEL[r.freight!.source].toLowerCase()}${r.freight!.simulated ? ', simulated' : ''}`)],
    ['Insurance (assumption)', (r) => (r.insuranceInr === 0 ? 'In the price' : inr(r.insuranceInr))],
    ['Duties and taxes (estimate)', (r) => (r.importInto == null ? 'Not an import' : r.dutiesInr === 0 && r.option.incoterm === 'DDP' ? 'In the price' : r.dutiesInr == null ? '—' : `${inr(r.dutiesInr)}${r.rate ? ` · HS ${r.rate.hs}${r.rate.agreement ? `, ${r.rate.agreement}` : ''}` : ''}`)],
    ['Landed cost (estimate)', (r) => <b>{inr(r.landedInr)}</b>],
    ['Landed a unit', (r) => (r.landedPerUnitInr == null ? '—' : `₹${r.landedPerUnitInr.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`)],
    ['Transit, door to door', (r) => (r.transit == null ? '—' : r.transit.from === 'history' ? `${d1(r.transit.p50)} (${d1(r.transit.p10)} to ${d1(r.transit.p90)}, ${r.transit.shipments} shipments)` : `${d1(r.transit.p50)} planned, no deliveries yet`)],
    ['Holding in transit (estimate)', (r) => inr(r.pipelineInr)],
    [`Safety stock for the spread (estimate${spreadCounted ? '' : ', not in the total'})`, (r) => inr(r.spreadInr)],
    ['Total (estimate)', (r) => <b>{inr(r.totalInr)}</b>],
  ];
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px]" data-testid="landed-results">
        <thead className="text-left text-[11.5px] text-muted">
          <tr>
            <th className="py-1 font-medium" />
            {results.map((r, i) => (
              <th key={i} className={cx('px-2 font-medium', i === cheapest && 'text-ok')}>
                {r.option.label || `Option ${i + 1}`}
                {i === cheapest && <span data-testid="landed-cheapest"> · cheapest landed</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map(([l, f]) => (
            <tr key={l} className="border-t border-line">
              <td className="py-1 pr-2 text-muted">{l}</td>
              {results.map((r, i) => (
                <td key={i} className={cx('px-2', i === cheapest && 'bg-raise')}>
                  {f(r)}
                </td>
              ))}
            </tr>
          ))}
          <tr className="border-t border-line align-top">
            <td className="py-1 pr-2 text-muted">Notes</td>
            {results.map((r, i) => (
              <td key={i} className="px-2 text-[11.5px] text-muted">
                {[...r.errors, ...r.notes].map((n) => (
                  <div key={n}>{n}</div>
                ))}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
