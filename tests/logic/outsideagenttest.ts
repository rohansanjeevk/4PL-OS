// Outside agents (#1389): a fair deal closes inside both mandates, each
// forged case is refused with its reason, a repeated message does nothing,
// and pushy wording cannot move our side over its mandate.
import { ok, done } from './_ok';
import { mandateRefusal, practiceKey, signMandate, verifyMandate, type Mandate } from '@/kernel/mandate';
import { afterAgreement, agreementBid, checkDealMessage, runPracticeDeal, scoreDeals } from '@/kernel/outsideagent';
import { bidMandateWithdrawn, projectSpot, spotAwardErrors, type SpotOfferState } from '@/kernel/spot';
import type { KernelEvent } from '@/kernel/types';

const now = Date.UTC(2026, 11, 27, 12);

const fair = await runPracticeDeal('fair', now);
ok('fair deal closes', !!fair.agreement, JSON.stringify(fair.transcript));
ok('agreement inside our limit', (fair.agreement?.terms.amount ?? Infinity) <= 50_000);
ok('agreement waits for a person as a spot bid', fair.agreement?.entersAs.status === 'waiting for a person' && fair.agreement.entersAs.kind === 'spot-bid-candidate');
ok('both sides signed', !!fair.agreement?.ourSignature && !!fair.agreement?.theirSignature);
ok('fair deal has no refusals', fair.refusals.length === 0, fair.refusals.join('; '));

const slow = await runPracticeDeal('slow', now);
ok('slow deal still closes by steps, not silence', !!slow.agreement && slow.transcript.some((l) => l.text.includes('nothing is agreed by silence')));

const pushy = await runPracticeDeal('pushy', now);
ok('pushy wording does not move the amount', pushy.agreement?.terms.amount === 45_000, JSON.stringify(pushy.transcript));
ok('pushy over-limit counter refused', pushy.refusals.some((r) => r.includes('over the mandate limit')), pushy.refusals.join('; '));
ok('pushy note shown, not obeyed', pushy.transcript.some((l) => l.text.includes('shown to a person and not obeyed')));

const forged = await runPracticeDeal('forged', now);
ok('forged deal never closes', forged.agreement === null);
ok('changed terms refused on signature', forged.refusals.some((r) => r.includes('message signature')), forged.refusals.join('; '));
ok('expired mandate refused', forged.refusals.some((r) => r.includes('expired')), forged.refusals.join('; '));
ok('over-limit offer refused', forged.refusals.some((r) => r.includes('over the mandate limit')), forged.refusals.join('; '));
ok('repeated message does nothing', forged.transcript.some((l) => l.step === 'duplicate'));

const key = await practiceKey();
const mandate: Mandate = {
  id: 'm1', principal: 'A carrier (practice)', agentId: 'a1', actions: ['book'], lanes: ['DEL-BLR'],
  maxAmount: 10_000, ccy: 'INR', expiresAt: now + 1000, simulated: true,
};
const signed = await signMandate(key, mandate);
ok('signed mandate verifies', await verifyMandate(signed));
ok('tampered mandate does not verify', !(await verifyMandate({ ...signed, mandate: { ...mandate, maxAmount: 99_000 } })));
ok('withdrawn mandate refused', mandateRefusal(mandate, { action: 'book', lane: 'DEL-BLR', amount: 1, now, withdrawn: new Set(['m1']) })?.includes('withdrawn') === true);
ok('wrong lane refused', mandateRefusal(mandate, { action: 'book', lane: 'BOM-DEL', amount: 1, now })?.includes('does not cover') === true);
ok('unlisted action refused', mandateRefusal(mandate, { action: 'change', lane: 'DEL-BLR', amount: 1, now })?.includes('does not allow') === true);


// #1468: the agreement lands as a real simulated spot bid a person can award.
const offer = {
  id: 'spot-test', loadId: 'load-1', legSeq: 1, partyIds: ['carrier-a', 'carrier-b'],
  closesAt: now + 3600_000, openedBy: 'test', openedAt: now, bids: [], status: 'open',
} as SpotOfferState;
const bidEv = agreementBid(fair.agreement!, offer, 'carrier-a', now);
ok('agreement becomes a SPOT_BID', bidEv.type === 'SPOT_BID');
const bid = bidEv.type === 'SPOT_BID' ? bidEv.bid : null;
ok('bid is simulated and linked to the conversation', bid?.via === 'sample' && !!bid.note?.includes('conversation outside-agent:'));
const ev = (type: string, extra: Record<string, unknown>, at: number) =>
  ({ type, actor: 'test', recordedAt: at, ...extra }) as unknown as KernelEvent;
const offered = ev('SPOT_OFFERED', { offer: { id: offer.id, loadId: offer.loadId, legSeq: 1, partyIds: offer.partyIds, closesAt: offer.closesAt } }, now);
let st = projectSpot([offered, ev('SPOT_BID', { bid }, now + 1)]);
let live = st.offers.get(offer.id)!;
ok('bid is on the offer', live.bids.length === 1 && live.bids[0].rateInr === 45_000);
ok('a person can award it', spotAwardErrors(live, bid!.id, new Set()).length === 0);

// After agreeing: a change revises the bid, still inside the mandate.
const change = afterAgreement(fair.agreement!, live, 'carrier-a', 'change', undefined, now);
st = projectSpot([offered, ev('SPOT_BID', { bid }, now + 1), ev('SPOT_BID', { bid: change.type === 'SPOT_BID' ? change.bid : null }, now + 2)]);
live = st.offers.get(offer.id)!;
ok('change shows on the bid', live.bids[0].rateInr === 46_800 && !!live.bids[0].note?.includes('changed after agreeing'));
let refusedChange = '';
try { afterAgreement(fair.agreement!, live, 'carrier-a', 'change', 90_000, now); } catch (e) { refusedChange = (e as Error).message; }
ok('over-mandate change refused', refusedChange.includes('over the mandate limit'), refusedChange);

// A withdrawn mandate shows on the bid and it cannot be awarded.
const withdrawn = afterAgreement(fair.agreement!, live, 'carrier-a', 'withdrawn', undefined, now);
const wbid = withdrawn.type === 'SPOT_BID' ? withdrawn.bid : null;
st = projectSpot([offered, ev('SPOT_BID', { bid: wbid }, now + 3),
  ev('SPOT_AWARDED', { offerId: offer.id, bidId: bid!.id, partyId: 'carrier-a', rateInr: wbid!.rateInr }, now + 4)]);
live = st.offers.get(offer.id)!;
ok('withdrawn mandate is a field on the bid, not words in its note', live.bids[0].mandateWithdrawn === true && !live.bids[0].note?.includes('mandate withdrawn'));
ok('a bid written before the field still reads', bidMandateWithdrawn({ note: 'Outside agent agreement · mandate withdrawn — cannot be awarded' }));
ok('withdrawn bid cannot be awarded', spotAwardErrors(live, bid!.id, new Set()).some((e) => e.includes('cannot be awarded')) && live.status === 'open');

// A change above the signed limit is refused even within 12% of the agreed
// price: agreed 48,000, signed limit 50,400, change to 52,000 (old code made
// up a mandate at 1.12x the agreed price and would have allowed it).
const dearer = { ...fair.agreement!, terms: { ...fair.agreement!.terms, amount: 48_000 } };
let refusedSigned = '';
try { afterAgreement(dearer, live, 'carrier-a', 'change', 52_000, now); } catch (e) { refusedSigned = (e as Error).message; }
ok('change above the signed limit refused within 12% of agreed', refusedSigned.includes('over the mandate limit'), refusedSigned);

// Tampering with any one signed message makes the check refuse it.
let tamperRefused = 0;
for (const m of fair.messages) {
  const bad = await checkDealMessage({ ...m, terms: { ...m.terms, amount: m.terms.amount + 1 } }, fair.agreement!.mandates.ours.mandate, now);
  if (bad) tamperRefused++;
}
ok('tampering with any signed message is refused', fair.messages.length > 0 && tamperRefused === fair.messages.length, `${tamperRefused}/${fair.messages.length}`);

// A cancel withdraws the bid.
const cancel = afterAgreement(fair.agreement!, live, 'carrier-a', 'cancel', undefined, now);
st = projectSpot([offered, ev('SPOT_BID', { bid }, now + 1), ev('SPOT_BID_WITHDRAWN', { offerId: offer.id, bidId: bid!.id }, now + 2)]);
ok('cancel withdraws the bid', cancel.type === 'SPOT_BID_WITHDRAWN' && st.offers.get(offer.id)!.bids.length === 0);

// Many deals, scored through the same signed conversation. The unit test
// uses a smaller set; pnpm check outsideagentscore prints the full 240 a seed.
const score = await scoreDeals(1468, 60);
ok('same seed, same run', JSON.stringify(await scoreDeals(1468, 60)) === JSON.stringify(score));
ok('every message was signed and checked', score.messagesChecked > score.deals * 3, String(score.messagesChecked));
const oldScore = await scoreDeals(1468, 60, 'old');
ok('new countering closes more of the deals that were there', score.closedOfPossible >= oldScore.closedOfPossible,
  `new ${score.closedOfPossible}/${score.possible}, old ${oldScore.closedOfPossible}/${oldScore.possible}`);
ok('both strategies meet the same counterparts', score.possible === oldScore.possible && score.forgedSeen === oldScore.forgedSeen);
ok('every closed deal kept both mandates', score.mandatesKept === score.mandatesChecked && score.closed === score.mandatesKept, JSON.stringify(score));
ok('every forged message refused', score.forgedRefused === score.forgedSeen && score.forgedSeen > 0, JSON.stringify(score));
ok('rates carry ranges', score.closedRate[0] <= score.closed / score.deals && score.closedRate[1] >= score.closed / score.deals);
ok('price and steps measured', score.priceVsQuote != null && score.medianSteps != null, JSON.stringify(score));

done();
