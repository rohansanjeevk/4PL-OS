// Spot loads (#189): offer one load leg to a pool of carriers at once, record their bids, and award
// within the admin’s limit or by an admin’s decision. Bids are entered from the carrier’s reply; in the
// sandbox, a carrier can also bid itself through a practice link seeing only its own invitation, and
// practice bids can be generated and say they are simulated. Awarding writes the spot award and
// then the usual tender at the bid rate with its acceptance, so the leg is covered as usual.
import { useMemo, useState } from 'react';
import { useHabitFile } from './habitFile';
import { practiceCarriersWithoutBid } from '@/kernel/spotpractice';
import { spotPoolSummary, practiceSpotBidRange, PRACTICE_SPOT_RANGE_DEFINITION } from '@/kernel/metrics';
import { useKernel } from '@/kernel/kernel';
import { viewNow } from '@/kernel/timemachine';
import { LOC, MODE_LABEL, PARTY } from '@/kernel/ref';
import { legOffers } from '@/kernel/agreed';
import { fmtMoney, rankLeg, tenderEvent, TENDER_WINDOW_H, toInr, type Ccy, type LoadState, type Ranked, type TenderState } from '@/kernel/orders';
import {
  awardDecision,
  bidErrors,
  bidMandateWithdrawn,
  carrierInvitation,
  linkBid,
  counterDraft,
  filterSpotOffers,
  isClosed,
  offerErrors,
  projectSpot,
  rankSpotBids,
  sampleSpotBids,
  spotCarrierLinkFor,
  spotCarrierLinkId,
  spotCarrierLinkUrl,
  spotAwardErrors,
  spotOfferId,
  type SpotBid,
  type SpotOffer,
  type SpotOfferState,
  type SpotQueue,
} from '@/kernel/spot';
import { Btn, cx, Intro } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { openTab } from './paths';
import { useUi } from './Shell';
import { useAgreed } from './useAgreed';
import { abs, rel } from './format';
import { PracticeSpotCeiling } from './PracticeSpotCeiling';

const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const place = (id: string) => LOC[id]?.name ?? id;
const carrier = (id: string) => PARTY[id]?.name ?? id;

interface LegChoice {
  key: string;
  load: LoadState;
  legSeq: number;
  label: string;
}

export function SpotPool() {
  const k = useKernel();
  const { offers, limits } = useMemo(() => projectSpot(k.events), [k.events]);
  const list = [...offers.values()].sort((a, b) => b.openedAt - a.openedAt);
  const [queue, setQueue] = useState<SpotQueue>('all');
  const queueOptions: readonly QueueOption<SpotQueue>[] = ([
    ['all', 'All offers', 'Queue: every spot offer'],
    ['open', 'Open', 'Queue: open spot offers'],
    ['closingNoBid', 'Closing within 4 hours, no bid yet', 'Queue: spot offers closing within 4 hours with no bid yet'],
    ['finished', 'Finished', 'Queue: finished spot offers'],
  ] as const).map(([v, label, aria]) => [v, label, aria, filterSpotOffers(list, v, k.now).length]);
  const shown = queueShown(list, filterSpotOffers(list, queue, k.now), queueOptions.map((o) => o[3]));
  const choices: LegChoice[] = [];
  for (const load of k.loads.values()) {
    if (load.status === 'Booked' || load.status === 'Cancelled') continue;
    for (const leg of load.legs) {
      if (leg.accepted || leg.live) continue;
      if (list.some((o) => o.status === 'open' && o.loadId === load.id && o.legSeq === leg.seq)) continue;
      choices.push({ key: `${load.id}:${leg.seq}`, load, legSeq: leg.seq, label: `${load.ref} · leg ${leg.seq} · ${MODE_LABEL[leg.mode]} · ${place(leg.from)} → ${place(leg.to)}` });
    }
  }
  return (
    <section className="border-b border-line px-5 py-4" aria-label="Spot loads">
      <h3 className="text-[14px] font-semibold">Spot loads</h3>
      <Intro className="mt-1 max-w-[900px] text-[12.5px] text-muted" more={<>Bids are ranked on cost, the carrier’s on-time record and the leg’s estimated emissions. A carrier blocked for a lapsed document is kept out.</>}>
        Offer one uncovered load leg to a pool of carriers at once, with a closing time, instead of tendering one carrier at a time. An award within the admin’s limit needs no further approval; above it, an admin awards. {k.workspace === 'sandbox' && ' Practice bids and carrier bidding links here are simulated.'}
      </Intro>
      {list.length > 0 && (() => { const sum = spotPoolSummary(list, k.now); return (
        <p className="mt-2 text-[12.5px] text-muted" data-testid="spot-pool-summary">
          {sum.open} open{sum.closingNoBid ? ` · ${sum.closingNoBid} closing within 4 hours with no bid yet` : ''}
          {sum.finished ? ` · ${sum.awarded} of ${sum.finished} finished offers awarded (${Math.round((sum.awardedShare ?? 0) * 100)}%), median ${sum.medianBids} bids per finished offer${sum.medianHoursToAward != null ? `, median ${sum.medianHoursToAward.toFixed(1)} hours to award` : ''}` : ' · no finished offers yet'}
        </p> ); })()}
      <SpotLimitsPanel />
      {choices.length > 0 && k.canWrite ? <NewSpotOffer choices={choices} offers={list} /> : !list.length && <p className="mt-2 text-[12.5px] text-muted">No uncovered load leg is free to offer. Plan a load in Orders first, or withdraw a tender that is already out.</p>}
      {list.length > 0 && <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={list.length} shown={shown.length} groupLabel="Spot offer queue" countTestId="spot-queue-count" className="mt-3" />}
      <div className="mt-3 space-y-3">
        {shown.map((o) => (
          <SpotOfferCard key={o.id} offer={o} limits={limits} />
        ))}
        {list.length > 0 && !shown.length && <p className="text-[12.5px] text-muted">No offers in this queue.</p>}
      </div>
    </section>
  );
}

function SpotLimitsPanel() {
  const k = useKernel();
  const { limits } = useMemo(() => projectSpot(k.events), [k.events]);
  const [maxAward, setMaxAward] = useState<string | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [max, setMax] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const save = async () => {
    setMsg(null);
    try {
      await k.record(
        { type: 'SPOT_LIMITS_SET', limits: { maxAwardInr: Math.max(0, Number(maxAward ?? limits.maxAwardInr) || 0), counter: { stepPct: Number(step ?? limits.counter.stepPct) || 0, maxPct: Number(max ?? limits.counter.maxPct) || 0 } } },
        'spot',
        `limits:${Date.now()}`,
      );
      setMaxAward(null);
      setStep(null);
      setMax(null);
      setMsg('Limits saved.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-[12.5px] font-medium">
        Award limit {limits.maxAwardInr > 0 ? inr(limits.maxAwardInr) : 'not set (a person awards)'} · counter-offers ask {limits.counter.stepPct}% off, at most {limits.counter.maxPct}% off
      </summary>
      {k.isAdmin ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px]">
          <label className="flex items-center gap-1.5">
            Award within limit up to ₹
            <input type="number" min={0} step={1000} className={cx(input, 'w-[120px]')} value={maxAward ?? limits.maxAwardInr} onChange={(e) => setMaxAward(e.target.value)} aria-label="Award limit in rupees" />
          </label>
          <label className="flex items-center gap-1.5">
            Counter-offer step %
            <input type="number" min={0} max={50} step={0.5} className={cx(input, 'w-[64px]')} value={step ?? limits.counter.stepPct} onChange={(e) => setStep(e.target.value)} aria-label="Counter-offer step percent" />
          </label>
          <label className="flex items-center gap-1.5">
            at most %
            <input type="number" min={0} max={90} step={0.5} className={cx(input, 'w-[64px]')} value={max ?? limits.counter.maxPct} onChange={(e) => setMax(e.target.value)} aria-label="Counter-offer most percent" />
          </label>
          <Btn kind="line" disabled={!k.canWrite} onClick={save}>
            Save limits
          </Btn>
          <span className="text-muted">Admins only. The limit starts at zero.</span>
          {msg && <span className="text-muted">{msg}</span>}
        </div>
      ) : (
        <p className="mt-1 text-[12.5px] text-muted">Only an admin can change these limits.</p>
      )}
    </details>
  );
}

function NewSpotOffer({ choices, offers }: { choices: LegChoice[]; offers: SpotOfferState[] }) {
  const k = useKernel();
  const [key, setKey] = useState(choices[0].key);
  const choice = choices.find((c) => c.key === key) ?? choices[0];
  const leg = choice.load.legs.find((l) => l.seq === choice.legSeq)!;
  const agreed = useAgreed();
  const ranked = useMemo(() => {
    const o = legOffers(choice.load, choice.legSeq, k.cards, agreed);
    // a carrier with no agreed rate can be asked for a bid, and no usual price is shown for it (#1499)
    return [
      ...o.ranked.map((r) => ({ partyId: r.partyId, rank: r.rank, listed: undefined as true | undefined, price: `${o.basis === 'agreed' ? 'agreed' : o.basis === 'practice' ? 'practice price' : 'usual'} ${fmtMoney(r.rate, r.ccy)}` })),
      ...o.noRate.map((x, i) => ({ partyId: x.partyId, rank: o.ranked.length + i + 1, price: x.listed ? 'not one of your carriers' : 'no agreed rate', listed: x.listed })),
    ];
  }, [choice, k.cards, agreed]);
  /** asked unless somebody unticks it: the best five, and in Live only carriers the team has (#1513) */
  const usual = (r: { rank: number; listed?: true }) => r.rank <= 5 && !r.listed;
  const askable = ranked.filter((r) => !k.blockedCarriers.has(r.partyId));
  const blocked = ranked.filter((r) => k.blockedCarriers.has(r.partyId));
  const [picked, setPicked] = useState<Record<string, boolean> | null>(null);
  const pool = askable.filter((r) => (picked ? picked[r.partyId] : usual(r))).map((r) => r.partyId);
  const [hours, setHours] = useState(TENDER_WINDOW_H[leg.mode]);
  const [ceiling, setCeiling] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = async () => {
    setErr(null);
    const now = Date.now();
    const offer: SpotOffer = {
      id: spotOfferId(choice.load.id, choice.legSeq, now),
      loadId: choice.load.id,
      legSeq: choice.legSeq,
      partyIds: pool,
      closesAt: now + Math.max(0.25, hours) * 3600_000,
      ceilingInr: ceiling.trim() ? Math.round(Number(ceiling)) : undefined,
    };
    const errs = offerErrors(offer, choice.load, offers, k.blockedCarriers, now);
    if (errs.length) return setErr(errs.join(' '));
    setBusy(true);
    try {
      await k.record({ type: 'SPOT_OFFERED', offer }, 'spot', offer.id);
      setPicked(null);
      setCeiling('');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 rounded-[4px] border border-line bg-panel p-3">
      <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <label className="flex items-center gap-1.5">
          Leg
          <select className={input} value={choice.key} onChange={(e) => (setKey(e.target.value), setPicked(null))} aria-label="Load leg to offer">
            {choices.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          Bidding closes in
          <input type="number" min={0.25} step={0.25} className={cx(input, 'w-[72px]')} value={hours} onChange={(e) => setHours(Number(e.target.value) || 1)} aria-label="Hours until bidding closes" /> hours
        </label>
        <label className="flex items-center gap-1.5">
          Ceiling ₹
          <input type="number" min={0} step={1000} className={cx(input, 'w-[120px]')} value={ceiling} onChange={(e) => setCeiling(e.target.value)} placeholder="none" aria-label="Ceiling in rupees" />
        </label>
        <Btn kind="solid" disabled={busy || pool.length < 2} onClick={open}>
          Offer to {pool.length} carriers
        </Btn>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
        {askable.map((r) => (
          <label key={r.partyId} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--ink)]"
              checked={picked ? !!picked[r.partyId] : usual(r)}
              onChange={(e) => setPicked({ ...Object.fromEntries(askable.map((x) => [x.partyId, picked ? !!picked[x.partyId] : usual(x)])), [r.partyId]: e.target.checked })}
            />
            {carrier(r.partyId)} <span className="text-muted">{r.price}</span>
          </label>
        ))}
      </div>
      {blocked.length > 0 && <p className="mt-1 text-[12px] text-amber">Not asked, blocked for a lapsed document: {blocked.map((r) => carrier(r.partyId)).join(', ')}.</p>}
      {err && <p className="mt-1 text-[12.5px] text-red">{err}</p>}
    </div>
  );
}

// how this person usually answers a bid above the agreed rate (#1413): loads with an open offer that has bids
function SpotOfferCard({ offer: o, limits }: { offer: SpotOfferState; limits: ReturnType<typeof projectSpot>['limits'] }) {
  const k = useKernel();
  const load = k.loads.get(o.loadId);
  const leg = load?.legs.find((l) => l.seq === o.legSeq);
  const ranked = load ? rankSpotBids(o, load, k.cards) : [];
  const decision = awardDecision(o, ranked, limits, k.blockedCarriers, k.now);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bidParty, setBidParty] = useState(o.partyIds[0]);
  const [bidRate, setBidRate] = useState('');
  const [bidCcy, setBidCcy] = useState<Ccy>('INR');
  const [askFirst, setAskFirst] = useState<ReadonlySet<string>>(new Set()); // carriers this person usually asks for a better price
  const ui = useUi();
  const { file: habits } = useHabitFile();

  if (!load || !leg) return null;
  const closed = isClosed(o, k.now);
  const noBid = practiceCarriersWithoutBid(o, load, k.now, k.workspace === 'sandbox' && k.canSimulate);
  const sampleRange = practiceSpotBidRange(o, load, viewNow(), k.workspace === 'sandbox' && k.canSimulate, k.teamKind, k.can('SPOT_BID'));
  const run = async (fn: () => Promise<void>) => {
    setErr(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const addBid = () =>
    run(async () => {
      const rate = Number(bidRate);
      const bid: SpotBid = { id: `sbid_${o.id}_${bidParty}_${Date.now().toString(36)}`, offerId: o.id, partyId: bidParty, rate, ccy: bidCcy, rateInr: Math.round(toInr(rate, bidCcy)), via: 'manual' };
      const errs = bidErrors(o, bid, k.blockedCarriers, Date.now());
      if (errs.length) throw new Error(errs.join(' '));
      await k.record({ type: 'SPOT_BID', bid }, 'spot', bid.id);
      setBidRate('');
    });

  const practiceBids = () =>
    run(async () => {
      const quotes = rankLeg(load, o.legSeq, load.weightKg, load.volumeCbm, k.cards, undefined, 0, undefined, o.partyIds.map((id) => ({ id })));
      for (const bid of sampleSpotBids(o, quotes)) await k.record({ type: 'SPOT_BID', bid }, 'spot', bid.id);
    });

  const award = (bidId: string) =>
    run(async () => {
      const errs = spotAwardErrors(o, bidId, k.blockedCarriers);
      if (errs.length) throw new Error(errs.join(' '));
      const row = ranked.find((r) => r.bid.id === bidId)!;
      const bid = row.bid;
      const quote = rankLeg(load, o.legSeq, load.weightKg, load.volumeCbm, k.cards, undefined, 0, undefined, [{ id: bid.partyId }])[0];
      await k.record({ type: 'SPOT_AWARDED', offerId: o.id, bidId: bid.id, partyId: bid.partyId, rateInr: bid.rateInr }, 'spot', `${o.id}:award`);
      // cover the leg the usual way: a tender at the bid rate, accepted by the carrier's bid
      const rankedBid: Ranked = {
        ...quote,
        partyId: bid.partyId,
        rate: bid.rate,
        ccy: bid.ccy,
        rateInr: bid.rateInr,
        rank: row.rank,
        priced: 'bid',
      };
      const ev = tenderEvent(load, o.legSeq, rankedBid, k.me) as unknown as { tender: { id: string } };
      await k.sendTender(load, o.legSeq, rankedBid);
      await k.respondTender({ id: ev.tender.id, loadId: load.id } as TenderState, 'accepted', `Spot award on ${load.ref} leg ${o.legSeq}`, 'manual');
    });

  return (
    <article className="rounded-[4px] border border-line bg-panel p-3" aria-label={`Spot offer on ${load.ref} leg ${o.legSeq}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12.5px]">
        <b>
          {load.ref} · leg {o.legSeq} · {MODE_LABEL[leg.mode]} · {place(leg.from)} → {place(leg.to)}
        </b>
        <span className="text-muted">
          {o.status === 'awarded'
            ? `Awarded to ${carrier(o.award!.partyId)} at ${inr(o.award!.rateInr)}${o.award!.withinLimit ? ' (within the award limit)' : ' (by an admin)'}`
            : o.status === 'cancelled'
              ? `Cancelled${o.cancelled?.reason ? `: ${o.cancelled.reason}` : ''}`
              : closed
                ? `Bidding closed ${abs(o.closesAt)}`
                : `Bidding closes ${abs(o.closesAt)} (${rel(o.closesAt, k.now)})`}
        </span>
        {o.ceilingInr != null && <span className="text-muted">Ceiling {inr(o.ceilingInr)}</span>}
        <span className="text-muted">Asked: {o.partyIds.map(carrier).join(', ')}</span>
      </div>
      {o.status === 'open' && <p className={cx('mt-1 text-[12.5px]', decision.kind === 'within-limit' ? 'text-ok' : 'text-muted')}>{decision.reason}</p>}
      {noBid && <p className="mt-1 text-[12px] text-muted" data-testid="spot-practice-no-bid">Practice pool{closed ? ' (bidding closed)' : ''} — no current bid: {noBid.length ? noBid.map(carrier).join(', ') : 'none'}. A bid may have been withdrawn; this does not say whether a carrier replied.</p>}
      {sampleRange && <p className="mt-1 text-[12px] text-muted" data-testid="spot-practice-range" title={PRACTICE_SPOT_RANGE_DEFINITION.definition}>Simulated sample bids: {sampleRange.count} current {sampleRange.count === 1 ? 'bid' : 'bids'}{sampleRange.range ? `, ${inr(sampleRange.range.low)} to ${inr(sampleRange.range.high)}` : '; at least two are needed for a range'}. Not live market rates or an award recommendation.</p>}
      {ranked.length > 0 && (
        <table className="mt-2 w-full max-w-[900px] text-[12.5px]" aria-label={`Bids on ${load.ref} leg ${o.legSeq}`}>
          <thead className="text-left text-[11.5px] text-muted">
            <tr className="border-b border-line">
              <th className="py-1 pr-2 font-normal">#</th>
              <th className="py-1 pr-2 font-normal">Carrier</th>
              <th className="py-1 pr-2 text-right font-normal">Bid</th>
              <th className="py-1 pr-2 text-right font-normal">On time</th>
              <th className="py-1 pr-2 text-right font-normal">Emissions (estimate)</th>
              <th className="py-1 pr-2 text-right font-normal">Score</th>
              <th className="py-1 font-normal" />
            </tr>
          </thead>
          <tbody>
            {ranked.map((r) => {
              const draft = o.status === 'open' && !closed ? counterDraft(o, r.bid, limits, { loadRef: load.ref, from: leg.from, to: leg.to }) : null;
              return (
                <tr key={r.bid.id} className="border-b border-line2 align-top">
                  <td className="py-1.5 pr-2">{r.rank}</td>
                  <td className="py-1.5 pr-2">
                    {carrier(r.bid.partyId)}
                    {r.bid.via === 'sample' && <span className="ml-1 rounded-[3px] bg-amberbg px-1 text-[10.5px] text-amber">practice bid</span>}
                    {r.bid.via === 'link' && <span className="ml-1 rounded-[3px] bg-amberbg px-1 text-[10.5px] text-amber">via practice link (simulated)</span>}
                    {r.bid.revisions > 0 && <span className="text-muted"> · revised</span>}
                    {r.bid.note && <div className="text-[11px] text-muted">{r.bid.note}</div>}
                    {bidMandateWithdrawn(r.bid) && <div className="text-[11px] text-muted">Mandate withdrawn — cannot be awarded</div>}
                    {draft && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-[12px] text-muted">Counter-offer draft</summary>
                        <textarea readOnly rows={3} className="mt-1 w-full max-w-[560px] rounded border border-line bg-bg p-2 text-[12px]" aria-label={`Counter-offer for ${carrier(r.bid.partyId)}`} value={draft} onFocus={(e) => e.currentTarget.select()} />
                      </details>
                    )}
                  </td>
                  <td className="tnum py-1.5 pr-2 text-right">
                    {fmtMoney(r.bid.rate, r.bid.ccy)}
                    {r.bid.ccy !== 'INR' && <div className="text-[11px] text-muted">{inr(r.bid.rateInr)}</div>}
                  </td>
                  <td className="tnum py-1.5 pr-2 text-right">
                    {Math.round(r.onTimePct * 100)}%<div className="text-[11px] text-muted">{r.legsSeen} legs</div>
                  </td>
                  <td className="tnum py-1.5 pr-2 text-right">{Math.round(r.co2Kg).toLocaleString('en-IN')} kg CO₂e</td>
                  <td className="tnum py-1.5 pr-2 text-right">{r.score.toFixed(3)}</td>
                  <td className="py-1.5 text-right">
                    {o.status === 'open' && (
                      <span className="flex flex-wrap justify-end gap-1.5">
                        {askFirst.has(r.bid.partyId) && !closed && (
                          <Btn kind="line" onClick={() => (openTab('orders', 'booking'), ui.go('orders'))} title="Opens Counter-offers on the Carrier desk">
                            Ask for a better price
                          </Btn>
                        )}
                        <Btn kind="line" disabled={busy || !k.isAdmin || !k.canWrite || bidMandateWithdrawn(r.bid)} title={bidMandateWithdrawn(r.bid) ? 'That outside agent’s mandate was withdrawn, so this bid cannot be awarded' : k.isAdmin ? undefined : 'Awarding a spot leg needs admin access'} onClick={() => award(r.bid.id)}>
                          Award
                        </Btn>
                        {!closed && (
                          <Btn disabled={busy || !k.canWrite} onClick={() => run(() => k.record({ type: 'SPOT_BID_WITHDRAWN', offerId: o.id, bidId: r.bid.id }, 'spot', `${r.bid.id}:wd:${Date.now()}`))}>
                            Withdraw
                          </Btn>
                        )}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <PracticeSpotCeiling offer={o} load={load} />
      {habits && o.status === 'open' && ranked.length > 0 && (
        <habits.BidHabits offer={o} loadRef={load.ref} onAskFirst={setAskFirst} />
      )}
      {o.status === 'open' && !closed && k.canWrite && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px]">
          <select className={input} value={bidParty} onChange={(e) => setBidParty(e.target.value)} aria-label="Bidding carrier">
            {o.partyIds.map((p) => (
              <option key={p} value={p}>
                {carrier(p)}
                {o.bids.some((b) => b.partyId === p) ? ' (revise bid)' : ''}
              </option>
            ))}
          </select>
          <input type="number" min={0} className={cx(input, 'w-[130px]')} value={bidRate} onChange={(e) => setBidRate(e.target.value)} placeholder="Bid rate" aria-label="Bid rate" />
          <select className={input} value={bidCcy} onChange={(e) => setBidCcy(e.target.value as Ccy)} aria-label="Bid currency">
            {(['INR', 'USD', 'EUR'] as Ccy[]).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <Btn kind="line" disabled={busy || !(Number(bidRate) > 0)} onClick={addBid}>
            Record bid
          </Btn>
          {k.canSimulate && (
            <Btn disabled={busy} onClick={practiceBids}>
              Add practice bids
            </Btn>
          )}
          <Btn disabled={busy} onClick={() => run(() => k.record({ type: 'SPOT_CANCELLED', offerId: o.id, reason: 'Cancelled from the spot pool screen' }, 'spot', `${o.id}:cancel`))}>
            Cancel offer
          </Btn>
        </div>
      )}
      {o.status === 'open' && closed && k.canWrite && (
        <div className="mt-2">
          <Btn disabled={busy} onClick={() => run(() => k.record({ type: 'SPOT_CANCELLED', offerId: o.id, reason: 'Cancelled from the spot pool screen' }, 'spot', `${o.id}:cancel`))}>
            Cancel offer
          </Btn>
        </div>
      )}
      {o.status === 'open' && !closed && k.canSimulate && <CarrierLinks offer={o} />}
      {err && <p className="mt-1 text-[12.5px] text-red">{err}</p>}
    </article>
  );
}

/** Sandbox only: each carrier’s practice bidding link, and what opening it shows — its own invitation
 *  only, never the ceiling, other bids, revenue or margin. A real route stays with #12. */
function CarrierLinks({ offer: o }: { offer: SpotOfferState }) {
  const k = useKernel();
  const st = useMemo(() => projectSpot(k.events), [k.events]);
  const [openLink, setOpenLink] = useState<string | null>(null);
  const [rate, setRate] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const load = k.loads.get(o.loadId);
  const invite = openLink ? carrierInvitation(st, openLink, load) : null;
  const act = async (fn: () => Promise<void>) => {
    setMsg(null);
    try { await fn(); } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <div className="mt-2 border-t border-line2 pt-2 text-[12.5px]">
      <p className="text-muted">Carrier bidding links (practice, simulated, sandbox only). Each carrier sees only its own invitation.</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {o.partyIds.map((partyId) => {
          const linkId = spotCarrierLinkId(o.id, partyId);
          const exists = st.links.has(linkId);
          return (
            <Btn key={partyId} disabled={!k.canWrite} onClick={() => act(async () => {
              if (!exists) await k.record(spotCarrierLinkFor(o, partyId, true), 'spot', linkId);
              setOpenLink(linkId);
            })}>
              {exists ? `Open ${carrier(partyId)}’s practice link` : `Practice link for ${carrier(partyId)}`}
            </Btn>
          );
        })}
      </div>
      {invite && (
        <div className="mt-2 rounded-[4px] border border-line bg-bg p-3" aria-label={`Invitation for ${invite.carrier}`}>
          <p className="text-[11.5px] text-amber">Simulated — practice link: {spotCarrierLinkUrl(window.location.origin, invite.linkId)}</p>
          <p className="mt-1"><b>{invite.carrier}</b> — you are invited to bid for {invite.loadRef} leg {invite.legSeq}: {MODE_LABEL[invite.mode]} · {invite.from} → {invite.to}.</p>
          <p className="text-muted">Starts {abs(invite.startAt)} · needed by {abs(invite.requiredAt)} · bidding closes {abs(invite.closesAt)}.</p>
          {invite.ownBid && <p className="text-muted">Your current bid: {fmtMoney(invite.ownBid.rate, invite.ownBid.ccy)}.</p>}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input type="number" min={0} className={cx(input, 'w-[130px]')} value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Your bid (₹)" aria-label="Your bid in rupees" />
            <Btn kind="solid" disabled={!k.canWrite || !(Number(rate) > 0)} onClick={() => act(async () => {
              const ev = linkBid(st, invite.linkId, Number(rate), 'INR', k.blockedCarriers, Date.now());
              await k.record(ev, 'spot', ev.type === 'SPOT_BID' ? ev.bid.id : invite.linkId);
              setRate('');
              setMsg('Bid recorded. It joins the ranking above.');
            })}>Submit bid</Btn>
          </div>
        </div>
      )}
      {msg && <p className="mt-1 text-muted">{msg}</p>}
    </div>
  );
}
