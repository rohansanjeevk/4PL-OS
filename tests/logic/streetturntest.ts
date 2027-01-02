// Street-turn matching (#2314): an arriving import container paired with a waiting export
// order at the same place. Suggestions only; nothing is recorded, booked or contacted.
import { ok, done } from './_ok';
import { streetTurnMatches } from '../../src/kernel/streetturn';
import type { OrderState } from '../../src/kernel/orders';
import type { ShipmentState } from '../../src/kernel/types';

const H = 3600_000;
const now = Date.UTC(2027, 0, 2);

const shipment = (extra: Record<string, unknown> = {}, leg: Record<string, unknown> = {}): ShipmentState =>
  ({
    id: 's1',
    status: 'In transit',
    legs: [
      {
        seq: 1,
        mode: 'ocean',
        partyId: 'MAEU',
        from: 'CNSHA',
        to: 'INNSA',
        status: 'active',
        details: { equipment: '40HC' },
        milestones: [{ code: 'DISCHARGED', plannedAt: now + 24 * H, locationId: 'INNSA' }],
        ...leg,
      },
    ],
    ...extra,
  }) as unknown as ShipmentState;

const order = (extra: Record<string, unknown> = {}): OrderState =>
  ({
    id: 'o1',
    ref: 'o1',
    clientId: 'c1',
    origin: 'INNSA',
    destination: 'AEJEA',
    readyAt: now + 36 * H,
    requiredAt: now + 10 * 24 * H,
    incoterm: 'FOB',
    lines: [],
    weightKg: 12000,
    volumeCbm: 40,
    status: 'Open',
    ...extra,
  }) as unknown as OrderState;

const matches = streetTurnMatches([shipment()], [order()], now);
ok('an arriving box pairs with a waiting export at the same place', matches.length === 1 && matches[0].orderId === 'o1' && matches[0].equipment === '40HC');
ok('the wait for the goods and the time in hand are stated', matches[0]?.waitH === 12 && (matches[0]?.slackH ?? 0) > 0);
ok('a reuse counts the depot return and empty release it skips', matches[0]?.emptyMovesAvoided === 2);

// refusals: the box must be known, arriving in the window, and the order must fit and wait there
ok('no match without a known box type, so none is guessed', streetTurnMatches([shipment({}, { details: {} })], [order()], now).length === 0);
ok('no match for an arrival too far out to plan a reuse', streetTurnMatches([shipment({}, { milestones: [{ code: 'DISCHARGED', plannedAt: now + 30 * 24 * H, locationId: 'INNSA' }] })], [order()], now).length === 0);
ok('no match once the shipment is delivered', streetTurnMatches([shipment({ status: 'Delivered' })], [order()], now).length === 0);
ok('no match where the order starts somewhere else', streetTurnMatches([shipment()], [order({ origin: 'INMUN' })], now).length === 0);
ok('no match for a domestic order, which needs no export box', streetTurnMatches([shipment()], [order({ destination: 'INMAA' })], now).length === 0);
ok('no match when the goods do not fit one box of that type', streetTurnMatches([shipment()], [order({ volumeCbm: 90 })], now).length === 0);
ok('no match when the goods are ready long after the box arrives', streetTurnMatches([shipment()], [order({ readyAt: now + 30 * 24 * H })], now).length === 0);
ok('no match for an order that is not open or is pooled', streetTurnMatches([shipment()], [order({ status: 'Planned' }), order({ id: 'o2', poolId: 'p1' })], now).length === 0);

// one box, one order: the shortest wait for the goods wins
const two = streetTurnMatches([shipment()], [order({ id: 'late', readyAt: now + 60 * H }), order({ id: 'soon', readyAt: now + 30 * H })], now);
ok('one match per box, shortest wait first', two.length === 1 && two[0].orderId === 'soon');

done();
