import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { Filter } from '@/kernel/analytics';
import { CLIENT, LOC, MODE_LABEL, PARTY } from '@/kernel/ref';
import type { Mode } from '@/kernel/types';
import {
  DEFAULT_ASSUMPTIONS, TDABC_ACTIVITIES, TDABC_LABEL, TDABC_UNIT, filterServeGroups, profileGroups, projectTdabc, rateErrors,
  serveGroups, serveRows, tdabcRows, tdabcWhatIf, whaleCurve, type ActivityRate, type GroupBy, type ServeQueue,
} from '@/kernel/costserve';
import { useUi } from './Shell';
import { Btn, cx, Empty, Intro, PageHead } from './bits';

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
  const [queue, setQueue] = useState<ServeQueue>('all');
  const [a, setA] = useState(DEFAULT_ASSUMPTIONS);
  const tdabc = useMemo(() => projectTdabc(k.events), [k.events]);
  const [draftRates, setDraftRates] = useState<ActivityRate[] | null>(null);
  const [rateMsg, setRateMsg] = useState('');
  const [minOrder, setMinOrder] = useState(0);
  const [consolidate, setConsolidate] = useState(0); // percent of orders merged by delivering less often
  const [service, setService] = useState(1); // minutes factor for exceptions and admin time
  const data = useMemo(() => {
    const all = k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()];
    const ships = all.filter((s) => s.actualDelivery != null && s.actualDelivery >= f.from && s.actualDelivery < f.to && (!f.client || s.plan.clientId === f.client) && (!f.mode || s.modes.includes(f.mode)));
    const dnd = new Map<string, number>();
    for (const b of k.dnd) dnd.set(b.shipmentId, (dnd.get(b.shipmentId) ?? 0) + b.accruedInr);
    const ids = new Set(ships.map((s) => s.id));
    const claims = new Map<string, number>();
    for (const c of k.claims) if (ids.has(c.shipmentId)) claims.set(c.shipmentId, (claims.get(c.shipmentId) ?? 0) + 1);
    const excRate = tdabc.rates.find((r) => r.activity === 'exceptions');
    const assume = { ...a, minutesPerException: excRate?.minutesPerUnit ?? a.minutesPerException, costPerHourInr: excRate?.costPerHourInr ?? a.costPerHourInr };
    return { ...serveRows({ rows: ships.map(k.billRow), dndByShipment: dnd, exceptions: k.exceptions.filter((x) => ids.has(x.shipmentId)), lateCost: (s) => k.lateCost.of!(s), assume, claimsByShipment: claims }), delivered: ships.length };
  }, [k.archived, k.shipments, k.dnd, k.exceptions, k.claims, k.billRow, k.lateCost, f.from, f.to, f.client, f.mode, a, tdabc.rates]);
  const est = useMemo(() => tdabcRows(data.rows, tdabc.rates), [data.rows, tdabc.rates]);
  const profiles = useMemo(() => profileGroups(data.rows, est), [data.rows, est]);
  const whale = useMemo(() => whaleCurve(data.rows), [data.rows]);
  const whatIf = useMemo(
    () => tdabcWhatIf(data.rows, tdabc.rates, { minOrderInr: minOrder > 0 ? minOrder : undefined, consolidationShare: consolidate / 100, serviceMinutesFactor: service }),
    [data.rows, tdabc.rates, minOrder, consolidate, service],
  );
  const groups = useMemo(() => serveGroups(data.rows, by, a.targetMargin), [data.rows, by, a.targetMargin]);
  const shownGroups = filterServeGroups(groups, queue);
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
    <div className="scroll-y h-full text-body" aria-label="Cost to serve">
      <PageHead
        eyebrow="Internal: never shown to a client"
        title="Cost to serve"
        sub={
          <>
            <Intro className="" more={<>Contribution is revenue less the costs plus what was recovered. Below that, time-driven activity-based costing estimates handling, storage, picking, exceptions, claims and admin time from admin-set times and rates.</>}>
              Measured per delivered shipment: revenue from the client rates, contract freight, demurrage and detention accrued, and claims recovered. Estimates are shown apart and never added to the measured figures.
            </Intro>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: rates, charges and shipments here are simulated.</div>}
          </>
        }
      />
      <div className="px-5 py-4">
      <p data-testid="serve-total">
        {tot.shipments} shipments priced on both sides ({data.unpriced} not yet priced and left out): {inr(tot.revenueInr)} revenue, {inr(tot.contributionInr)} contribution, margin <span className="font-medium">{pct(tot.margin)}</span> (middle half of shipments {pct(tot.marginLo)} to {pct(tot.marginHi)}). {tot.losing} lost money.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <div className="flex max-w-full flex-wrap overflow-hidden rounded-[4px] border border-line" role="group" aria-label="Group by">
          {(['client', 'lane', 'mode', 'carrier'] as GroupBy[]).map((g) => (
            <button key={g} onClick={() => setBy(g)} className={cx('h-7 px-2.5 capitalize', by === g ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              By {g}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-muted">
          Target margin <input type="number" min={0} max={60} aria-label="Target margin" className={cx(input, 'w-[56px]')} value={Math.round(a.targetMargin * 100)} onChange={(e) => setA({ ...a, targetMargin: Math.min(0.6, Math.max(0, (Number(e.target.value) || 0) / 100)) })} />%
        </label>
        <span className="text-muted">
          Activity times and rates: {tdabc.setByAdmin ? 'set by an admin, with sources below' : 'stated assumptions until an admin sets them below'}.
        </span>
      </div>
      {groups.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1">
          {(
            [
              ['attention', 'Needs attention', 'Queue: groups needing attention'],
              ['losing', 'Shipments at a loss', 'Queue: groups with shipments at a loss'],
              ['below', 'Below target', 'Queue: groups that must reprice'],
              ['atTarget', 'At or above target', 'Queue: groups already at the target'],
              ['all', 'All groups', 'Queue: every group'],
            ] as const
          ).map(([v, label, aria]) => (
            <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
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
      <table className="mt-2 w-full max-sm:min-w-[980px]" aria-label="Cost to serve by group">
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
          {shownGroups.map((g) => (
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
      </div>
      <p className="mt-1 text-[12px] text-muted">
        Late penalties count only where a client’s penalty terms are set in Sim &amp; data → Cost of lateness; the flat fallback is not a penalty anyone agreed. Credit notes are per client invoice, so they appear by client only and are not in the contribution.
      </p>
      <h2 className="mt-5 text-section font-semibold">Cost per order by profile (time-driven activity-based costing)</h2>
      <p className="mt-1 max-w-[980px] text-muted">
        An order profile is its mode, size band and service level (penalty terms where a client agreed them). Revenue, freight and contribution per order are measured. Activity cost per order is estimated from time equations — base minutes plus minutes per piece, warehouse day, order line, exception or claim — and is never added to the measured columns.
      </p>
      <div className="max-lg:overflow-x-auto">
      <table className="mt-2 w-full" aria-label="Cost per order by profile">
        <thead className="text-left text-[11.5px] text-muted">
          <tr className="border-b border-line">
            <th className="py-1 font-normal">Order profile</th>
            <th className="text-right font-normal">Orders</th>
            <th className="text-right font-normal">Revenue / order</th>
            <th className="text-right font-normal">Freight / order</th>
            <th className="text-right font-normal">Contribution / order</th>
            <th className="text-right font-normal">Drivers / order</th>
            <th className="border-l border-line pl-3 text-right font-normal">Activity cost / order (estimate)</th>
            <th className="pl-3 font-normal">Biggest estimated activities</th>
          </tr>
        </thead>
        <tbody>
          {profiles.map((g) => (
            <tr key={g.profile} className="tnum border-b border-line2">
              <td className="py-1.5 capitalize">{g.profile}</td>
              <td className="text-right">{g.orders}{g.losing > 0 && <span className="ml-1 text-[11px] text-red">{g.losing} at a loss</span>}</td>
              <td className="text-right">{inr(g.revenuePerOrderInr)}</td>
              <td className="text-right">{inr(g.freightPerOrderInr)}</td>
              <td className={cx('text-right font-medium', g.contributionPerOrderInr < 0 && 'text-red')}>{inr(g.contributionPerOrderInr)}</td>
              <td className="text-right text-muted">{g.piecesPerOrder.toFixed(0)} pieces · {g.linesPerOrder.toFixed(1)} lines · {g.exceptionsPerOrder.toFixed(1)} exc · {g.dwellDaysPerOrder.toFixed(1)} wh days</td>
              <td className="border-l border-line pl-3 text-right">{inr(g.estimatedActivityPerOrderInr)}</td>
              <td className="pl-3 text-muted">{TDABC_ACTIVITIES.map((x) => [x, g.estimatedByActivity[x]] as const).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([x, v]) => `${TDABC_LABEL[x].toLowerCase()} ${inr(v)}`).join(' · ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>

      <h2 className="mt-5 text-section font-semibold">Whale curve: which clients carry the profit</h2>
      <p className="mt-1 max-w-[980px] text-muted" data-testid="whale-summary">
        Clients best measured contribution first. The curve peaks at {inr(whale.peakInr)} after {whale.peakClients} of {whale.points.length} clients; the rest give back {inr(whale.tailInr)}. Measured figures only — estimated activity cost is not in this curve.
      </p>
      {whale.points.length > 1 && (
        <svg viewBox="0 0 640 180" className="mt-2 w-full max-w-[720px]" role="img" aria-label="Whale curve of cumulative contribution by client">
          {(() => {
            const ys = whale.points.map((p) => p.cumulativeContributionInr);
            const lo = Math.min(0, ...ys), hi = Math.max(1, ...ys);
            const X = (share: number) => 8 + share * 624;
            const Y = (v: number) => 168 - ((v - lo) / (hi - lo)) * 156;
            return (
              <>
                <line x1={8} x2={632} y1={Y(0)} y2={Y(0)} stroke="var(--line)" />
                <polyline fill="none" stroke="var(--ink)" strokeWidth="2" points={whale.points.map((p) => `${X(p.clientShare)},${Y(p.cumulativeContributionInr)}`).join(' ')} />
                {whale.points.map((p) => (
                  <circle key={p.clientId} cx={X(p.clientShare)} cy={Y(p.cumulativeContributionInr)} r="3" fill={p.contributionInr < 0 ? 'var(--red)' : 'var(--ok)'}>
                    <title>{`${CLIENT[p.clientId]?.name ?? p.clientId}: ${inr(p.contributionInr)} measured contribution, cumulative ${inr(p.cumulativeContributionInr)}`}</title>
                  </circle>
                ))}
              </>
            );
          })()}
        </svg>
      )}
      <p className="text-[12px] text-muted">
        {whale.points.slice(0, 5).map((p) => `${CLIENT[p.clientId]?.short ?? p.clientId} ${inr(p.contributionInr)}`).join(' · ')}
        {whale.points.length > 5 && <> · … · {whale.points.slice(-3).map((p) => `${CLIENT[p.clientId]?.short ?? p.clientId} ${inr(p.contributionInr)}`).join(' · ')}</>}
      </p>

      <h2 className="mt-5 text-section font-semibold">What-ifs</h2>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5 text-muted">
          Minimum order ₹ <input type="number" min={0} step={1000} aria-label="Minimum order in rupees" className={cx(input, 'w-[96px]')} value={minOrder || ''} placeholder="none" onChange={(e) => setMinOrder(Math.max(0, Number(e.target.value) || 0))} />
        </label>
        <label className="flex items-center gap-1.5 text-muted">
          Deliver less often: merge <input type="number" min={0} max={90} aria-label="Percent of orders merged" className={cx(input, 'w-[56px]')} value={consolidate} onChange={(e) => setConsolidate(Math.min(90, Math.max(0, Number(e.target.value) || 0)))} />% of orders
        </label>
        <label className="flex items-center gap-1.5 text-muted">
          Service level
          <select aria-label="Service level" className={input} value={service} onChange={(e) => setService(Number(e.target.value))}>
            <option value={0.75}>Lean (less exception and admin time)</option>
            <option value={1}>Standard</option>
            <option value={1.5}>Premium (more exception and admin time)</option>
          </select>
        </label>
      </div>
      <p className="mt-2 max-w-[980px]" data-testid="tdabc-whatif">
        {minOrder > 0 ? (
          <>{whatIf.ordersBelowMin} orders are below the minimum: {inr(whatIf.belowMinContributionInr)} measured contribution between them, and {inr(whatIf.belowMinEstimatedInr)} estimated activity cost, shown apart. </>
        ) : (
          <>Set a minimum order to see the small orders' measured contribution and estimated activity cost apart. </>
        )}
        Estimated activity cost for the period: {inr(whatIf.estimatedNowInr)} now, {inr(whatIf.estimatedWhatIfInr)} under this what-if. Measured revenue, freight and contribution do not move in a what-if.
      </p>

      <h2 className="mt-5 text-section font-semibold">Activity times and rates {tdabc.setByAdmin ? '(admin-set master data)' : '(assumptions)'}</h2>
      <div className="max-lg:overflow-x-auto">
      <table className="mt-2 w-full max-w-[1080px]" aria-label="TDABC activity times and rates">
        <thead className="text-left text-[11.5px] text-muted">
          <tr className="border-b border-line">
            <th className="py-1 font-normal">Activity</th>
            <th className="text-right font-normal">Base minutes / order</th>
            <th className="text-right font-normal">Minutes per unit</th>
            <th className="font-normal">Unit</th>
            <th className="text-right font-normal">Cost ₹ / hour</th>
            <th className="pl-3 font-normal">Source</th>
          </tr>
        </thead>
        <tbody>
          {(draftRates ?? tdabc.rates).map((r, i) => (
            <tr key={r.activity} className="tnum border-b border-line2">
              <td className="py-1.5">{TDABC_LABEL[r.activity]}</td>
              {(['baseMinutes', 'minutesPerUnit'] as const).map((field) => (
                <td key={field} className="text-right">
                  {draftRates ? (
                    <input type="number" min={0} aria-label={`${TDABC_LABEL[r.activity]} ${field}`} className={cx(input, 'w-[76px] text-right')} value={r[field]} onChange={(e) => setDraftRates(draftRates.map((x, j) => (j === i ? { ...x, [field]: Math.max(0, Number(e.target.value) || 0) } : x)))} />
                  ) : (
                    r[field]
                  )}
                  {field === 'minutesPerUnit' && <span className="text-muted"> / {TDABC_UNIT[r.activity]}</span>}
                </td>
              ))}
              <td className="text-muted">{TDABC_UNIT[r.activity]}</td>
              <td className="text-right">
                {draftRates ? (
                  <input type="number" min={0} aria-label={`${TDABC_LABEL[r.activity]} cost per hour`} className={cx(input, 'w-[76px] text-right')} value={r.costPerHourInr} onChange={(e) => setDraftRates(draftRates.map((x, j) => (j === i ? { ...x, costPerHourInr: Math.max(0, Number(e.target.value) || 0) } : x)))} />
                ) : (
                  `₹${r.costPerHourInr}`
                )}
              </td>
              <td className="pl-3">
                {draftRates ? (
                  <input aria-label={`${TDABC_LABEL[r.activity]} source`} className={cx(input, 'w-[240px]')} value={r.source} onChange={(e) => setDraftRates(draftRates.map((x, j) => (j === i ? { ...x, source: e.target.value } : x)))} />
                ) : (
                  <span className="text-muted">{r.source}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <div className="mt-2 flex items-center gap-2">
        {!draftRates && (
          <Btn kind="line" disabled={!k.can('TDABC_RATES_SET')} title={k.can('TDABC_RATES_SET') ? undefined : 'Only an admin can set activity times and rates'} onClick={() => { setDraftRates(tdabc.rates.map((r) => ({ ...r }))); setRateMsg(''); }}>
            Set times and rates (admin)
          </Btn>
        )}
        {draftRates && (
          <>
            <Btn
              kind="solid"
              onClick={async () => {
                const errs = rateErrors(draftRates);
                if (errs.length) { setRateMsg(errs[0]); return; }
                await k.record({ type: 'TDABC_RATES_SET', rates: draftRates }, 'costserve', `tdabc:${Date.now()}`);
                setDraftRates(null);
                setRateMsg('Saved. Every estimated activity figure now uses these times and rates; measured figures are unchanged.');
              }}
            >
              Save times and rates
            </Btn>
            <Btn kind="line" onClick={() => setDraftRates(null)}>Cancel</Btn>
          </>
        )}
        {rateMsg && <span className="text-muted">{rateMsg}</span>}
      </div>

      <h2 className="mt-4 text-section font-semibold">Shipments earning least</h2>
      <div className="max-lg:overflow-x-auto">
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
      </div>
    </div>
  );
}
