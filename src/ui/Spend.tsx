import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC, PARTY } from '@/kernel/ref';
import { CHARGE_LABEL, money, type ChargeCode } from '@/kernel/audit';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { approvedTotalInr, filterSpendGroups, groupSpend, spendLines, UNMATCHED, type SpendDim, type SpendQueue } from '@/kernel/spend';
import { MarketSection } from './MarketSpend';
import { CategorySection } from './CategorySpend';
import { RateRequestsSection } from './RateRequests';
import { cx, Empty, Intro, PageHead } from './bits';
import { Def } from './Explore';
import { useUi } from './Shell';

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

/** Analytics → Freight spend (#206): where approved carrier spend goes, leakage, and contract rates against market figures (#398). Internal. */
export function SpendView() {
  const k = useKernel();
  const ui = useUi();
  const lines = useMemo(() => spendLines(k.invoices, k.shipments), [k.invoices, k.shipments]);
  const total = useMemo(() => approvedTotalInr(k.invoices), [k.invoices]);
  const [dim, setDim] = useState<SpendDim>('carrier');
  const [queue, setQueue] = useState<SpendQueue>('all');
  const groups = useMemo(() => groupSpend(lines, dim), [lines, dim]);
  const shownGroups = filterSpendGroups(groups, queue);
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
  const sim = k.workspace === 'sandbox';
  const max = Math.max(1, ...months.map((m) => m.inr));
  return (
    <div className="scroll-y h-full text-body" aria-label="Freight spend">
      <PageHead
        eyebrow="Internal: never shown to a client"
        title={<>Freight spend <Def name={OTHER_DEFINITIONS.freightSpend.name} text={OTHER_DEFINITIONS.freightSpend.definition} /></>}
        sub={
          <>
            <Intro className="" more="Contract rates are also set against market figures typed in or imported, and carriers above the market are flagged.">
              Where approved carrier spend goes, by carrier, lane, mode and charge type, and the charges with no contract basis.
            </Intro>
            {sim && <div className="text-small text-amber">Practice data: the invoices are simulated.</div>}
          </>
        }
      />
      <div className="px-5 py-4">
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
          <h2 className="mt-4 text-section font-semibold">By month of invoice</h2>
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
              <button key={d} className={cx('min-h-[36px] rounded-[4px] px-2 py-1 sm:min-h-[26px]', dim === d ? 'bg-ink text-raise' : 'hover:bg-hover')} onClick={() => setDim(d)}>
                {l}
              </button>
            ))}
          </div>
          {groups.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1">
              {(
                [
                  ['attention', 'Needs attention', 'Queue: spend groups needing attention'],
                  ['leakage', 'With leakage', 'Queue: spend groups carrying leakage'],
                  ['unmatched', 'Not matched', 'Queue: spend not matched to a shipment'],
                  ['clean', 'No leakage', 'Queue: spend groups without leakage'],
                  ['all', 'All groups', 'Queue: every spend group'],
                ] as const
              ).map(([v, label, aria]) => (
                <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-raise' : 'hover:bg-hover')}>
                  {label}
                </button>
              ))}
              <span className="ml-auto text-[12px] text-muted">
                {shownGroups.length} of {groups.length} shown
              </span>
            </div>
          )}
          {groups.length > 0 && shownGroups.length === 0 && <p className="mt-2 text-[12.5px] text-muted">No groups in this queue.</p>}
          <div className="max-lg:overflow-x-auto">
          <table className="mt-2 w-full max-w-[1000px] max-sm:min-w-[720px]" aria-label="Spend breakdown">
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
              {shownGroups.map((g) => (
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
          </div>
          <h2 className="mt-5 text-section font-semibold">Leakage: charges with no contract basis</h2>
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
      <CategorySection />
      <MarketSection />
      <RateRequestsSection />
      </div>
    </div>
  );
}
