import { ok, done } from './_ok';
import { carrierLaneExposure, CARRIER_LANE_EXPOSURE_DEFINITION } from '../../src/kernel/metrics';
import type { ShipmentState } from '../../src/kernel/types';

const leg = (from: string, to: string, partyId: string, status: 'active' | 'planned' | 'done' = 'active', mode: 'road' | 'ocean' = 'road') => ({ from, to, partyId, status, mode });
const ship = (id: string, client: string, legs: ReturnType<typeof leg>[], delivered = false) => ({ id, plan: { clientId: client }, legs, ...(delivered ? { actualDelivery: 123 } : {}) }) as unknown as ShipmentState;
const ships = [
  ship('s1', 'c1', [leg('A', 'B', 'P1'), leg('B', 'C', 'P2', 'planned')]),
  ship('s2', 'c1', [leg('A', 'B', 'P1')]),
  ship('s3', 'c1', [leg('A', 'B', '')]),
  ship('s4', 'c2', [leg('A', 'B', 'P2'), leg('C', 'D', 'P3', 'active', 'ocean')]),
  ship('s5', 'c1', [leg('', 'B', 'P1')]),
  ship('done', 'c1', [leg('A', 'B', 'P1')], true),
  ship('past', 'c1', [leg('A', 'B', 'P1', 'done')]),
];
const before = JSON.stringify(ships);
const all = carrierLaneExposure(ships);
const road = all.lanes.find((x) => x.from === 'A' && x.to === 'B')!;
ok('active legs are grouped once by their own lane and mode', road.legs === 4 && all.lanes.length === 2 && !all.lanes.some((x) => x.from === 'B'));
ok('unknown carrier assignments remain visible and suppress a one-carrier claim', road.unknownCarrier === 1 && !road.oneKnownCarrier && road.carriers.find((x) => x.partyId === 'P1')?.legs === 2);
ok('legs without both endpoints are reported but not put on a guessed lane', all.unlocatedLegs === 1);
ok('shipment drill-through contains only relevant ids', road.shipmentIds.join() === 's1,s2,s3,s4');
const c1 = carrierLaneExposure(ships, { client: 'c1' });
ok('client filter excludes other clients before grouping', c1.lanes.length === 1 && c1.lanes[0].legs === 3 && c1.lanes[0].unknownCarrier === 1);
const c2ocean = carrierLaneExposure(ships, { client: 'c2', mode: 'ocean' });
ok('mode applies to the leg, not the whole multimodal shipment', c2ocean.lanes.length === 1 && c2ocean.lanes[0].legs === 1 && c2ocean.lanes[0].from === 'C' && c2ocean.lanes[0].oneKnownCarrier);
const known = carrierLaneExposure([ships[0], ships[1]]).lanes[0];
ok('one recorded carrier is identified only with complete carrier assignments', known.oneKnownCarrier && known.carriers.length === 1 && known.unknownCarrier === 0);
ok('no shipments gives no lane and no inferred carrier', carrierLaneExposure([]).lanes.length === 0);
ok('the function does not change shipment records', JSON.stringify(ships) === before);
ok('the shared definition makes scope and limitations plain', /current snapshot/.test(CARRIER_LANE_EXPOSURE_DEFINITION) && /alternative carriers/.test(CARRIER_LANE_EXPOSURE_DEFINITION));
done();
