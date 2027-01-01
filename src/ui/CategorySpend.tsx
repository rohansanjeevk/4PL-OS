import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC, PARTY } from '@/kernel/ref';
import { money } from '@/kernel/audit';
import { spendLines, UNMATCHED } from '@/kernel/spend';
import {
  categoryRows, filterCalendarRows, filterCategoryRows, projectCategoryRisk, sourcingCalendar, spendByClient, tenderSavings,
  QUADRANT_LABEL, type CalendarQueue, type CategoryId, type CategoryQueue, type CategoryRow,
} from '@/kernel/category';
import { projectRecoveries } from '@/kernel/recovery';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { Btn, cx } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { Def } from './Explore';
import { day } from './format';

const inr = (v: number) => money(v, 'INR');
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const place = (id: string) => LOC[id]?.name ?? id;
const laneLabel = (k: string) => k.split('→').map(place).join(' → ');
const STATUS: Record<string, string> = {
  overdue: 'Tender overdue',
  'due-soon': 'Tender soon',
  planned: 'Planned',
  'open-tender': 'Tender open',
  'no-contract': 'No contract in force',
};

/** Analytics → Freight spend, category management (#725): categories on a Kraljic matrix, the sourcing
 *  calendar, and negotiated savings against what invoices realised. Internal. */
export function CategorySection() {
  const k = useKernel();
  const lines = useMemo(() => spendLines(k.invoices, k.shipments), [k.invoices, k.shipments]);
  const overrides = useMemo(() => projectCategoryRisk(k.events), [k.events]);
  const rows = useMemo(() => categoryRows(lines, k.shipments, overrides), [lines, k.shipments, overrides]);
  const byClient = useMemo(() => spendByClient(lines, k.shipments), [lines, k.shipments]);
  const calendar = useMemo(() => sourcingCalendar(k.rateCards.values(), k.rfqs.values(), lines, k.now), [k.rateCards, k.rfqs, lines, k.now]);
  const savings = useMemo(() => tenderSavings(k.rfqs.values(), k.rateCards, lines), [k.rfqs, k.rateCards, lines]);
  const recoveredInr = useMemo(
    () => projectRecoveries(k.events, k.now).cases.filter((c) => c.status === 'realised').reduce((a, c) => a + c.realisedInr, 0),
    [k.events, k.now],
  );
  const [editing, setEditing] = useState<CategoryId | null>(null);
  const [queue, setQueue] = useState<CalendarQueue>('all');
  const [catQueue, setCatQueue] = useState<CategoryQueue>('all');
  const shownRows = filterCategoryRows(rows, catQueue);
  const calendarOptions: readonly QueueOption<CalendarQueue>[] = [
    ['action', 'Needs action now', 'Queue: sourcing lanes needing action now', filterCalendarRows(calendar, 'action').length],
    ['due-soon', 'Tender soon', 'Queue: sourcing lanes to tender soon', filterCalendarRows(calendar, 'due-soon').length],
    ['open-tender', 'Tender open', 'Queue: sourcing lanes with tender open', filterCalendarRows(calendar, 'open-tender').length],
    ['planned', 'Planned', 'Queue: sourcing lanes planned', filterCalendarRows(calendar, 'planned').length],
    ['all', 'All lanes', 'Queue: every sourcing lane', calendar.length],
  ];
  const shownCalendar = queueShown(calendar, filterCalendarRows(calendar, queue), calendarOptions.map((o) => o[3]));
  const maxShare = Math.max(0.01, ...rows.map((r) => r.share));

  return (
    <section aria-label="Spend and category management" className="mt-8 border-t border-line pt-4">
      <h3 className="text-[14px] font-semibold">
        Spend and category management
        <Def name={OTHER_DEFINITIONS.categorySpend.name} text={OTHER_DEFINITIONS.categorySpend.definition} />
      </h3>
      <p className="mt-1 max-w-[980px] text-muted">
        The same approved spend, grouped into sourcing categories and positioned on a Kraljic matrix — spend against supply risk — with a strategy per
        quadrant, a calendar of which lanes to tender when, and negotiated savings checked against what invoices actually realised.
      </p>
      {rows.length === 0 ? (
        <p className="mt-2 text-muted">No approved carrier invoices yet, so there is no category spend to position. The sourcing calendar below still reads the rate cards.</p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap gap-6">
            <Kraljic rows={rows} maxShare={maxShare} />
            <div className="min-w-[min(320px,100%)] flex-1">
              <h4 className="text-[12.5px] font-semibold">Spend by client</h4>
              <table className="mt-1 w-full max-w-[520px]" aria-label="Spend by client">
                <tbody>
                  {byClient.slice(0, 10).map((c) => (
                    <tr key={c.clientId} className="tnum border-b border-line2">
                      <td className="py-1.5">{c.clientId === UNMATCHED ? 'Not matched to a shipment' : (CLIENT[c.clientId]?.name ?? c.clientId)}</td>
                      <td className="text-right">{inr(c.inr)}</td>
                      <td className="w-[70px] text-right text-muted">{pct(c.share)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 max-w-[520px] text-[11.5px] text-muted">By carrier and lane are the breakdown above; by category is the table below. Every grouping adds up to the same approved spend.</p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-1">
            {(
              [
                ['attention', 'Needs attention', 'Queue: categories needing a look'],
                ['strategic', 'Strategic', 'Queue: strategic categories'],
                ['bottleneck', 'Bottleneck', 'Queue: bottleneck categories'],
                ['leverage', 'Leverage', 'Queue: leverage categories'],
                ['routine', 'Routine', 'Queue: routine categories'],
                ['all', 'All categories', 'Queue: every category'],
              ] as const
            ).map(([v, label, aria]) => (
              <button key={v} aria-label={aria} aria-pressed={catQueue === v} onClick={() => setCatQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', catQueue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted" data-testid="category-queue-count">
              {shownRows.length} of {rows.length} shown
            </span>
          </div>
          {!shownRows.length && <p className="mt-2 text-muted">No categories in this queue.</p>}
          <div className="max-lg:overflow-x-auto">
          <table className="mt-2 w-full max-w-[1100px]" aria-label="Categories">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1 font-medium">Category</th>
                <th className="text-right font-medium">Spend</th>
                <th className="text-right font-medium">Share</th>
                <th className="font-medium">Quadrant and strategy</th>
                <th className="text-right font-medium">
                  Supply risk
                  <Def name={OTHER_DEFINITIONS.kraljicRisk.name} text={OTHER_DEFINITIONS.kraljicRisk.definition} />
                </th>
                <th className="font-medium">Why</th>
              </tr>
            </thead>
            <tbody>
              {shownRows.map((r) => (
                <tr key={r.id} className="tnum border-b border-line2 align-top">
                  <td className="py-1.5">
                    {r.label}
                    <div className="text-[11.5px] text-muted">
                      {r.carriers} carrier{r.carriers === 1 ? '' : 's'} · largest {PARTY[r.topCarrier]?.name ?? r.topCarrier} {pct(r.topCarrierShare)} · {r.lanes} lanes · {r.clients} clients
                      {r.leakInr > 0 && <span className="text-red"> · leakage {inr(r.leakInr)}</span>}
                    </div>
                  </td>
                  <td className="text-right">{inr(r.inr)}</td>
                  <td className="text-right text-muted">{pct(r.share)}</td>
                  <td className="max-w-[340px]">
                    <span className="font-medium">{QUADRANT_LABEL[r.quadrant]}</span>
                    <div className="text-[11.5px] text-muted">{r.strategy}</div>
                  </td>
                  <td className="text-right">
                    {r.risk.toFixed(2)}
                    {r.override ? (
                      <div className="text-[11.5px] text-muted">
                        set by {k.nameOf(r.override.by)}; derived {r.riskDerived.toFixed(2)}
                      </div>
                    ) : (
                      <div className="text-[11.5px] text-muted">derived</div>
                    )}
                    <Btn kind="ghost" disabled={!k.canWrite} onClick={() => setEditing(editing === r.id ? null : r.id)}>
                      {editing === r.id ? 'Close' : 'Set risk'}
                    </Btn>
                  </td>
                  <td className="max-w-[300px] text-[11.5px] text-muted">
                    {r.override
                      ? `“${r.override.reason}”`
                      : `Concentration ${r.riskParts.concentration.toFixed(2)}, few carriers ${r.riskParts.fewCarriers.toFixed(2)}, leakage ${r.riskParts.leakage.toFixed(2)}`}
                    {editing === r.id && <RiskForm row={r} onDone={() => setEditing(null)} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </>
      )}

      <h4 className="mt-6 text-[12.5px] font-semibold">Sourcing calendar: which lanes to tender when</h4>
      <p className="mt-1 max-w-[980px] text-muted">
        Tender-by is the newest rate card’s end less a lead time by mode (ocean 60 days, road and rail 45, air 30, warehousing 90 — assumptions). Lanes
        with spend and no card in force are tender now.
      </p>
      {calendar.length === 0 ? (
        <p className="mt-2 text-muted">No rate cards ending in the next nine months and no lane spending without a contract.</p>
      ) : (
        <>
        <QueueFilter options={calendarOptions} value={queue} onChange={setQueue} total={calendar.length} shown={shownCalendar.length} groupLabel="Sourcing calendar queue" countTestId="sourcing-calendar-queue-count" />
        {!shownCalendar.length && <p className="mt-2 text-muted">No lanes in this queue.</p>}
        <div className="overflow-x-auto">
        <table className="mt-2 w-full max-w-[1100px]" aria-label="Sourcing calendar">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="py-1 font-medium">Tender by</th>
              <th className="font-medium">Lane</th>
              <th className="font-medium">Status</th>
              <th className="text-right font-medium">Carriers</th>
              <th className="text-right font-medium">Approved spend</th>
              <th className="font-medium">Note</th>
            </tr>
          </thead>
          <tbody>
            {shownCalendar.slice(0, 30).map((c) => (
              <tr key={c.key} className="tnum border-b border-line2">
                <td className="py-1.5">{day(c.tenderBy)}</td>
                <td>
                  {laneLabel(c.lane)} <span className="text-muted">({c.mode})</span>
                  {c.cardEnds && <div className="text-[11.5px] text-muted">card ends {day(c.cardEnds)}</div>}
                </td>
                <td className={cx((c.status === 'overdue' || c.status === 'no-contract') && 'text-red', c.status === 'due-soon' && 'text-amber')}>{STATUS[c.status]}</td>
                <td className="text-right">{c.carriers}</td>
                <td className="text-right">{c.spendInr > 0 ? inr(c.spendInr) : '—'}</td>
                <td className="max-w-[360px] text-[11.5px] text-muted">{c.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        </>
      )}
      {shownCalendar.length > 30 && <p className="mt-1 text-muted">Showing the first 30 of {shownCalendar.length} in this queue, soonest first.</p>}

      <h4 className="mt-6 text-[12.5px] font-semibold">
        Negotiated against realised savings
        <Def name={OTHER_DEFINITIONS.negotiatedSaving.name} text={OTHER_DEFINITIONS.negotiatedSaving.definition} />
        <Def name={OTHER_DEFINITIONS.realisedSaving.name} text={OTHER_DEFINITIONS.realisedSaving.definition} />
      </h4>
      {savings.length === 0 ? (
        <p className="mt-2 max-w-[980px] text-muted">
          No awarded lane tender yet. Award one under Analytics → Tenders and its negotiated saving appears here, with the realised saving from invoices
          beside it once shipments on the lane are invoiced.
        </p>
      ) : (
        <table className="mt-2 w-full max-w-[1100px]" aria-label="Tender savings">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="py-1 font-medium">Tender lane</th>
              <th className="text-right font-medium">Baseline → awarded (per unit)</th>
              <th className="text-right font-medium">Negotiated, a year</th>
              <th className="text-right font-medium">Realised from invoices</th>
              <th className="font-medium">Evidence</th>
            </tr>
          </thead>
          <tbody>
            {savings.map((s) => (
              <tr key={`${s.rfqId}-${s.lane}-${s.carrier}`} className="tnum border-b border-line2 align-top">
                <td className="py-1.5">
                  {laneLabel(s.lane)} <span className="text-muted">({s.mode})</span>
                  <div className="text-[11.5px] text-muted">
                    {s.title} · {PARTY[s.carrier]?.name ?? s.carrier} won {pct(s.share)} · awarded {day(s.awardedAt)}
                  </div>
                </td>
                <td className="text-right">
                  {inr(s.baselineInr)} → {inr(s.awardedInr)}
                  <div className="text-[11.5px] text-muted">{s.baselineKind === 'previous-card' ? 'previous rate card' : 'average of bids (no previous card)'}</div>
                </td>
                <td className={cx('text-right', s.negotiatedAnnualInr < 0 && 'text-red')}>{inr(s.negotiatedAnnualInr)}</td>
                <td className={cx('text-right', (s.realisedInr ?? 0) < 0 && 'text-red')}>{s.realisedInr == null ? 'not yet' : inr(s.realisedInr)}</td>
                <td className="max-w-[340px] text-[11.5px] text-muted">
                  {s.perShipmentBeforeInr != null && s.perShipmentAfterInr != null
                    ? `Base freight per shipment ${inr(s.perShipmentBeforeInr)} before (${s.shipmentsBefore} shipments) → ${inr(s.perShipmentAfterInr)} after (${s.shipmentsAfter}). Shipment mix can move this.`
                    : `Needs invoiced shipments on the lane both sides of the award (${s.shipmentsBefore} before, ${s.shipmentsAfter} after).`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-2 max-w-[980px] text-[11.5px] text-muted">
        Recoveries are kept apart: {inr(recoveredInr)} has been realised by asking carriers back after overbilling (Freight audit → Recoveries). That is
        money recovered, not a saving negotiated, and the two are never added together.
      </p>
    </section>
  );
}

function Kraljic({ rows, maxShare }: { rows: CategoryRow[]; maxShare: number }) {
  const W = 420;
  const H = 300;
  const x = (risk: number) => 44 + risk * (W - 64);
  const y = (share: number) => H - 34 - (share / maxShare) * (H - 64);
  const medianShare = [...rows].sort((a, b) => a.share - b.share)[Math.floor(rows.length / 2)]?.share ?? 0;
  return (
    <figure>
      <svg role="img" aria-label="Kraljic matrix: categories by share of spend against supply risk" viewBox={`0 0 ${W} ${H}`} className="w-[420px] max-w-full">
        <rect x={44} y={10} width={W - 64} height={H - 44} fill="none" stroke="currentColor" className="text-line" />
        <line x1={x(0.5)} x2={x(0.5)} y1={10} y2={H - 34} stroke="currentColor" strokeDasharray="4 3" className="text-line" />
        <line x1={44} x2={W - 20} y1={y(medianShare)} y2={y(medianShare)} stroke="currentColor" strokeDasharray="4 3" className="text-line" />
        <text x={50} y={24} fontSize={11} fill="currentColor" className="text-muted">Leverage</text>
        <text x={W - 26} y={24} textAnchor="end" fontSize={11} fill="currentColor" className="text-muted">Strategic</text>
        <text x={50} y={H - 40} fontSize={11} fill="currentColor" className="text-muted">Routine</text>
        <text x={W - 26} y={H - 40} textAnchor="end" fontSize={11} fill="currentColor" className="text-muted">Bottleneck</text>
        <text x={W / 2} y={H - 8} textAnchor="middle" fontSize={11} fill="currentColor" className="text-muted">Supply risk →</text>
        <text x={14} y={H / 2} textAnchor="middle" fontSize={11} fill="currentColor" className="text-muted" transform={`rotate(-90 14 ${H / 2})`}>Share of spend →</text>
        {rows.map((r) => (
          <g key={r.id}>
            <title>{`${r.label}: ${pct(r.share)} of spend, risk ${r.risk.toFixed(2)}, ${QUADRANT_LABEL[r.quadrant]}`}</title>
            <circle cx={x(r.risk)} cy={y(r.share)} r={5 + Math.sqrt(r.share) * 14} fill="#257de0" fillOpacity={0.55} stroke="#257de0" />
            <text x={x(r.risk)} y={y(r.share) - 10 - Math.sqrt(r.share) * 14} textAnchor="middle" fontSize={10.5} fill="currentColor">
              {r.label.replace(' freight', '').replace(' charges', '').replace(' passed through', '')}
            </text>
          </g>
        ))}
      </svg>
      <figcaption className="max-w-[420px] text-[11.5px] text-muted">Bubble size is spend. The dashed lines are the median category’s spend and risk 0.5; a category on a line counts as high.</figcaption>
    </figure>
  );
}

function RiskForm({ row, onDone }: { row: CategoryRow; onDone: () => void }) {
  const k = useKernel();
  const [risk, setRisk] = useState(String(row.risk.toFixed(2)));
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const save = async (value: number | null) => {
    if (!reason.trim()) {
      setError('Give the reason: it stays on the record beside the figure.');
      return;
    }
    if (value != null && !(value >= 0 && value <= 1)) {
      setError('Risk is between 0 and 1.');
      return;
    }
    await k.record({ type: 'CATEGORY_RISK_SET', category: row.id, risk: value, reason: reason.trim() }, 'category', `${row.id}:${Date.now()}`);
    onDone();
  };
  return (
    <div className="mt-2 space-y-1">
      <label className="block">
        Supply risk, 0 to 1
        <input className="ml-2 w-[70px] rounded-[4px] border border-line bg-raise px-1.5 py-0.5" value={risk} onChange={(e) => setRisk(e.target.value)} inputMode="decimal" />
      </label>
      <input
        className="w-full rounded-[4px] border border-line bg-raise px-1.5 py-0.5"
        placeholder="Why? e.g. only two lines call this port"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        aria-label="Reason for the risk judgement"
      />
      {error && <div className="text-red">{error}</div>}
      <div className="flex gap-1">
        <Btn kind="solid" onClick={() => save(Number(risk))}>Save risk</Btn>
        {row.override && <Btn kind="line" onClick={() => save(null)}>Back to derived</Btn>}
      </div>
    </div>
  );
}
