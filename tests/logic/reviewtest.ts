// Review after each incident (#98): a decided plan's forecasts against the deliveries, a verdict per move,
// final once everything has delivered or after three weeks, recorded once, accuracy across plans with a range,
// and verdicts carried into "what worked last time".
import { ok, done } from './_ok';
import { reviewPlan, toRecord, projectReviews, planAccuracy, verdictsByShipment, reviewEventId, REVIEW_AFTER_D } from '../../src/kernel/review';
import { casesFrom } from '../../src/kernel/precedent';
import { evtId } from '../../src/kernel/ids';

const H = 3600e3,
  D = 864e5;
const act = (id: string, sid: string, pPlan: number, kind = 'HOT_BOX') => ({ id, sid, ref: sid.toUpperCase(), clientId: 'c', kind, legSeq: 1, costInr: 10000, where: 'x', co2Kg: 0, uses: [], pBase: 0.8, pPlan, savedH: 20, avoidedInr: 30000, by: 'carrier', reason: '' });
const plan: any = {
  id: 'p1',
  ref: 'OPS-1',
  incidentTitle: 'Congestion',
  actions: [act('a1', 's1', 0.2), act('a2', 's2', 0.3), act('a3', 's3', 0.25)],
  perShip: ['s1', 's2', 's3', 's4'].map((sid) => ({ sid, ref: sid.toUpperCase(), clientId: 'c', plannedEta: 0, pBase: 0.8, pPlan: 0.2, etaPlan: 10 * H })),
  decided: { at: 0, by: 'u', approved: ['a1', 'a2'], auto: false },
};
const ship = (sid: string, deliveredH: number | null, moves: string[] = []) => [sid, { id: sid, plannedEta: 0, actualDelivery: deliveredH == null ? undefined : deliveredH * H, mitigations: moves.map((a) => ({ kind: 'HOT_BOX', legSeq: 1, at: 1, id: evtId('ops', 'p1', a) })), modes: ['ocean'], legs: [{ mode: 'ocean' }] }] as const;
// s1 moved and on time; s2 approved but not carried out, late; s3 not approved, in flight; s4 no move, on time
const ships = new Map<string, any>([ship('s1', 5, ['a1']), ship('s2', 50), ship('s3', null), ship('s4', 12)]);
const thr = () => 24;
const r = reviewPlan(plan, ships, thr, 2 * D)!;
const v = (id: string) => r.moves.find((m) => m.id === id)!.verdict;
ok('a carried-out move that delivered on time', v('a1') === 'on time');
ok('an approved move with no mitigation on the shipment is not carried out', v('a2') === 'not carried out');
ok('a move nobody approved', v('a3') === 'not approved');
ok('expected late uses the move only where it was carried out', Math.abs(r.expectedLate - (0.2 + 0.8 + 0.8)) < 1e-9, String(r.expectedLate));
ok('late deliveries counted against the mode allowance', r.actualLate === 1 && r.delivered === 3 && r.total === 4);
ok('provisional while a shipment is in flight', !r.final);
ok('promised and spent cover only moves carried out', r.promisedInr === 30000 && r.spentInr === 10000);
ok('arrival error at the median, actual minus predicted', r.etaErrMedianH === 2, String(r.etaErrMedianH));
const late = reviewPlan(plan, ships, thr, (REVIEW_AFTER_D + 1) * D)!;
ok('final after three weeks even with a shipment missing', late.final && late.ships.find((x) => x.sid === 's3')!.late === null);
const all = reviewPlan(plan, new Map([...ships, ship('s3', 30)]), thr, 2 * D)!;
ok('final once every shipment has delivered', all.final);
ok('an undecided plan has no review', reviewPlan({ ...plan, decided: undefined }, ships, thr, 0) === null);
const lateMove = reviewPlan({ ...plan, decided: { ...plan.decided, approved: ['a1'] } }, new Map([...ships, ship('s1', 40, ['a1'])]), thr, 2 * D)!;
ok('a carried-out move whose shipment was late anyway', lateMove.moves.find((m) => m.id === 'a1')!.verdict === 'late anyway');

// recorded once
let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: 'p', shipmentId: '_ops', occurredAt: t, recordedAt: t++, source: 'system', actor: 'system', ...x }) as any;
const rec = projectReviews([E({ type: 'OPS_REVIEWED', planId: 'p1', review: toRecord(all) }), E({ type: 'OPS_REVIEWED', planId: 'p1', review: { ...toRecord(all), actualLate: 99 } })]);
ok('a review is recorded once; a repeat is ignored', rec.size === 1 && rec.get('p1')!.review.actualLate === 2);
ok('the review event id is fixed per plan', reviewEventId('p1') === reviewEventId('p1') && reviewEventId('p1') !== reviewEventId('p2'));

// accuracy across plans
const mk = (planId: string, delivered: number, expectedLate: number, actualLate: number) => ({ planId, at: 1, by: 's', review: { ...toRecord(all), delivered, expectedLate, actualLate } });
const acc = planAccuracy([mk('a', 40, 4, 12), mk('b', 40, 4, 10)]);
ok('accuracy is late seen over late expected', Math.abs(acc.ratio! - 22 / 8) < 1e-9 && acc.plans === 2);
ok('accuracy carries a range around it', acc.lo! < acc.ratio! && acc.ratio! < acc.hi! && acc.lo! > 1);
ok('no ratio when nothing late was expected', planAccuracy([mk('a', 10, 0, 0)]).ratio === null);

// carried into what worked last time
const vb = verdictsByShipment(rec.values());
ok('verdicts by shipment leave out moves nobody approved', vb.get('s1')?.verdict === 'on time' && !vb.has('s3'));
const exc: any = { id: 'x1', shipmentId: 's1', rule: 'R', state: 'resolved', reason: 'REROUTED', resolvedAt: 4 * H, openedAt: 0, legSeq: 1, resolvedBy: 'u' };
const cs = casesFrom([exc], new Map([['s1', { ...ships.get('s1'), plan: { ref: 'S1', destination: 'X' }, legs: [{ seq: 1, mode: 'ocean', to: 'X', partyId: 'MAEU', milestones: [] }] }]]) as any, vb as any);
ok('a precedent case shows the review of the move on its shipment', cs[0]?.review?.ref === 'OPS-1' && cs[0].review.verdict === 'on time');
done();
