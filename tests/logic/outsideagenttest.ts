// Outside agents (#1389): a fair deal closes inside both mandates, each
// forged case is refused with its reason, a repeated message does nothing,
// and pushy wording cannot move our side over its mandate.
import { ok, done } from './_ok';
import { mandateRefusal, practiceKey, signMandate, verifyMandate, type Mandate } from '@/kernel/mandate';
import { runPracticeDeal } from '@/kernel/outsideagent';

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

done();
