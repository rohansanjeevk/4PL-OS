// Connection watch (#2343): recorded times only, each labelled actual, estimate or
// plan; planned slack beside current slack; different places never judged.
import { ok, done } from './_ok';
import { connectionWatch, TIGHT_H } from '../../src/kernel/connectionwatch';
import type { ShipmentState } from '../../src/kernel/types';

const H = 3600_000;
const NOW = 1_800_000_000_000;
type Leg = ShipmentState['legs'][number];
const leg = (seq: number, mode: Leg['mode'], from: string, to: string, milestones: Leg['milestones']): Leg =>
  ({ seq, mode, partyId: 'carrier', from, to, milestones, details: {}, status: 'planned' }) as Leg;
const ms = (plannedAt: number, extra: Partial<Leg['milestones'][number]> = {}): Leg['milestones'][number] =>
  ({ code: 'ARRIVED', plannedAt, locationId: 'X', ...extra }) as Leg['milestones'][number];
const ship = (id: string, legs: Leg[], extra: Partial<ShipmentState> = {}): ShipmentState =>
  ({ id, status: 'In transit', legs, plan: { ref: `SH-${id}`, clientId: 'client-a' }, ...extra }) as unknown as ShipmentState;

const shipments = [
  // Inbound estimate lands 3h after the outbound plan leaves: missed as planned.
  ship('missed', [
    leg(1, 'ocean', 'SHA', 'INNSA', [ms(NOW + 20 * H, { est: NOW + 51 * H })]),
    leg(2, 'road', 'INNSA', 'DEL', [ms(NOW + 48 * H)]),
  ]),
  // 6h of slack left of a planned 30h: tight, and the erosion is on the row.
  ship('tight', [
    leg(1, 'air', 'FRA', 'DEL', [ms(NOW + 10 * H, { est: NOW + 34 * H })]),
    leg(2, 'road', 'DEL', 'LKO', [ms(NOW + 40 * H)]),
  ]),
  // Inbound already in (actual), outbound estimate: comfortable.
  ship('ok', [
    leg(1, 'ocean', 'SIN', 'INMAA', [ms(NOW - 30 * H, { act: NOW - 2 * H })]),
    leg(2, 'road', 'INMAA', 'BLR', [ms(NOW + 24 * H, { est: NOW + 30 * H })]),
  ]),
  // Legs meet at different places: counted apart, never judged.
  ship('transfer', [
    leg(1, 'ocean', 'SHA', 'INNSA', [ms(NOW + 10 * H)]),
    leg(2, 'road', 'BOM', 'PNQ', [ms(NOW + 12 * H)]),
  ]),
  // Outbound already left, delivered shipment, and beyond the window: not watched.
  ship('left', [
    leg(1, 'road', 'DEL', 'AGR', [ms(NOW - 5 * H, { act: NOW - 4 * H })]),
    leg(2, 'road', 'AGR', 'LKO', [ms(NOW - 1 * H, { act: NOW - 1 * H })]),
  ]),
  ship('done', [
    leg(1, 'ocean', 'SHA', 'INNSA', [ms(NOW + 10 * H)]),
    leg(2, 'road', 'INNSA', 'DEL', [ms(NOW + 11 * H)]),
  ], { status: 'Delivered', actualDelivery: NOW }),
  ship('far', [
    leg(1, 'ocean', 'SHA', 'INNSA', [ms(NOW + 30 * 24 * H)]),
    leg(2, 'road', 'INNSA', 'DEL', [ms(NOW + 30 * 24 * H + H)]),
  ]),
  // An unreadable estimate is counted apart, never replaced by the plan.
  ship('bad', [
    leg(1, 'ocean', 'SHA', 'INNSA', [ms(NOW + 10 * H, { est: Number.NaN })]),
    leg(2, 'road', 'INNSA', 'DEL', [ms(NOW + 40 * H)]),
  ]),
];

const watch = connectionWatch(shipments, NOW);
ok('tightest first, missed before tight before ok', watch.rows.map((r) => r.shipmentId).join() === 'missed,tight,ok' && watch.missed === 1 && watch.tight === 1 && watch.ok === 1);
ok('negative slack is missed as planned, on the estimate', watch.rows[0].state === 'missed as planned' && watch.rows[0].slackH === -3 && watch.rows[0].inboundBasis === 'estimate' && watch.rows[0].outboundBasis === 'plan');
ok('planned slack stands beside current slack as context', watch.rows[1].plannedSlackH === 30 && watch.rows[1].slackH === 6 && watch.rows[1].state === 'tight');
ok('actual and estimate bases are labelled, never flattened', watch.rows[2].inboundBasis === 'actual' && watch.rows[2].outboundBasis === 'estimate' && watch.rows[2].slackH === 32);
ok('different places are counted apart and never judged', watch.differentPlace === 1 && !watch.rows.some((r) => r.shipmentId === 'transfer'));
ok('already left, delivered and beyond-window hand-overs are not watched', !watch.rows.some((r) => ['left', 'done', 'far'].includes(r.shipmentId)));
ok('an unreadable time is counted apart, not guessed from the plan', watch.unreadable === 1 && !watch.rows.some((r) => r.shipmentId === 'bad'));
ok('the tight line is carried as a stated assumption', watch.tightH === TIGHT_H && TIGHT_H === 12);

done();
