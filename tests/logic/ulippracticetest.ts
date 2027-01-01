import { ok, done } from './_ok';
import { readUlipPractice, ulipPracticeSample } from '../../src/kernel/ulippractice';
import type { ShipmentState } from '../../src/kernel/types';

const NOW = Date.UTC(2026, 11, 16, 15);
const ship = {
  id: 'practice-shipment',
  plan: { ref: 'SAMPLE-REF', refs: {}, sim: { seed: 1, profile: 'practice' } },
  events: [],
  legs: [{ seq: 1, mode: 'road', partyId: 'DLV', details: {}, milestones: [{ code: 'PICKED_UP', locationId: 'INNSA', act: null }, { code: 'DELIVERED', locationId: 'INNSA', act: null }] }],
} as unknown as ShipmentState;
const ships = new Map([[ship.id, ship]]);
const link = { consignmentRef: 'SIM-CONSIGNMENT-1', shipmentId: ship.id, partyId: 'DLV' };
const sample = ulipPracticeSample('sandbox');

const good = readUlipPractice('sandbox', sample.text, [link], ships, NOW);
ok('the sample makes one simulated milestone candidate and refuses nothing',
  good.simulated && good.events.length === 1 && good.events[0].type === 'MILESTONE' && good.refused.length === 0, JSON.stringify(good));
const broken = readUlipPractice('sandbox', sample.text.replace('SIM-CONSIGNMENT-1', 'UNKNOWN-1'), [link], ships, NOW);
ok('an unlinked consignment is refused, not invented', broken.events.length === 0 && broken.refused.length === 1);
const dup = readUlipPractice('sandbox', sample.text.replace(']}', ',{"ref":"SIM-CONSIGNMENT-1","status":"DELIVERED","place":"INNSA","at":"2026-12-16T07:00:00Z"}]}'), [link], ships, NOW);
ok('a duplicated consignment reference refuses both rows', dup.events.length === 0 && dup.refused.length === 2, JSON.stringify(dup));
const badPlace = readUlipPractice('sandbox', sample.text.replace('INNSA', 'NOWHERE'), [link], ships, NOW);
ok('an unknown place is refused', badPlace.events.length === 0 && badPlace.refused.length === 1);
let liveThrew = false;
try { ulipPracticeSample('live'); } catch { liveThrew = true; }
ok('the live workspace gets no sample', liveThrew);
done();
