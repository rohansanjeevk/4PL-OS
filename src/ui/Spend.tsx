import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC, PARTY } from '@/kernel/ref';
import { CHARGE_LABEL, money, type ChargeCode } from '@/kernel/audit';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { approvedTotalInr, benchmark, groupSpend, projectIndex, spendLines, UNMATCHED, type IndexEntry, type SpendDim } from '@/kernel/spend';
import type { Ccy } from '@/kernel/orders';
import { Btn, cx, Empty } from './bits';
import { Def } from './Explore';
import { useUi } from './Shell';

const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const inr = (v: number) => money(v, 'INR');
const place = (id: string) => LOC[id]?.name ?? id;
const laneLabel = (k: string) => (k === UNMATCHED ? 'Not matched to a shipment' : k.split('→').map(place).join(' → '));
const MODE: Record<string, string> = { ocean: 'Ocean', air: 'Air', road: 'Road', rail: 'Rail', warehouse: 'Warehouse', [UNMATCHED]: 'Not matched to a shipment' };
const LABEL: Record<SpendDim, (k: string) => string> = {
  carrier: (k) => PARTY[k]?.name ?? k,
  lane: laneLabel,
  mode: (k) => MODE[k] ?? k,
  charge: (k) => CHARGE_LABEL[k as ChargeCode] ?? k,
  month: (k) => new Date(k + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }),
};
const DIMS: [SpendDim, string][] = [
  ['carrier', 'Carrier'],
  ['lane', 'Lane'],
  ['mode', 'Mode'],
  ['charge', 'Charge type'],
];
const day = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Analytics → Freight spend (#206): where approved carrier spend goes, leakage, and contract rates against a typed-in market index. Internal. */
export function SpendView() {
  const k = useKernel();
  const ui = useUi();
  const lines = useMemo(() => spendLines(k.invoices, k.shipments), [k.invoices, k.shipments]);
  const total = useMemo(() => approvedTotalInr(k.invoices), [k.invoices]);
  const [dim, setDim] = useState<SpendDim>('carrier');
  const groups = useMemo(() => groupSpend(lines, dim), [lines, dim]);
  const months = useMemo(() => {
    // every month from the first to the last, a month with no approved spend shown as zero
    const g = new Map(groupSpend(lines, 'month').map((x) => [x.key, x]));
    const keys = [...g.keys()].sort();
    const out: { key: string; inr: number; leakInr: number }[] = [];
    if (!keys.length) return out;
    for (let d = new Date(keys[0] + '-01T00:00:00Z'); d.toISOString().slice(0, 7) <= keys[keys.length - 1]; d.setUTCMonth(d.getUTCMonth() + 1)) {
      const key = d.toISOString().slice(0, 7);
      out.push(g.get(key) ?? { key, inr: 0, leakInr: 0 });
    }
    return out;
  }, [lines]);
  const leaks = lines.filter((l) => l.leak).sort((a, b) => b.leakInr - a.leakInr);
  const leakInr = leaks.reduce((a, l) => a + l.leakInr, 0);
  const idx = useMemo(() => projectIndex(k.events), [k.events]);
  const bench = useMemo(() => benchmark(idx, k.rateCards), [idx, k.rateCards]);
  const oceanLanes = useMemo(() => [...new Set([...k.rateCards.values()].filter((c) => c.mode === 'ocean' || c.mode === 'air').map((c) => `${c.from}→${c.to}`))].sort(), [k.rateCards]);
  const [form, setForm] = useState<{ source: string; indexLane: string; lane: string; value: string; ccy: Ccy; unit: IndexEntry['unit']; asOf: string } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const sim = k.workspace === 'sandbox';
  const max = Math.max(1, ...months.map((m) => m.inr));
  const save = async () => {
    if (!form) return;
    const v = Number(form.value);
    const asOf = Date.parse(form.asOf + 'T00:00:00Z');
    const [from, to] = form.lane.split('→');
    if (!form.source.trim() || !from || !(v > 0) || !Number.isFinite(asOf)) return setMsg({ ok: false, t: 'Give the index name, our lane, a value above zero and the date the figure is for.' });
    const ref = `${from}-${to}-${form.unit}-${asOf}-${form.source.trim()}`;
    await k.record({ type: 'MARKET_INDEX_ENTERED', entry: { ref, source: form.source.trim(), indexLane: form.indexLane.trim(), from, to, value: v, ccy: form.ccy, unit: form.unit, asOf } }, 'spend', ref);
    setForm(null);
    setMsg({ ok: true, t: 'Index figure saved.' });
  };
  return (
    <div className="scroll-y h-full px-4 py-3 text-[12.5px]" aria-label="Freight spend">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-[14px] font-semibold">
          Freight spend
          <Def name={OTHER_DEFINITIONS.freightSpend.name} text={OTHER_DEFINITIONS.freightSpend.definition} />
        </h2>
        <span className="rounded-[3px] bg-hover px-1.5 text-[11px] text-muted">Internal: never shown to a client</span>
        {sim && <span className="text-[12px] text-amber">Practice data: the invoices are simulated.</span>}
      </div>
      <p className="mt-1 max-w-[980px] text-muted">Where approved carrier spend goes, by carrier, lane, mode and charge type, the charges with no contract basis, and contract rates against a market index typed in by a person.</p>
      {lines.length === 0 ? (
        <div className="mt-3">
          <Empty title="No approved carrier invoices yet">Spend appears here once carrier invoices are approved in Freight audit.</Empty>
        </div>
      ) : (
        <>
          <div className="tnum mt-3 flex flex-wrap gap-x-8 gap-y-2" data-testid="spend-summary">
            <div>
              <div className="text-[11.5px] text-muted">Approved spend</div>
              <div className="text-[16px] font-semibold">{inr(total)}</div>
              <div className="text-[11.5px] text-muted">{new Set(lines.map((l) => l.invoiceId)).size} invoices, {lines.length} lines</div>
            </div>
            <div>
              <div className="text-[11.5px] text-muted">
                Leakage
                <Def name={OTHER_DEFINITIONS.spendLeakage.name} text={OTHER_DEFINITIONS.spendLeakage.definition} />
              </div>
              <div className={cx('text-[16px] font-semibold', leakInr > 0 && 'text-red')}>{inr(leakInr)}</div>
              <div className="text-[11.5px] text-muted">{total > 0 ? ((leakInr / total) * 100).toFixed(1) : '0.0'}% of spend, {leaks.length} lines</div>
            </div>
          </div>
          <h3 className="mt-4 text-[12.5px] font-semibold">By month of invoice</h3>
          <svg role="img" aria-label="Approved freight spend by month" viewBox={`0 0 ${Math.max(320, months.length * 64)} 150`} className="mt-1 h-[150px] w-full max-w-[760px]">
            {months.map((m, i) => {
              const h = (m.inr / max) * 110;
              return (
                <g key={m.key}>
                  <title>{`${LABEL.month(m.key)}: ${inr(m.inr)}, of which leakage ${inr(m.leakInr)}`}</title>
                  <rect x={i * 64 + 14} y={124 - h} width={36} height={Math.max(h, 1)} rx={4} fill="#257de0" />
                  <text x={i * 64 + 32} y={140} textAnchor="middle" fontSize={11} fill="currentColor" className="text-muted">
                    {LABEL.month(m.key)}
                  </text>
                </g>
              );
            })}
            <line x1={0} x2={Math.max(320, months.length * 64)} y1={124.5} y2={124.5} stroke="currentColor" className="text-line" />
          </svg>
          <div className="mt-3 flex flex-wrap items-center gap-1">
            {DIMS.map(([d, l]) => (
              <button key={d} className={cx('rounded-[4px] px-2 py-1', dim === d ? 'bg-ink text-raise' : 'hover:bg-hover')} onClick={() => setDim(d)}>
                {l}
              </button>
            ))}
          </div>
          <table className="mt-2 w-full max-w-[1000px]" aria-label="Spend breakdown">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1 font-medium">{DIMS.find((x) => x[0] === dim)![1]}</th>
                <th className="text-right font-medium">Spend</th>
                <th className="pl-3 font-medium">Share</th>
                <th className="text-right font-medium">Leakage</th>
                <th className="text-right font-medium">Lines</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.key} className="tnum border-b border-line2">
                  <td className="py-1.5">{LABEL[dim](g.key)}</td>
                  <td className="text-right">{inr(g.inr)}</td>
                  <td className="w-[200px] pl-3">
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 rounded-[2px] bg-hover">
                        <div className="h-2 rounded-[2px] bg-[#257de0]" style={{ width: `${(g.inr / total) * 100}%` }} />
                      </div>
                      <span className="w-[42px] text-right text-muted">{((g.inr / total) * 100).toFixed(1)}%</span>
                    </div>
                  </td>
                  <td className={cx('text-right', g.leakInr > 0 && 'text-red')}>{g.leakInr > 0 ? inr(g.leakInr) : '—'}</td>
                  <td className="text-right text-muted">{g.lines}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3 className="mt-5 text-[12.5px] font-semibold">Leakage: charges with no contract basis</h3>
          {leaks.length === 0 ? (
            <p className="mt-1 text-muted">Every approved line has a contract basis.</p>
          ) : (
            <table className="mt-1 w-full max-w-[1100px]" aria-label="Leakage">
              <thead>
                <tr className="border-b border-line text-left text-muted">
                  <th className="py-1 font-medium">Invoice</th>
                  <th className="font-medium">Carrier</th>
                  <th className="font-medium">Charge</th>
                  <th className="font-medium">Why</th>
                  <th className="font-medium">Shipment</th>
                  <th className="text-right font-medium">Leakage</th>
                </tr>
              </thead>
              <tbody>
                {leaks.slice(0, 40).map((l, i) => (
                  <tr key={`${l.invoiceId}-${i}`} className="tnum border-b border-line2">
                    <td className="py-1.5">{l.invoiceNumber}</td>
                    <td>{PARTY[l.carrier]?.name ?? l.carrier}</td>
                    <td>
                      {CHARGE_LABEL[l.code]}
                      {l.description && l.description !== l.code && <div className="text-[11.5px] text-muted">{l.description}</div>}
                    </td>
                    <td>{l.leak === 'no contract basis' ? 'No contract basis' : 'Above the contract'}</td>
                    <td>{l.sid ? <button className="underline decoration-line" onClick={() => ui.select(l.sid!)}>{k.shipments.get(l.sid)?.plan.ref ?? l.sid}</button> : '—'}</td>
                    <td className="text-right text-red">{inr(l.leakInr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {leaks.length > 40 && <p className="mt-1 text-muted">Showing the 40 largest of {leaks.length}.</p>}
        </>
      )}
      <div className="mt-6 flex flex-wrap items-baseline gap-x-3">
        <h3 className="text-[12.5px] font-semibold">
          Contract rates against the market
          <Def name={OTHER_DEFINITIONS.marketIndex.name} text={OTHER_DEFINITIONS.marketIndex.definition} />
        </h3>
        <span className="text-muted">Figures are typed in by a person from a published index; nothing is fetched.</span>
        {!form && (
          <Btn kind="line" disabled={!k.canWrite} onClick={() => setForm({ source: '', indexLane: '', lane: oceanLanes[0] ?? '', value: '', ccy: 'USD', unit: '40ft container', asOf: new Date(k.now).toISOString().slice(0, 10) })}>
            Enter an index figure
          </Btn>
        )}
      </div>
      {msg && <div className={cx('mt-2', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
      {form && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-[4px] border border-line bg-raise p-3" aria-label="New index figure">
          <input className={cx(input, 'w-[190px]')} placeholder="Index (name and publisher)" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} aria-label="Index name" />
          <input className={cx(input, 'w-[150px]')} placeholder="Its lane name" value={form.indexLane} onChange={(e) => setForm({ ...form, indexLane: e.target.value })} aria-label="Index lane" />
          <select className={input} value={form.lane} onChange={(e) => setForm({ ...form, lane: e.target.value })} aria-label="Our lane">
            {oceanLanes.map((l) => (
              <option key={l} value={l}>
                {laneLabel(l)}
              </option>
            ))}
          </select>
          <input className={cx(input, 'w-[90px]')} inputMode="decimal" placeholder="Value" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} aria-label="Index value" />
          <select className={input} value={form.ccy} onChange={(e) => setForm({ ...form, ccy: e.target.value as Ccy })} aria-label="Index currency">
            {(['USD', 'EUR', 'INR'] as Ccy[]).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <select className={input} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value as IndexEntry['unit'] })} aria-label="Index unit">
            {(['40ft container', '20ft container', 'kg'] as IndexEntry['unit'][]).map((u) => (
              <option key={u} value={u}>
                per {u}
              </option>
            ))}
          </select>
          <input className={input} type="date" value={form.asOf} onChange={(e) => setForm({ ...form, asOf: e.target.value })} aria-label="Figure is for" />
          <Btn kind="solid" onClick={save}>
            Save
          </Btn>
          <Btn onClick={() => setForm(null)}>Cancel</Btn>
        </div>
      )}
      {bench.length === 0 ? (
        <p className="mt-2 text-muted">No index figures entered yet.</p>
      ) : (
        <div className="mt-2 space-y-3" data-testid="benchmarks">
          {bench.map((b) => (
            <div key={b.entry.ref} className="max-w-[1000px] rounded-[4px] border border-line p-3">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <b>{b.entry.source}</b>
                {b.entry.indexLane && <span>{b.entry.indexLane}</span>}
                <span className="tnum">
                  {money(b.entry.value, b.entry.ccy)} per {b.entry.unit}, for {day(b.entry.asOf)}
                </span>
                <span className="text-muted">
                  against {laneLabel(`${b.entry.from}→${b.entry.to}`)}; typed in by {b.entry.by} on {day(b.entry.at)}
                </span>
                <button className="ml-auto text-muted hover:text-ink disabled:opacity-40" disabled={!k.canWrite} onClick={() => k.record({ type: 'MARKET_INDEX_REMOVED', ref: b.entry.ref }, 'spend', `rm:${b.entry.ref}:${Date.now()}`)}>
                  Remove
                </button>
              </div>
              {b.contracts.length === 0 ? (
                <p className="mt-1 text-muted">No rate card on this lane has a rate per {b.entry.unit}.</p>
              ) : (
                <table className="mt-1 w-full" aria-label={`Contracts against ${b.entry.source}`}>
                  <tbody>
                    {b.contracts.map((c) => (
                      <tr key={c.carrier} className="tnum border-b border-line2">
                        <td className="py-1">{PARTY[c.carrier]?.name ?? c.carrier}</td>
                        <td className="text-right">{money(c.rate, c.ccy)}</td>
                        <td className="text-right text-muted">{c.ccy !== b.entry.ccy ? money(c.inIndexCcy, b.entry.ccy) : ''}</td>
                        <td className={cx('w-[200px] pl-4', c.diffPct > 0.05 ? 'text-red' : c.diffPct < -0.05 ? 'text-ok' : '')}>
                          {Math.abs(c.diffPct) < 0.005 ? 'at the index' : `${(Math.abs(c.diffPct) * 100).toFixed(1)}% ${c.diffPct > 0 ? 'above' : 'below'} the index`}
                        </td>
                        <td className="text-muted">{c.valid ? '' : 'card not valid on that date'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
