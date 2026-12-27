// Practice cases for the Academy lessons on the features merged since 20 December (#699). Each is a
// `SituationBuilder` (kernel/academy.ts): deterministic for the same learner, lesson, attempt and moment, built from the
// simulator's own pieces with `source: 'sim'`, dated before the lesson begins, and written only in the sandbox
// (`planLessonStart` refuses elsewhere). They register themselves in `SITUATIONS` when this file is imported
// (lessons/newfeatures.ts imports it), so academy.ts needs no change.
//
//   cbam-goods       one export of hot-rolled steel to a practice EU importer, with its goods line and no producer answer
//   sample-tariff    the sandbox's made-up customs tariff (the same rows "Try a sample file" makes), dated today
//   exporter-docs    an air export with two commercial invoices: one whose HS list could not be read, and its correction
//   spot-load        four orders for one truck from Bhiwandi to Gurugram, planned as a load that no carrier covers yet
//   booking-load     the same load with two more days to deliver, for the Carrier desk (#1173)
//   negotiate-load   the same load offered to three carriers whose practice bids are a little high, for counter-offers (#1185)
//   tender-history   a truck delivered about forty days ago, so the last full months hold a completed leg on its lane
//   lane-prices      28 weeks of practice bids on one road lane, rising steadily, for the ML bench (#941)
//
// Cases that write the tariff need admin access on the standalone build with Supabase, like the money track's others.
import type { KernelEvent } from '../types';
import { evtId, hash, H } from '../ids';
import { CLIENT, LOC, PARTY } from '../ref';
import { readDocByRules, type Doc } from '../docs';
import { tariffBatches, type TariffLine } from '../tariff';
import type { CbamLine } from '../cbam';
import { buildEquipment, rankLeg, type LoadPlan } from '../orders';
import { SITUATIONS, type Situation, type SituationInput } from '../academy';
import { practiceShip, roadOrders } from './opscases';
import { deliveredTruck } from './businesscases';
import { PRACTICE_LANES, PRACTICE_UNIT, PRACTICE_WEEKS, practicePrices } from '../mlratepractice';
import { rateKey } from '../mlrate';

const D = 24 * H;
const IST = 5.5 * H;
const keyOf = (s: SituationInput) => `${s.learner}|${s.lessonId}|${s.attempt}`;
const refOf = (s: SituationInput) => `LSN-${hash(`ref:${keyOf(s)}`).slice(0, 5).toUpperCase()}`;
const sim = (aggregateId: string, shipmentId: string, at: number) => ({ aggregateId, shipmentId, occurredAt: at, recordedAt: at, source: 'sim' as const, actor: 'sim' });
/** Set-up an admin would normally do (a tariff import) carries the seed's own label, as in businesscases.ts. */
const sys = (aggregateId: string, shipmentId: string, at: number) => ({ ...sim(aggregateId, shipmentId, at), actor: 'system' });
const isoDay = (t: number) => new Date(t + IST).toISOString().slice(0, 10);

// ---------- CBAM ----------

/** The practice EU importer and the producing plant; the plant's id is the learner's own, so answers never mix. */
export const CBAM_CASE = { importer: 'Practice Steel Import GmbH', cnCode: '72083900', quantity: 24, installationName: 'Practice rolling mill, Raigad' } as const;

export function cbamGoods(s: SituationInput): Situation {
  const key = keyOf(s);
  const ref = refOf(s);
  const lineId = `cbamline_${hash(`lesson-cbam:${key}`).slice(0, 10)}`;
  const installationId = `plant-${hash(`lesson-plant:${key}`).slice(0, 5)}`;
  const exportAt = s.now - 10 * D;
  const line: CbamLine = {
    id: lineId,
    shipmentRef: ref,
    importer: CBAM_CASE.importer,
    cnCode: CBAM_CASE.cnCode,
    quantity: CBAM_CASE.quantity,
    unit: 'tonnes',
    originCountry: 'IN',
    installationId,
    installationName: CBAM_CASE.installationName,
    exportDate: isoDay(exportAt),
    source: `Shipping bill for ${ref} (practice case)`,
    simulated: true,
  };
  const at = s.now - 2 * H;
  const events = [{ ...sim(`_cbam:${lineId}`, '_cbam', at), id: evtId('sim', 'lesson-cbam', lineId), type: 'CBAM_LINE_SET', lineId, line } as unknown as KernelEvent];
  return {
    events,
    facts: { ref, lineId, installationId, importer: CBAM_CASE.importer, cnCode: CBAM_CASE.cnCode, quantity: CBAM_CASE.quantity, installationName: CBAM_CASE.installationName, exportDate: line.exportDate, year: Number(line.exportDate.slice(0, 4)) },
  };
}

// ---------- the sample customs tariff ----------

/** The made-up schedule of `sampleTariffRows` (tariff.ts) as lines: headings without a rate and the specific duty the reader refuses are left out, as an import would. */
export const SAMPLE_TARIFF_LINES: TariffLine[] = [
  { code: '84181010', description: 'Combined refrigerator-freezers, compression type (sample)', unit: 'u', bcd: 0.2, igst: 0.18, sws: 0.1 },
  { code: '84181090', description: 'Other combined refrigerator-freezers (sample)', unit: 'u', bcd: 0.15, igst: 0.18, sws: 0.1 },
  { code: '84182100', description: 'Household refrigerators, compression type (sample)', unit: 'u', bcd: 0.2, igst: 0.28, sws: 0.1 },
  { code: '84713010', description: 'Personal computers, portable (sample)', unit: 'u', bcd: 0, igst: 0.18, sws: 0 },
  { code: '84713090', description: 'Other portable machines (sample)', unit: 'u', bcd: 0.1, igst: 0.18, sws: 0.1 },
  { code: '848180', description: 'Taps, cocks and valves, other (sample heading with its own rate)', unit: 'kg', bcd: 0.075, igst: 0.18, sws: 0.1 },
  { code: '84818030', description: 'Valves, isolating (sample)', unit: 'kg', bcd: 0.1, igst: 0.18, sws: 0.1 },
  { code: '30049099', description: 'Medicaments, other (sample)', unit: 'kg', bcd: 0.1, igst: 0.12, sws: 0.1 },
  { code: '61091000', description: 'T-shirts of cotton (sample)', unit: 'u', bcd: 0.2, igst: 0.12, sws: 0.1 },
  { code: '87089900', description: 'Other parts of motor vehicles (sample)', unit: 'kg', bcd: 0.15, igst: 0.28, sws: 0.1 },
];
/** A code the sample schedule has no eight-digit line for, so the lookup falls back to its six-digit heading. */
export const TARIFF_CASE = { code: '8481 80 50', level: '6 digits (subheading)', bcd: '7.5%' } as const;

/** The sample schedule dated today (midnight in India), marked sample, so it is the one in use in the sandbox. */
export function sampleTariffEvents(now: number): KernelEvent[] {
  const asOf = Math.floor((now + IST) / D) * D - IST;
  const at = Math.min(now - 30 * 60_000, Math.max(asOf, now - 2 * H));
  return tariffBatches(SAMPLE_TARIFF_LINES, { asOf, source: 'Sample schedule, made up for practice', via: 'Academy practice case', sample: true }).map(
    (b) => ({ ...b.event, ...sys(`_tariff:${b.key}`, '_tariff', at), id: evtId('sim', 'lesson-tariff', b.key) }) as unknown as KernelEvent,
  );
}

export function sampleTariff(s: SituationInput): Situation {
  return { events: sampleTariffEvents(s.now), facts: { ...TARIFF_CASE } };
}

// ---------- the exporter's documents ----------

/** An air export for Aurora with two invoices attached: the first lists an HS code too long to read, the second is the corrected copy. */
export function exporterDocs(s: SituationInput): Situation {
  const ship = practiceShip(s, { profile: 'EXP_AIR_EU', clientId: 'AUR', anchor: { leg: 1, code: 'DEPARTED', at: s.now + 6 * H }, doneUpTo: s.now - 2 * H });
  const no = `INV-${hash(`lesson-inv:${keyOf(s)}`).replace(/[^0-9]/g, '').padEnd(6, '4').slice(0, 6)}`;
  const texts = [
    { name: 'Commercial invoice as sent', text: `Commercial invoice\nInvoice no: ${no}\nShipment ${ship.ref}\nGoods: isolating valves (practice case)\nHS codes: 848180, 8481801234\nTotal invoice value: USD 12,400.00` },
    { name: 'Commercial invoice, corrected', text: `Commercial invoice (corrected copy)\nInvoice no: ${no}\nShipment ${ship.ref}\nGoods: isolating valves (practice case)\nHS code: 848180\nTotal invoice value: USD 12,400.00` },
  ];
  const docs: Doc[] = texts.map((t) => {
    const sha = hash(`doc:${t.text}`);
    return { id: `D${sha.slice(0, 10)}`, name: t.name, sha256: sha, ...readDocByRules(t.text, 'INVOICE'), kind: 'INVOICE' };
  });
  const events: KernelEvent[] = [...ship.events, ...docs.map((d, i) => ({ ...sim(ship.id, ship.id, s.now - (3 - i) * H), id: evtId('sim', 'doc', ship.id, d.sha256), type: 'DOC_ATTACHED', doc: d }) as KernelEvent)];
  return {
    events,
    facts: {
      clientId: 'AUR',
      client: CLIENT.AUR?.name ?? 'Aurora',
      shipmentId: ship.id,
      ref: ship.ref,
      invoiceNo: no,
      docId: docs[0].id,
      docName: docs[0].name,
      replacementId: docs[1].id,
      replacementName: docs[1].name,
      unreadOk: docs[0].unread?.some((u) => u.startsWith('HS codes:')) ? 1 : 0,
    },
  };
}

// ---------- a load to offer as spot ----------

/** The four road orders of `road-orders`, planned as one load on the Bhiwandi to Gurugram lane, not yet offered to anyone. */
export function spotLoad(s: SituationInput): Situation {
  const base = roadOrders(s);
  const orderIds = String(base.facts.orderIds).split('|');
  const id = `L${hash(`lesson-load:${keyOf(s)}`).slice(0, 9).toUpperCase()}`;
  const loadRef = `${base.facts.ref}-LD`;
  const kg = Number(base.facts.kg);
  const at = s.now - 20 * 60_000;
  const startAt = Math.floor((s.now + IST) / D) * D - IST + D + 8 * H;
  const load = { id, ref: loadRef, clientId: 'KES', orderIds, laneId: 'DOM_FTL_N', equipment: buildEquipment('DOM_FTL_N', kg, Math.round((kg / 220) * 10) / 10), startAt, simulated: true, autopilot: false };
  const planned = { ...sim(id, id, at), id: evtId('sim', 'lesson-load', id), type: 'LOAD_PLANNED', load } as unknown as KernelEvent;
  return { events: [...base.events, planned], facts: { ...base.facts, loadId: id, loadRef } };
}

/** The same load with two more days to deliver, so the only thing between it and a booking is the limit (#1173). */
export function bookingLoad(s: SituationInput): Situation {
  const c = spotLoad(s);
  return { ...c, events: c.events.map((e) => (e.type === 'ORDER_CREATED' ? { ...e, order: { ...e.order, requiredAt: e.order.requiredAt + 2 * D } } : e) as KernelEvent) };
}

/** The same load, offered to three carriers whose practice bids are 12% to 13% over the middle of their usual quotes, so there is
 *  room under them whether or not the workspace has rate cards (#1185). */
export function negotiateLoad(s: SituationInput): Situation {
  const c = bookingLoad(s);
  const loadId = String(c.facts.loadId);
  const load = (c.events.find((e) => e.type === 'LOAD_PLANNED') as unknown as { load: LoadPlan }).load;
  const quotes = rankLeg(load, 1, Number(c.facts.kg), Number(c.facts.kg) / 220, new Map());
  const mid = quotes.map((q) => q.rateInr).sort((a, b) => a - b)[Math.floor(quotes.length / 2)];
  const offerId = `spot_${hash(`lesson-offer:${keyOf(s)}`).slice(0, 10)}`;
  const partyIds = quotes.slice(0, 3).map((q) => q.partyId);
  const at = s.now - 10 * 60_000;
  const offered = { ...sim('_spot', `_spot:${offerId}`, at), id: evtId('sim', 'lesson-offer', offerId), type: 'SPOT_OFFERED', offer: { id: offerId, loadId, legSeq: 1, partyIds, closesAt: s.now + 6 * H } } as unknown as KernelEvent;
  const bids = partyIds.map((partyId, i) => {
    const rate = Math.round(mid * (1.12 + i * 0.005));
    return { ...sim('_spot', `_spot:${offerId}`, at + (i + 1) * 1000), id: evtId('sim', 'lesson-bid', offerId, partyId), type: 'SPOT_BID', bid: { id: `sbid_${offerId}_${partyId}`, offerId, partyId, rate, ccy: 'INR', rateInr: rate, via: 'sample' } } as unknown as KernelEvent;
  });
  return { events: [...c.events, offered, ...bids], facts: { ...c.facts, offerId } };
}

// ---------- shipment history for a tender ----------

/** A truck delivered about forty days ago: its month is a full month behind, so a tender drafted from history finds it. */
export function tenderHistoryCase(s: SituationInput): Situation {
  const t = deliveredTruck(s, 40 * 24);
  const leg = t.events.find((e) => e.type === 'SHIPMENT_CREATED') as Extract<KernelEvent, { type: 'SHIPMENT_CREATED' }>;
  const l = leg.plan.legs[0];
  return { events: t.events, facts: { ...t.facts, laneKey: `road|${l.from}|${l.to}`, laneFrom: LOC[l.from]?.name ?? l.from, laneTo: LOC[l.to]?.name ?? l.to, carrier: PARTY[l.partyId]?.name ?? l.partyId } };
}

// ---------- weekly prices for the ML bench ----------

/** Half a year of weekly bids on one road lane, made to rise steadily, so the learner can forecast and check it. */
export function lanePrices(s: SituationInput): Situation {
  const lane = PRACTICE_LANES[0];
  const ref = refOf(s);
  return {
    events: practicePrices(s.now, [lane], keyOf(s)),
    facts: { ref, from: LOC[lane.from]?.name ?? lane.from, to: LOC[lane.to]?.name ?? lane.to, weeks: PRACTICE_WEEKS, rateKey: rateKey('bid', 'road', lane.from, lane.to, PRACTICE_UNIT) },
  };
}

export const NEW_CASES: Record<string, (s: SituationInput) => Situation> = {
  'cbam-goods': cbamGoods,
  'sample-tariff': sampleTariff,
  'exporter-docs': exporterDocs,
  'spot-load': spotLoad,
  'booking-load': bookingLoad,
  'negotiate-load': negotiateLoad,
  'tender-history': tenderHistoryCase,
  'lane-prices': lanePrices,
};
Object.assign(SITUATIONS, NEW_CASES);
