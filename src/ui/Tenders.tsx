import { TenderAnalysis, TenderLimits } from './TenderAnalysis';
import { BidCompare } from './BidCompare';
import { judge, rowsFromLane, type Limits } from '@/kernel/bidcompare';
import { SpotPool } from './SpotPool';
import { tenderHistory, tenderSummary } from '@/kernel/metrics';
import { useMemo, useState } from 'react';
import { ShouldCostLane } from './ShouldCost';
import { useKernel } from '@/kernel/kernel';
import { LOC, MODE_LABEL, PARTIES, PARTY } from '@/kernel/ref';
import { FALLBACK } from '@/kernel/lateness';
import type { Ccy } from '@/kernel/orders';
import {
  bidId,
  carrierPerf,
  filterTenders,
  DEFAULT_BASIS,
  DEFAULT_MAX_SHARE,
  laneLabel,
  laneVolumes,
  tenderCalendar,
  parseBidSheet,
  rankLane,
  sampleBids,
  suggestedAward,
  awardErrors,
  type Award,
  type LaneRanking,
  type Rfq,
  type RfqLane,
  type RfqState,
  type TenderQueue,
} from '@/kernel/rfq';
import { Btn, cx, Empty, Intro, ModeIcon, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { BidMarketCell, BidMarketHead } from './MarketBeside';
import { fmtKg } from '@/kernel/carbon';
import { day } from './format';

const D = 864e5;
const inr = (v: number) => (Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(2)} cr` : Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const place = (id: string) => LOC[id]?.name ?? id;
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';

/** Lane tenders: open a tender, collect bids, compare them on price and expected lateness, approve an award. */
export function TendersView() {
  const k = useKernel();
  const list = [...k.rfqs.values()].sort((a, b) => b.openedAt - a.openedAt);
  const [sel, setSel] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [queue, setQueue] = useState<TenderQueue>('all');
  const queueOptions: readonly QueueOption<TenderQueue>[] = ([
    ['all', 'All tenders', 'Queue: every lane tender'],
    ['open', 'Open', 'Queue: open lane tenders'],
    ['uncovered', 'Lanes with no bid yet', 'Queue: tenders with lanes with no bid yet'],
    ['dueSoonUncovered', 'Due within 7 days, still uncovered', 'Queue: tenders due within 7 days still uncovered'],
    ['finished', 'Finished', 'Queue: finished lane tenders'],
  ] as const).map(([v, label, aria]) => [v, label, aria, filterTenders(list, v, k.now).length]);
  const shown = queueShown(list, filterTenders(list, queue, k.now), queueOptions.map((o) => o[3]));
  const cur = (!creating && shown.find((r) => r.id === sel)) || (!creating ? shown[0] : undefined);
  return (
    <div className="scroll-y h-full">
      <PageHead
        title="Lane tenders"
        sub={
          <>
            <Intro className="" more={<>Each bid is ranked on its price per shipment plus the lateness it is expected to cost: the carrier’s share of late legs on the lane (or in the mode, when the lane has too few) × the days late when late × the cost of a day late set on the tender. Approving an award publishes the winning bids as the lanes’ rate cards.</>}>
          Each bid is ranked on its price per shipment plus the lateness it is expected to cost. The lateness figure is an estimate.
        </Intro>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: carrier performance here is simulated.</div>}
          </>
        }
      >
        {shown.map((r) => (
          <button key={r.id} onClick={() => (setSel(r.id), setCreating(false))} className={cx('h-7 rounded-[4px] px-2.5 text-[12.5px]', cur?.id === r.id ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {r.title} <span className={cx('text-[11px]', cur?.id === r.id ? 'opacity-70' : 'text-muted')}>· {r.status === 'open' ? 'open' : r.status === 'awarded' ? 'awarded' : 'cancelled'}</span>
          </button>
        ))}
        <Btn kind="solid" disabled={!k.canWrite} onClick={() => (setCreating(true), setSel(null))}>
          New tender
        </Btn>
      </PageHead>
      {list.length > 0 && (() => { const sum = tenderSummary(list, k.now); return (
        <p className="border-b border-line px-5 py-2 text-[12.5px] text-muted" data-testid="tender-summary">
          {sum.open} open{sum.uncoveredLanes ? ` · ${sum.uncoveredLanes} lane${sum.uncoveredLanes === 1 ? '' : 's'} with no bid yet` : ''}{sum.dueSoonUncovered ? ` · ${sum.dueSoonUncovered} due within 7 days still uncovered` : ''}
          {sum.finished ? ` · ${sum.awarded} of ${sum.finished} finished tenders awarded (${Math.round((sum.awardedShare ?? 0) * 100)}%), median ${sum.medianCarriers} carriers bidding per finished tender${sum.medianDaysToAward != null ? `, median ${sum.medianDaysToAward.toFixed(1)} days to award` : ''}` : ' · no finished tenders yet'}
        </p> ); })()}
      {list.length > 0 && <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={list.length} shown={shown.length} groupLabel="Tender queue" countTestId="tender-queue-count" className="border-b border-line px-5 py-2" />}
      {list.length > 0 && !shown.length && <p className="border-b border-line px-5 py-2 text-[12.5px] text-muted">No tenders in this queue.</p>}
      <SpotPool />
      <TenderCalendar />
      {creating || !cur ? creating ? <NewTender onDone={(id) => (setCreating(false), setSel(id))} /> : <Empty title="No tenders yet">Start one with “New tender”: pick the lanes and the volume on offer.</Empty> : <TenderDetail r={cur} />}
    </div>
  );
}

function TenderCalendar() {
  const k = useKernel();
  const cards = tenderCalendar(k.rateCards.values(), k.now);
  return <details className="border-b border-line px-5 py-3">
    <summary className="cursor-pointer text-[12.5px] font-medium">Contracts ending in the next 90 days ({cards.length})</summary>
    <p className="mt-1 text-[11.5px] text-muted">Plan a tender before the card ends. Recorded rate cards with an end date in that window are listed.</p>
    {!cards.length ? <p className="text-[12px] text-muted">No recorded cards end in the next 90 days.</p> : <ul className="mt-1 text-[12px]">{cards.map(c => <li key={c.id}>{PARTY[c.partyId]?.name ?? c.partyId}: {place(c.from)} → {place(c.to)} · {c.mode} · ends {day(c.validTo)}</li>)}</ul>}
  </details>;
}

function NewTender({ onDone }: { onDone: (id: string) => void }) {
  const k = useKernel();
  const now = Date.now();
  const lanes = useMemo(() => {
    const all = k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()];
    return laneVolumes(all, now - 90 * D, now).slice(0, 15);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k.archived, k.shipments]);
  const history = useMemo(() => tenderHistory(k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : k.shipments.values(), now).slice(0, 15), [k.archived, k.shipments]);
  const [historyMode, setHistoryMode] = useState(false);
  const shown = historyMode ? history : lanes;
  const [laneTerms, setLaneTerms] = useState<Record<string, { basis: RfqLane['basis']; equipment: string; units: number }>>({});
  const [requirements, setRequirements] = useState('');
  const [title, setTitle] = useState(`Tender ${new Date().toISOString().slice(0, 7)}`);
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [days, setDays] = useState(14);
  const [lateDay, setLateDay] = useState(FALLBACK.standard);
  const [maxShare, setMaxShare] = useState(Math.round(DEFAULT_MAX_SHARE * 100));
  const chosen = shown.filter((l) => picked[l.key] != null);
  const open = async () => {
    const id = `rfq_${Date.now().toString(36)}`;
    const rl: RfqLane[] = chosen.map((l) => ({ key: l.key, mode: l.mode, from: l.from, to: l.to, volume: Math.max(1, picked[l.key]), ...(laneTerms[l.key] ?? DEFAULT_BASIS[l.mode]), weightKg: l.avgWeightKg || undefined }));
    const rfq: Rfq = { id, title: title.trim() || 'Tender', lanes: rl, dueAt: Date.now() + days * D, lateCostPerDayInr: Math.max(0, lateDay), maxShare: Math.min(1, Math.max(0.1, maxShare / 100)), note: [lateDay === FALLBACK.standard ? 'standard fallback, an assumption' : '', requirements.trim()].filter(Boolean).join('; ') || undefined };
    await k.rfqWrite({ type: 'RFQ_OPENED', rfq });
    onDone(id);
  };
  if (!lanes.length && !history.length) return <Empty title="No lanes with recent legs">Tenders start from lanes with delivered or planned legs in the last 90 days.</Empty>;
  return (
    <section className="space-y-3 px-5 py-4" aria-label="New tender">
      <div className="flex flex-wrap items-center gap-3 text-[12.5px]">
        <label className="flex items-center gap-1.5">
          Title <input className={cx(input, 'w-[220px]')} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="flex items-center gap-1.5">
          Bids due in <input type="number" min={1} className={cx(input, 'w-[64px]')} value={days} onChange={(e) => setDays(Math.max(1, Number(e.target.value) || 1))} /> days
        </label>
        <label className="flex items-center gap-1.5">
          Cost of a day late ₹ <input type="number" min={0} step={1000} aria-label="Cost of a day late" className={cx(input, 'w-[96px]')} value={lateDay} onChange={(e) => setLateDay(Number(e.target.value) || 0)} />
          {lateDay === FALLBACK.standard && <span className="text-muted">(standard fallback, an assumption)</span>}
        </label>
        <label className="flex items-center gap-1.5">
          Most any one carrier may win <input type="number" min={10} max={100} step={5} aria-label="Most any one carrier may win" className={cx(input, 'w-[64px]')} value={maxShare} onChange={(e) => setMaxShare(Number(e.target.value) || 100)} />%
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Btn disabled={!history.length} onClick={() => { setHistoryMode(true); setPicked(Object.fromEntries(history.map(l => [l.key, Math.max(1, Math.round(l.perMonth))]))); }}>Draft from last 12 full months</Btn>
        {historyMode && <span className="text-[12px] text-muted">Completed legs only; UTC calendar months. Review the volume, unit and requirements before opening.</span>}
      </div>
      {historyMode && <label className="block text-[12px] text-muted">Special handling and service measures to judge bids <textarea className="mt-1 block w-full max-w-[860px] rounded border border-line bg-raise p-1" value={requirements} onChange={e => setRequirements(e.target.value)} placeholder="Enter from the shipment records or contract" /></label>}
      {historyMode && <div className="text-[12px] text-muted">Equipment and units are assumptions. Monthly history is legs, not a forecast.</div>}
      <table className="w-full max-w-[860px] text-[12.5px]" aria-label="Lanes to tender">
        <thead className="text-left text-[11.5px] text-muted">
          <tr className="border-b border-line">
            <th className="w-8 py-1 font-normal" />
            <th className="font-normal">Lane</th>
            <th className="text-right font-normal">Legs a month</th>
            <th className="text-right font-normal">Carriers now</th>
            <th className="text-right font-normal">Volume on offer, shipments a month</th>
            {historyMode && <th className="text-left font-normal">Unit, equipment and units per shipment</th>}
          </tr>
        </thead>
        <tbody>
          {shown.map((l) => (
            <tr key={l.key} className="tnum border-b border-line2">
              <td className="py-1">
                <input type="checkbox" aria-label={`Tender ${laneLabel(l)}`} checked={picked[l.key] != null} onChange={(e) => setPicked((p) => { const n = { ...p }; if (e.target.checked) n[l.key] = Math.max(1, Math.round(l.perMonth)); else delete n[l.key]; return n; })} />
              </td>
              <td>
                <ModeIcon m={l.mode} className="mr-1 inline" /> {place(l.from)} → {place(l.to)}
              </td>
              <td className="text-right">{l.perMonth}</td>
              <td className="text-right">{l.carriers.length}</td>
              <td className="text-right">{picked[l.key] != null ? <input type="number" min={1} aria-label={`Volume on ${laneLabel(l)}`} className={cx(input, 'w-[72px] text-right')} value={picked[l.key]} onChange={(e) => setPicked((p) => ({ ...p, [l.key]: Math.max(1, Number(e.target.value) || 1) }))} /> : '—'}</td>
              {historyMode && <td><select aria-label={`Unit on ${laneLabel(l)}`} value={(laneTerms[l.key] ?? DEFAULT_BASIS[l.mode]).basis} onChange={e => setLaneTerms(p => ({ ...p, [l.key]: { ...(p[l.key] ?? DEFAULT_BASIS[l.mode]), basis: e.target.value as RfqLane['basis'] } }))} className={input}>{(['container', 'kg', 'trip', 'pallet-day'] as const).map(x => <option key={x}>{x}</option>)}</select> <input aria-label={`Equipment on ${laneLabel(l)}`} className={cx(input, 'w-16')} value={(laneTerms[l.key] ?? DEFAULT_BASIS[l.mode]).equipment} onChange={e => setLaneTerms(p => ({ ...p, [l.key]: { ...(p[l.key] ?? DEFAULT_BASIS[l.mode]), equipment: e.target.value } }))} /> <input type="number" min="0.01" step="0.01" aria-label={`Units per shipment on ${laneLabel(l)}`} className={cx(input, 'w-16')} value={(laneTerms[l.key] ?? DEFAULT_BASIS[l.mode]).units} onChange={e => setLaneTerms(p => ({ ...p, [l.key]: { ...(p[l.key] ?? DEFAULT_BASIS[l.mode]), units: Math.max(0.01, Number(e.target.value) || 0.01) } }))} /></td>}
            </tr>
          ))}
        </tbody>
      </table>
      {historyMode && history.map(l => <p key={l.key} className="text-[11.5px] text-muted">{laneLabel(l)}: {l.months.map(m => `${m.month}: ${m.legs}`).join(' · ')}</p>)}
      <Btn kind="solid" disabled={!chosen.length || !k.canWrite} onClick={open}>
        Open the tender{chosen.length ? ` on ${chosen.length} lane${chosen.length > 1 ? 's' : ''}` : ''}
      </Btn>
    </section>
  );
}

function TenderDetail({ r }: { r: RfqState }) {
  const k = useKernel();
  const ships = useMemo(() => (k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()]), [k.archived, k.shipments]);
  const since = r.openedAt - 180 * D;
  const rankings = useMemo(() => {
    const cache = new Map<string, ReturnType<typeof carrierPerf>>();
    return r.lanes.map((lane) =>
      rankLane(r, lane, r.bids, (pid) => {
        const key = `${pid}|${lane.key}`;
        if (!cache.has(key)) cache.set(key, carrierPerf(ships, pid, lane, since));
        return cache.get(key)!;
      }, k.rateCards, k.now),
    );
  }, [r, ships, since, k.rateCards, k.now]);
  const [shares, setShares] = useState<Record<string, number>>({});
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const suggested = suggestedAward(rankings);
  const awards: Award[] = rankings.flatMap((lr) =>
    lr.rows
      .map((x) => ({ laneKey: lr.lane.key, partyId: x.bid.partyId, bidId: x.bid.id, share: shares[x.bid.id] ?? x.suggested }))
      .filter((a) => a.share > 1e-9),
  );
  const check = awardErrors(r, awards);
  const edited = Object.keys(shares).length > 0;
  const approve = async () => setErrors(await k.awardRfq(r.id, awards.map((a) => ({ ...a, share: +a.share.toFixed(4) })), note.trim() || undefined));
  const open = r.status === 'open';
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-line px-5 py-2 text-[12.5px]">
        <span className="font-semibold">{r.title}</span>
        <span className="text-muted">
          Opened {day(r.openedAt)} by {k.nameOf(r.openedBy)} · bids due {day(r.dueAt)} · cost of a day late {inr(r.lateCostPerDayInr)}
          {r.note ? ` (${r.note})` : ''} · any one carrier at most {pct(r.maxShare)} of a lane
        </span>
      </div>
      {r.status === 'awarded' && r.award && (
        <div className="border-b border-line bg-panel px-5 py-2 text-[12.5px] text-ok" data-testid="awarded">
          Awarded {day(r.award.at)} by {k.nameOf(r.award.by)}: {r.award.awards.map((a) => `${PARTY[a.partyId]?.name ?? a.partyId} ${pct(a.share)} of ${laneLabel(r.lanes.find((l) => l.key === a.laneKey)!)}`).join('; ')}. The winning bids are now the lanes’ rate cards.
          {r.award.note ? ` Note: ${r.award.note}` : ''}
        </div>
      )}
      {r.status === 'cancelled' && r.cancelled && <div className="border-b border-line bg-panel px-5 py-2 text-[12.5px] text-muted">Cancelled {day(r.cancelled.at)} by {k.nameOf(r.cancelled.by)}: {r.cancelled.reason}</div>}
      {open && <TenderLimits key={JSON.stringify([r.id, r.counterLimits])} tender={r} />}
      {rankings.map((lr) => (
        <LaneTable key={lr.lane.key} r={r} lr={lr} shares={shares} setShares={setShares} open={open} />
      ))}
      {open && <AddBids r={r} />}
      {open && (
        <section className="space-y-2 border-t border-line px-5 py-3" aria-label="Award">
          <h2 className="text-section font-semibold">Award</h2>
          <p className="text-[12.5px] text-muted">
            {edited ? 'Your shares are shown in the tables above.' : 'The suggested shares fill each lane from the lowest estimated cost per shipment, within each bid’s capacity and the cap on any one carrier.'} Approving checks the shares in code, then publishes each winning bid as the carrier’s rate card on the lane.
          </p>
          {check.length > 0 && awards.length > 0 && (
            <ul className="list-disc pl-5 text-[12.5px] text-red">
              {check.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          {errors.length > 0 && <div className="text-[12.5px] text-red">{errors.join(' ')}</div>}
          <div className="flex flex-wrap items-center gap-2">
            <input className={cx(input, 'min-w-[240px] flex-1')} aria-label="Note on the award" placeholder="Note on the award (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            {edited && (
              <Btn kind="line" onClick={() => setShares({})}>
                Back to the suggested shares
              </Btn>
            )}
            <Btn kind="solid" disabled={!k.can('RFQ_AWARDED') || check.length > 0 || !suggested.length && !edited} onClick={approve} title={k.can('RFQ_AWARDED') ? undefined : 'Awarding a tender needs admin access'}>
              Approve the award
            </Btn>
            <Btn kind="ghost" disabled={!k.can('RFQ_CANCELLED')} onClick={() => k.rfqWrite({ type: 'RFQ_CANCELLED', rfqId: r.id, reason: note.trim() || 'Cancelled by a person' })}>
              Cancel the tender
            </Btn>
          </div>
        </section>
      )}
    </div>
  );
}

function LaneTable({ r, lr, shares, setShares, open }: { r: RfqState; lr: LaneRanking; shares: Record<string, number>; setShares: (f: (s: Record<string, number>) => Record<string, number>) => void; open: boolean }) {
  const k = useKernel();
  const l = lr.lane;
  const won = r.award?.awards.filter((a) => a.laneKey === l.key) ?? [];
  // limits a person sets on the chart: a way of looking, never stored and never applied to the shares (#1078)
  const [limits, setLimits] = useState<Limits>({});
  const rows = useMemo(() => rowsFromLane(lr), [lr]);
  const out = new Set(rows.filter((x) => judge(x, limits).out.length).map((x) => x.id));
  const outWithShare = open ? lr.rows.filter((x) => out.has(x.bid.id) && (shares[x.bid.id] ?? x.suggested) > 1e-9) : [];
  const openBid = (id: string) => {
    const tr = document.getElementById(`bid-row-${id}`);
    tr?.scrollIntoView({ block: 'center' });
    (tr?.querySelector<HTMLElement>('input:not([disabled])') ?? tr)?.focus({ preventScroll: true });
  };
  const saving = lr.cheapest.priceInr + lr.cheapest.lateInr - (lr.suggested.priceInr + lr.suggested.lateInr);
  return (
    <section className="border-b border-line px-5 py-3" aria-label={`Bids on ${laneLabel(l)}`}>
      <h2 className="mb-1 flex flex-wrap items-center gap-x-2 text-section font-semibold">
        <ModeIcon m={l.mode} /> {place(l.from)} → {place(l.to)}
        <span className="text-[12px] font-normal text-muted">
          {MODE_LABEL[l.mode]} · {l.volume} shipments a month · {l.units} {l.basis === 'kg' ? 'kg' : l.basis === 'container' ? `× ${l.equipment}` : l.basis} per shipment
        </span>
      </h2>
      <ShouldCostLane lane={l} lowestInr={lr.rows.length ? Math.min(...lr.rows.map((x) => x.priceInr)) : null} />
      {!lr.rows.length ? (
        <p className="text-[12.5px] text-muted">No bids yet.</p>
      ) : (
        <>
          {rows.length > 1 && (
            <BidCompare
              label={`Compare the bids on ${laneLabel(l)}`}
              rows={rows}
              limits={limits}
              setLimits={setLimits}
              onOpen={openBid}
              priceOf="a shipment, as bid"
              note={outWithShare.length > 0 && <span className="text-ink">{outWithShare.map((x) => `${PARTY[x.bid.partyId]?.name ?? x.bid.partyId} still holds ${pct(shares[x.bid.id] ?? x.suggested)} of the volume in the table`).join('; ')}: change the shares there if you agree with your limits.</span>}
            />
          )}
          <table className="w-full text-[12.5px]">
            <thead className="text-left text-[11.5px] text-muted">
              <tr className="border-b border-line">
                <th className="py-1 font-normal">Carrier</th>
                <th className="text-right font-normal">Bid</th>
                <th className="text-right font-normal">Price a shipment</th>
                <th className="text-right font-normal">vs current card</th>
                <th className="text-right font-normal">
                  <BidMarketHead />
                </th>
                <th className="text-right font-normal">Transit, days</th>
                <th className="text-right font-normal">Late legs</th>
                <th className="text-right font-normal">Expected lateness a shipment (estimate)</th>
                <th className="text-right font-normal">Estimated cost a shipment</th>
                <th className="text-right font-normal" title="A typical shipment on the lane, from distance, weight and indicative factors with the carrier's fleet index; not used in the ranking">CO2e a shipment (estimate)</th>
                <th className="text-right font-normal">Capacity a month</th>
                <th className="text-right font-normal">{open ? 'Share' : 'Awarded'}</th>
              </tr>
            </thead>
            <tbody>
              {lr.rows.map((x, i) => {
                const share = open ? (shares[x.bid.id] ?? x.suggested) : (won.find((a) => a.bidId === x.bid.id)?.share ?? 0);
                return (
                  <tr key={x.bid.id} id={`bid-row-${x.bid.id}`} tabIndex={-1} className={cx('tnum border-b border-line2', i === 0 && 'font-medium', out.has(x.bid.id) && 'text-faint')}>
                    <td className="py-1.5">
                      {PARTY[x.bid.partyId]?.name ?? x.bid.partyId}
                      {x.bid.via !== 'manual' && <span className="ml-1 text-[11px] text-muted">{x.bid.via === 'sample' ? 'practice bid' : 'from a sheet'}</span>}
                    </td>
                    <td className="text-right">
                      {x.bid.ccy} {x.bid.rate.toLocaleString('en-IN')}
                    </td>
                    <td className="text-right">{inr(x.priceInr)}</td>
                    <td className={cx('text-right', x.currentInr == null ? 'text-muted' : x.priceInr <= x.currentInr ? 'text-ok' : 'text-red')}>{x.currentInr == null ? 'no card' : `${x.priceInr <= x.currentInr ? '−' : '+'}${pct(Math.abs(x.priceInr / x.currentInr - 1))}`}</td>
                    <td className="text-right">
                      <BidMarketCell lane={l} bid={x.bid} />
                    </td>
                    <td className="text-right">{x.bid.transitDays ?? <span className="text-muted">not stated</span>}</td>
                    <td className="text-right" title={x.perfFrom === 'mode average' ? 'No delivered legs: the mode average across bidders is used' : `${x.perf.late} of ${x.perf.n} legs late, on ${x.perfFrom === 'lane' ? 'this lane' : `all its ${l.mode} legs`}`}>
                      {x.perfFrom === 'mode average' ? <span className="text-muted">no history</span> : `${pct(x.perf.pLate)} (${pct(x.perf.lo)}–${pct(x.perf.hi)})`}
                      <span className="ml-1 text-[11px] text-muted">{x.perfFrom === 'lane' ? `lane, ${x.perf.n}` : x.perfFrom === 'mode' ? `${l.mode}, ${x.perf.n}` : ''}</span>
                    </td>
                    <td className="text-right">
                      {inr(x.lateInr)} <span className="text-[11px] text-muted">({inr(x.lateLoInr)}–{inr(x.lateHiInr)})</span>
                    </td>
                    <td className="text-right">{inr(x.costInr)}</td>
                    <td className="text-right">{x.co2Kg == null ? <span className="text-muted">—</span> : fmtKg(x.co2Kg)}</td>
                    <td className="text-right">{x.bid.capacity}</td>
                    <td className="whitespace-nowrap text-right">
                      {open ? (
                        <input type="number" min={0} max={100} step={5} aria-label={`Share for ${PARTY[x.bid.partyId]?.name ?? x.bid.partyId} on ${laneLabel(l)}`} disabled={!k.canWrite} className={cx(input, 'w-[64px] text-right')} value={Math.round(share * 100)} onChange={(e) => setShares((s) => ({ ...s, [x.bid.id]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) / 100 }))} />
                      ) : (
                        pct(share)
                      )}
                      {open && <span className="ml-0.5 text-muted">%</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {open && <TenderAnalysis key={r.id} ranking={lr} tender={r} />}
          {open && (
            <p className="mt-1.5 text-[12px] text-muted">
              Suggested split, a month (estimate): {inr(lr.suggested.priceInr)} quoted plus about {inr(lr.suggested.lateInr)} of lateness, covering {pct(lr.suggested.covered)} of the volume. Picking on price alone: {inr(lr.cheapest.priceInr)} plus about {inr(lr.cheapest.lateInr)} of lateness{saving > 1 ? `, so the suggested split is expected to save about ${inr(saving)} a month` : ''}.
              {lr.shortfall > 0.05 && <span className="text-amber"> No bids cover {Math.round(lr.shortfall * 10) / 10} shipments a month: ask more carriers or raise the cap.</span>}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function AddBids({ r }: { r: RfqState }) {
  const k = useKernel();
  const [lk, setLk] = useState(r.lanes[0]?.key ?? '');
  const lane = r.lanes.find((l) => l.key === lk);
  const carriers = PARTIES.filter((p) => lane && p.kind === lane.mode);
  const [party, setParty] = useState('');
  const [rate, setRate] = useState('');
  const [ccy, setCcy] = useState<Ccy>('USD');
  const [cap, setCap] = useState('');
  const [sheet, setSheet] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const pid = carriers.some((c) => c.id === party) ? party : carriers[0]?.id;
  const add = async () => {
    if (!lane || !pid || !(Number(rate) > 0) || !(Number(cap) > 0)) return setMsg('Pick a carrier and enter a rate and a capacity above 0.');
    const t = Date.now();
    await k.rfqWrite({ type: 'RFQ_BID', bid: { id: bidId(r.id, pid, lane.key, t), rfqId: r.id, partyId: pid, laneKey: lane.key, ccy, rate: Number(rate), capacity: Number(cap), validTo: t + 365 * D, via: 'manual' } });
    setRate('');
    setCap('');
    setMsg(`Bid from ${PARTY[pid]?.name} recorded.`);
  };
  const paste = async () => {
    const { bids, errors } = parseBidSheet(sheet, r, Date.now());
    for (const bid of bids) await k.rfqWrite({ type: 'RFQ_BID', bid });
    setMsg(`${bids.length} bid${bids.length === 1 ? '' : 's'} recorded.${errors.length ? ` ${errors.join(' ')}` : ''}`);
    if (!errors.length) setSheet('');
  };
  const samples = async () => {
    const bids = sampleBids(r, k.rateCards, Date.now(), r.bids.length + 1);
    for (const bid of bids) await k.rfqWrite({ type: 'RFQ_BID', bid });
    setMsg(`${bids.length} practice bids added (simulated).`);
  };
  return (
    <section className="space-y-2 border-t border-line px-5 py-3 text-[12.5px]" aria-label="Add bids">
      <h2 className="text-section font-semibold">Add bids</h2>
      <div className="flex flex-wrap items-center gap-2">
        <select className={input} aria-label="Lane" value={lk} onChange={(e) => setLk(e.target.value)}>
          {r.lanes.map((l) => (
            <option key={l.key} value={l.key}>
              {laneLabel(l)} ({MODE_LABEL[l.mode]})
            </option>
          ))}
        </select>
        <select className={input} aria-label="Carrier" value={pid} onChange={(e) => setParty(e.target.value)}>
          {carriers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <input className={cx(input, 'w-[90px]')} aria-label="Rate per unit" placeholder={`Rate per ${lane?.basis === 'kg' ? 'kg' : lane?.basis ?? 'unit'}`} value={rate} onChange={(e) => setRate(e.target.value)} />
        <select className={input} aria-label="Currency" value={ccy} onChange={(e) => setCcy(e.target.value as Ccy)}>
          {(['USD', 'EUR', 'INR'] as Ccy[]).map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <input className={cx(input, 'w-[130px]')} aria-label="Capacity per month" placeholder="Shipments a month" value={cap} onChange={(e) => setCap(e.target.value)} />
        <Btn kind="line" disabled={!k.canWrite} onClick={add}>
          Record bid
        </Btn>
        {k.canSimulate && (
          <Btn kind="line" disabled={!k.canWrite} onClick={samples}>
            Add practice bids
          </Btn>
        )}
      </div>
      <details>
        <summary className="cursor-pointer text-muted">Paste bids from a sheet</summary>
        <p className="mt-1 text-muted">One bid a line: carrier, from, to, rate, currency, shipments a month, transit days (optional). Location codes as in the lanes above, e.g. {r.lanes[0] ? `${r.lanes[0].from}, ${r.lanes[0].to}` : 'INNSA, NLRTM'}.</p>
        <textarea className="mt-1 h-24 w-full max-w-[720px] rounded-[4px] border border-line bg-raise p-2 font-mono text-[12px]" aria-label="Bids from a sheet" value={sheet} onChange={(e) => setSheet(e.target.value)} />
        <div>
          <Btn kind="line" disabled={!k.canWrite || !sheet.trim()} onClick={paste}>
            Record these bids
          </Btn>
        </div>
      </details>
      {msg && <div className="text-muted">{msg}</div>}
    </section>
  );
}
