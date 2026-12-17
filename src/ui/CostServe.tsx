import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { Filter } from '@/kernel/analytics';
import { CLIENT, LOC, MODE_LABEL, PARTY } from '@/kernel/ref';
import type { Mode } from '@/kernel/types';
import { DEFAULT_ASSUMPTIONS, serveGroups, serveRows, type GroupBy } from '@/kernel/costserve';
import { useUi } from './Shell';
import { cx, Empty } from './bits';

const inr = (v: number) => (v < 0 ? '−' : '') + (Math.abs(v) >= 1e7 ? `₹${(Math.abs(v) / 1e7).toFixed(2)} cr` : Math.abs(v) >= 1e5 ? `₹${(Math.abs(v) / 1e5).toFixed(1)} lakh` : `₹${Math.round(Math.abs(v)).toLocaleString('en-IN')}`);
const pct = (v: number | null) => (v == null ? '—' : `${(v * 100).toFixed(1)}%`);
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const name = (by: GroupBy, key: string) => {
  if (by === 'client') return CLIENT[key]?.name ?? key;
  if (by === 'mode') return MODE_LABEL[key as Mode] ?? key;
  if (by === 'carrier') return PARTY[key]?.name ?? key;
  const [m, o, d] = key.split('|');
  return `${MODE_LABEL[m as Mode]} ${LOC[o]?.name ?? o} → ${LOC[d]?.name ?? d}`;
};

/** Cost to serve (#123): contribution by client, lane, mode and carrier, with the costs outside the freight invoice. Internal. */
export function CostServeView({ f }: { f: Filter }) {
  const k = useKernel();
  const ui = useUi();
  const [by, setBy] = useState<GroupBy>('client');
  const [a, setA] = useState(DEFAULT_ASSUMPTIONS);
  const data = useMemo(() => {
    const all = k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()];
    const ships = all.filter((s) => s.actualDelivery != null && s.actualDelivery >= f.from && s.actualDelivery < f.to && (!f.client || s.plan.clientId === f.client) && (!f.mode || s.modes.includes(f.mode)));
    const dnd = new Map<string, number>();
    for (const b of k.dnd) dnd.set(b.shipmentId, (dnd.get(b.shipmentId) ?? 0) + b.accruedInr);
    const ids = new Set(ships.map((s) => s.id));
    return { ...serveRows({ rows: ships.map(k.billRow), dndByShipment: dnd, exceptions: k.exceptions.filter((x) => ids.has(x.shipmentId)), lateCost: (s) => k.lateCost.of!(s), assume: a }), delivered: ships.length };
  }, [k.archived, k.shipments, k.dnd, k.exceptions, k.billRow, k.lateCost, f.from, f.to, f.client, f.mode, a]);
  const groups = useMemo(() => serveGroups(data.rows, by, a.targetMargin), [data.rows, by, a.targetMargin]);
  const credits = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of k.clientInvoices) for (const c of i.credits) if (c.status === 'approved' && (c.decidedAt ?? 0) >= f.from && (c.decidedAt ?? 0) < f.to) m.set(i.clientId, (m.get(i.clientId) ?? 0) + c.amountInr);
    return m;
  }, [k.clientInvoices, f.from, f.to]);
  const worst = useMemo(() => [...data.rows].sort((x, y) => x.contributionInr - y.contributionInr).slice(0, 8), [data.rows]);
  if (!data.delivered) return <Empty title="Nothing delivered in this period">Cost to serve is worked out from delivered shipments.</Empty>;
  if (!data.rows.length)
    return (
      <Empty title="No delivered shipment is priced on both sides yet">
        {data.unpriced} delivered shipments have no client rate or no carrier rate card. Set client rates in Audit → Client billing and rate cards in Audit → Rate cards, then come back.
      </Empty>
    );
  const tot = serveGroups(data.rows.map((r) => ({ ...r, clientId: 'all' })), 'client', a.targetMargin)[0];
  return (
    <div className="scroll-y h-full px-4 py-3 text-[12.5px]" aria-label="Cost to serve">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-[14px] font-semibold">Cost to serve</h2>
        <span className="rounded-[3px] bg-hover px-1.5 text-[11px] text-muted">Internal: never shown to a client</span>
        {k.workspace === 'sandbox' && <span className="text-[12px] text-amber">Practice data: rates, charges and shipments here are simulated.</span>}
      </div>
      <p className="mt-1 max-w-[980px] text-muted">
        Measured per delivered shipment: revenue from the client rates, contract freight, demurrage and detention accrued, and claims recovered. Contribution is revenue less the costs plus what was recovered. Handling time and late-delivery penalties are estimates, shown apart and never added to the measured figures.
      </p>
      <p className="mt-2" data-testid="serve-total">
        {tot.shipments} shipments priced on both sides ({data.unpriced} not yet priced and left out): {inr(tot.revenueInr)} revenue, {inr(tot.contributionInr)} contribution, margin <span className="font-medium">{pct(tot.margin)}</span> (middle half of shipments {pct(tot.marginLo)} to {pct(tot.marginHi)}). {tot.losing} lost money.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <div className="flex overflow-hidden rounded-[4px] border border-line" role="group" aria-label="Group by">
          {(['client', 'lane', 'mode', 'carrier'] as GroupBy[]).map((g) => (
            <button key={g} onClick={() => setBy(g)} className={cx('h-7 px-2.5 capitalize', by === g ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              By {g}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-muted">
          Target margin <input type="number" min={0} max={60} aria-label="Target margin" className={cx(input, 'w-[56px]')} value={Math.round(a.targetMargin * 100)} onChange={(e) => setA({ ...a, targetMargin: Math.min(0.6, Math.max(0, (Number(e.target.value) || 0) / 100)) })} />%
        </label>
        <label className="flex items-center gap-1.5 text-muted">
          Assumed handling: <input type="number" min={0} aria-label="Minutes per exception" className={cx(input, 'w-[56px]')} value={a.minutesPerException} onChange={(e) => setA({ ...a, minutesPerException: Math.max(0, Number(e.target.value) || 0) })} /> minutes an exception at ₹
          <input type="number" min={0} step={50} aria-label="Cost per hour" className={cx(input, 'w-[72px]')} value={a.costPerHourInr} onChange={(e) => setA({ ...a, costPerHourInr: Math.max(0, Number(e.target.value) || 0) })} /> an hour
        </label>
      </div>
      <table className="mt-2 w-full" aria-label="Cost to serve by group">
        <thead className="text-left text-[11.5px] text-muted">
          <tr className="border-b border-line">
            <th className="py-1 font-normal capitalize">{by}</th>
            <th className="text-right font-normal">Shipments</th>
            <th className="text-right font-normal">Revenue</th>
            <th className="text-right font-normal">Freight</th>
            <th className="text-right font-normal">Demurrage, detention</th>
            <th className="text-right font-normal">Claims recovered</th>
            <th className="text-right font-normal">Contribution</th>
            <th className="text-right font-normal">Margin (middle half)</th>
            {by === 'client' && <th className="text-right font-normal">Credit notes</th>}
            <th className="border-l border-line pl-3 text-right font-normal">Handling (estimate)</th>
            <th className="text-right font-normal">Late penalties (estimate)</th>
            <th className="pl-3 font-normal">To reach the target</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.key} className="tnum border-b border-line2">
              <td className="py-1.5">{name(by, g.key)}</td>
              <td className="text-right">
                {g.shipments}
                {g.losing > 0 && <span className="ml-1 text-[11px] text-red">{g.losing} at a loss</span>}
              </td>
              <td className="text-right">{inr(g.revenueInr)}</td>
              <td className="text-right">{inr(g.freightInr)}</td>
              <td className="text-right">{g.dndInr ? inr(g.dndInr) : '—'}</td>
              <td className="text-right">{g.recoveredInr ? inr(g.recoveredInr) : '—'}</td>
              <td className={cx('text-right font-medium', g.contributionInr < 0 && 'text-red')}>{inr(g.contributionInr)}</td>
              <td className={cx('text-right', g.margin != null && g.margin < a.targetMargin ? 'text-amber' : 'text-ok')}>
                {pct(g.margin)} <span className="text-[11px] text-muted">({pct(g.marginLo)} to {pct(g.marginHi)})</span>
              </td>
              {by === 'client' && <td className="text-right">{credits.get(g.key) ? inr(credits.get(g.key)!) : '—'}</td>}
              <td className="border-l border-line pl-3 text-right">{g.handlingInr ? inr(g.handlingInr) : '—'}</td>
              <td className="text-right">{g.latePenaltyInr ? inr(g.latePenaltyInr) : '—'}</td>
              <td className="pl-3">{g.repriceBy == null ? <span className="text-muted">at or above target</span> : `price up ${(g.repriceBy * 100).toFixed(1)}%, or cost down by the same money`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-[12px] text-muted">
        Late penalties count only where a client’s penalty terms are set in Sim &amp; data → Cost of lateness; the flat fallback is not a penalty anyone agreed. Credit notes are per client invoice, so they appear by client only and are not in the contribution.
      </p>
      <h3 className="mt-4 text-[13px] font-semibold">Shipments earning least</h3>
      <table className="mt-1 w-full max-w-[1000px]" aria-label="Shipments earning least">
        <tbody>
          {worst.map((r) => (
            <tr key={r.id} className="tnum border-b border-line2">
              <td className="py-1">
                <button className="mono hover:underline" onClick={() => ui.select(r.id)}>
                  {r.ref}
                </button>
              </td>
              <td>{CLIENT[r.clientId]?.short ?? r.clientId}</td>
              <td>{name('lane', `${r.mode}|${r.lane}`)}</td>
              <td className="text-right">revenue {inr(r.revenueInr)}</td>
              <td className="text-right">freight {inr(r.freightInr)}</td>
              <td className="text-right">{r.dndInr ? `D&D ${inr(r.dndInr)}` : ''}</td>
              <td className={cx('text-right font-medium', r.contributionInr < 0 && 'text-red')}>{inr(r.contributionInr)}</td>
              <td className="pl-3 text-muted">{r.exceptions ? `${r.exceptions} exception${r.exceptions > 1 ? 's' : ''}` : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
