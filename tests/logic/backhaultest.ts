// Backhaul matching (#2306): arriving road trucks against waiting orders. Candidates only;
// nothing is recorded, tendered or contacted, and truck size or willingness is never guessed.
import { ok, done } from './_ok';
import { backhaulMatches } from '../../src/kernel/backhaul';
import type { ShipmentState } from '../../src/kernel/types';
import type { OrderState } from '../../src/kernel/orders';

const H = 3600_000;
const now = Date.UTC(2027, 0, 2, 6);

const ship = (id: string, from: string, to: string, arriveH: number, extra: Record<string, unknown> = {}): ShipmentState =>
  ({
    id,
    legs: [
      {
        seq: 1,
        mode: 'road',
        partyId: 'DLV',
        from,
        to,
        status: 'active',
        details: {},
        milestones: [{ code: 'DELIVERED', plannedAt: now + arriveH * H, locationId: to }],
      },
    ],
    ...extra,
  }) as unknown as ShipmentState;

const order = (id: string, origin: string, destination: string, readyH: number, requiredH: number, extra: Record<string, unknown> = {}): OrderState =>
  ({
    id,
    ref: id,
    clientId: 'c1',
    origin,
    destination,
    readyAt: now + readyH * H,
    requiredAt: now + requiredH * H,
    incoterm: 'DAP',
    lines: [],
    weightKg: 1000,
    volumeCbm: 4,
    status: 'Open',
    ...extra,
  }) as unknown as OrderState;

// a truck arriving in Mumbai can take the waiting Mumbai order back towards Delhi
const basic = backhaulMatches([ship('s1', 'DEL', 'BOM', 10)], [order('o1', 'BOM', 'DEL', 12, 72)], now);
ok('an arriving truck matches a waiting order at the same place', basic.length === 1 && basic[0].orderId === 'o1' && basic[0].shipmentId === 's1');
ok('the wait is until the goods are ready', basic[0]?.waitH === 2 && basic[0]?.departAt === now + 12 * H);
ok('slack is time in hand at departure', basic[0]?.slackH === 60);
ok('an order back to the leg origin returns the truck home', basic[0]?.returnsHome === true && (basic[0]?.emptyKmAvoided ?? 0) > 0);
ok('loaded km is stated as an estimate from place distance', (basic[0]?.loadedKm ?? 0) > 0);

// refusals: wrong place, already delivered, not the last leg, too long a wait, no slack, not open
ok('no match where the order waits somewhere else', backhaulMatches([ship('s1', 'DEL', 'BOM', 10)], [order('o1', 'PNQ', 'DEL', 12, 72)], now).length === 0);
ok('no match for a delivered shipment', backhaulMatches([ship('s1', 'DEL', 'BOM', 10, { actualDelivery: now })], [order('o1', 'BOM', 'DEL', 12, 72)], now).length === 0);
ok('no match when the goods are ready after the longest wait', backhaulMatches([ship('s1', 'DEL', 'BOM', 10)], [order('o1', 'BOM', 'DEL', 100, 200)], now).length === 0);
ok('no match with no time in hand at departure', backhaulMatches([ship('s1', 'DEL', 'BOM', 10)], [order('o1', 'BOM', 'DEL', 12, 12)], now).length === 0);
ok('no match for an order that is not open', backhaulMatches([ship('s1', 'DEL', 'BOM', 10)], [order('o1', 'BOM', 'DEL', 12, 72, { status: 'Planned' })], now).length === 0);
ok('no match for an order already in a shared pool', backhaulMatches([ship('s1', 'DEL', 'BOM', 10)], [order('o1', 'BOM', 'DEL', 12, 72, { poolId: 'p1' })], now).length === 0);
ok('no match for an arrival beyond the window', backhaulMatches([ship('s1', 'DEL', 'BOM', 200)], [order('o1', 'BOM', 'DEL', 201, 300)], now).length === 0);
const twoLegs = ship('s2', 'DEL', 'BOM', 10);
(twoLegs.legs as unknown[]).push({ seq: 2, mode: 'road', partyId: 'DLV', from: 'BOM', to: 'PNQ', status: 'planned', details: {}, milestones: [{ code: 'DELIVERED', plannedAt: now + 30 * H, locationId: 'PNQ' }] });
ok('only the last leg counts: a truck committed onward is not matched at the middle place', backhaulMatches([twoLegs], [order('o1', 'BOM', 'DEL', 12, 72)], now).length === 0);

// one candidate per order and per leg, best first: the return-home order wins the truck
const contested = backhaulMatches(
  [ship('s1', 'DEL', 'BOM', 10)],
  [order('o-near', 'BOM', 'PNQ', 11, 72), order('o-home', 'BOM', 'DEL', 12, 72)],
  now,
);
ok('one truck is offered once, to the order that takes it home', contested.length === 1 && contested[0].orderId === 'o-home');
const twoTrucks = backhaulMatches([ship('s1', 'DEL', 'BOM', 10), ship('s2', 'DEL', 'BOM', 9)], [order('o1', 'BOM', 'DEL', 12, 72)], now);
ok('one order is offered once', twoTrucks.length === 1);

done();
