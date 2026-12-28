import { ok, done } from './_ok';
import { buildIndex, genericCandidate, postable, resolve, type Candidate } from '../../src/kernel/intake';
import type { ShipmentState } from '../../src/kernel/types';

// A named but unresolved place must be confirmed, never replaced by the planned place.
const now = Date.now();
const ship = {
  id: 's1',
  plan: { ref: '4PL-T-1', clientId: 'c1', origin: 'INNSA', destination: 'BHW', incoterm: 'DAP', refs: {}, legs: [], weightKg: 100, pieces: 1 },
  createdAt: now,
  legs: [
    {
      seq: 1,
      mode: 'road',
      partyId: 'p1',
      from: 'INNSA',
      to: 'BHW',
      details: {},
      status: 'active',
      milestones: [{ code: 'DELIVERED', plannedAt: now, locationId: 'INNSA' }],
    },
  ],
  status: 'In transit',
  currentLeg: 1,
  plannedEta: now,
  predictedEta: now,
  driftH: 0,
  lastEventAt: now,
  modes: ['road'],
  events: [],
  disruptions: [],
  podUploaded: false,
} as unknown as ShipmentState;
const ships = new Map([[ship.id, ship]]);
const idx = buildIndex([ship]);
const cand = (rawLocation?: string): Candidate => ({
  row: 1,
  refType: 'shipment',
  ref: '4PL-T-1',
  code: 'DELIVERED',
  classifier: 'ACT',
  at: now - 3600_000,
  rawLocation,
  include: true,
  errors: [],
  warnings: [],
});

const unplaced = resolve(cand('Plot 14, MIDC Phase 2, near Shiv Mandir'), idx, ships);
ok('unplaced address is not replaced by the planned place', unplaced.location === undefined, String(unplaced.location));
ok(
  'unplaced address requires confirmation and names the text',
  unplaced.errors.some((w) => w.includes('Plot 14, MIDC Phase 2, near Shiv Mandir') && w.includes('needs confirmation')),
  unplaced.errors.join(' | '),
);
ok('unplaced address cannot be posted', unplaced.errors.length > 0, unplaced.errors.join(' | '));

const placed = resolve(cand('Nhava Sheva'), idx, ships);
ok('recognised place resolves', placed.location === 'INNSA', String(placed.location));
ok('recognised place has no place warning', !placed.warnings.some((w) => w.includes('not recognised')), placed.warnings.join(' | '));

const none = resolve(cand(undefined), idx, ships);
ok('no place named: planned place, no warning', none.location === 'INNSA' && !none.warnings.some((w) => w.includes('not recognised')), none.warnings.join(' | '));

const again = resolve(unplaced, idx, ships);
ok('re-resolving does not duplicate the problem', again.errors.filter((w) => w.includes('needs confirmation')).length === 1, again.errors.join(' | '));
const confirmed = resolve({ ...unplaced, location: 'INNSA' }, idx, ships);
ok('a person’s confirmed place clears the problem and can be posted', !!postable(confirmed) && !confirmed.errors.some(w => w.includes('needs confirmation')));
const local = genericCandidate({ Ref: '4PL-T-1', Status: 'Delivered', Date: '13-12-2026', Time: '10:00', Place: 'New York Street, London' }, 2, { ref: 'Ref', refType: 'shipment', code: 'Status', at: 'Date', time: 'Time', location: 'Place' });
ok('an unresolved place does not invent a time zone', local.at === undefined);
const chosen = resolve({ ...local, location: 'JFK' }, idx, ships, Date.UTC(2026, 11, 20));
ok('confirming a place reads its own time zone and preserves the separate time cell', chosen.at === Date.UTC(2026, 11, 13, 15));
const old = resolve({ ...local, rawTime: undefined, location: 'JFK' }, idx, ships, Date.UTC(2026, 11, 20));
ok('an older staged row with a missing separate time cell must be re-imported', old.errors.some(x => /Re-import/.test(x)));

done();
