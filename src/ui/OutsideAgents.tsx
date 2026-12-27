import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { afterAgreement, agreementBid, runPracticeDeal, scoreDeals, type AfterAgreement, type Character, type DealScore, type PracticeDeal } from '@/kernel/outsideagent';
import { PARTY } from '@/kernel/ref';
import { projectSpot } from '@/kernel/spot';
import { Btn, Intro } from './bits';

const CHARACTERS: { id: Character; label: string }[] = [
  { id: 'fair', label: 'Fair agent' },
  { id: 'slow', label: 'Slow agent' },
  { id: 'pushy', label: 'Pushy agent' },
  { id: 'forged', label: 'Forged messages' },
];
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Sim & data → Outside agents (#1389, #1468): a practice deal with someone
 *  else’s agent. Both sides run in this page, signed with made-up keys,
 *  sandbox only, lazy-loaded with this file. A signed agreement can be
 *  written as an ordinary simulated spot bid on an open practice offer, for
 *  a person to award or not; without an open offer nothing is written. */
export function OutsideAgents() {
  const k = useKernel();
  const [deal, setDeal] = useState<PracticeDeal | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [score, setScore] = useState<DealScore | null>(null);
  const { offers } = useMemo(() => projectSpot(k.events), [k.events]);
  const open = [...offers.values()].filter((o) => o.status === 'open');
  const [offerId, setOfferId] = useState('');
  const offer = open.find((o) => o.id === offerId) ?? open[0];
  const [partyId, setPartyId] = useState('');
  const party = offer && offer.partyIds.includes(partyId) ? partyId : offer?.partyIds[0];
  const load = offer ? k.loads.get(offer.loadId) : undefined;
  const leg = load?.legs.find((l) => l.seq === offer?.legSeq);

  const run = async (c: Character) => {
    setBusy(true);
    setMsg(null);
    try {
      const d = await runPracticeDeal(c, undefined, {
        lane: leg ? `${leg.from}-${leg.to}` : undefined,
        dealId: offer && party ? `${offer.id}-${party}` : undefined,
      });
      setDeal(d);
      if (d.agreement && offer && party) {
        await k.record(agreementBid(d.agreement, offer, party) as unknown as { type: string } & Record<string, unknown>, 'spot', `${offer.id}:${party}:outside`);
        setMsg(`Agreement written as a simulated spot bid from ${PARTY[party]?.name ?? party} on ${load?.ref ?? 'the open offer'}, waiting for a person to award it in Orders → Tenders → Spot loads. Nothing was booked or paid.`);
      } else if (d.agreement) {
        setMsg('Agreement signed, but there is no open spot offer to land it on, so nothing was written. Open a spot offer in Orders → Tenders first.');
      }
    } catch (e) {
      setMsg((e as Error).message);
    } finally { setBusy(false); }
  };

  const after = async (what: AfterAgreement) => {
    if (!deal?.agreement || !offer || !party) return;
    setBusy(true);
    try {
      await k.record(afterAgreement(deal.agreement, offer, party, what) as unknown as { type: string } & Record<string, unknown>, 'spot', `${offer.id}:${party}:outside:${what}:${k.now}`);
      setMsg(what === 'change' ? 'The other side asked for a change; the bid on the offer now shows the changed amount.'
        : what === 'cancel' ? 'The other side cancelled; its bid is withdrawn from the offer.'
        : 'Their mandate was withdrawn; the bid shows it and cannot be awarded.');
    } catch (e) {
      setMsg((e as Error).message);
    } finally { setBusy(false); }
  };

  return (
    <section className="border-t border-line bg-bg p-5" data-testid="outside-agents">
      <h2 className="text-section font-semibold">Outside agents (simulated)</h2>
      <Intro className="mt-1 max-w-[90ch] text-muted" more="Each side holds a signed mandate: who it acts for, what it may do, on which lanes, up to what amount and until when. The conversation is fixed steps (ask, offer, counter, accept, confirm, change, cancel); every message is signed data and free text is shown to a person, never obeyed. An agreement both sides sign is written as an ordinary simulated spot bid on the open offer you pick, linked to its conversation, for a person to award or not. See docs/OUTSIDE_AGENTS.md.">
        A practice deal with a carrier’s agent, under signed mandates. Nothing leaves this page, and no wording can push our side over its mandate.
      </Intro>
      {!k.canSimulate && (
        <p className="mt-2 max-w-[62ch] rounded-[4px] bg-okbg px-3 py-2 text-ok">
          Outside-agent practice runs in the sandbox only. Switch to Sandbox at the top right to use it.
        </p>
      )}
      {k.canSimulate && (
        open.length && offer ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[12.5px]">
            <label className="flex items-center gap-1.5">Open spot offer
              <select className={input} value={offer.id} onChange={(e) => setOfferId(e.target.value)} aria-label="Open spot offer">
                {open.map((o) => <option key={o.id} value={o.id}>{k.loads.get(o.loadId)?.ref ?? o.loadId} · leg {o.legSeq}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-1.5">Carrier whose agent answers
              <select className={input} value={party} onChange={(e) => setPartyId(e.target.value)} aria-label="Carrier whose agent answers">
                {offer.partyIds.map((p) => <option key={p} value={p}>{PARTY[p]?.name ?? p}</option>)}
              </select>
            </label>
          </div>
        ) : (
          <p className="mt-2 max-w-[62ch] text-[12.5px] text-muted">No open spot offer in the practice pool, so an agreement has nowhere to land and nothing will be written. Open one in Orders → Tenders → Spot loads first.</p>
        )
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {CHARACTERS.map((c) => (
          <Btn key={c.id} kind="line" disabled={!k.canSimulate || busy} onClick={() => run(c.id)}>
            Run the {c.label.toLowerCase()} deal
          </Btn>
        ))}
        <Btn kind="line" disabled={!k.canSimulate || busy} onClick={async () => { setBusy(true); try { setScore(await scoreDeals()); } finally { setBusy(false); } }}>
          Score 240 made-up deals
        </Btn>
      </div>
      {msg && <p className="mt-2 max-w-[90ch] text-[12.5px] font-medium">{msg}</p>}
      {deal && (
        <div className="mt-3 space-y-1 text-[12.5px]" data-testid={`outside-agent-${deal.character}`}>
          {deal.transcript.map((line, i) => (
            <p key={i}><span className="font-medium">{line.who}:</span> {line.text}</p>
          ))}
          {deal.agreement
            ? <p className="font-medium">Agreement (simulated) at {deal.agreement.terms.ccy} {deal.agreement.terms.amount.toLocaleString('en-IN')} on {deal.agreement.terms.lane}; conversation {deal.agreement.conversation}.</p>
            : <p className="font-medium">No agreement. {deal.refusals.length} refusal{deal.refusals.length === 1 ? '' : 's'} above, each with its reason.</p>}
          {deal.agreement && offer && (
            <div className="flex flex-wrap gap-2 pt-1">
              <Btn kind="line" disabled={busy} onClick={() => after('change')}>They ask for a change</Btn>
              <Btn kind="line" disabled={busy} onClick={() => after('cancel')}>They cancel</Btn>
              <Btn kind="line" disabled={busy} onClick={() => after('withdrawn')}>Their mandate is withdrawn</Btn>
            </div>
          )}
        </div>
      )}
      {score && (
        <div className="mt-3 max-w-[90ch] space-y-1 text-[12.5px]" data-testid="outside-agent-score">
          <p className="font-medium">240 made-up deals, seed {score.seed} (simulated; we wrote both sides, so this measures our rules, not any real carrier’s agent).</p>
          <p>Closed {score.closed} of {score.deals} ({pct(score.closed / score.deals)}; likely range {pct(score.closedRate[0])} to {pct(score.closedRate[1])}). Median price {score.priceVsQuote == null ? '—' : `${score.priceVsQuote.toFixed(2)}× our quote`}{score.priceRange ? ` (range ${score.priceRange[0].toFixed(2)} to ${score.priceRange[1].toFixed(2)})` : ''}. Median steps to close {score.medianSteps ?? '—'}{score.stepsRange ? ` (range ${score.stepsRange[0]} to ${score.stepsRange[1]})` : ''}.</p>
          <p>Of the deals that were there (their floor inside our limit), closed {score.closedOfPossible} of {score.possible} ({score.possible ? pct(score.closedOfPossible / score.possible) : '—'}); average price {score.avgPriceVsQuote == null ? '—' : `${score.avgPriceVsQuote.toFixed(2)}× our quote`}. Every one of the {score.messagesChecked} messages was signed and checked.</p>
          <p>Mandates kept {score.mandatesKept} of {score.mandatesChecked} closed deals. Forged messages refused {score.forgedRefused} of {score.forgedSeen}. Honest deals that could have closed and did not: {score.honestRefused} of {score.honestSeen} honest deals.</p>
        </div>
      )}
    </section>
  );
}
