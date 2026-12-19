// Carrier tender links (#381): what a carrier is shown holds no margin, client or other carriers; the answer checks
// agree with the database; an answer from a link lands on the tender with its vehicle; link states read plainly.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { answerErrors, carrierView, CARRIER_VIEW_KEYS, linkState, tenderLinkUrl, type TenderLinkRow } from '../../src/kernel/tenderlink';
import type { LoadState, TenderState } from '../../src/kernel/orders';
import { projectOrders } from '../../src/kernel/orders';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 19, 10);
const load = {
  id: 'L1', ref: 'LD-0001', clientId: 'KES', orderIds: ['O1'], laneId: 'X', startAt: now + D, requiredAt: now + 5 * D, simulated: false, autopilot: false,
  equipment: { mode: 'road', type: '32ft MXL', count: 1, utilVol: 0.6, utilWt: 0.4 }, weightKg: 7212.4, volumeCbm: 31.27, costInr: 99999, plannedDelivery: now + 4 * D,
  createdAt: now, createdBy: 'u', status: 'Tendering',
  legs: [{ seq: 1, mode: 'road', from: 'PNQ', to: 'INNSA', tenders: [] }, { seq: 2, mode: 'ocean', from: 'INNSA', to: 'NLRTM', tenders: [] }],
} as unknown as LoadState;
const tender = { id: 'tdr_abc', loadId: 'L1', legSeq: 1, partyId: 'P1', rank: 1, rate: 42000, ccy: 'INR', rateInr: 42000, expiresAt: now + D, sentAt: now, sentBy: 'u', status: 'sent' } as TenderState;
const v = carrierView(load, tender, 120);
ok('the carrier view has only the allowlisted keys', Object.keys(v).every((key) => (CARRIER_VIEW_KEYS as readonly string[]).includes(key)), Object.keys(v).join());
const text = JSON.stringify(v);
ok('no client, cost or margin in it', !text.includes('KES') && !text.includes('99999') && !/margin|cost|client/i.test(text));
ok('the leg and load read as the carrier needs them', v.mode === 'road' && v.fromId === 'PNQ' && v.toId === 'INNSA' && v.equipment === '1 × 32ft MXL' && v.pieces === 120 && v.weightKg === 7212 && v.volumeCbm === 31.3 && !v.lastLeg);
ok('the last leg is marked', carrierView(load, { ...tender, legSeq: 2 }).lastLeg);
ok('a link points at the tender page with the token after the #', tenderLinkUrl('https://4pl-os.pages.dev/', 'abc') === 'https://4pl-os.pages.dev/tender.html#t=abc');

// ---------- the answer ----------
ok('an acceptance needs a vehicle and a phone', answerErrors({ answer: 'accepted', vehicle: 'mh 12 ab 1234', driverPhone: '+91 98200 12345' }).length === 0 && answerErrors({ answer: 'accepted', vehicle: 'x', driverPhone: '12' }).length === 2);
ok('a decline needs a reason', answerErrors({ answer: 'rejected', reason: 'No trucks' }).length === 0 && answerErrors({ answer: 'rejected' }).length === 1);
const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20261219020000_tender_links.sql'), 'utf8');
ok('the database checks the same vehicle and phone patterns', sql.includes("'^[A-Z0-9][A-Z0-9 -]{2,19}$'") && sql.includes("'^\\+?[0-9][0-9 ()-]{6,19}$'"));
ok('the database keeps the view to the same keys', CARRIER_VIEW_KEYS.every((key) => sql.includes(`'${key}'`)));

// ---------- projection ----------
let t = now;
const E = (x: Record<string, unknown>) => ({ id: `e${t}`, aggregateId: 'L1', shipmentId: 'L1', occurredAt: t, recordedAt: (t += 1000), source: 'manual', actor: 'u', ws: 'live', ...x }) as unknown as KernelEvent;
const { tender: _drop, ...plan } = { tender: 0, id: 'L1', ref: 'LD-0001', clientId: 'KES', orderIds: [], laneId: 'X', equipment: load.equipment, startAt: now + D, simulated: false, autopilot: false };
const evs = [
  E({ type: 'LOAD_PLANNED', load: plan }),
  E({ type: 'TENDER_SENT', tender: { ...tender, sentAt: undefined, sentBy: undefined, status: undefined } }),
  E({ type: 'TENDER_RESPONSE', tenderId: 'tdr_abc', loadId: 'L1', response: 'accepted', via: 'link', vehicle: 'MH 12 AB 1234', driverPhone: '+91 98200 12345', source: 'link', actor: 'carrier:P1' }),
];
const proj = projectOrders(evs as KernelEvent[], new Map(), t);
const got = proj.tenders.find((x) => x.id === 'tdr_abc');
ok('an answer from a link marks the tender accepted with its vehicle', got?.status === 'accepted' && got.vehicle === 'MH 12 AB 1234' && got.via === 'link', JSON.stringify(got));

// ---------- link states ----------
const row = (x: Partial<TenderLinkRow>): TenderLinkRow => ({ tenderId: 't', createdAt: now, expiresAt: now + D, timesSent: 0, ...x });
ok('a link reads open, accepted, declined or expired', linkState(row({}), now) === 'open' && linkState(row({}), now + 2 * D) === 'expired' && linkState(row({ answer: 'accepted', answeredAt: now }), now + 10 * D) === 'accepted' && linkState(row({ answer: 'rejected' }), now) === 'declined');
done();
