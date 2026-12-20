// #561: carrier outreach: what is chased, drafts by rule, a person's approval, the alone limit (off at the start), sends
// and the simulated reply.
import { ok, done } from './_ok';
import { aloneEvent, chaseCandidates, decideEvent, draftEvent, projectOutreach, sendEvent, simulatedReply, QUIET_H, type Chase } from '../../src/kernel/outreach';
import { allows } from '../../src/kernel/roles';
import type { ShipmentState } from '../../src/kernel/types';

const H = 3600_000;
const now = Date.UTC(2026, 11, 20, 8);
const ms = (code: string, plannedAt: number, act?: number, loc = 'INNSA') => ({ code, plannedAt, act, locationId: loc });
const ship = (id: string, o: Partial<ShipmentState> & { mode?: string; party?: string; acts?: boolean }): ShipmentState =>
  ({
    id,
    plan: { ref: `REF-${id}`, refs: { LR: `LR-${id}` }, clientId: 'KES' },
    legs: [{ seq: 1, mode: o.mode ?? 'road', partyId: o.party ?? 'DLV', from: 'INNSA', to: 'INMUN', details: {}, milestones: [ms('DEPARTED', now - 40 * H, o.acts === false ? undefined : now - 40 * H), ms('ARRIVED', now + 10 * H, undefined, 'INMUN')] }],
    actualDelivery: undefined,
    podUploaded: false,
    lastEventAt: now - 40 * H,
    driftH: 3,
    ...o,
  }) as unknown as ShipmentState;

const quiet = ship('a', {});
const fresh = ship('b', { lastEventAt: now - 2 * H });
const notStarted = ship('c', { acts: false });
const noPod = ship('d', { actualDelivery: now - 30 * H });
const withPod = ship('e', { actualDelivery: now - 30 * H, podUploaded: true });
const oceanQuiet = ship('f', { mode: 'ocean', party: 'MAEU', lastEventAt: now - 30 * H });
const unknownCarrier = ship('g', { party: 'NOBODY' });
const found = chaseCandidates([quiet, fresh, notStarted, noPod, withPod, oceanQuiet, unknownCarrier], now, new Set());
ok('a quiet road shipment and a delivery without POD are chased; news, no start, a POD or a quiet spell within the mode’s hours are not', found.length === 2 && found.some((c) => c.kind === 'status' && c.shipmentId === 'a') && found.some((c) => c.kind === 'pod' && c.shipmentId === 'd'), found.map((c) => c.id).join());
ok('ocean allows longer before a status is quiet', QUIET_H.ocean > QUIET_H.road && !found.some((c) => c.shipmentId === 'f'));
ok('only carriers on record are chased (never a client)', !found.some((c) => c.shipmentId === 'g'));
const st = found.find((c) => c.kind === 'status')!;
ok('the rule draft names the carrier, the silence, the references and the next step', /Delhivery/.test(st.body) && /40 hours/.test(st.body) && /LR LR-a/.test(st.body) && /arriv/i.test(st.body) && /Status request: REF-a/.test(st.subject));
ok('the same silence is never chased twice', chaseCandidates([quiet], now, new Set([st.id])).length === 0);
ok('new news makes a new chase possible', chaseCandidates([{ ...quiet, lastEventAt: now - 20 * H } as ShipmentState], now, new Set([st.id]))[0]?.id !== st.id);

// ---- approval and the alone limit ----
let n = 0;
const ev = (body: object) => ({ recordedAt: ++n, actor: 'u1', ...body }) as { type: string; recordedAt: number; actor: string };
const refuse = (f: () => unknown) => {
  try {
    f();
    return '';
  } catch (x) {
    return (x as Error).message;
  }
};
const d = draftEvent(st);
ok('a chase to someone not a carrier is refused', /carrier on record/.test(refuse(() => draftEvent({ ...st, partyId: 'KES' } as Chase))));
let state = projectOutreach([ev(d)]);
const c0 = state.chases.get(st.id)!;
ok('nothing goes alone at the start: an unapproved send is refused', state.alone.size === 0 && /approve this message first/.test(refuse(() => sendEvent(c0, 'simulated', state.alone))));
ok('approval needs the carrier’s address', /email address/.test(refuse(() => decideEvent(c0, 'approved', 'nope'))));
const appr = decideEvent(c0, 'approved', 'ops@dlv.example');
state = projectOutreach([ev(d), ev(appr)]);
const c1 = state.chases.get(st.id)!;
const sent = sendEvent(c1, 'gmail-draft', state.alone, undefined, 'draft-1');
state = projectOutreach([ev(d), ev(appr), ev(sent)]);
ok('once approved it goes out, as a Gmail draft here, and counts once', state.chases.get(st.id)?.status === 'sent' && state.chases.get(st.id)?.sent?.alone === false && state.chases.get(st.id)?.to === 'ops@dlv.example' && /dismissed or already sent/.test(refuse(() => sendEvent(state.chases.get(st.id), 'copied', state.alone))));
ok('only an admin lets a kind go alone, in the database too', /Only an admin/.test(refuse(() => aloneEvent(['pod'], false))) && allows('admin', 'OUTREACH_ALONE_SET') && !allows('contributor', 'OUTREACH_ALONE_SET') && allows('contributor', 'OUTREACH_DRAFTED'));
const pod = found.find((c) => c.kind === 'pod')!;
const alone = aloneEvent(['pod'], true);
let s2 = projectOutreach([ev(alone), ev(draftEvent(pod))]);
const p0 = s2.chases.get(pod.id)!;
ok('an allowed kind goes alone only on the simulated network, never from the live workspace', /not built yet/.test(refuse(() => sendEvent(p0, 'gmail-draft', s2.alone))) && sendEvent(p0, 'simulated', s2.alone).alone === true);
s2 = projectOutreach([ev(draftEvent(pod)), ev(sendEvent(p0, 'simulated', new Set(['pod'])))]);
ok('a send claimed alone when the kind was not allowed at the time does not count', s2.chases.get(pod.id)?.status === 'drafted');
s2 = projectOutreach([ev(alone), ev(draftEvent(pod)), ev(aloneEvent([], true)), ev(sendEvent(p0, 'simulated', new Set(['pod'])))]);
ok('and switching it off again stops it', s2.chases.get(pod.id)?.status === 'drafted' && s2.alone.size === 0);

// ---- the simulated reply ----
const r1 = simulatedReply(st, quiet, now);
ok('the simulated carrier answers a status chase with the next step’s new time, for a person to post', !!r1 && /simulated/.test(r1.label) && r1.candidates[0].classifier === 'EST' && r1.candidates[0].code === 'ARRIVED' && r1.candidates[0].shipmentId === 'a' && r1.candidates[0].at! > now);
const r2 = simulatedReply(pod, noPod, now);
ok('and a POD chase with the proof of delivery', !!r2 && r2.candidates[0].pod === true && r2.candidates[0].code === 'DELIVERED' && r2.candidates[0].classifier === 'ACT');
done();
