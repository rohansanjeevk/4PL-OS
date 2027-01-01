// Freight spend → contract rates against the market (#206, widened by #398): enter a figure by hand or import a
// sheet, the history of each source and lane drawn over time, the carriers above the market, and the admin's
// margin and out-of-date limit. Internal: never shown to a client.
import { useMemo, useState } from 'react';
import { aboutRate, rateMoney } from '@/kernel/intl';
import { useKernel } from '@/kernel/kernel';
import { LOC, PARTY } from '@/kernel/ref';
import { money } from '@/kernel/audit';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { benchmark, UNITS, type IndexEntry, type MarketUnit } from '@/kernel/spend';
import { aboveMarket, DEFAULT_MARKET, filterMarketSeries, isStale, marketRef, marketSettingsErrors, type MarketSeries, type MarketSeriesQueue } from '@/kernel/market';
import type { Ccy } from '@/kernel/orders';
import { hash } from '@/kernel/ids';
import { POOL_MIN_PRICES, POOL_MIN_TEAMS } from '@/kernel/pool';
import { POOLED_SOURCE, pooledEntries } from '@/kernel/pooledindex';
import { Btn, cx } from './bits';
import { Def } from './Explore';
import { Later, SheetImport } from './screens';
import { gapText, shortDay, unitText, useMarket } from './MarketBeside';

const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const place = (id: string) => LOC[id]?.name ?? id;
const laneText = (from: string, to: string, mode?: string) => (from === '*' ? `every ${mode ?? ''} lane`.replace('  ', ' ') : `${place(from)} → ${place(to)}`);
type Form = { source: string; indexLane: string; lane: string; value: string; ccy: Ccy; unit: MarketUnit; truck: string; mode: 'ocean' | 'air' | 'road'; basePeriod: string; asOf: string };

/** The history of one series as a line, with hover detail on every point. */
function Line({ sr }: { sr: MarketSeries }) {
  const pts = sr.points;
  if (pts.length < 2) return null;
  const W = 260;
  const H = 56;
  const t0 = pts[0].asOf;
  const t1 = pts[pts.length - 1].asOf;
  const lo = Math.min(...pts.map((p) => p.value));
  const hi = Math.max(...pts.map((p) => p.value));
  const x = (t: number) => 6 + ((t - t0) / Math.max(1, t1 - t0)) * (W - 12);
  const y = (v: number) => H - 8 - ((v - lo) / Math.max(1e-9, hi - lo)) * (H - 16);
  const label = (v: number) => (sr.unit === 'index' ? String(v) : money(v, sr.latest.ccy));
  return (
    <svg role="img" aria-label={`${sr.source} over time`} viewBox={`0 0 ${W} ${H}`} className="h-[56px] w-[260px]">
      <polyline fill="none" stroke="#257de0" strokeWidth={1.5} points={pts.map((p) => `${x(p.asOf)},${y(p.value)}`).join(' ')} />
      {pts.map((p) => (
        <circle key={p.ref} cx={x(p.asOf)} cy={y(p.value)} r={2.5} fill="#257de0">
          <title>{`${shortDay(p.asOf)}: ${label(p.value)}`}</title>
        </circle>
      ))}
    </svg>
  );
}

export function MarketSection() {
  const k = useKernel();
  const { series, settings } = useMarket();
  const bench = useMemo(() => new Map(series.filter((s) => s.unit !== 'index').map((s) => [s.key, benchmark([s.latest], k.rateCards)[0]])), [series, k.rateCards]);
  const flag = useMemo(() => aboveMarket(series, k.rateCards, k.now, settings), [series, k.rateCards, k.now, settings]);
  const lanes = useMemo(() => [...new Set([...k.rateCards.values()].filter((c) => c.mode === 'ocean' || c.mode === 'air' || c.mode === 'road').map((c) => `${c.from}→${c.to}`))].sort(), [k.rateCards]);
  const [queue, setQueue] = useState<MarketSeriesQueue>('all');
  const shownSeries = filterMarketSeries(series, queue);
  const [form, setForm] = useState<Form | null>(null);
  const [importing, setImporting] = useState(false);
  const [pooling, setPooling] = useState(false);
  const bringPooled = async () => {
    if (!k.pool) return;
    setPooling(true);
    setMsg(null);
    try {
      const entries = pooledEntries(await k.pool.benchmarks(), [...k.rateCards.values()], (id) => LOC[id]);
      // 200 figures to a document, each document one event (CLAUDE.md: batch events into documents)
      for (let i = 0; i < entries.length; i += 200) {
        const part = entries.slice(i, i + 200);
        await k.record({ type: 'MARKET_FIGURES_IMPORTED', entries: part, label: POOLED_SOURCE }, 'market', `pool:${hash(part.map((e) => `${e.ref}:${e.value}`).join(','))}`);
      }
      setMsg(
        entries.length
          ? { ok: true, t: `${entries.length} pooled figure${entries.length === 1 ? '' : 's'} brought in for ${new Set(entries.map((e) => `${e.from}→${e.to}`)).size} of our lanes, as their own source.` }
          : { ok: true, t: `No pooled figure covers our rate card lanes yet: a figure needs at least ${POOL_MIN_TEAMS} teams and ${POOL_MIN_PRICES} prices behind it.` },
      );
    } catch (x) {
      setMsg({ ok: false, t: `The pooled store could not be read: ${(x as { message?: string })?.message ?? String(x)}` });
    } finally {
      setPooling(false);
    }
  };
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [edit, setEdit] = useState<{ margin: string; days: string } | null>(null);
  const save = async () => {
    if (!form) return;
    const v = Number(form.value);
    const asOf = Date.parse(form.asOf + 'T00:00:00Z');
    const [from, to] = form.unit === 'index' && form.lane === '*' ? ['*', '*'] : form.lane.split('→');
    if (!form.source.trim() || !from || !to || !(v > 0) || !Number.isFinite(asOf)) return setMsg({ ok: false, t: 'Give the source, our lane, a value above zero and the date the figure is for.' });
    const truck = (form.unit === 'trip' || form.unit === 'tonne') && form.truck.trim() ? form.truck.trim() : undefined;
    const entry: IndexEntry = {
      ref: '',
      source: form.source.trim(),
      indexLane: form.indexLane.trim(),
      from,
      to,
      value: v,
      ccy: form.ccy,
      unit: form.unit,
      asOf,
      ...(truck ? { truck } : {}),
      ...(form.unit === 'index' ? { mode: form.mode, ...(form.basePeriod.trim() ? { basePeriod: form.basePeriod.trim() } : {}) } : {}),
      via: 'manual',
    };
    entry.ref = marketRef(entry);
    await k.record({ type: 'MARKET_INDEX_ENTERED', entry }, 'spend', entry.ref);
    setForm(null);
    setMsg({ ok: true, t: 'Market figure saved.' });
  };
  const saveSettings = async () => {
    if (!edit) return;
    const s = { marginPct: Number(edit.margin), staleDays: Number(edit.days) };
    const errs = marketSettingsErrors(s);
    if (errs.length) return setMsg({ ok: false, t: errs.join(' ') });
    await k.record({ type: 'MARKET_SETTINGS_SET', settings: s }, 'market', `settings:${s.marginPct}:${s.staleDays}:${Date.now()}`);
    setEdit(null);
    setMsg({ ok: true, t: 'Market settings saved.' });
  };
  const byCarrier = useMemo(() => {
    const m = new Map<string, typeof flag.flags>();
    for (const f of flag.flags) m.set(f.carrier, [...(m.get(f.carrier) ?? []), f]);
    return [...m.entries()];
  }, [flag]);

  return (
    <section aria-label="Contract rates against the market">
      <div className="mt-6 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-[12.5px] font-semibold">
          Contract rates against the market
          <Def name={OTHER_DEFINITIONS.marketIndex.name} text={OTHER_DEFINITIONS.marketIndex.definition} />
        </h3>
        <span className="text-muted">{k.pool ? 'Figures are typed in, imported from a spreadsheet or brought in from the pooled index, each with its source and date.' : 'Figures are typed in or imported from a spreadsheet, each with its source and date; nothing is fetched.'}</span>
        {!form && (
          <Btn kind="line" disabled={!k.can('MARKET_INDEX_ENTERED')} onClick={() => setForm({ source: '', indexLane: '', lane: lanes[0] ?? '*', value: '', ccy: 'INR', unit: 'trip', truck: '', mode: 'road', basePeriod: '', asOf: new Date(k.now).toISOString().slice(0, 10) })}>
            Enter a market figure
          </Btn>
        )}
        <Btn kind="line" disabled={!k.can('MARKET_FIGURES_IMPORTED')} onClick={() => setImporting(!importing)}>
          {importing ? 'Close the import' : 'Import from Excel or CSV'}
        </Btn>
        {k.pool && (
          <Btn kind="line" disabled={!k.can('MARKET_FIGURES_IMPORTED') || pooling} onClick={bringPooled} title={`The middle of the prices teams agreed to share, per region lane, unit and week, only where at least ${POOL_MIN_TEAMS} teams and ${POOL_MIN_PRICES} prices stand behind it`}>
            {pooling ? 'Reading the pooled index…' : 'Bring in pooled benchmarks'}
          </Btn>
        )}
      </div>
      <p className="mt-1 text-[12px] text-muted" data-testid="market-settings">
        A carrier is flagged when its contract is more than {settings.marginPct}% above the market; a figure older than {settings.staleDays} days is out of date and not used for the flag.
        {settings.by ? ` Set by ${k.nameOf(settings.by)} on ${shortDay(settings.at!)}.` : ' These are the defaults.'}{' '}
        {k.can('MARKET_SETTINGS_SET') && !edit && (
          <button className="text-ai hover:underline" onClick={() => setEdit({ margin: String(settings.marginPct), days: String(settings.staleDays) })}>
            Change
          </button>
        )}
      </p>
      {edit && (
        <div className="mt-1 flex flex-wrap items-center gap-2 text-[12.5px]" aria-label="Market settings">
          <label className="flex items-center gap-1">
            Flag above market by more than <input className={cx(input, 'w-[64px]')} inputMode="decimal" aria-label="Margin above market" value={edit.margin} onChange={(e) => setEdit({ ...edit, margin: e.target.value })} />%
          </label>
          <label className="flex items-center gap-1">
            Out of date after <input className={cx(input, 'w-[64px]')} inputMode="numeric" aria-label="Out of date after days" value={edit.days} onChange={(e) => setEdit({ ...edit, days: e.target.value })} /> days
          </label>
          <Btn kind="solid" onClick={saveSettings}>
            Save
          </Btn>
          <Btn onClick={() => setEdit({ margin: String(DEFAULT_MARKET.marginPct), days: String(DEFAULT_MARKET.staleDays) })}>Defaults</Btn>
          <Btn onClick={() => setEdit(null)}>Cancel</Btn>
        </div>
      )}
      {msg && <div className={cx('mt-2', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
      {importing && (
        <div className="mt-2 rounded-[4px] border border-line">
          <Later>
            <SheetImport kinds={['market']} initial="market" />
          </Later>
        </div>
      )}
      {form && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-[4px] border border-line bg-raise p-3" aria-label="New market figure">
          <input className={cx(input, 'w-[190px]')} placeholder="Source (index or publisher)" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} aria-label="Source" />
          <input className={cx(input, 'w-[140px]')} placeholder="Its lane name" value={form.indexLane} onChange={(e) => setForm({ ...form, indexLane: e.target.value })} aria-label="Their lane name" />
          <select className={input} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value as MarketUnit, lane: e.target.value !== 'index' && form.lane === '*' ? (lanes[0] ?? '') : form.lane })} aria-label="Unit">
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {u === 'index' ? 'trend index' : `per ${u}`}
              </option>
            ))}
          </select>
          <select className={input} value={form.lane} onChange={(e) => setForm({ ...form, lane: e.target.value })} aria-label="Our lane">
            {form.unit === 'index' && <option value="*">Every lane in the mode</option>}
            {lanes.map((l) => (
              <option key={l} value={l}>
                {l.split('→').map(place).join(' → ')}
              </option>
            ))}
          </select>
          {(form.unit === 'trip' || form.unit === 'tonne') && <input className={cx(input, 'w-[150px]')} placeholder="Truck type, e.g. 32 ft MXL" value={form.truck} onChange={(e) => setForm({ ...form, truck: e.target.value })} aria-label="Truck type" />}
          {form.unit === 'index' && (
            <>
              <select className={input} value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as Form['mode'] })} aria-label="Mode">
                <option value="road">Road</option>
                <option value="ocean">Ocean</option>
                <option value="air">Air</option>
              </select>
              <input className={cx(input, 'w-[140px]')} placeholder="Base period, e.g. Apr 2023 = 100" value={form.basePeriod} onChange={(e) => setForm({ ...form, basePeriod: e.target.value })} aria-label="Base period" />
            </>
          )}
          <input className={cx(input, 'w-[90px]')} inputMode="decimal" placeholder={form.unit === 'index' ? 'Index' : 'Value'} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} aria-label="Value" />
          {form.unit !== 'index' && (
            <select className={input} value={form.ccy} onChange={(e) => setForm({ ...form, ccy: e.target.value as Ccy })} aria-label="Currency">
              {(['INR', 'USD', 'EUR'] as Ccy[]).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          )}
          <input className={input} type="date" value={form.asOf} onChange={(e) => setForm({ ...form, asOf: e.target.value })} aria-label="Figure is for" />
          <Btn kind="solid" onClick={save}>
            Save
          </Btn>
          <Btn onClick={() => setForm(null)}>Cancel</Btn>
        </div>
      )}

      <h4 className="mt-4 text-[12.5px] font-semibold">
        Carriers above the market
        <Def name={OTHER_DEFINITIONS.aboveMarket.name} text={OTHER_DEFINITIONS.aboveMarket.definition} />
      </h4>
      <div data-testid="above-market">
        {byCarrier.length === 0 ? (
          <p className="mt-1 text-muted">No carrier’s current contract is more than {settings.marginPct}% above an up-to-date market figure.</p>
        ) : (
          <table className="mt-1 w-full max-w-[1000px]" aria-label="Carriers above the market">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1 font-medium">Carrier</th>
                <th className="font-medium">Lane</th>
                <th className="text-right font-medium">Contract</th>
                <th className="text-right font-medium">Market</th>
                <th className="pl-3 font-medium">Figure used</th>
                <th className="text-right font-medium">Above by</th>
              </tr>
            </thead>
            <tbody>
              {byCarrier.flatMap(([carrier, rows]) =>
                rows.map((f, i) => (
                  <tr key={`${f.cardId}:${f.figure.ref}`} className="tnum border-b border-line2">
                    <td className="py-1.5">{i === 0 ? (PARTY[carrier]?.name ?? carrier) : ''}</td>
                    <td>{laneText(f.from, f.to)}</td>
                    <td className="text-right">
                      {rateMoney(f.rate, f.ccy)} <span className="text-muted">{f.equipment === '*' ? `per ${f.unit}` : f.equipment}</span>
                    </td>
                    <td className="text-right">
                      {rateMoney(f.figure.value, f.figure.ccy)} <span className="text-muted">{unitText(f.figure)}</span>
                    </td>
                    <td className="pl-3 text-muted">
                      {f.figure.source}, {shortDay(f.figure.asOf)}
                      {f.figure.via === 'sample' ? ', practice figure' : ''}
                      {f.anyTruck ? '; card has one rate for any truck' : ''}
                    </td>
                    <td className="text-right text-red">{(f.diffPct * 100).toFixed(1)}%</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        )}
        {flag.staleSkipped.length > 0 && <p className="mt-1 text-[12px] text-amber">{flag.staleSkipped.length} out-of-date figure{flag.staleSkipped.length === 1 ? '' : 's'} not used: enter a newer one to check those lanes.</p>}
      </div>

      <h4 className="mt-4 text-[12.5px] font-semibold">
        Market figures, by source and lane
        <Def name={OTHER_DEFINITIONS.marketGap.name} text={OTHER_DEFINITIONS.marketGap.definition} />
      </h4>
      {series.length === 0 ? (
        <p className="mt-1 text-muted">No market figures entered yet.</p>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {(
              [
                ['attention', 'Needs attention', 'Queue: market series out of date'],
                ['stale', 'Out of date', 'Queue: market series past their date limit'],
                ['practice', 'Practice figures', 'Queue: practice market series'],
                ['index', 'Trend indexes', 'Queue: trend-index market series'],
                ['fresh', 'Up to date', 'Queue: market series still in date'],
                ['all', 'All series', 'Queue: every market series'],
              ] as const
            ).map(([v, label, aria]) => (
              <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-raise' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted">
              {shownSeries.length} of {series.length} shown
            </span>
          </div>
          {shownSeries.length === 0 && <p className="mt-2 text-[12.5px] text-muted">No series in this queue.</p>}
        <div className="mt-2 space-y-3" data-testid="benchmarks">
          {shownSeries.map((sr) => {
            const b = bench.get(sr.key);
            return (
              <div key={sr.key} className="max-w-[1000px] rounded-[4px] border border-line p-3" data-testid="market-series">
                <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
                  <div className="min-w-[min(320px,100%)] flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-3">
                      <b>{sr.source}</b>
                      {sr.latest.indexLane && <span>{sr.latest.indexLane}</span>}
                      <span className="tnum">
                        {sr.unit === 'index' ? `index ${sr.latest.value}${sr.latest.basePeriod ? ` (${sr.latest.basePeriod})` : ''}` : `${money(sr.latest.value, sr.latest.ccy)} ${unitText(sr.latest)}`}, for {shortDay(sr.latest.asOf)}
                      </span>
                      {sr.stale && <span className="text-amber">out of date</span>}
                      {sr.latest.via === 'sample' && <span className="text-amber">practice figure</span>}
                    </div>
                    <div className="text-muted">
                      against {laneText(sr.from, sr.to, sr.mode)}; {sr.points.length} figure{sr.points.length === 1 ? '' : 's'} since {shortDay(sr.points[0].asOf)}
                    </div>
                  </div>
                  <Line sr={sr} />
                </div>
                {sr.unit === 'index' ? (
                  <p className="mt-1 text-muted">
                    A trend index: rate cards on {sr.from === '*' ? `every ${sr.mode ?? ''} lane` : 'this lane'} show what their rates would be at today’s market by it, as an estimate.
                    <Def name={OTHER_DEFINITIONS.marketTrend.name} text={OTHER_DEFINITIONS.marketTrend.definition} />
                  </p>
                ) : !b || b.contracts.length === 0 ? (
                  <p className="mt-1 text-muted">No rate card on this lane has a like-for-like rate {unitText(sr.latest)}.</p>
                ) : (
                  <table className="mt-1 w-full" aria-label={`Contracts against ${sr.source}`}>
                    <tbody>
                      {b.contracts.map((c) => (
                        <tr key={c.cardId} className="tnum border-b border-line2">
                          <td className="py-1">{PARTY[c.carrier]?.name ?? c.carrier}</td>
                          <td className="text-right">
                            {rateMoney(c.rate, c.ccy)} <span className="text-muted">{c.equipment === '*' ? '' : c.equipment}</span>
                          </td>
                          <td className="text-right text-muted">{c.ccy !== sr.latest.ccy ? aboutRate(c.inIndexCcy, sr.latest.ccy) : ''}</td>
                          <td className={cx('w-[200px] pl-4', sr.stale || c.estimate ? 'text-muted' : c.diffPct > settings.marginPct / 100 ? 'text-red' : c.diffPct < 0 ? 'text-ok' : '')}>{gapText(c.diffPct)}</td>
                          <td className="text-muted">
                            {[c.estimate ? `estimate: ${c.estimate}` : '', c.anyTruck ? 'card has one rate for any truck' : '', c.valid ? '' : 'card not valid on that date'].filter(Boolean).join('; ')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <details className="mt-1">
                  <summary className="cursor-pointer text-[12px] text-muted">Every figure ({sr.points.length})</summary>
                  <table className="mt-1 text-[12px]">
                    <tbody>
                      {[...sr.points].reverse().map((p) => (
                        <tr key={p.ref} className="tnum">
                          <td className="py-0.5 pr-4">{shortDay(p.asOf)}</td>
                          <td className="pr-4">{sr.unit === 'index' ? p.value : money(p.value, p.ccy)}</td>
                          <td className="pr-4 text-muted">
                            {p.via === 'sheet' ? 'from a sheet' : p.via === 'sample' ? 'practice figure' : p.via === 'feed' ? 'from a feed' : 'typed in'} by {k.nameOf(p.by)} on {shortDay(p.at)}
                            {isStale(p, k.now, settings) ? ', out of date' : ''}
                          </td>
                          <td>
                            <button className="text-muted hover:text-ink disabled:opacity-40" disabled={!k.can('MARKET_INDEX_REMOVED')} onClick={() => k.record({ type: 'MARKET_INDEX_REMOVED', ref: p.ref }, 'spend', `rm:${p.ref}:${Date.now()}`)}>
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              </div>
            );
          })}
        </div>
        </>
      )}
    </section>
  );
}
