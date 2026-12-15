// The customs-dwell rule: goods held past the clearance target raise it; a later step reported (or the
// delivery) means they were released, so a missing clearance report no longer keeps it open.
import { ok, done } from './_ok';
import { RULES } from '../../src/kernel/rules';
import type { ShipmentState } from '../../src/kernel/types';

const H = 3600_000;
const now = Date.UTC(2026, 11, 16, 12);
const rule = RULES.find((r) => r.id === 'CUSTOMS_DWELL')!;
const mk = (avail?: number, delivered?: number, cleared?: number): ShipmentState =>
  ({
    id: 's', plan: { ref: 's', clientId: 'KES', origin: 'CNSHA', destination: 'INBLR', incoterm: 'FOB', refs: {}, legs: [], weightKg: 1, pieces: 1 }, createdAt: now - 40 * 24 * H,
    legs: [
      { seq: 1, mode: 'ocean', partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', details: {}, status: 'active', milestones: [
        { code: 'DISCHARGED', plannedAt: now - 10 * 24 * H, locationId: 'INNSA', act: now - 10 * 24 * H },
        { code: 'CUSTOMS_CLEARED', plannedAt: now - 9 * 24 * H, locationId: 'INNSA', act: cleared },
        { code: 'AVAILABLE', plannedAt: now - 8 * 24 * H, locationId: 'INNSA', act: avail },
      ] },
      { seq: 2, mode: 'road', partyId: 'DLV', from: 'INNSA', to: 'INBLR', details: {}, status: 'planned', milestones: [
        { code: 'PICKED_UP', plannedAt: now - 7 * 24 * H, locationId: 'INNSA' },
        { code: 'DELIVERED', plannedAt: now - 6 * 24 * H, locationId: 'INBLR', act: delivered },
      ] },
    ],
    status: 'In customs', currentLeg: 1, plannedEta: now - 6 * 24 * H, predictedEta: now, actualDelivery: delivered, driftH: 0, lastEventAt: now, modes: ['ocean', 'road'], events: [], disruptions: [], podUploaded: false,
  }) as unknown as ShipmentState;
ok('goods held past the target raise it', rule.evaluate(mk(), now).length === 1);
ok('cleared: nothing', rule.evaluate(mk(undefined, undefined, now - 9 * 24 * H), now).length === 0);
ok('a later step reported: released, nothing', rule.evaluate(mk(now - 8 * 24 * H), now).length === 0);
ok('delivered: nothing', rule.evaluate(mk(undefined, now - 6 * 24 * H), now).length === 0);
done();
