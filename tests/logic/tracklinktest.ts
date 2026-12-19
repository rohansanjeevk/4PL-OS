// Consignee tracking links (#382): the page works from the events a link returns (the database's narrowed copy),
// shows the shipment's status, last step and arrival range from the bands kept with the link, proof of delivery
// once delivered, and link states read plainly. The migration narrows the copy: no client, PO, lines or carrier.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { bandsFor, calibrationFrom, DAYS_AFTER_DELIVERY, LINK_CLIENT, trackingLinkUrl, trackLinkState, trackPage } from '../../src/kernel/tracklink';
import { calibrate, COVERAGE, type CalErr } from '../../src/kernel/conformal';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const H = 36e5;
const now = Date.UTC(2026, 11, 19, 10);
const sid = 'SH-T1';
const base = { aggregateId: sid, shipmentId: sid, source: 'manual', actor: 'u', ws: 'live' };
// as the link returns it: client id replaced, no lines, no PO, no carrier
const created = {
  ...base, id: 'e1', type: 'SHIPMENT_CREATED', occurredAt: now - 5 * D, recordedAt: now - 5 * D,
  plan: {
    ref: 'REF-T1', clientId: LINK_CLIENT, origin: 'INMAA', destination: 'DEHAM', weightKg: 1200, pieces: 10, refs: { Container: 'MSCU1234567' },
    legs: [{ seq: 1, mode: 'ocean', partyId: '', from: 'INMAA', to: 'DEHAM', milestones: [{ code: 'DEPARTED', plannedAt: now - 3 * D, locationId: 'INMAA' }, { code: 'DELIVERED', plannedAt: now + 10 * D, locationId: 'DEHAM' }], details: {} }],
  },
} as unknown as KernelEvent;
const departed = { ...base, id: 'e2', type: 'MILESTONE', classifier: 'ACT', code: 'DEPARTED', legSeq: 1, at: now - 3 * D, locationId: 'INMAA', occurredAt: now - 3 * D, recordedAt: now - 3 * D } as unknown as KernelEvent;
const delivered = { ...base, id: 'e3', type: 'MILESTONE', classifier: 'ACT', code: 'DELIVERED', legSeq: 1, at: now - D, locationId: 'DEHAM', pod: true, occurredAt: now - D, recordedAt: now - D } as unknown as KernelEvent;

// bands: from a calibration, kept with the link, and back again
const errs: CalErr[] = Array.from({ length: 40 }, (_, i) => ({ sid: `x${i}`, mode: 'ocean', bucket: 'far', errH: i - 15, deliveredAt: now - i * D }));
const cal = calibrate(errs);
const bands = bandsFor(cal, 'ocean');
ok('bands keep the mode\'s buckets with at least the minimum of forecasts', Object.keys(bands).sort().join(',') === '*,far', JSON.stringify(Object.keys(bands)));
ok('bands are plain numbers', Object.values(bands).every((b) => typeof b.loH === 'number' && typeof b.hiH === 'number' && typeof b.n === 'number'));
ok('no bands for a mode with none', Object.keys(bandsFor(cal, 'air')).length === 0);
const back = calibrationFrom(bands, 'ocean');
ok('a calibration comes back from the bands', back.bands.get('ocean|far')?.loH === cal.bands.get('ocean|far')?.loH && back.coverage === COVERAGE);

// the page, in transit
const p = trackPage([created, departed], bands, now);
ok('the page finds the shipment', p?.row.ref === 'REF-T1', JSON.stringify(p?.row));
ok('it reads the last step', p?.row.last?.what != null && p.row.last.at === now - 3 * D, JSON.stringify(p?.row.last));
ok('places have their names', p?.row.from === 'Chennai port' && p.row.to === 'Hamburg');
ok('the arrival range comes from the link\'s bands', !!p?.range && p.range.lo < p.range.predicted && p.range.hi > p.range.predicted && Math.abs((p.range.hi - p.range.predicted) / H - bands.far.hiH) < 1e-6, JSON.stringify(p?.range));
ok('no range without bands', trackPage([created, departed], undefined, now)?.range === null);
ok('not delivered, no proof of delivery', p?.row.delivered === false && p.pod === false);

// delivered
const q = trackPage([created, departed, delivered], bands, now);
ok('delivered with proof of delivery', q?.row.delivered === true && q.pod === true && q.row.expectedDelivery === now - D);
ok('no range once delivered', q?.range === null);
ok('no shipment, no page', trackPage([], bands, now) === null);

// link states
ok('a link with no end date works until 30 days after delivery', trackLinkState({ id: 'a', createdAt: now - D }, now, now - (DAYS_AFTER_DELIVERY - 1) * D) === 'on' && trackLinkState({ id: 'a', createdAt: now - D }, now, now - (DAYS_AFTER_DELIVERY + 1) * D) === 'ended');
ok('an open shipment\'s link with no end date works', trackLinkState({ id: 'a', createdAt: now - D }, now) === 'on');
ok('a chosen end date ends it', trackLinkState({ id: 'a', createdAt: now - D, expiresAt: now - 1 }, now) === 'ended');
ok('a revoked link is off', trackLinkState({ id: 'a', createdAt: now - D, revokedAt: now - 1 }, now) === 'off');
ok('the link opens track.html with the token after the #', trackingLinkUrl('https://x.example/app/', 'TOK') === 'https://x.example/app/track.html#t=TOK');

// the database narrows the copy: what tracking_safe keeps
const sql = readFileSync(join(import.meta.dirname, '../../supabase/migrations/20261219030000_tracking_links.sql'), 'utf8');
const safe = sql.slice(sql.indexOf('create function public.tracking_safe'), sql.indexOf('create function public.tracking_link_view'));
ok('the link copy drops the PO number', !/'PO'/.test(safe) && /'Container'/.test(safe));
ok('the link copy has no order lines', !/'lines'/.test(safe));
ok('the link copy replaces the client and the carrier', /'clientId', 'link'/.test(safe) && /'partyId', ''/.test(safe));
ok('the link reads only creations, steps and proof of delivery', /x\.type in \('SHIPMENT_CREATED', 'MILESTONE', 'POD_UPLOADED'\)/.test(sql));

done();
