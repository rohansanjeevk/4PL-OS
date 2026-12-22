// Delivery links for drivers (#152): which legs can have a link, when it is refused, the link's lifetime and address,
// and what the driver sent back.
import { ok, done } from './_ok';
import { LINK_HOURS, MILESTONE_NOTE, deliveryLegs, driverOf, hoursError, linkBlocked, podCaptures, podUrl } from '../../src/kernel/podlink';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 17, 6);
const leg = (seq: number, codes: string[]) => ({ seq, milestones: codes.map((code) => ({ code, locationId: 'X', plannedAt: now })) });
const created = (ws?: string) => ({ type: 'SHIPMENT_CREATED', id: 'c1', ws }) as unknown as KernelEvent;
const ship = (legs: ReturnType<typeof leg>[], o: { sim?: boolean; ws?: string; events?: KernelEvent[] } = {}) =>
  ({ id: 'S1', plan: { ref: 'R1', sim: o.sim }, legs, events: [created(o.ws ?? 'live'), ...(o.events ?? [])] }) as unknown as ShipmentState;

// 1. delivery legs
const s = ship([leg(1, ['PICKED_UP', 'DELIVERED']), leg(2, ['PICKED_UP', 'ARRIVED']), leg(3, ['LOADED', 'DELIVERED'])]);
ok('the legs that end in a delivery are offered, the last first', deliveryLegs(s).join(',') === '3,1', deliveryLegs(s).join(','));
ok('a leg with no milestones is not offered', deliveryLegs(ship([leg(1, [])])).length === 0);

// 2. when the link is refused
const here = { hasPod: true, workspace: 'live', canWrite: true };
ok('a live shipment with a delivery leg can have a link', linkBlocked(s, here) === null);
ok('without the Supabase seam it is refused', /standalone/.test(linkBlocked(s, { ...here, hasPod: false }) ?? ''));
ok('in the sandbox it is refused', /live shipments only/.test(linkBlocked(s, { ...here, workspace: 'sandbox' }) ?? ''));
ok('a simulated shipment is refused', /live shipments only/.test(linkBlocked(ship([leg(1, ['DELIVERED'])], { sim: true }), here) ?? ''));
ok('a shipment created in the sandbox is refused even when viewed live', /live shipments only/.test(linkBlocked(ship([leg(1, ['DELIVERED'])], { ws: 'sandbox' }), here) ?? ''));
ok('a viewer is refused', /contributor or admin/.test(linkBlocked(s, { ...here, canWrite: false }) ?? ''));
ok('a shipment with no pickup or delivery leg is refused', /No leg/.test(linkBlocked(ship([leg(1, ['LOADED', 'ARRIVED'])]), here) ?? ''));
ok('a shipment whose only leg starts with a pickup can have a pickup link (#827)', linkBlocked(ship([leg(1, ['PICKED_UP', 'ARRIVED'])]), here) === null);
ok('every refusal is a plain sentence', [linkBlocked(s, { ...here, hasPod: false }), linkBlocked(s, { ...here, canWrite: false })].every((t) => !!t && /^[A-Z].*\.$/.test(t)));

// 3. lifetime and address
ok('the default lasts three days', LINK_HOURS.default === 72 && hoursError(LINK_HOURS.default) === null);
ok('1 hour and 7 days are allowed', hoursError(1) === null && hoursError(168) === null);
ok('0, 169 and part hours are refused', [0, 169, 2.5, Number.NaN].every((h) => hoursError(h) !== null));
ok('the refusal names the range', /1 hour and 7 days/.test(hoursError(0) ?? ''));
const token = 'a'.repeat(43);
ok('the token goes after the #, so it never reaches a server log', podUrl('https://ops.example.com/', token) === `https://ops.example.com/pod.html#t=${token}`);

// 4. what the driver sent
const cap = (id: string, receivedAt: number, milestone: 'recorded' | 'known' | 'queued') =>
  ({ type: 'POD_CAPTURED', id, actor: 'driver:link-0a1b2c3d', legSeq: 1, captureId: id, signedBy: 'R. Mehta', capturedAt: receivedAt - 60e3, receivedAt, photo: { path: 't/S1/1/p.jpg', sha256: 'x' }, signature: { path: 't/S1/1/s.png', sha256: 'y' }, milestone }) as unknown as KernelEvent;
const withCaps = ship([leg(1, ['DELIVERED'])], { events: [cap('a', now - 2e6, 'recorded'), cap('b', now, 'queued'), { type: 'POD_UPLOADED', id: 'u' } as unknown as KernelEvent] });
const caps = podCaptures(withCaps);
ok('captures are listed newest first and nothing else', caps.map((c) => c.id).join(',') === 'b,a');
ok('the driver link is read from the actor', driverOf(caps[0].actor) === 'link-0a1b2c3d' && driverOf('u1') === 'u1');
ok('a queued delivery time says a person must match it', /intake queue/.test(MILESTONE_NOTE.queued) && /person/.test(MILESTONE_NOTE.queued));
ok('each outcome has a note', (['recorded', 'known', 'queued'] as const).every((m) => MILESTONE_NOTE[m].length > 10));

done();
