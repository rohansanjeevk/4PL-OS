// The cut-off watch (#2354 slice 1): recorded cut-offs only, soonest first, a leg
// with none recorded not checked rather than safe, unreadable records apart.
import { ok, done } from './_ok';
import { cutOffWatch, cutOffErrors, recordedCutOffs } from '../../src/kernel/cutoffwatch';
import type { ShipmentState } from '../../src/kernel/types';

const H = 3600_000;
const now = Date.UTC(2027, 0, 3, 12);
const ship = (id: string, mode: string, depInH: number, extra: Record<string, unknown> = {}): ShipmentState => ({
  id,
  plan: { ref: id.toUpperCase(), clientId: 'client-a', origin: 'INNSA', destination: 'NLRTM', incoterm: 'FOB', refs: {}, legs: [], weightKg: 100, pieces: 2 },
  createdAt: now - 48 * H,
  legs: [{ seq: 1, mode, partyId: 'carrier-a', from: 'INNSA', to: 'NLRTM', status: 'planned', details: {}, milestones: [{ code: 'DEPARTED', plannedAt: now + depInH * H, locationId: 'INNSA' }] }],
  status: 'Planned', currentLeg: 1, plannedEta: now + 240 * H, predictedEta: now + 240 * H, driftH: 0,
  lastEventAt: now, modes: [mode], events: [], disruptions: [], podUploaded: false,
  ...extra,
} as unknown as ShipmentState);
const set = (shipmentId: string, kind: string, inH: number, legSeq = 1) => ({ type: 'CUT_OFF_SET', shipmentId, legSeq, kind, cutoffAt: now + inH * H });

const w = cutOffWatch(
  [ship('s1', 'ocean', 72), ship('s2', 'air', 30), ship('s3', 'ocean', 96), ship('s4', 'road', 10)],
  [set('s1', 'vgm', 10), set('s1', 'document', -2), set('s2', 'gate', 50), set('s4', 'gate', 1),
   { type: 'CUT_OFF_SET', shipmentId: 's3', legSeq: 1, kind: '', cutoffAt: now },
   { type: 'CUT_OFF_SET', shipmentId: 's3', legSeq: 1, kind: 'vgm', cutoffAt: 'soon' }],
  now,
);
ok('soonest recorded cut-off first, road legs not watched', w.rows.map((r) => `${r.shipmentId}:${r.kind}`).join(',') === 's1:document,s1:vgm,s2:gate');
ok('passed, due soon and ok are split', w.passed === 1 && w.dueSoon === 1 && w.ok === 1);
ok('a leg with no readable cut-off recorded is not checked, not safe', w.notChecked === 1);
ok('unreadable records are counted apart', w.unreadable === 2);
ok('departure basis is plan where no estimate stands', w.rows.every((r) => r.departureBasis === 'plan'));

const later = cutOffWatch([ship('s1', 'ocean', 72)], [set('s1', 'vgm', 10), set('s1', 'vgm', 40)], now);
ok('the latest record for a leg and kind stands', later.rows.length === 1 && later.rows[0].hoursLeft === 40 && later.rows[0].state === 'ok');

const left = ship('s5', 'ocean', -5);
(left.legs[0].milestones[0] as { act?: number }).act = now - 5 * H;
ok('a leg that has already left is not watched', cutOffWatch([left], [set('s5', 'vgm', -10)], now).rows.length === 0);
const fed = recordedCutOffs([set('s1', 'vgm', 10), set('s1', 'vgm', 40), set('s2', 'gate', 5), { type: 'CUT_OFF_SET', shipmentId: 's3', legSeq: 1, kind: 'vgm', cutoffAt: 'soon' }, { type: 'MILESTONE', shipmentId: 's1' }]);
ok('the app feed reading is the same one: latest per leg and kind, soonest first, unreadable apart', fed.cutOffs.map((c) => `${c.shipmentId}:${c.kind}:${(c.cutoffAt - now) / H}`).join(',') === 's2:gate:5,s1:vgm:40' && fed.unreadable === 1);
ok('a cut-off needs a kind and a readable time', cutOffErrors('', NaN).length === 2 && cutOffErrors('vgm', now).length === 0);
done();
