// The offline practice readers, listed for Sim & data (#1287, #1292). Each reader lives behind
// kernel/sources.ts and reads a built-in simulated sample; this module only runs that sample
// (and one deliberately broken copy, so the refusal reasons show) against a made-up practice
// context. Nothing is written anywhere: candidates are shown for review, never posted.
import { sources } from './sources';
import type { KernelEvent, ShipmentState } from './types';
import type { Workspace } from './work';

export interface PracticeReaderInfo {
  id: string;
  name: string;
  /** what the reader reads, in plain words */
  reads: string;
  simulated: true;
}

export interface PracticeReaderRun {
  id: string;
  simulated: true;
  /** what the sample would make, one line each */
  candidates: string[];
  /** records the sample itself refused, with reasons */
  refused: string[];
  /** what a copy with one reference broken on purpose refused, with reasons */
  brokenRefused: string[];
}

// Alphabetical by name, so a new reader slots in rather than landing at the end.
export const PRACTICE_READERS: PracticeReaderInfo[] = [
  { id: 'container-rfid', name: 'Container RFID', reads: 'Invented port, CFS and ICD gate sightings into a milestone candidate (not a ULIP specification)', simulated: true },
  { id: 'dynamics', name: 'Dynamics 365', reads: 'Sales order headers and lines (OData) into order candidates', simulated: true },
  { id: 'fourkites', name: 'FourKites', reads: 'A tracking callback into a milestone candidate', simulated: true },
  { id: 'netsuite', name: 'NetSuite', reads: 'Sales orders (REST) into order candidates', simulated: true },
  { id: 'ondc-quotes', name: 'ONDC quotes', reads: 'An on_search catalogue into indicative quote candidates', simulated: true },
  { id: 'ondc-status', name: 'ONDC status', reads: 'An on_status update into a milestone candidate', simulated: true },
  { id: 'otm', name: 'Oracle OTM', reads: 'A transmission of planned shipments and statuses into candidates', simulated: true },
  { id: 'overhaul', name: 'Overhaul', reads: 'Device events into sensor reading candidates', simulated: true },
  { id: 'project44', name: 'project44', reads: 'A granular shipment event into a milestone candidate', simulated: true },
  { id: 'rail-rake', name: 'Rail rake', reads: 'Invented rake station arrivals and departures into movement candidates (not a FOIS specification)', simulated: true },
  { id: 'road-documents', name: 'Road documents', reads: 'Invented vehicle and driver validity records (not a ULIP specification)', simulated: true },
  { id: 'sap', name: 'SAP S/4HANA', reads: 'Sales orders and deliveries (OData) into order and delivery candidates', simulated: true },
  { id: 'sap-tm', name: 'SAP TM', reads: 'Freight orders (OData) matched to practice loads', simulated: true },
  { id: 'tive', name: 'Tive', reads: 'A device data stream into a sensor reading candidate', simulated: true },
  { id: 'ulip', name: 'ULIP-style status', reads: 'Invented consignment status into a milestone candidate (not a ULIP specification)', simulated: true },
  { id: 'zoho', name: 'Zoho Books', reads: 'Sales orders into order candidates', simulated: true },
];

/** The samples are dated 16 Dec 2026; reading them as of that afternoon keeps the run the same whenever it is opened. */
const NOW = Date.UTC(2026, 11, 16, 15);

/** One made-up practice shipment the tracking samples can match: reference SAMPLE-REF, a road leg
 *  through Nhava Sheva (INNSA) with pickup, departure and delivery still unrecorded. */
function practiceShips(): Map<string, ShipmentState> {
  const ship = {
    id: 'practice-shipment',
    plan: { ref: 'SAMPLE-REF', refs: {}, sim: { seed: 1, profile: 'practice' } },
    events: [],
    legs: [{
      seq: 1, mode: 'road', partyId: 'DLV', details: {},
      milestones: [
        { code: 'PICKED_UP', locationId: 'INNSA', act: null },
        { code: 'DEPARTED', locationId: 'INNSA', act: null },
        { code: 'DELIVERED', locationId: 'INNSA', act: null },
      ],
    }],
  } as unknown as ShipmentState;
  return new Map([[ship.id, ship]]);
}

const when = (at: number) => new Date(at).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const orderLine = (o: { ref: string; origin: string; destination: string; lines: { sku: string; qty: number }[]; weightKg: number }) =>
  `Order ${o.ref}: ${o.origin} to ${o.destination}, ${o.lines.map((l) => `${l.qty} × ${l.sku}`).join(', ')}, ${o.weightKg} kg (simulated)`;
const eventLine = (e: KernelEvent) =>
  e.type === 'MILESTONE'
    ? `Milestone ${e.code} at ${e.locationId} on ${when(e.at)} for the practice shipment (simulated, not posted)`
    : e.type === 'PRACTICE_RAIL_MOVEMENT'
      ? `Rail rake ${e.rake} ${e.movement} at ${e.station} on ${when(e.at)} for the practice shipment (simulated, not posted)`
    : e.type === 'SENSOR_READINGS'
      ? `Sensor readings from ${e.deviceId} (${e.provider}): ${[
          e.readings.tempC?.length ? `${e.readings.tempC.find((v) => v != null)} °C` : '',
          e.readings.humidityPct?.length ? `${e.readings.humidityPct.find((v) => v != null)}% humidity` : '',
          e.readings.shockG?.length ? `${e.readings.shockG.find((v) => v != null)} g shock` : '',
        ].filter(Boolean).join(', ')} (simulated, not posted)`
      : `${e.type} candidate (simulated, not posted)`;
const refusedLines = (refused: readonly { reason: string }[], error?: string) => [
  ...(error ? [error] : []),
  ...refused.map((r) => r.reason),
];

/** Run one reader on its built-in sample. Sandbox only; the live workspace gets a refusal and
 *  no reader is called. Writes nothing. */
export async function runPracticeReader(id: string, ws: Workspace): Promise<PracticeReaderRun> {
  const out: PracticeReaderRun = { id, simulated: true, candidates: [], refused: [], brokenRefused: [] };
  if (ws !== 'sandbox') return { ...out, refused: ['Practice readers are available only in the sandbox.'] };
  const ships = practiceShips();
  switch (id) {
    case 'container-rfid': {
      const m = await sources.practiceRfid.load(); // on demand (#2123)
      const ship = { ...ships.get('practice-shipment')!, events: [{ type: 'SHIPMENT_CREATED' }], legs: [{ seq: 1, mode: 'ocean', partyId: 'DLV', details: { container: 'SIMU1234567' }, milestones: [{ code: 'ARRIVED', locationId: 'INNSA', act: null }, { code: 'DEPARTED', locationId: 'INNSA', act: null }] }] } as unknown as ShipmentState;
      const s = m.rfidPracticeSamples(ws);
      const r = m.readRfidPractice(ws, s, [ship], NOW);
      const broken = m.readRfidPractice(ws, s.map((x) => ({ ...x, container: 'NONE1234567' })), [ship], NOW);
      out.candidates = r.events.map(eventLine);
      out.refused = r.review.map((x) => x.reason);
      out.brokenRefused = broken.review.map((x) => x.reason);
      break;
    }
    case 'dynamics': {
      const m = await sources.practiceDynamics.load(); // on demand (#2123)
      const s = m.dynamicsPracticeSample(ws);
      const r = m.readDynamicsOrders(ws, s.headers, s.lines, s.mapping);
      const broken = m.readDynamicsOrders(ws, s.headers.replace('SIM-D365-1', 'UNKNOWN-1'), s.lines, s.mapping);
      out.candidates = r.records.map((c) => orderLine(c.order));
      out.refused = refusedLines(r.refused, r.error);
      out.brokenRefused = refusedLines(broken.refused, broken.error);
      break;
    }
    case 'fourkites': {
      const m = await sources.practiceFourKites.load(); // on demand (#2123)
      const s = m.fourKitesPracticeSample(ws);
      const r = m.readFourKitesPractice(ws, s.text, ships, NOW);
      const broken = m.readFourKitesPractice(ws, s.text.replace('SAMPLE-REF', 'UNKNOWN-REF'), ships, NOW);
      out.candidates = r.events.map(eventLine);
      out.refused = r.status === 'rejected' ? [r.reason] : [];
      out.brokenRefused = broken.status === 'rejected' ? [broken.reason] : [];
      break;
    }
    case 'netsuite': {
      const m = await sources.practiceNetSuite.load(); // on demand (#2123)
      const s = m.netSuitePracticeSample(ws);
      const r = m.readNetSuiteOrders(ws, s.text, s.mapping);
      const broken = m.readNetSuiteOrders(ws, s.text.replace('SIM-NS-1', 'UNKNOWN-1'), s.mapping);
      out.candidates = r.records.map((c) => orderLine(c.order));
      out.refused = refusedLines(r.refused, r.error);
      out.brokenRefused = refusedLines(broken.refused, broken.error);
      break;
    }
    case 'ondc-quotes': {
      const m = await sources.practiceOndcSearch.load(); // on demand (#2123)
      const s = m.ondcSearchPracticeSample(ws);
      const request = { id: 'practice-request', sample: true, closed: false, lanes: [{ from: 'Mumbai', to: 'Pune', mode: 'road', volume: 1, unit: 'trips', per: 'once' }] } as Parameters<typeof m.readOndcSearchPractice>[2][number];
      const link = { transactionId: 'sim-transaction', requestId: request.id, lane: 0, bppId: 'sim-bpp.example', providerId: 'sim-provider', partyId: 'DLV' };
      const r = m.readOndcSearchPractice(ws, s.text, [request], [link], NOW);
      const broken = m.readOndcSearchPractice(ws, s.text.replace('sim-transaction', 'other-transaction'), [request], [link], NOW);
      out.candidates = r.candidates.map((c) => `Indicative quote ₹${c.amount} from ${c.partyId} for lane ${c.lane + 1} of the practice request (simulated, not a confirmed quote)`);
      out.refused = refusedLines(r.refused);
      out.brokenRefused = refusedLines(broken.refused);
      break;
    }
    case 'ondc-status': {
      const m = await sources.practiceOndcStatus.load(); // on demand (#2123)
      const s = m.ondcStatusPracticeSample(ws);
      const link = { transactionId: 'sim-transaction', bppId: 'sim-bpp.example', orderId: 'sim-order', fulfillmentId: 'sim-fulfillment', shipmentId: 'practice-shipment', partyId: 'DLV', places: [{ gps: '19.07,72.88', locationId: 'INNSA' }] };
      const r = m.readOndcStatusPractice(ws, s.text, [link], ships, NOW);
      const broken = m.readOndcStatusPractice(ws, s.text.replace('sim-order', 'other-order'), [link], ships, NOW);
      out.candidates = r.events.map(eventLine);
      out.refused = refusedLines(r.refused);
      out.brokenRefused = refusedLines(broken.refused);
      break;
    }
    case 'otm': {
      const m = await sources.practiceOtm.load(); // on demand (#2123)
      const s = m.otmPracticeSample(ws);
      const r = m.readOtmPractice(ws, s.text, ships, NOW);
      const broken = m.readOtmPractice(ws, s.text.replaceAll('SAMPLE-REF', 'UNKNOWN-REF'), ships, NOW);
      out.candidates = [
        ...r.shipments.map((x) => `Planned shipment ${x.reference} matched to the practice shipment (simulated)`),
        ...r.events.map(eventLine),
      ];
      out.refused = refusedLines(r.refused, r.error);
      out.brokenRefused = refusedLines(broken.refused, broken.error);
      break;
    }
    case 'overhaul': {
      const m = await sources.practiceOverhaul.load(); // on demand (#2123)
      const s = m.overhaulPracticeSample(ws);
      const links = [{ deviceId: 'SIM-OVERHAUL-001', shipmentId: 'practice-shipment', brokerRef: 'SIM-SHIPMENT' }];
      const r = m.readOverhaulPractice(ws, s.text, links, ships, NOW);
      const broken = m.readOverhaulPractice(ws, s.text.replace('SIM-OVERHAUL-001', 'UNKNOWN-DEVICE'), links, ships, NOW);
      out.candidates = r.events.map(eventLine);
      out.refused = refusedLines(r.refused);
      out.brokenRefused = refusedLines(broken.refused);
      break;
    }
    case 'project44': {
      const m = await sources.practiceProject44.load(); // on demand (#2123)
      const s = m.project44PracticeSample(ws);
      const r = m.readProject44Practice(ws, s.text, ships, NOW);
      const broken = m.readProject44Practice(ws, s.text.replace('SAMPLE-REF', 'UNKNOWN-REF'), ships, NOW);
      out.candidates = r.events.map(eventLine);
      out.refused = r.status === 'rejected' ? [r.reason] : [];
      out.brokenRefused = broken.status === 'rejected' ? [broken.reason] : [];
      break;
    }
    case 'rail-rake': {
      const m = await sources.practiceRail.load(); // on demand (#2123)
      const ship = { ...ships.get('practice-shipment')!, events: [{ type: 'SHIPMENT_CREATED' }] } as unknown as ShipmentState;
      const links = [{ rake: 'SIM-RAKE-01', shipmentId: ship.id, stations: ['SIM-STATION-01'] }];
      const s = m.railPracticeSamples(ws);
      const r = m.readRailPractice(ws, s, links, new Map([[ship.id, ship]]), NOW);
      const broken = m.readRailPractice(ws, s.map((x) => ({ ...x, rake: 'UNKNOWN-RAKE' })), links, new Map([[ship.id, ship]]), NOW);
      out.candidates = r.events.map(eventLine);
      out.refused = r.review.map((x) => x.reason);
      out.brokenRefused = broken.review.map((x) => x.reason);
      break;
    }
    case 'road-documents': {
      const m = await sources.practiceRoadDocuments.load(); // on demand (#2123)
      const sample = m.roadDocumentPracticeSamples(ws);
      const vehicles = m.readPracticeVehicles(ws, sample.vehicle);
      const licences = m.readPracticeLicences(ws, sample.licence);
      out.candidates = [...vehicles.records.map(v => `Vehicle ${v.plate}: five document dates (simulated)`), ...licences.records.map(l => `Licence ${l.licence}: valid until ${l.validThrough} (simulated)`)];
      out.refused = [...refusedLines(vehicles.refused, vehicles.error), ...refusedLines(licences.refused, licences.error)];
      const broken = m.readPracticeVehicles(ws, sample.vehicle.replace('SIM-TRUCK-01', '?'));
      out.brokenRefused = refusedLines(broken.refused, broken.error);
      break;
    }
    case 'sap': {
      const m = await sources.practiceSap.load(); // on demand (#2123)
      const s = m.sapPracticeSamples(ws);
      const r = m.readSapOrders(ws, s.order, s.mapping);
      const deliveries = m.readSapDeliveries(ws, s.delivery, r.records);
      const broken = m.readSapOrders(ws, s.order.replace('SIM-SO-1', 'UNKNOWN-1'), s.mapping);
      out.candidates = [
        ...r.records.map((c) => orderLine(c.order)),
        ...deliveries.records.map((d) => `Delivery ${d.ref}: ${d.items.map((i) => `${i.qty} ${i.unit} of ${i.sku}`).join(', ')} against order ${d.items[0]?.orderId ?? ''} (simulated)`),
      ];
      out.refused = [...refusedLines(r.refused, r.error), ...refusedLines(deliveries.refused, deliveries.error)];
      out.brokenRefused = refusedLines(broken.refused, broken.error);
      break;
    }
    case 'sap-tm': {
      const m = await sources.practiceSapTm.load(); // on demand (#2123)
      const s = m.sapTmPracticeSample(ws);
      const loads = [{ id: 'practice-load', ref: 'SAMPLE-LOAD', simulated: true }] as unknown as Parameters<typeof m.readSapTmPractice>[2];
      const r = m.readSapTmPractice(ws, s.text, loads);
      const broken = m.readSapTmPractice(ws, s.text.replace('SAMPLE-LOAD', 'UNKNOWN-LOAD'), loads);
      out.candidates = r.candidates.map((c) => `Freight order ${c.reference} (${c.orderType}, mode ${c.transportationMode}) matched to the practice load (simulated)`);
      out.refused = refusedLines(r.refused, r.error);
      out.brokenRefused = refusedLines(broken.refused, broken.error);
      break;
    }
    case 'tive': {
      const m = await sources.practiceTive.load(); // on demand (#2123)
      const s = m.tivePracticeSample(ws);
      const links = [{ deviceId: 'SIM-TIVE-001', shipmentId: 'practice-shipment', providerShipmentId: 'SIM-PROVIDER-SHIPMENT' }];
      const r = m.readTivePractice(ws, s.text, links, ships, NOW);
      const broken = m.readTivePractice(ws, s.text.replace('SIM-TIVE-001', 'UNKNOWN-DEVICE'), links, ships, NOW);
      out.candidates = r.events.map(eventLine);
      out.refused = refusedLines(r.refused);
      out.brokenRefused = refusedLines(broken.refused);
      break;
    }
    case 'ulip': {
      const m = await sources.practiceUlip.load();
      const s = m.ulipPracticeSample(ws);
      const link = { consignmentRef: 'SIM-CONSIGNMENT-1', shipmentId: 'practice-shipment', partyId: 'DLV' };
      const r = m.readUlipPractice(ws, s.text, [link], ships, NOW);
      const broken = m.readUlipPractice(ws, s.text.replace('SIM-CONSIGNMENT-1', 'UNKNOWN-1'), [link], ships, NOW);
      out.candidates = r.events.map(eventLine);
      out.refused = refusedLines(r.refused);
      out.brokenRefused = refusedLines(broken.refused);
      break;
    }
    case 'zoho': {
      const m = await sources.practiceZoho.load(); // on demand (#2123)
      const s = m.zohoPracticeSample(ws);
      const r = m.readZohoOrders(ws, s.text, s.mapping);
      const broken = m.readZohoOrders(ws, s.text.replace('SIM-ZOHO-1', 'UNKNOWN-1'), s.mapping);
      out.candidates = r.records.map((c) => orderLine(c.order));
      out.refused = refusedLines(r.refused, r.error);
      out.brokenRefused = refusedLines(broken.refused, broken.error);
      break;
    }
    default:
      out.refused = [`No practice reader called ${id}.`];
  }
  return out;
}
