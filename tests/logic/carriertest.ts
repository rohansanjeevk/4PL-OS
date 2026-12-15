// Carrier scorecards: five parts out of 100 with their evidence, weights that change the score, parts with
// no records left out, and a suggested split that leans to higher scores with its estimated effect.
import { ok, done } from './_ok';
import { DEFAULT_WEIGHTS, scoreCarriers, suggestSplits } from '../../src/kernel/carrierscore';
import type { CardState, InvoiceState } from '../../src/kernel/audit';
import type { TenderState } from '../../src/kernel/orders';
import type { ShipmentState } from '../../src/kernel/types';

const H = 3600_000,
  D = 24 * H;
const t0 = Date.UTC(2026, 10, 1);
const ship = (i: number, party: string, lateH: number): ShipmentState => {
  const end = t0 + i * D + 20 * D;
  return { id: `s${party}${i}`, plan: { ref: `s${i}`, clientId: 'KES', origin: 'CNSHA', destination: 'INNSA', incoterm: 'FOB', refs: {}, legs: [], weightKg: 10000, pieces: 1 }, createdAt: t0, legs: [{ seq: 1, mode: 'ocean', partyId: party, from: 'CNSHA', to: 'INNSA', details: { equipment: '40HC' }, status: 'done', milestones: [{ code: 'DELIVERED', plannedAt: end, locationId: 'INNSA', act: end + lateH * H }] }], status: 'Delivered', currentLeg: 1, plannedEta: end, predictedEta: end, actualDelivery: end + lateH * H, driftH: 0, lastEventAt: end, modes: ['ocean'], events: [], disruptions: [], podUploaded: false } as unknown as ShipmentState;
};
const ships = [...Array.from({ length: 10 }, (_, i) => ship(i, 'MAEU', i < 9 ? 0 : 48)), ...Array.from({ length: 10 }, (_, i) => ship(i, 'HLCU', i < 5 ? 0 : 48))];
const inv = (id: string, party: string, over: number) => ({ id, partyId: party, number: id, date: t0 + 5 * D, ccy: 'USD', lines: [], total: 0, overbilledInr: over, status: over ? 'Review' : 'Clean' }) as unknown as InvoiceState;
const invoices = [inv('i1', 'MAEU', 0), inv('i2', 'MAEU', 0), inv('i3', 'HLCU', 5000), inv('i4', 'HLCU', 0)];
const tenders = [{ partyId: 'MAEU', sentAt: t0 + D, status: 'accepted' }, { partyId: 'MAEU', sentAt: t0 + D, status: 'rejected' }, { partyId: 'HLCU', sentAt: t0 + D, status: 'sent' }] as unknown as TenderState[];
const from = t0,
  to = t0 + 60 * D;
const sc = scoreCarriers({ ships, invoices, tenders, from, to, weights: DEFAULT_WEIGHTS });
const m = sc.find((s) => s.partyId === 'MAEU')!;
const h = sc.find((s) => s.partyId === 'HLCU')!;
ok('on time is a share out of 100 with its range and shipments', m.parts.onTime.value === 90 && h.parts.onTime.value === 50 && m.parts.onTime.lo! < 90 && m.parts.onTime.shipments.length === 10);
ok('invoice accuracy and tender response come from their records', m.parts.invoices.value === 100 && h.parts.invoices.value === 50 && m.parts.tenders.value === 50 && h.parts.tenders.value === null);
ok('a tender still out does not count', h.parts.tenders.n === 0);
ok('a part with no records is left out of the score and the score says so', !h.restsOn.includes('tenders') && !m.restsOn.includes('honesty'));
ok('the better carrier scores higher, ranked first in its mode', (m.score ?? 0) > (h.score ?? 0) && sc.filter((s) => s.mode === 'ocean')[0].partyId === 'MAEU');
const onlyEm = scoreCarriers({ ships, invoices, tenders, from, to, weights: { onTime: 0, honesty: 0, invoices: 0, tenders: 0, emissions: 10 } });
ok('weights change the score: with emissions alone, the score is the emissions part', Math.abs(onlyEm.find((s) => s.partyId === 'MAEU')!.score! - m.parts.emissions.value!) < 1e-9);
ok('a carrier with no legs or estimates has no score', sc.find((s) => s.partyId === 'CMDU')!.score === null);
// split
const card = (party: string, base: number): CardState => ({ id: `rc:${party}:CNSHA:INNSA`, version: 1, partyId: party, from: 'CNSHA', to: 'INNSA', mode: 'ocean', ccy: 'USD', basis: 'container', base: { '40HC': base }, charges: [], validFrom: 0, validTo: Infinity, publishedBy: 'u', publishedAt: 0, history: [] });
const cards = new Map([card('MAEU', 2000), card('HLCU', 1500)].map((c) => [c.id, c]));
const sp = suggestSplits({ ships, scores: sc, cards, loads: new Map(), from, to })[0];
const rm = sp.rows.find((r) => r.partyId === 'MAEU')!;
ok('current split is what the period had', rm.now === 0.5 && sp.legs === 20);
ok('the suggested split leans to the higher score', rm.suggested > 0.5 && Math.abs(sp.rows.reduce((a, r) => a + r.suggested, 0) - 1) < 1e-9);
ok('its effect is shown as an estimate: more on time, more cost here', sp.onTimeSuggested! > sp.onTimeNow! && sp.costSuggestedInr! > sp.costNowInr!);
done();
