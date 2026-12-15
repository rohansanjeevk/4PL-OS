// Opportunity finder: a cheaper carrier on the same lane is priced from its rate card over the same legs,
// its service risk comes from its own record on that lane, and every item states its assumption.
import { ok, done } from './_ok';
import { findOpportunities, MIN_N } from '../../src/kernel/opportunity';
import { conv, legContract, type CardState } from '../../src/kernel/audit';
import type { ShipmentState } from '../../src/kernel/types';

const H = 3600_000,
  D = 24 * H;
const t0 = Date.UTC(2026, 10, 1);
const card = (party: string, base: number, from = 'CNSHA', to = 'INNSA'): CardState => ({ id: `rc:${party}:${from}:${to}`, version: 1, partyId: party, from, to, mode: 'ocean', ccy: 'USD', basis: 'container', base: { '40HC': base }, charges: [], validFrom: 0, validTo: Infinity, publishedBy: 'u', publishedAt: 0, history: [] });
const cards = new Map([card('MAEU', 2000), card('HLCU', 1500), card('CMDU', 2500)].map((c) => [c.id, c]));
const ship = (i: number, party: string, lateH: number, port = 'INNSA', dest = 'INNSA', costParty = party): ShipmentState => {
  const end = t0 + i * D + 20 * D;
  return { id: `s${i}`, plan: { ref: `s${i}`, clientId: 'KES', origin: 'CNSHA', destination: dest, incoterm: 'FOB', refs: {}, legs: [], weightKg: 10000, pieces: 1 }, createdAt: t0 + i * D, legs: [{ seq: 1, mode: 'ocean', partyId: party, from: 'CNSHA', to: port, details: { equipment: '40HC' }, status: 'done', milestones: [{ code: 'DEPARTED', plannedAt: t0 + i * D, locationId: 'CNSHA', act: t0 + i * D }, { code: 'DELIVERED', plannedAt: end, locationId: port, act: end + lateH * H }] }], status: 'Delivered', currentLeg: 1, plannedEta: end, predictedEta: end, actualDelivery: end + lateH * H, driftH: 0, lastEventAt: end, modes: ['ocean'], events: [], disruptions: [], podUploaded: false } as unknown as ShipmentState;
};
const maersk = Array.from({ length: 6 }, (_, i) => ship(i, 'MAEU', 0));
const all = new Map(maersk.map((s) => [s.id, s]));
const contractFor = (sid: string, seq: number) => legContract(all.get(sid)!, seq, cards, new Map());
let ops = findOpportunities({ delivered: maersk, history: maersk, cards, loads: new Map(), contractFor, requiredBy: new Map() });
const hl = ops.find((o) => o.kind === 'carrier' && o.title.includes('Hapag'));
ok('a cheaper card on the lane is found, priced over the same legs', !!hl && Math.abs(hl.savingInr - conv(6 * 500, 'USD', 'INR')) < 1 && hl.n === 6, JSON.stringify(ops.map((o) => [o.title, Math.round(o.savingInr)])));
ok('a dearer card is not an opportunity', !ops.some((o) => o.title.includes('CMA')));
ok('with no record on the lane, the service risk is unknown and says so', hl!.riskLevel === 'unknown' && /service unknown/.test(hl!.risk));
ok('the assumption names the card version and the legs', /rate card v1/.test(hl!.assumption) && /6 legs/.test(hl!.assumption));
ok('the evidence lists the shipments', hl!.evidence.length === 6);
// give Hapag a good record and Maersk a bad one on the lane
const hapagHist = Array.from({ length: 8 }, (_, i) => ship(100 + i, 'HLCU', 0));
const maerskLate = Array.from({ length: 6 }, (_, i) => ship(i, 'MAEU', 72));
for (const s of maerskLate) all.set(s.id, s);
ops = findOpportunities({ delivered: maerskLate, history: [...maerskLate, ...hapagHist], cards, loads: new Map(), contractFor, requiredBy: new Map() });
ok('with records on both sides, the risk compares on-time ranges', ops.find((o) => o.title.includes('Hapag'))!.riskLevel === 'lower');
ok('too few legs: nothing claimed', findOpportunities({ delivered: maersk.slice(0, MIN_N - 1), history: maersk, cards, loads: new Map(), contractFor, requiredBy: new Map() }).length === 0);
// port routing: same origin and final destination, two discharge ports, one cheaper
const destDC = 'INBLR';
const viaA = Array.from({ length: 6 }, (_, i) => ship(200 + i, 'MAEU', 0, 'INNSA', destDC));
const viaB = Array.from({ length: 6 }, (_, i) => ship(300 + i, 'MAEU', 0, 'INMAA', destDC));
for (const s of [...viaA, ...viaB]) all.set(s.id, s);
const cards2 = new Map([...cards, [card('MAEU', 1200, 'CNSHA', 'INMAA').id, card('MAEU', 1200, 'CNSHA', 'INMAA')]]);
const cf2 = (sid: string, seq: number) => legContract(all.get(sid)!, seq, cards2, new Map());
ops = findOpportunities({ delivered: viaA, history: [...viaA, ...viaB], cards: cards2, loads: new Map(), contractFor: cf2, requiredBy: new Map() });
const port = ops.find((o) => o.kind === 'port');
ok('a cheaper discharge port for the same origin and destination is found', !!port && /Chennai/.test(port.title) && port.savingInr > 0, ops.map((o) => o.title).join(' | '));
ok('consolidation candidates pass through with their own saving', findOpportunities({ delivered: [], history: [], cards, loads: new Map(), contractFor, requiredBy: new Map(), consolidations: [{ key: 'c', savingInr: 9000, co2SavedKg: 50, members: [{ order: {} as never }, { order: {} as never }], laneLabel: 'X → Y', risk: 'fine' }] })[0].kind === 'consolidate');
ok('ranked by saving', ops.every((o, i) => i === 0 || ops[i - 1].savingInr >= o.savingInr));
const cmaHist = Array.from({ length: 10 }, (_, i) => ship(400 + i, 'HLCU', i < 6 ? 72 : 0));
const mOk = Array.from({ length: 9 }, (_, i) => ship(500 + i, 'MAEU', i < 1 ? 72 : 0));
for (const s of mOk) all.set(s.id, s);
const r = findOpportunities({ delivered: mOk, history: [...mOk, ...cmaHist], cards, loads: new Map(), contractFor, requiredBy: new Map() }).find((o) => o.title.includes('Hapag'))!;
ok('rates far apart with overlapping ranges: possibly worse, not about the same', r.riskLevel === 'possibly higher' || r.riskLevel === 'higher', r.riskLevel);
done();
