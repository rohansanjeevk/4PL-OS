import { ok, done } from './_ok';
import { buildIndex, resolve, type Candidate } from '../../src/kernel/intake';
import type { ShipmentState } from '../../src/kernel/types';

// #482: a status row naming a place the OS cannot place must warn, not silently
// post at the milestone's planned place.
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
ok('unplaced address falls back to the planned place', unplaced.location === 'INNSA', String(unplaced.location));
ok(
  'unplaced address warns, naming the place and the planned place used',
  unplaced.warnings.some((w) => w.includes('Plot 14, MIDC Phase 2, near Shiv Mandir') && w.includes('not recognised') && w.includes('planned place')),
  unplaced.warnings.join(' | '),
);
ok('unplaced address is a warning, not an error', unplaced.errors.length === 0, unplaced.errors.join(' | '));

const placed = resolve(cand('Nhava Sheva'), idx, ships);
ok('recognised place resolves', placed.location === 'INNSA', String(placed.location));
ok('recognised place has no place warning', !placed.warnings.some((w) => w.includes('not recognised')), placed.warnings.join(' | '));

const none = resolve(cand(undefined), idx, ships);
ok('no place named: planned place, no warning', none.location === 'INNSA' && !none.warnings.some((w) => w.includes('not recognised')), none.warnings.join(' | '));

const again = resolve(unplaced, idx, ships);
ok('re-resolving does not duplicate the warning', again.warnings.filter((w) => w.includes('not recognised')).length === 1, again.warnings.join(' | '));

done();
