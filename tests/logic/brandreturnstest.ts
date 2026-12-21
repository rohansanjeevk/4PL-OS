// Brand returns (#518): routing by the brand's rules, pickup, check-in with grade, the held webhook outbox,
// and a lost or damaged return becoming a carrier-claim trigger. Nothing is sent anywhere.
import { ok, done } from './_ok';
import {
  brandRequestErrors,
  claimForReturn,
  projectBrandReturns,
  routeReturn,
  webhookPayload,
  type BrandReturnRules,
} from '../../src/kernel/brandreturns';
import type { KernelEvent } from '../../src/kernel/types';

const T = 1_700_000_000_000;
let n = 0;
const ev = (e: Record<string, unknown>, at = T): KernelEvent =>
  ({ id: `e${n++}`, aggregateId: '_brandret', shipmentId: '_brandret', occurredAt: at, recordedAt: at, source: 'manual', actor: 'tester', ...e }) as unknown as KernelEvent;

const rules: BrandReturnRules = {
  brandId: 'Acme',
  rules: [
    { reason: 'faulty', site: 'Pune repair centre', siteKind: 'repair' },
    { category: 'footwear', maxValueInr: 1000, site: 'Bhiwandi liquidation', siteKind: 'liquidation' },
  ],
  defaultSite: 'Bhiwandi warehouse',
  defaultSiteKind: 'warehouse',
  webhookUrl: 'https://acme.example.com/hooks/returns',
};

// routing: first match wins, then the default, then nothing
ok('faulty routes to repair', routeReturn(rules, { reason: 'faulty', valueInr: 5000 })?.site === 'Pune repair centre');
ok('cheap footwear routes to liquidation', routeReturn(rules, { reason: 'size or fit', category: 'Footwear', valueInr: 800 })?.siteKind === 'liquidation');
ok('dear footwear falls to the default', routeReturn(rules, { reason: 'size or fit', category: 'footwear', valueInr: 5000 })?.ruleIndex === null);
ok('no rules, no route', routeReturn(undefined, { reason: 'faulty', valueInr: 1 }) === null);
ok('no match and no default, no route', routeReturn({ brandId: 'X', rules: [{ reason: 'faulty', site: 'R', siteKind: 'repair' }] }, { reason: 'other', valueInr: 1 }) === null);

// request validation
const base = { id: 'BR1', brandId: 'Acme', orderRef: 'ORD-9', item: 'Running shoes', category: 'footwear', qty: 1, reason: 'size or fit' as const, valueInr: 800, requestedAt: T };
ok('a sound request passes', brandRequestErrors(base, rules, []).length === 0);
ok('no rules is refused, not guessed', brandRequestErrors(base, undefined, []).some((e) => e.includes('routing rules')));
ok('no value is refused (it is the claim amount)', brandRequestErrors({ ...base, valueInr: 0 }, rules, []).length > 0);

// the full trail: request → pickup → check-in → held webhook
const routed = routeReturn(rules, base)!;
const trail: KernelEvent[] = [
  ev({ type: 'BRAND_RETURN_RULE_SET', rules }),
  ev({ type: 'BRAND_RETURN_REQUESTED', ret: { ...base, ...routed } }),
  ev({ type: 'BRAND_RETURN_PICKUP_BOOKED', returnId: 'BR1', carrierId: 'DLV', trackingRef: 'DLV123', at: T + 1000 }),
  ev({ type: 'BRAND_RETURN_CHECKED_IN', returnId: 'BR1', at: T + 2000, site: routed.site, photos: ['photo-1', 'photo-2'], grade: 'B' }),
  ev({ type: 'BRAND_RETURN_WEBHOOK_QUEUED', returnId: 'BR1', action: 'refund', payload: { event: 'return.checked_in' } }),
  // a second queueing of the same action is ignored: one held message per action
  ev({ type: 'BRAND_RETURN_WEBHOOK_QUEUED', returnId: 'BR1', action: 'refund', payload: { event: 'again' } }),
];
let st = projectBrandReturns(trail);
let r = st.returns[0];
ok('checked in with grade and photos', r.status === 'checked in' && r.grade === 'B' && r.photos.length === 2);
ok('routing decision kept on the return', r.site === 'Bhiwandi liquidation' && r.ruleIndex === 1);
ok('webhook held in the outbox, once', r.outbox.length === 1 && r.outbox[0].held === true && r.outbox[0].action === 'refund');
ok('payload names order, grade and action', (() => { const p = webhookPayload(r, 'refund'); return p.order_ref === 'ORD-9' && p.grade === 'B' && p.action === 'refund'; })());
ok('no claim without an exception', claimForReturn(r) === null);

// steps out of order do not advance the return
st = projectBrandReturns([
  ev({ type: 'BRAND_RETURN_REQUESTED', ret: { ...base, id: 'BR2', orderRef: 'ORD-10', ...routed } }),
  ev({ type: 'BRAND_RETURN_CHECKED_IN', returnId: 'BR2', at: T + 1000, site: routed.site, photos: [], grade: 'A' }),
  ev({ type: 'BRAND_RETURN_WEBHOOK_QUEUED', returnId: 'BR2', action: 'refund', payload: {} }),
]);
ok('check-in before pickup is ignored', st.returns[0].status === 'requested' && st.returns[0].outbox.length === 0);

// lost in transit → claim trigger against the pickup carrier, then claimed once CLAIM_OPENED exists
const lost: KernelEvent[] = [
  ev({ type: 'BRAND_RETURN_REQUESTED', ret: { ...base, id: 'BR3', orderRef: 'ORD-11', valueInr: 4200, ...routed } }),
  ev({ type: 'BRAND_RETURN_PICKUP_BOOKED', returnId: 'BR3', carrierId: 'DLV', trackingRef: 'DLV999', at: T + 1000 }),
  ev({ type: 'BRAND_RETURN_EXCEPTION', returnId: 'BR3', kind: 'lost', at: T + 3000, note: 'Carrier cannot trace the parcel', evidence: ['tracking screenshot'] }),
];
st = projectBrandReturns(lost);
r = st.returns[0];
const claim = claimForReturn(r);
ok('lost return is a shortage claim for its value', claim?.kind === 'shortage' && claim.amount === 4200 && claim.partyId === 'DLV' && claim.ccy === 'INR');
ok('claim carries the trail as evidence', !!claim && claim.description.includes('DLV999') && claim.description.includes('tracking screenshot'));
st = projectBrandReturns([
  ...lost,
  ev({ type: 'CLAIM_OPENED', claim: { ...claim!, id: 'CL1' } }),
]);
ok('once opened, no second claim is offered', st.returns[0].claimed === true && claimForReturn(st.returns[0]) === null);

// damaged after check-in → damage claim
st = projectBrandReturns([
  ...trail.slice(0, 4),
  ev({ type: 'BRAND_RETURN_EXCEPTION', returnId: 'BR1', kind: 'damaged', at: T + 4000, note: 'Box crushed, shoes scuffed', evidence: ['photo-1'] }),
]);
ok('damaged return is a damage claim', claimForReturn(st.returns[0])?.kind === 'damage');

done();
