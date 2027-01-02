// Direct tests for the sandbox-only practice modules (issue #1151): invented tracking records and
// synthetic EDI samples only. Nothing here touches a live workspace, a carrier or the network;
// bad and non-synthetic inputs must be refused or held for review, never turned into events.
import { ok, done } from './_ok';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { inWorkspace } from '../../src/kernel/work';
import {
  roadTrackingSamples,
  readPracticeRoadTracking,
  type PracticeRoadEvent,
  type PracticeTrackingResult,
  type Review,
} from '../../src/kernel/tracking/practice';
import {
  PRACTICE_EDI_EVENT_FAMILY,
  practiceEdiSample,
  projectPracticeEdiRejections,
  readPracticeEdi,
  type PracticeEdiEvent,
  type PracticeEdiKind,
  type PracticeEdiResult,
} from '../../src/kernel/edi/practice';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 16, 8);
const throws = (fn: () => unknown) => { try { fn(); return false; } catch { return true; } };

// ---------- tracking/practice: samples ----------
const samples = roadTrackingSamples('sandbox');
ok('two invented samples, both marked simulated', samples.length === 2 && samples.every((s) => s.simulated === true));
ok('sample ids, feeds and kinds are the made-up pair', samples.map((s) => `${s.eventId}/${s.feed}/${s.kind}`).join() === 'sample-toll-1/fastag/toll_crossing,sample-sim-1/sim/trip_arrived');
ok('sample vehicle, LR and places are plainly simulated', samples.every((s) => s.vehicle === 'SIM-TRUCK-01' && s.lr === 'SIM-LR-01' && s.place.startsWith('SIM-')));
ok('only the SIM sample carries driver consent', samples[0].driverConsent === undefined && samples[1].driverConsent === true);
ok('sample times are UTC with seconds', samples.every((s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(s.at)));
ok('live workspace cannot get tracking samples', throws(() => roadTrackingSamples('live')));
ok('an unknown workspace cannot get tracking samples', throws(() => roadTrackingSamples('elsewhere' as never)));

// a sandbox road shipment the good record can match exactly
let shipment: ShipmentState | undefined;
for (let i = 0; i < 500 && !shipment; i++) {
  const p = makePlan(i, 77, now - 5 * 864e5);
  if (!p.plan.legs.some((l) => l.mode === 'road' && l.milestones.some((m) => m.code === 'ARRIVED'))) continue;
  shipment = project([creationEvent(p.id, p.plan, p.createdAt)], now).get(p.id);
}
if (!shipment) throw new Error('No practice road fixture');
const leg = shipment.legs.find((l) => l.mode === 'road' && l.milestones.some((m) => m.code === 'ARRIVED'))!;
const arrived = leg.milestones.find((m) => m.code === 'ARRIVED')!;
const good: PracticeRoadEvent = { ...samples[1], vehicle: String(leg.details.vehicle), lr: String(leg.details.lr), place: arrived.locationId };
const read = (rs: PracticeRoadEvent[], ss: Iterable<ShipmentState> = [shipment!], at = now): PracticeTrackingResult =>
  readPracticeRoadTracking('sandbox', rs, ss, at);

const one = read([good]);
const ev = one.events[0] as Extract<KernelEvent, { type: 'MILESTONE' }>;
ok('a consented SIM arrival becomes one simulated milestone', one.events.length === 1 && one.review.length === 0 && one.known === 0 && ev.code === 'ARRIVED' && ev.source === 'sim' && ev.actor === 'sim');
ok('the milestone lands on the exact leg and place, in the sandbox only', ev.shipmentId === shipment.id && ev.legSeq === leg.seq && ev.locationId === arrived.locationId && inWorkspace(ev, 'sandbox') && !inWorkspace(ev, 'live'));
ok('the note says it is simulated practice', /Simulated SIM trip tracking \(trip_arrived\); practice only/.test(ev.note ?? ''));
ok('replaying the same record is known, not duplicated', read([good, good]).events.length === 1 && read([good, good]).known === 1 && read([good]).events[0].id === ev.id);
ok('no records means no events, no review, none known', JSON.stringify(read([])) === JSON.stringify({ events: [], review: [], known: 0 }));
ok('live workspace cannot read practice tracking', throws(() => readPracticeRoadTracking('live', [good], [shipment!], now)));

// ---------- tracking/practice: bad inputs are held for review, with reasons ----------
const reviewOf = (rs: unknown[], at = now): Review[] => read(rs as PracticeRoadEvent[], [shipment!], at).review;
ok('null and empty records are invalid, with no id invented', reviewOf([null, {}]).every((r) => r.eventId === '' && r.reason === 'Invalid or non-synthetic practice record'));
ok('a non-synthetic record is refused', reviewOf([{ ...good, simulated: false }])[0].reason === 'Invalid or non-synthetic practice record');
ok('an unknown feed is refused', reviewOf([{ ...good, feed: 'gps' }])[0].reason === 'Invalid or non-synthetic practice record');
ok('blank vehicle, LR or place are refused', reviewOf([{ ...good, vehicle: ' ' }, { ...good, lr: '' }, { ...good, place: '' }]).length === 3);
ok('an over-long event id is refused', reviewOf([{ ...good, eventId: 'x'.repeat(101) }]).length === 1);
ok('a non-string time is refused', reviewOf([{ ...good, at: 123 }])[0].reason === 'Invalid or non-synthetic practice record');
ok('SIM without driver consent is held', reviewOf([{ ...good, driverConsent: undefined }])[0].reason === 'Driver consent is not recorded');
ok('a FASTag toll crossing is not a milestone', reviewOf([{ ...samples[0], vehicle: good.vehicle, lr: good.lr, place: good.place }])[0].reason === 'A toll crossing is not a pickup, departure, arrival or delivery milestone');
ok('unsupported feed/kind pairs are held', reviewOf([{ ...good, feed: 'fastag' }, { ...good, kind: 'toll_crossing' }]).every((r) => r.reason === 'Unsupported feed and status combination'));
ok('offset, impossible and unpadded times are refused', reviewOf([{ ...good, at: '2026-12-16T07:00:00+05:30' }, { ...good, at: '2026-02-30T07:00:00Z' }, { ...good, at: '2026-12-16 07:00:00Z' }]).every((r) => r.reason === 'A valid UTC event time is required'));
ok('a future actual is refused', reviewOf([{ ...good, at: '2027-01-01T00:00:00Z' }])[0].reason === 'An actual event cannot be in the future');
ok('a non-finite now refuses the record', reviewOf([good], Number.NaN)[0].reason === 'An actual event cannot be in the future');
ok('unknown vehicle/LR is not guessed', reviewOf([{ ...good, vehicle: 'UNKNOWN' }])[0].reason === 'Vehicle and LR do not uniquely identify a road leg');
ok('bad records write no events', read([null, { ...good, simulated: false }] as unknown as PracticeRoadEvent[]).events.length === 0);

// ---------- edi/practice: samples and filenames ----------
const kinds: PracticeEdiKind[] = ['x12-214', 'iftsta', 'x12-210', 'invoic'];
const ediSamples = kinds.map((k) => practiceEdiSample('sandbox', k));
ok('sample filenames say simulated and name the format', ediSamples.map((s) => s.name).join() === 'simulated-status-214.edi,simulated-status-iftsta.edi,simulated-invoice-210.edi,simulated-invoice-invoic.edi');
ok('every EDI sample is marked simulated', ediSamples.every((s) => s.simulated === true && s.text.length > 0));
ok('sample texts carry their own format markers', ediSamples[0].text.includes('ST*214') && ediSamples[1].text.includes('IFTSTA') && ediSamples[2].text.includes('ST*210') && ediSamples[3].text.includes('INVOIC'));
ok('the four samples are distinct files', new Set(ediSamples.map((s) => s.text)).size === 4);
ok('live workspace cannot get any EDI sample', kinds.every((k) => throws(() => practiceEdiSample('live', k))));
ok('the rejection event family is audit', PRACTICE_EDI_EVENT_FAMILY.PRACTICE_EDI_REJECTED === 'audit' && Object.keys(PRACTICE_EDI_EVENT_FAMILY).length === 1);

// ---------- edi/practice: reading, refusing bad inputs ----------
const noShips = new Map<string, ShipmentState>();
const readEdi = (name: string, text: string, ships = noShips): PracticeEdiResult => readPracticeEdi('sandbox', name, text, ships, now);
ok('live workspace cannot read practice EDI', throws(() => readPracticeEdi('live', ediSamples[0].name, ediSamples[0].text, noShips, now)));
const garbage = readEdi('notes.txt', 'hello there');
ok('non-EDI text is rejected with a reason and no events', garbage.status === 'rejected' && garbage.format === 'unknown' && !!garbage.reason && garbage.events.length === 0 && garbage.staging === null);
ok('rejected counts are all zero', JSON.stringify(garbage.counts) === JSON.stringify({ milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }));
ok('an empty file is rejected as empty', readEdi('x.edi', '').reason === 'The file is empty.');
const truncated = readEdi('broken.edi', ediSamples[0].text.slice(0, -12));
ok('a truncated sample is rejected, not partly read', truncated.status === 'rejected' && truncated.events.length === 0 && !!truncated.reason);
for (const s of ediSamples.slice(0, 2)) {
  const r = readEdi(s.name, s.text);
  ok(`${s.name}: unmatched status is staged as simulated, writing nothing`, r.status === 'ok' && r.events.length === 0 && r.counts.staged === 1 && r.staging?.source === 'sim' && (r.staging?.label ?? '').startsWith('Simulated practice: ') && !('ws' in (r.staging ?? {})));
}
for (const s of ediSamples.slice(2)) {
  const r = readEdi(s.name, s.text);
  ok(`${s.name}: invoice with no sandbox shipment is rejected`, r.status === 'rejected' && /does not uniquely match a sandbox shipment/.test(r.reason ?? '') && r.events.length === 0 && r.counts.invoices === 0);
}

// an invoice sample against its one sandbox shipment, read directly
const p = makePlan(7, 77, now - 100000);
const ship = project([creationEvent(p.id, { ...p.plan, ref: 'SAMPLE-REF' }, p.createdAt)], now).get(p.id)!;
const ships = new Map([[ship.id, ship]]);
for (const s of ediSamples.slice(2)) {
  const r = readEdi(s.name, s.text, ships);
  const e = r.events[0];
  ok(`${s.name}: matches the one sandbox shipment as a simulated invoice`, r.status === 'ok' && r.events.length === 1 && e?.type === 'INVOICE_RECEIVED' && e.shipmentId === ship.id && e.source === 'sim' && inWorkspace(e, 'sandbox') && !inWorkspace(e, 'live'));
  const wrong = readEdi(s.name, s.text.replace('SAMPLE-REF', 'UNKNOWN-REF'), ships);
  ok(`${s.name}: a wrong reference is rejected with no events`, wrong.status === 'rejected' && wrong.events.length === 0);
}

// ---------- edi/practice: X12 945 warehouse shipping advice ----------
const sample945 = practiceEdiSample('sandbox', 'x12-945');
ok('945 sample is a simulated shipping advice', sample945.name === 'simulated-warehouse-shipping-advice-945.edi' && sample945.simulated === true && sample945.text.includes('ST*945'));
ok('live workspace cannot get or read the 945 sample', throws(() => practiceEdiSample('live', 'x12-945')) && throws(() => readPracticeEdi('live', sample945.name, sample945.text, noShips, now)));
const read945 = (text: string): PracticeEdiResult => readEdi(sample945.name, text);
const advice = read945(sample945.text);
ok('945 returns a reviewable dispatch candidate only', advice.status === 'ok' && advice.format === 'X12 945' && advice.events.length === 0 && advice.staging === null && !advice.tenderCandidate
  && JSON.stringify(advice.counts) === JSON.stringify({ milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }));
ok('945 candidate carries header, ship-to, items and total', JSON.stringify(advice.dispatchCandidate) === JSON.stringify({
  depositorOrder: 'SIM-ORDER-945', warehouseShipmentId: 'SIM-SHIPMENT-945', shipTo: 'SIMULATED SHIP-TO', shippedDate: '2026-12-16',
  items: [{ line: 1, productId: 'SIM-SKU-001', quantityShipped: 10, unit: 'EA' }, { line: 2, productId: 'SIM-SKU-002', quantityShipped: 5, unit: 'EA' }],
  totalUnits: 15, simulated: true,
}));
const refused945 = (text: string) => { const r = read945(text); return r.status === 'rejected' && r.events.length === 0 && r.staging === null && !r.dispatchCandidate && !!r.reason; };
ok('945 extra segment is refused', refused945(sample945.text.replace('W03*15', 'N9*BM*SIM-BOL~\nW03*15').replace('SE*9*1001', 'SE*10*1001')));
ok('945 unknown segment is refused', refused945(sample945.text.replace('N1*ST*SIMULATED SHIP-TO', 'ZZ*ST*SIMULATED SHIP-TO')));
ok('945 with no item detail is refused', refused945(sample945.text.replace('LX*1~\nW12*CC*10*EA*SK*SIM-SKU-001~\nLX*2~\nW12*CC*5*EA*SK*SIM-SKU-002~\n', '').replace('SE*9*1001', 'SE*5*1001')));
ok('945 incomplete header is refused', refused945(sample945.text.replace('SIM-ORDER-945', '')) && refused945(sample945.text.replace('SIM-SHIPMENT-945', '')));
ok('945 unsupported header code, extra element and impossible date are refused',
  refused945(sample945.text.replace('W06*A*', 'W06*X*')) && refused945(sample945.text.replace('20261216~', '20261216*1200~')) && refused945(sample945.text.replace('20261216~', '20260230~')));
ok('945 incomplete ship-to is refused', refused945(sample945.text.replace('N1*ST*SIMULATED SHIP-TO', 'N1*SF*SIMULATED SHIP-TO')) && refused945(sample945.text.replace('SIMULATED SHIP-TO', '')));
ok('945 incomplete item detail is refused',
  refused945(sample945.text.replace('SIM-SKU-001', '')) && refused945(sample945.text.replace('W12*CC*10*EA', 'W12*CC*0*EA'))
  && refused945(sample945.text.replace('W12*CC*10*EA', 'W12*CC*10*CS')) && refused945(sample945.text.replace('SIM-SKU-002', 'SIM-SKU-001'))
  && refused945(sample945.text.replace('LX*2', 'LX*3')) && refused945(sample945.text.replace('SIM-SKU-001~', 'SIM-SKU-001*EXTRA~')));
ok('945 component elements are refused', refused945(sample945.text.replace('W12*CC*10', 'W12*CC>X*10')));
ok('945 total must match the items shipped', refused945(sample945.text.replace('W03*15', 'W03*14')) && refused945(sample945.text.replace('W03*15~\n', '').replace('SE*9*1001', 'SE*8*1001')));
const second945 = sample945.text.slice(sample945.text.indexOf('ST*945'), sample945.text.indexOf('GE*1*905'));
ok('945 requires exactly one transaction', refused945(sample945.text.replace('GE*1*905', `${second945}GE*2*905`)));
ok('945 damaged envelope is refused, not partly read', refused945(sample945.text.replace('SE*9*1001', 'SE*10*1001')));

// ---------- edi/practice: X12 856 ship notice ----------
const sample856 = practiceEdiSample('sandbox', 'x12-856');
ok('856 sample is a simulated ship notice', sample856.name === 'simulated-ship-notice-856.edi' && sample856.simulated === true && sample856.text.includes('ST*856'));
ok('live workspace cannot get or read the 856 sample', throws(() => practiceEdiSample('live', 'x12-856')) && throws(() => readPracticeEdi('live', sample856.name, sample856.text, noShips, now)));
const read856 = (text: string): PracticeEdiResult => readEdi(sample856.name, text);
const notice = read856(sample856.text);
ok('856 returns a reviewable ship-notice candidate only', notice.status === 'ok' && notice.format === 'X12 856' && notice.events.length === 0 && notice.staging === null && !notice.tenderCandidate && !notice.dispatchCandidate
  && JSON.stringify(notice.counts) === JSON.stringify({ milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }));
ok('856 candidate carries header, parties, order, items and total', JSON.stringify(notice.shipNoticeCandidate) === JSON.stringify({
  shipmentId: 'SIM-SHIPMENT-856', shippedDate: '2026-12-16', shipFrom: 'SIMULATED SHIP-FROM', shipTo: 'SIMULATED SHIP-TO', purchaseOrder: 'SIM-PO-856',
  items: [{ line: 1, productId: 'SIM-SKU-001', quantityShipped: 10, unit: 'EA' }, { line: 2, productId: 'SIM-SKU-002', quantityShipped: 5, unit: 'EA' }],
  totalUnits: 15, simulated: true,
}));
const refused856 = (text: string) => { const r = read856(text); return r.status === 'rejected' && r.events.length === 0 && r.staging === null && !r.shipNoticeCandidate && !!r.reason; };
ok('856 extra segment is refused', refused856(sample856.text.replace('CTT*4', 'N9*BM*SIM-BOL~\nCTT*4').replace('SE*15*1001', 'SE*16*1001')));
ok('856 with no item detail is refused', refused856(sample856.text.replace('HL*3*2*I~\nLIN*1*SK*SIM-SKU-001~\nSN1**10*EA~\nHL*4*2*I~\nLIN*2*SK*SIM-SKU-002~\nSN1**5*EA~\n', '').replace('CTT*4', 'CTT*2').replace('SE*15*1001', 'SE*9*1001')));
ok('856 incomplete or unsupported header is refused',
  refused856(sample856.text.replace('SIM-SHIPMENT-856', '')) && refused856(sample856.text.replace('BSN*00*', 'BSN*01*'))
  && refused856(sample856.text.replace('*20261216*0600*0001', '*20260230*0600*0001')) && refused856(sample856.text.replace('*20261216*0600*0001', '*20261216*2460*0001'))
  && refused856(sample856.text.replace('*0001~', '*0001*EXTRA~')));
ok('856 hierarchy must be shipment, order, then items',
  refused856(sample856.text.replace('HL*1**S', 'HL*1**O')) && refused856(sample856.text.replace('HL*2*1*O', 'HL*2*9*O'))
  && refused856(sample856.text.replace('HL*4*2*I', 'HL*5*2*I')) && refused856(sample856.text.replace('HL*3*2*I', 'HL*3*1*I')));
ok('856 incomplete parties or order are refused',
  refused856(sample856.text.replace('N1*SF*', 'N1*ST*')) && refused856(sample856.text.replace('SIMULATED SHIP-TO', ''))
  && refused856(sample856.text.replace('PRF*SIM-PO-856', 'PRF*')) && refused856(sample856.text.replace('PRF*SIM-PO-856~', 'PRF*SIM-PO-856*EXTRA~')));
ok('856 incomplete item detail is refused',
  refused856(sample856.text.replace('SIM-SKU-001', '')) && refused856(sample856.text.replace('SN1**10*EA', 'SN1**0*EA'))
  && refused856(sample856.text.replace('SN1**10*EA', 'SN1**10*CS')) && refused856(sample856.text.replace('SIM-SKU-002', 'SIM-SKU-001'))
  && refused856(sample856.text.replace('LIN*2*SK', 'LIN*3*SK')) && refused856(sample856.text.replace('SIM-SKU-001~', 'SIM-SKU-001*EXTRA~')));
ok('856 component elements are refused', refused856(sample856.text.replace('LIN*1*SK', 'LIN*1*SK>X')));
ok('856 CTT must count the HL segments', refused856(sample856.text.replace('CTT*4', 'CTT*3')) && refused856(sample856.text.replace('CTT*4~\n', '').replace('SE*15*1001', 'SE*14*1001')));
const second856 = sample856.text.slice(sample856.text.indexOf('ST*856'), sample856.text.indexOf('GE*1*905'));
ok('856 requires exactly one transaction', refused856(sample856.text.replace('GE*1*905', `${second856}GE*2*905`)));
ok('856 damaged envelope is refused, not partly read', refused856(sample856.text.replace('SE*15*1001', 'SE*16*1001')));


// ---------- edi/practice: X12 940 warehouse shipping order ----------
const sample940 = practiceEdiSample('sandbox', 'x12-940');
ok('940 sample is a simulated warehouse shipping order', sample940.name === 'simulated-warehouse-shipping-order-940.edi' && sample940.simulated === true && sample940.text.includes('ST*940'));
ok('live workspace cannot get or read the 940 sample', throws(() => practiceEdiSample('live', 'x12-940')) && throws(() => readPracticeEdi('live', sample940.name, sample940.text, noShips, now)));
const read940 = (text: string): PracticeEdiResult => readEdi(sample940.name, text);
const order = read940(sample940.text);
ok('940 returns a reviewable shipping-order candidate only', order.status === 'ok' && order.format === 'X12 940' && order.events.length === 0 && order.staging === null && !order.tenderCandidate && !order.dispatchCandidate && !order.shipNoticeCandidate
  && JSON.stringify(order.counts) === JSON.stringify({ milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }));
ok('940 candidate carries header, order, ship-to, items and total', JSON.stringify(order.shippingOrderCandidate) === JSON.stringify({
  orderId: 'SIM-ORDER-940', purchaseOrder: 'SIM-PO-940', shipTo: 'SIMULATED SHIP-TO', requestedShipDate: '2026-12-18',
  items: [{ line: 1, productId: 'SIM-SKU-001', quantityOrdered: 10, unit: 'EA' }, { line: 2, productId: 'SIM-SKU-002', quantityOrdered: 5, unit: 'EA' }],
  totalUnits: 15, simulated: true,
}));
const refused940 = (text: string) => { const r = read940(text); return r.status === 'rejected' && r.events.length === 0 && r.staging === null && !r.shippingOrderCandidate && !!r.reason; };
ok('940 extra segment is refused', refused940(sample940.text.replace('W03*15', 'N9*BM*SIM-BOL~\nW03*15').replace('SE*11*1001', 'SE*12*1001')));
ok('940 unknown segment is refused', refused940(sample940.text.replace('N1*ST*SIMULATED SHIP-TO', 'ZZ*ST*SIMULATED SHIP-TO')));
ok('940 with no item detail is refused', refused940(sample940.text.replace('LX*1~\nW01*10*EA*SK*SIM-SKU-001~\nLX*2~\nW01*5*EA*SK*SIM-SKU-002~\n', '').replace('SE*11*1001', 'SE*7*1001')));
ok('940 incomplete header is refused', refused940(sample940.text.replace('SIM-ORDER-940', '')) && refused940(sample940.text.replace('W05*N*', 'W05*X*')) && refused940(sample940.text.replace('SIM-ORDER-940~', 'SIM-ORDER-940*EXTRA~')));
ok('940 incomplete or unsupported purchase order is refused',
  refused940(sample940.text.replace('SIM-PO-940', '')) && refused940(sample940.text.replace('N9*PO*', 'N9*BM*')) && refused940(sample940.text.replace('SIM-PO-940~', 'SIM-PO-940*EXTRA~')));
ok('940 unsupported date qualifier, extra element and impossible date are refused',
  refused940(sample940.text.replace('G62*10*', 'G62*11*')) && refused940(sample940.text.replace('20261218~', '20261218*1200~')) && refused940(sample940.text.replace('20261218', '20260230')));
ok('940 incomplete ship-to is refused', refused940(sample940.text.replace('N1*ST*SIMULATED SHIP-TO', 'N1*SF*SIMULATED SHIP-TO')) && refused940(sample940.text.replace('SIMULATED SHIP-TO', '')));
ok('940 incomplete item detail is refused',
  refused940(sample940.text.replace('SIM-SKU-001', '')) && refused940(sample940.text.replace('W01*10*EA', 'W01*0*EA'))
  && refused940(sample940.text.replace('W01*10*EA', 'W01*-1*EA')) && refused940(sample940.text.replace('W01*10*EA', 'W01*1.5*EA'))
  && refused940(sample940.text.replace('W01*10*EA', 'W01*10*CS')) && refused940(sample940.text.replace('W01*10*EA*SK', 'W01*10*EA*UP'))
  && refused940(sample940.text.replace('SIM-SKU-002', 'SIM-SKU-001'))
  && refused940(sample940.text.replace('LX*2', 'LX*3')) && refused940(sample940.text.replace('SIM-SKU-001~', 'SIM-SKU-001*EXTRA~')));
ok('940 component elements are refused', refused940(sample940.text.replace('W01*10*EA*SK', 'W01*10*EA*SK>X')));
ok('940 total must match the items ordered', refused940(sample940.text.replace('W03*15', 'W03*14')) && refused940(sample940.text.replace('W03*15~\n', '').replace('SE*11*1001', 'SE*10*1001')));
const second940 = sample940.text.slice(sample940.text.indexOf('ST*940'), sample940.text.indexOf('GE*1*905'));
ok('940 requires exactly one transaction', refused940(sample940.text.replace('GE*1*905', `${second940}GE*2*905`)));
ok('940 damaged envelope is refused, not partly read', refused940(sample940.text.replace('SE*11*1001', 'SE*12*1001')));

// ---------- edi/practice: X12 204 motor carrier load tender ----------
const sample204 = practiceEdiSample('sandbox', 'x12-204');
ok('204 sample is a simulated load tender', sample204.name === 'simulated-load-tender-204.edi' && sample204.simulated === true && sample204.text.includes('ST*204'));
ok('live workspace cannot get or read the 204 sample', throws(() => practiceEdiSample('live', 'x12-204')) && throws(() => readPracticeEdi('live', sample204.name, sample204.text, noShips, now)));
const read204 = (text: string): PracticeEdiResult => readEdi(sample204.name, text);
const tender = read204(sample204.text);
ok('204 returns a reviewable load-tender candidate only', tender.status === 'ok' && tender.format === 'X12 204' && tender.events.length === 0 && tender.staging === null && !tender.tenderCandidate && !tender.dispatchCandidate && !tender.shipNoticeCandidate && !tender.shippingOrderCandidate
  && JSON.stringify(tender.counts) === JSON.stringify({ milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }));
ok('204 candidate carries carrier, load, order, stops and totals', JSON.stringify(tender.loadTenderCandidate) === JSON.stringify({
  carrierCode: 'LBD', loadId: 'SIM-LOAD-204', purchaseOrder: 'SIM-PO-204', paymentMethod: 'PP',
  stops: [
    { sequence: 1, role: 'load', party: 'SIMULATED SHIP-FROM', date: '2026-12-18', weight: 1500, weightUnit: 'L', pieces: 15 },
    { sequence: 2, role: 'unload', party: 'SIMULATED SHIP-TO', date: '2026-12-20', weight: 1500, weightUnit: 'L', pieces: 15 },
  ],
  totalWeight: 1500, totalPieces: 15, simulated: true,
}));
const refused204 = (text: string) => { const r = read204(text); return r.status === 'rejected' && r.events.length === 0 && r.staging === null && !r.loadTenderCandidate && !!r.reason; };
ok('204 extra segment is refused', refused204(sample204.text.replace('L3*1500*G', 'N9*BM*SIM-BOL~\nL3*1500*G').replace('SE*12*1001', 'SE*13*1001')));
ok('204 unknown segment is refused', refused204(sample204.text.replace('N1*SH*SIMULATED SHIP-FROM', 'ZZ*SH*SIMULATED SHIP-FROM')));
ok('204 with only one stop is refused', refused204(sample204.text.replace('S5*2*UL*1500*L*15*PC~\nG62*53*20261220~\nN1*CN*SIMULATED SHIP-TO~\n', '').replace('SE*12*1001', 'SE*9*1001')));
ok('204 incomplete or unsupported header is refused',
  refused204(sample204.text.replace('SIM-LOAD-204', '')) && refused204(sample204.text.replace('B2**LBD**', 'B2**lbd**'))
  && refused204(sample204.text.replace('B2**LBD**', 'B2**TOOLONG**')) && refused204(sample204.text.replace('SIM-LOAD-204', 'SIM LOAD 204'))
  && refused204(sample204.text.replace('**PP~', '**CC~')) && refused204(sample204.text.replace('**PP~', '**PP*EXTRA~'))
  && refused204(sample204.text.replace('B2**LBD', 'B2*X*LBD')));
ok('204 update and cancellation purposes are refused', refused204(sample204.text.replace('B2A*00', 'B2A*04')) && refused204(sample204.text.replace('B2A*00', 'B2A*01')) && refused204(sample204.text.replace('B2A*00~', 'B2A*00*EXTRA~')));
ok('204 incomplete or unsupported purchase order is refused',
  refused204(sample204.text.replace('SIM-PO-204', '')) && refused204(sample204.text.replace('SIM-PO-204', 'SIM-LOAD-204'))
  && refused204(sample204.text.replace('L11*SIM-PO-204*PO', 'L11*SIM-PO-204*BM')) && refused204(sample204.text.replace('SIM-PO-204*PO~', 'SIM-PO-204*PO*EXTRA~')));
ok('204 bad stops are refused',
  refused204(sample204.text.replace('S5*2*UL', 'S5*3*UL')) && refused204(sample204.text.replace('S5*1*LD', 'S5*1*XX'))
  && refused204(sample204.text.replace('S5*1*LD', 'S5*1*UL')) && refused204(sample204.text.replace('S5*2*UL', 'S5*2*LD'))
  && refused204(sample204.text.replace('SIMULATED SHIP-FROM', '')) && refused204(sample204.text.replace('N1*SH*', 'N1*CN*'))
  && refused204(sample204.text.replace('SIMULATED SHIP-TO~', 'SIMULATED SHIP-TO*EXTRA~')));
ok('204 duplicate stop is refused', refused204(sample204.text
  .replace('L3*1500*G', 'S5*3*UL*0*L*0*PC~\nG62*53*20261220~\nN1*CN*SIMULATED SHIP-TO~\nL3*1500*G')
  .replace('SE*12*1001', 'SE*15*1001'))
  && refused204(sample204.text
    .replace('S5*2*UL*1500*L*15*PC', 'S5*2*UL*750*L*8*PC~\nG62*53*20261220~\nN1*CN*SIMULATED SHIP-TO~\nS5*3*UL*750*L*7*PC')
    .replace('SE*12*1001', 'SE*15*1001')));
ok('204 unsupported date qualifier, extra element and impossible or backwards dates are refused',
  refused204(sample204.text.replace('G62*37*', 'G62*38*')) && refused204(sample204.text.replace('G62*53*', 'G62*54*'))
  && refused204(sample204.text.replace('20261218~', '20261218*1200~')) && refused204(sample204.text.replace('20261218', '20260230'))
  && refused204(sample204.text.replace('20261220', '20261217')));
ok('204 bad weights and pieces are refused',
  refused204(sample204.text.replace('S5*1*LD*1500*L', 'S5*1*LD*0*L')) && refused204(sample204.text.replace('S5*1*LD*1500*L', 'S5*1*LD*-1500*L'))
  && refused204(sample204.text.replace('S5*1*LD*1500*L', 'S5*1*LD*1500.5*L')) && refused204(sample204.text.replace('S5*1*LD*1500*L', 'S5*1*LD*1500*K'))
  && refused204(sample204.text.replace('*15*PC', '*0*PC')) && refused204(sample204.text.replace('*15*PC', '*15*EA'))
  && refused204(sample204.text.replace('S5*1*LD*1500*L*15*PC~', 'S5*1*LD*1500*L*15*PC*EXTRA~')));
ok('204 component elements are refused', refused204(sample204.text.replace('S5*1*LD', 'S5*1*LD>X')));
ok('204 totals must match the stops', refused204(sample204.text.replace('L3*1500*G', 'L3*1400*G'))
  && refused204(sample204.text.replace('S5*2*UL*1500*L*15*PC', 'S5*2*UL*1400*L*15*PC'))
  && refused204(sample204.text.replace('S5*2*UL*1500*L*15*PC', 'S5*2*UL*1500*L*14*PC'))
  && refused204(sample204.text.replace('L3*1500*G', 'L3*1500*X')) && refused204(sample204.text.replace('L3*1500*G~\n', '').replace('SE*12*1001', 'SE*11*1001')));
const second204 = sample204.text.slice(sample204.text.indexOf('ST*204'), sample204.text.indexOf('GE*1*905'));
ok('204 requires exactly one transaction', refused204(sample204.text.replace('GE*1*905', `${second204}GE*2*905`)));
ok('204 damaged envelope is refused, not partly read', refused204(sample204.text.replace('SE*12*1001', 'SE*13*1001')));

// ---------- edi/practice: EDIFACT DESADV despatch advice ----------
const sampleDesadv = practiceEdiSample('sandbox', 'desadv');
ok('DESADV sample is a simulated despatch advice', sampleDesadv.name === 'simulated-despatch-advice-desadv.edi' && sampleDesadv.simulated === true && sampleDesadv.text.includes('DESADV:D:96A:UN'));
ok('live workspace cannot get or read the DESADV sample', throws(() => practiceEdiSample('live', 'desadv')) && throws(() => readPracticeEdi('live', sampleDesadv.name, sampleDesadv.text, noShips, now)));
const readDesadv = (text: string): PracticeEdiResult => readEdi(sampleDesadv.name, text);
const despatch = readDesadv(sampleDesadv.text);
ok('DESADV returns a reviewable despatch-advice candidate only', despatch.status === 'ok' && despatch.format === 'DESADV' && despatch.events.length === 0 && despatch.staging === null && !despatch.tenderCandidate && !despatch.dispatchCandidate && !despatch.shipNoticeCandidate && !despatch.shippingOrderCandidate && !despatch.loadTenderCandidate
  && JSON.stringify(despatch.counts) === JSON.stringify({ milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }));
ok('DESADV candidate carries header, dates, order, parties, items and total', JSON.stringify(despatch.despatchAdviceCandidate) === JSON.stringify({
  documentId: 'SIM-DESPATCH-DESADV', documentDate: '2026-12-16', despatchedDate: '2026-12-16', purchaseOrder: 'SIM-PO-DESADV',
  shipFrom: 'SIMULATED SHIP-FROM', shipTo: 'SIMULATED SHIP-TO',
  items: [{ line: 1, productId: 'SIM-SKU-001', quantityDespatched: 10, unit: 'PCE' }, { line: 2, productId: 'SIM-SKU-002', quantityDespatched: 5, unit: 'PCE' }],
  totalUnits: 15, simulated: true,
}));
const refusedDesadv = (text: string) => { const r = readDesadv(text); return r.status === 'rejected' && r.events.length === 0 && r.staging === null && !r.despatchAdviceCandidate && !!r.reason; };
ok('DESADV extra segment is refused', refusedDesadv(sampleDesadv.text.replace('CNT+2:2', "RFF+BM:SIM-BOL'\nCNT+2:2").replace('UNT+14', 'UNT+15')));
ok('DESADV unknown segment is refused', refusedDesadv(sampleDesadv.text.replace('CPS+1', 'ZZZ+1')));
ok('DESADV with no item detail is refused', refusedDesadv(sampleDesadv.text.replace("LIN+1++SIM-SKU-001:SA'\nQTY+12:10:PCE'\nLIN+2++SIM-SKU-002:SA'\nQTY+12:5:PCE'\n", '').replace('UNT+14', 'UNT+10')));
ok('DESADV unsupported message version or extra UNH element is refused',
  refusedDesadv(sampleDesadv.text.replace('DESADV:D:96A:UN', 'DESADV:D:99B:UN'))
  && refusedDesadv(sampleDesadv.text.replace('DESADV:D:96A:UN', 'DESADV:D:96A:UN:X'))
  && refusedDesadv(sampleDesadv.text.replace("DESADV:D:96A:UN'", "DESADV:D:96A:UN+EXTRA'")));
ok('DESADV incomplete or unsupported header is refused',
  refusedDesadv(sampleDesadv.text.replace('SIM-DESPATCH-DESADV', '')) && refusedDesadv(sampleDesadv.text.replace('SIM-DESPATCH-DESADV', 'SIM DESPATCH'))
  && refusedDesadv(sampleDesadv.text.replace('BGM+351+', 'BGM+220+')) && refusedDesadv(sampleDesadv.text.replace('+9\'', '+5\''))
  && refusedDesadv(sampleDesadv.text.replace("SIM-DESPATCH-DESADV+9'", "SIM-DESPATCH-DESADV+9+EXTRA'")));
ok('DESADV bad dates are refused',
  refusedDesadv(sampleDesadv.text.replace('DTM+137:', 'DTM+3:')) && refusedDesadv(sampleDesadv.text.replace('DTM+11:', 'DTM+17:'))
  && refusedDesadv(sampleDesadv.text.replace('137:20261216:102', '137:20260230:102'))
  && refusedDesadv(sampleDesadv.text.replace('11:20261216:102', '11:20261215:102'))
  && refusedDesadv(sampleDesadv.text.replace('137:20261216:102', '137:20261216:203'))
  && refusedDesadv(sampleDesadv.text.replace("137:20261216:102'", "137:20261216:102+EXTRA'")));
ok('DESADV incomplete or unsupported purchase order is refused',
  refusedDesadv(sampleDesadv.text.replace('SIM-PO-DESADV', '')) && refusedDesadv(sampleDesadv.text.replace('SIM-PO-DESADV', 'SIM-DESPATCH-DESADV'))
  && refusedDesadv(sampleDesadv.text.replace('RFF+ON:', 'RFF+BM:')) && refusedDesadv(sampleDesadv.text.replace("RFF+ON:SIM-PO-DESADV'", "RFF+ON:SIM-PO-DESADV:X'")));
ok('DESADV incomplete parties or hierarchy are refused',
  refusedDesadv(sampleDesadv.text.replace('NAD+SU+', 'NAD+DP+')) && refusedDesadv(sampleDesadv.text.replace('SIMULATED SHIP-TO', ''))
  && refusedDesadv(sampleDesadv.text.replace('NAD+SU+++', 'NAD+SU+SIM-ID++'))
  && refusedDesadv(sampleDesadv.text.replace("SIMULATED SHIP-TO'", "SIMULATED SHIP-TO+EXTRA'"))
  && refusedDesadv(sampleDesadv.text.replace('CPS+1', 'CPS+2')) && refusedDesadv(sampleDesadv.text.replace("CPS+1'", "CPS+1+1'")));
ok('DESADV incomplete item detail is refused',
  refusedDesadv(sampleDesadv.text.replace('SIM-SKU-001', '')) && refusedDesadv(sampleDesadv.text.replace('QTY+12:10:PCE', 'QTY+12:0:PCE'))
  && refusedDesadv(sampleDesadv.text.replace('QTY+12:10:PCE', 'QTY+12:-10:PCE')) && refusedDesadv(sampleDesadv.text.replace('QTY+12:10:PCE', 'QTY+12:1.5:PCE'))
  && refusedDesadv(sampleDesadv.text.replace('QTY+12:10:PCE', 'QTY+21:10:PCE')) && refusedDesadv(sampleDesadv.text.replace('QTY+12:10:PCE', 'QTY+12:10:KGM'))
  && refusedDesadv(sampleDesadv.text.replace('SIM-SKU-001:SA', 'SIM-SKU-001:EN')) && refusedDesadv(sampleDesadv.text.replace('SIM-SKU-002', 'SIM-SKU-001'))
  && refusedDesadv(sampleDesadv.text.replace('LIN+2+', 'LIN+3+')) && refusedDesadv(sampleDesadv.text.replace("SIM-SKU-001:SA'", "SIM-SKU-001:SA+EXTRA'")));
ok('DESADV extra components are refused', refusedDesadv(sampleDesadv.text.replace('QTY+12:10:PCE', 'QTY+12:10:PCE:X'))
  && refusedDesadv(sampleDesadv.text.replace('BGM+351+', 'BGM+351:X+')));
ok('DESADV CNT must count the LIN line items', refusedDesadv(sampleDesadv.text.replace('CNT+2:2', 'CNT+2:3'))
  && refusedDesadv(sampleDesadv.text.replace('CNT+2:2', 'CNT+1:15'))
  && refusedDesadv(sampleDesadv.text.replace("CNT+2:2'\n", '').replace('UNT+14', 'UNT+13')));
const secondDesadv = sampleDesadv.text.slice(sampleDesadv.text.indexOf('UNH+DES1000'), sampleDesadv.text.indexOf('UNZ+1'));
ok('DESADV requires exactly one message', refusedDesadv(sampleDesadv.text.replace('UNZ+1+15908', `${secondDesadv}UNZ+2+15908`)));
ok('DESADV damaged envelope is refused, not partly read', refusedDesadv(sampleDesadv.text.replace('UNT+14', 'UNT+15'))
  && refusedDesadv(sampleDesadv.text.replace('UNZ+1+15908', 'UNZ+1+99999')));

// ---------- edi/practice: EDIFACT IFTMIN transport instruction ----------
const sampleIftmin = practiceEdiSample('sandbox', 'iftmin');
ok('IFTMIN sample is a simulated transport instruction', sampleIftmin.name === 'simulated-transport-instruction-iftmin.edi' && sampleIftmin.simulated === true && sampleIftmin.text.includes('IFTMIN:D:99B:UN'));
ok('live workspace cannot get or read the IFTMIN sample', throws(() => practiceEdiSample('live', 'iftmin')) && throws(() => readPracticeEdi('live', sampleIftmin.name, sampleIftmin.text, noShips, now)));
const readIftmin = (text: string): PracticeEdiResult => readEdi(sampleIftmin.name, text);
const instruction = readIftmin(sampleIftmin.text);
ok('IFTMIN returns a reviewable transport-instruction candidate only', instruction.status === 'ok' && instruction.format === 'IFTMIN' && instruction.events.length === 0 && instruction.staging === null && !instruction.tenderCandidate && !instruction.dispatchCandidate && !instruction.shipNoticeCandidate && !instruction.shippingOrderCandidate && !instruction.loadTenderCandidate && !instruction.despatchAdviceCandidate
  && JSON.stringify(instruction.counts) === JSON.stringify({ milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }));
ok('IFTMIN candidate carries header, dates, order, carriage, parties, places, equipment, goods and totals', JSON.stringify(instruction.transportInstructionCandidate) === JSON.stringify({
  instructionId: 'SIM-INSTRUCTION-IFTMIN', documentDate: '2026-12-16', shipmentDate: '2026-12-18', deliveryDate: '2026-12-20',
  purchaseOrder: 'SIM-PO-IFTMIN', journeyId: 'SIM-JOURNEY-IFTMIN', mode: 'road',
  consignor: 'SIMULATED CONSIGNOR', consignee: 'SIMULATED CONSIGNEE',
  loadPlace: { code: 'INBOM', name: 'SIMULATED LOAD PLACE' }, dischargePlace: { code: 'INDEL', name: 'SIMULATED DISCHARGE PLACE' },
  equipment: { id: 'SIMU1234567', type: '45G1' },
  items: [{ line: 1, packages: 10, packageType: 'CT', grossWeightKg: 1000 }, { line: 2, packages: 5, packageType: 'CT', grossWeightKg: 500 }],
  totalPackages: 15, totalGrossWeightKg: 1500, simulated: true,
}));
const refusedIftmin = (text: string) => { const r = readIftmin(text); return r.status === 'rejected' && r.events.length === 0 && r.staging === null && !r.transportInstructionCandidate && !!r.reason; };
ok('IFTMIN extra segment is refused', refusedIftmin(sampleIftmin.text.replace('CNT+2:2', "RFF+BM:SIM-BOL'\nCNT+2:2").replace('UNT+19', 'UNT+20')));
ok('IFTMIN unknown segment is refused', refusedIftmin(sampleIftmin.text.replace('EQD+CN', 'ZZZ+CN')));
ok('IFTMIN with no goods detail is refused', refusedIftmin(sampleIftmin.text.replace("GID+1+10:CT'\nMEA+AAE+G+KGM:1000'\nGID+2+5:CT'\nMEA+AAE+G+KGM:500'\n", '').replace('UNT+19', 'UNT+15')));
ok('IFTMIN unsupported message version or extra UNH element is refused',
  refusedIftmin(sampleIftmin.text.replace('IFTMIN:D:99B:UN', 'IFTMIN:D:96A:UN'))
  && refusedIftmin(sampleIftmin.text.replace('IFTMIN:D:99B:UN', 'IFTMIN:D:99B:UN:X'))
  && refusedIftmin(sampleIftmin.text.replace("IFTMIN:D:99B:UN'", "IFTMIN:D:99B:UN+EXTRA'")));
ok('IFTMIN incomplete or unsupported header is refused',
  refusedIftmin(sampleIftmin.text.replace('SIM-INSTRUCTION-IFTMIN', '')) && refusedIftmin(sampleIftmin.text.replace('SIM-INSTRUCTION-IFTMIN', 'SIM INSTRUCTION'))
  && refusedIftmin(sampleIftmin.text.replace('BGM+340+', 'BGM+351+')) && refusedIftmin(sampleIftmin.text.replace("SIM-INSTRUCTION-IFTMIN+9'", "SIM-INSTRUCTION-IFTMIN+5'"))
  && refusedIftmin(sampleIftmin.text.replace("SIM-INSTRUCTION-IFTMIN+9'", "SIM-INSTRUCTION-IFTMIN+9+EXTRA'")));
ok('IFTMIN bad dates are refused',
  refusedIftmin(sampleIftmin.text.replace('DTM+137:', 'DTM+3:')) && refusedIftmin(sampleIftmin.text.replace('DTM+10:', 'DTM+11:'))
  && refusedIftmin(sampleIftmin.text.replace('DTM+2:', 'DTM+17:'))
  && refusedIftmin(sampleIftmin.text.replace('137:20261216:102', '137:20260230:102'))
  && refusedIftmin(sampleIftmin.text.replace('10:20261218:102', '10:20261215:102'))
  && refusedIftmin(sampleIftmin.text.replace('2:20261220:102', '2:20261217:102'))
  && refusedIftmin(sampleIftmin.text.replace('137:20261216:102', '137:20261216:203'))
  && refusedIftmin(sampleIftmin.text.replace("137:20261216:102'", "137:20261216:102+EXTRA'")));
ok('IFTMIN incomplete or unsupported purchase order and carriage are refused',
  refusedIftmin(sampleIftmin.text.replace('SIM-PO-IFTMIN', '')) && refusedIftmin(sampleIftmin.text.replace('SIM-PO-IFTMIN', 'SIM-INSTRUCTION-IFTMIN'))
  && refusedIftmin(sampleIftmin.text.replace('RFF+ON:', 'RFF+BM:')) && refusedIftmin(sampleIftmin.text.replace("RFF+ON:SIM-PO-IFTMIN'", "RFF+ON:SIM-PO-IFTMIN:X'"))
  && refusedIftmin(sampleIftmin.text.replace('SIM-JOURNEY-IFTMIN', '')) && refusedIftmin(sampleIftmin.text.replace('SIM-JOURNEY-IFTMIN', 'SIM-PO-IFTMIN'))
  && refusedIftmin(sampleIftmin.text.replace('TDT+20+', 'TDT+30+')) && refusedIftmin(sampleIftmin.text.replace("SIM-JOURNEY-IFTMIN+3'", "SIM-JOURNEY-IFTMIN+1'"))
  && refusedIftmin(sampleIftmin.text.replace("SIM-JOURNEY-IFTMIN+3'", "SIM-JOURNEY-IFTMIN+3+EXTRA'")));
ok('IFTMIN incomplete parties, places or equipment are refused',
  refusedIftmin(sampleIftmin.text.replace('NAD+CZ+', 'NAD+CN+')) && refusedIftmin(sampleIftmin.text.replace('SIMULATED CONSIGNEE', 'SIMULATED CONSIGNOR'))
  && refusedIftmin(sampleIftmin.text.replace('SIMULATED CONSIGNEE', ''))
  && refusedIftmin(sampleIftmin.text.replace('NAD+CZ+++', 'NAD+CZ+SIM-ID++'))
  && refusedIftmin(sampleIftmin.text.replace("SIMULATED CONSIGNEE'", "SIMULATED CONSIGNEE+EXTRA'"))
  && refusedIftmin(sampleIftmin.text.replace('LOC+9+', 'LOC+11+')) && refusedIftmin(sampleIftmin.text.replace('INDEL', 'INBOM'))
  && refusedIftmin(sampleIftmin.text.replace('INBOM', 'INBO')) && refusedIftmin(sampleIftmin.text.replace('INBOM:::', 'INBOM:UN:'))
  && refusedIftmin(sampleIftmin.text.replace('SIMULATED LOAD PLACE', ''))
  && refusedIftmin(sampleIftmin.text.replace('EQD+CN+', 'EQD+TE+')) && refusedIftmin(sampleIftmin.text.replace('SIMU1234567', 'SIM1234567'))
  && refusedIftmin(sampleIftmin.text.replace('SIMU1234567', 'SIMU123456')) && refusedIftmin(sampleIftmin.text.replace('+45G1', '+45G'))
  && refusedIftmin(sampleIftmin.text.replace("EQD+CN+SIMU1234567+45G1'", "EQD+CN+SIMU1234567+45G1+EXTRA'")));
ok('IFTMIN incomplete goods detail is refused',
  refusedIftmin(sampleIftmin.text.replace('GID+1+10:CT', 'GID+1+0:CT')) && refusedIftmin(sampleIftmin.text.replace('GID+1+10:CT', 'GID+1+-10:CT'))
  && refusedIftmin(sampleIftmin.text.replace('GID+1+10:CT', 'GID+1+1.5:CT')) && refusedIftmin(sampleIftmin.text.replace('GID+1+10:CT', 'GID+1+10:PX'))
  && refusedIftmin(sampleIftmin.text.replace('GID+2+', 'GID+3+')) && refusedIftmin(sampleIftmin.text.replace('GID+2+', 'GID+1+'))
  && refusedIftmin(sampleIftmin.text.replace("GID+1+10:CT'", "GID+1+10:CT+EXTRA'"))
  && refusedIftmin(sampleIftmin.text.replace('MEA+AAE+G+KGM:1000', 'MEA+AAE+G+KGM:0'))
  && refusedIftmin(sampleIftmin.text.replace('MEA+AAE+G+KGM:1000', 'MEA+AAE+N+KGM:1000'))
  && refusedIftmin(sampleIftmin.text.replace('MEA+AAE+G+KGM:1000', 'MEA+VOL+G+KGM:1000'))
  && refusedIftmin(sampleIftmin.text.replace('MEA+AAE+G+KGM:1000', 'MEA+AAE+G+LBR:1000')));
ok('IFTMIN extra components are refused', refusedIftmin(sampleIftmin.text.replace('MEA+AAE+G+KGM:1000', 'MEA+AAE+G+KGM:1000:X'))
  && refusedIftmin(sampleIftmin.text.replace('BGM+340+', 'BGM+340:X+')));
ok('IFTMIN CNT must count the GID line items and gross weight', refusedIftmin(sampleIftmin.text.replace('CNT+2:2', 'CNT+2:3'))
  && refusedIftmin(sampleIftmin.text.replace('CNT+7:1500', 'CNT+7:1400'))
  && refusedIftmin(sampleIftmin.text.replace('CNT+7:1500', 'CNT+11:15'))
  && refusedIftmin(sampleIftmin.text.replace("CNT+7:1500'\n", '').replace('UNT+19', 'UNT+18')));
const secondIftmin = sampleIftmin.text.slice(sampleIftmin.text.indexOf('UNH+MIN1000'), sampleIftmin.text.indexOf('UNZ+1'));
ok('IFTMIN requires exactly one message', refusedIftmin(sampleIftmin.text.replace('UNZ+1+15908', `${secondIftmin}UNZ+2+15908`)));
ok('IFTMIN damaged envelope is refused, not partly read', refusedIftmin(sampleIftmin.text.replace('UNT+19', 'UNT+20'))
  && refusedIftmin(sampleIftmin.text.replace('UNZ+1+15908', 'UNZ+1+99999')));


// ---------- edi/practice: X12 997 functional acknowledgement ----------
const sample997 = practiceEdiSample('sandbox', 'x12-997');
ok('997 sample is a simulated functional acknowledgement', sample997.name === 'simulated-functional-acknowledgement-997.edi' && sample997.simulated === true && sample997.text.includes('ST*997*1001'));
ok('live workspace cannot get or read the 997 sample', throws(() => practiceEdiSample('live', 'x12-997')) && throws(() => readPracticeEdi('live', sample997.name, sample997.text, noShips, now)));
const read997 = (text: string): PracticeEdiResult => readEdi(sample997.name, text);
const ack = read997(sample997.text);
ok('997 returns a reviewable functional-acknowledgement candidate only', ack.status === 'ok' && ack.format === 'X12 997' && ack.events.length === 0 && ack.staging === null && !ack.tenderCandidate && !ack.dispatchCandidate && !ack.shipNoticeCandidate && !ack.shippingOrderCandidate && !ack.loadTenderCandidate && !ack.despatchAdviceCandidate && !ack.transportInstructionCandidate
  && JSON.stringify(ack.counts) === JSON.stringify({ milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }));
ok('997 candidate carries group, control number, acknowledgement and counts', JSON.stringify(ack.functionalAckCandidate) === JSON.stringify({
  functionalGroup: 'SM', groupControlNumber: '905', acknowledgement: 'accepted',
  transactionSetsIncluded: 1, transactionSetsReceived: 1, transactionSetsAccepted: 1, simulated: true,
}));
const refused997 = (text: string) => { const r = read997(text); return r.status === 'rejected' && r.events.length === 0 && r.staging === null && !r.functionalAckCandidate && !!r.reason; };
ok('997 extra or unknown segment is refused', refused997(sample997.text.replace('AK9*A', 'AK2*214*1001~\nAK9*A').replace('SE*4', 'SE*5'))
  && refused997(sample997.text.replace('AK1*SM', 'ZZZ*SM')));
ok('997 unsupported group or control number is refused', refused997(sample997.text.replace('AK1*SM*905', 'AK1*S*905'))
  && refused997(sample997.text.replace('AK1*SM*905', 'AK1*SM*'))
  && refused997(sample997.text.replace('AK1*SM*905', 'AK1*SM*0905'))
  && refused997(sample997.text.replace('AK1*SM*905~', 'AK1*SM*905*EXTRA~')));
ok('997 unsupported acknowledgement code is refused', refused997(sample997.text.replace('AK9*A', 'AK9*X')));
ok('997 counts must agree with the acknowledgement', refused997(sample997.text.replace('AK9*A*1*1*1', 'AK9*A*2*1*1'))
  && refused997(sample997.text.replace('AK9*A*1*1*1', 'AK9*A*1*1*0'))
  && refused997(sample997.text.replace('AK9*A*1*1*1', 'AK9*P*1*1*1'))
  && refused997(sample997.text.replace('AK9*A*1*1*1', 'AK9*R*1*1*1'))
  && refused997(sample997.text.replace('AK9*A*1*1*1', 'AK9*A*0*0*0'))
  && refused997(sample997.text.replace('AK9*A*1*1*1~', 'AK9*A*1*1*1*EXTRA~')));
ok('997 accepted-with-errors, partial and rejected counts read as candidates',
  read997(sample997.text.replace('AK9*A*1*1*1', 'AK9*E*2*2*2')).functionalAckCandidate?.acknowledgement === 'accepted-with-errors'
  && read997(sample997.text.replace('AK9*A*1*1*1', 'AK9*P*2*2*1')).functionalAckCandidate?.acknowledgement === 'partially-accepted'
  && read997(sample997.text.replace('AK9*A*1*1*1', 'AK9*R*1*1*0')).functionalAckCandidate?.acknowledgement === 'rejected');
const second997 = sample997.text.slice(sample997.text.indexOf('ST*997'), sample997.text.indexOf('GE*1'));
ok('997 requires exactly one transaction', refused997(sample997.text.replace('GE*1*905', `${second997}GE*2*905`)));
ok('997 damaged envelope is refused, not partly read', refused997(sample997.text.replace('SE*4', 'SE*5'))
  && refused997(sample997.text.replace('IEA*1*000000905', 'IEA*1*000000999')));


// ---------- edi/practice: X12 315 ocean status ----------
const sample315 = practiceEdiSample('sandbox', 'x12-315');
ok('315 sample is a simulated ocean status', sample315.name === 'simulated-ocean-status-315.edi' && sample315.simulated === true && sample315.text.includes('ST*315*1001'));
ok('live workspace cannot get or read the 315 sample', throws(() => practiceEdiSample('live', 'x12-315')) && throws(() => readPracticeEdi('live', sample315.name, sample315.text, noShips, now)));
const read315 = (text: string): PracticeEdiResult => readEdi(sample315.name, text);
const ocean = read315(sample315.text);
ok('315 returns a reviewable ocean-status candidate only', ocean.status === 'ok' && ocean.format === 'X12 315' && ocean.events.length === 0 && ocean.staging === null && !ocean.tenderCandidate && !ocean.dispatchCandidate && !ocean.shipNoticeCandidate && !ocean.shippingOrderCandidate && !ocean.loadTenderCandidate && !ocean.despatchAdviceCandidate && !ocean.transportInstructionCandidate && !ocean.functionalAckCandidate
  && JSON.stringify(ocean.counts) === JSON.stringify({ milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }));
ok('315 candidate carries status, equipment, references, vessel and load port', JSON.stringify(ocean.oceanStatusCandidate) === JSON.stringify({
  status: 'loaded-on-vessel', statusDate: '2026-12-16', statusTime: '0600',
  equipment: { id: 'SIMU1234567', type: '45G1', condition: 'laden' }, location: 'INNSA',
  billOfLading: 'SIM-BOL-315', booking: 'SIM-BOOKING-315',
  vessel: { code: 'SIM001', country: 'IN', voyage: 'SIMVOY1', name: 'SIMULATED VESSEL' },
  loadPort: { code: 'INNSA', name: 'SIMULATED LOAD PORT', country: 'IN' },
  loadedDate: '2026-12-16', loadedTime: '0600', simulated: true,
}));
const refused315 = (text: string) => { const r = read315(text); return r.status === 'rejected' && r.events.length === 0 && r.staging === null && !r.oceanStatusCandidate && !!r.reason; };
ok('315 extra or unknown segment is refused', refused315(sample315.text.replace('SE*8', 'V9*XX~\nSE*9'))
  && refused315(sample315.text.replace('Q2*SIM001', 'ZZZ*SIM001')));
ok('315 unsupported status, date, time or equipment is refused', refused315(sample315.text.replace('B4***AE', 'B4***UV'))
  && refused315(sample315.text.replaceAll('20261216', '20260230'))
  && refused315(sample315.text.replaceAll('*0600', '*2460'))
  && refused315(sample315.text.replace('SIMU*1234567', 'SIM*1234567'))
  && refused315(sample315.text.replace('*L*45G1', '*E*45G1'))
  && refused315(sample315.text.replace('*45G1*INNSA*UN~', '*45G1*INNSA*UN*9~')));
ok('315 incomplete references or vessel are refused', refused315(sample315.text.replace('N9*BM*SIM-BOL-315', 'N9*BN*SIM-BOL-315'))
  && refused315(sample315.text.replace('SIM-BOOKING-315', 'SIM-BOL-315'))
  && refused315(sample315.text.replace('SIMVOY1', ''))
  && refused315(sample315.text.replace('SIMULATED VESSEL', '')));
ok('315 load port and DTM must match the B4 status', refused315(sample315.text.replace('R4*L*UN*INNSA', 'R4*L*UN*INMUN'))
  && refused315(sample315.text.replace('R4*L*', 'R4*D*'))
  && refused315(sample315.text.replace('DTM*140*20261216*0600', 'DTM*140*20261217*0600'))
  && refused315(sample315.text.replace('DTM*140*', 'DTM*177*')));
const second315 = sample315.text.slice(sample315.text.indexOf('ST*315'), sample315.text.indexOf('GE*1'));
ok('315 requires exactly one transaction', refused315(sample315.text.replace('GE*1*905', `${second315}GE*2*905`)));
ok('315 damaged envelope is refused, not partly read', refused315(sample315.text.replace('SE*8', 'SE*9'))
  && refused315(sample315.text.replace('IEA*1*000000905', 'IEA*1*000000999')));


// ---------- edi/practice: EDIFACT APERAK application error ----------
const sampleAperak = practiceEdiSample('sandbox', 'aperak');
ok('APERAK sample is a simulated application error', sampleAperak.name === 'simulated-application-error-aperak.edi' && sampleAperak.simulated === true && sampleAperak.text.includes('APERAK:D:96A:UN'));
ok('live workspace cannot get or read the APERAK sample', throws(() => practiceEdiSample('live', 'aperak')) && throws(() => readPracticeEdi('live', sampleAperak.name, sampleAperak.text, noShips, now)));
const readAperak = (text: string): PracticeEdiResult => readEdi(sampleAperak.name, text);
const aperak = readAperak(sampleAperak.text);
ok('APERAK returns a reviewable application-error candidate only', aperak.status === 'ok' && aperak.format === 'APERAK' && aperak.events.length === 0 && aperak.staging === null && !aperak.tenderCandidate && !aperak.dispatchCandidate && !aperak.shipNoticeCandidate && !aperak.shippingOrderCandidate && !aperak.loadTenderCandidate && !aperak.despatchAdviceCandidate && !aperak.transportInstructionCandidate && !aperak.functionalAckCandidate && !aperak.oceanStatusCandidate
  && JSON.stringify(aperak.counts) === JSON.stringify({ milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }));
ok('APERAK candidate carries document, original order, sender and error', JSON.stringify(aperak.applicationErrorCandidate) === JSON.stringify({
  documentId: 'SIM-APERAK-001', documentDate: '2026-12-16', outcome: 'application-error',
  originalReference: { qualifier: 'ON', id: 'SIM-PO-APERAK' }, sender: 'SIMULATED MESSAGE SENDER',
  error: { code: 'SIM001', description: 'SIMULATED APPLICATION ERROR', line: 1 }, simulated: true,
}));
const refusedAperak = (text: string) => { const r = readAperak(text); return r.status === 'rejected' && r.events.length === 0 && r.staging === null && !r.applicationErrorCandidate && !!r.reason; };
ok('APERAK extra or unknown segment is refused', refusedAperak(sampleAperak.text.replace('UNT+9', "ZZZ+XX'\nUNT+10"))
  && refusedAperak(sampleAperak.text.replace('ERC+SIM001', 'ZZZ+SIM001')));
ok('APERAK unsupported header, date or reference is refused', refusedAperak(sampleAperak.text.replace('BGM+313', 'BGM+312'))
  && refusedAperak(sampleAperak.text.replace('APERAK:D:96A', 'APERAK:D:99B'))
  && refusedAperak(sampleAperak.text.replace('20261216', '20260230'))
  && refusedAperak(sampleAperak.text.replace('RFF+ON:', 'RFF+BN:'))
  && refusedAperak(sampleAperak.text.replace('SIM-PO-APERAK', 'SIM-APERAK-001')));
ok('APERAK incomplete sender, error or line is refused', refusedAperak(sampleAperak.text.replace('NAD+MS', 'NAD+MR'))
  && refusedAperak(sampleAperak.text.replace('ERC+SIM001', 'ERC+'))
  && refusedAperak(sampleAperak.text.replace('FTX+AAO', 'FTX+ZZZ'))
  && refusedAperak(sampleAperak.text.replace('SIMULATED APPLICATION ERROR', ''))
  && refusedAperak(sampleAperak.text.replace('RFF+LI:1', 'RFF+LI:0')));
const secondAperak = sampleAperak.text.slice(sampleAperak.text.indexOf('UNH+APE1000'), sampleAperak.text.indexOf('UNZ+1'));
ok('APERAK requires exactly one message', refusedAperak(sampleAperak.text.replace('UNZ+1+15908', `${secondAperak}UNZ+2+15908`)));
ok('APERAK damaged envelope is refused, not partly read', refusedAperak(sampleAperak.text.replace('UNT+9', 'UNT+10'))
  && refusedAperak(sampleAperak.text.replace('UNZ+1+15908', 'UNZ+1+99999')));


// ---------- edi/practice: EDIFACT IFCSUM consolidation summary ----------
const sampleIfcsum = practiceEdiSample('sandbox', 'ifcsum');
ok('IFCSUM sample is a simulated consolidation summary', sampleIfcsum.name === 'simulated-consolidation-summary-ifcsum.edi' && sampleIfcsum.simulated === true && sampleIfcsum.text.includes('IFCSUM:D:93A:UN'));
ok('live workspace cannot get or read the IFCSUM sample', throws(() => practiceEdiSample('live', 'ifcsum')) && throws(() => readPracticeEdi('live', sampleIfcsum.name, sampleIfcsum.text, noShips, now)));
const readIfcsum = (text: string): PracticeEdiResult => readEdi(sampleIfcsum.name, text);
const ifcsum = readIfcsum(sampleIfcsum.text);
ok('IFCSUM returns a reviewable consolidation candidate only', ifcsum.status === 'ok' && ifcsum.format === 'IFCSUM' && ifcsum.events.length === 0 && ifcsum.staging === null && !ifcsum.tenderCandidate && !ifcsum.dispatchCandidate && !ifcsum.shipNoticeCandidate && !ifcsum.shippingOrderCandidate && !ifcsum.loadTenderCandidate && !ifcsum.despatchAdviceCandidate && !ifcsum.transportInstructionCandidate && !ifcsum.functionalAckCandidate && !ifcsum.oceanStatusCandidate && !ifcsum.applicationErrorCandidate
  && JSON.stringify(ifcsum.counts) === JSON.stringify({ milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }));
ok('IFCSUM candidate carries journey, equipment, consignments and totals', JSON.stringify(ifcsum.consolidationSummaryCandidate) === JSON.stringify({
  documentId: 'SIM-CONSOLIDATION-001', documentDate: '2026-12-16', journeyId: 'SIM-JOURNEY-IFCSUM', mode: 'road',
  equipment: { id: 'SIMU1234567', type: '45G1' },
  consignments: [
    { line: 1, id: 'SIM-CONSIGNMENT-001', packages: 10, packageType: 'CT', grossWeightKg: 1000 },
    { line: 2, id: 'SIM-CONSIGNMENT-002', packages: 5, packageType: 'CT', grossWeightKg: 500 },
  ],
  totalPackages: 15, totalGrossWeightKg: 1500, simulated: true,
}));
const refusedIfcsum = (text: string) => { const r = readIfcsum(text); return r.status === 'rejected' && r.events.length === 0 && r.staging === null && !r.consolidationSummaryCandidate && !!r.reason; };
ok('IFCSUM extra or unknown segment is refused', refusedIfcsum(sampleIfcsum.text.replace('UNT+14', "ZZZ+XX'\nUNT+15"))
  && refusedIfcsum(sampleIfcsum.text.replace('CNI+1', 'ZZZ+1')));
ok('IFCSUM unsupported header, date, carriage or equipment is refused', refusedIfcsum(sampleIfcsum.text.replace('BGM+87', 'BGM+88'))
  && refusedIfcsum(sampleIfcsum.text.replace('IFCSUM:D:93A', 'IFCSUM:D:16B'))
  && refusedIfcsum(sampleIfcsum.text.replace('20261216', '20260230'))
  && refusedIfcsum(sampleIfcsum.text.replace('TDT+20+SIM-JOURNEY-IFCSUM+3', 'TDT+20+SIM-JOURNEY-IFCSUM+1'))
  && refusedIfcsum(sampleIfcsum.text.replace('EQD+CN+SIMU1234567', 'EQD+CN+SIM1234567')));
ok('IFCSUM incomplete or duplicate consignments are refused', refusedIfcsum(sampleIfcsum.text.replace('CNI+2+SIM-CONSIGNMENT-002', 'CNI+2+SIM-CONSIGNMENT-001'))
  && refusedIfcsum(sampleIfcsum.text.replace('GID+1+10:CT', 'GID+1+0:CT'))
  && refusedIfcsum(sampleIfcsum.text.replace('KGM:1000', 'KGM:0'))
  && refusedIfcsum(sampleIfcsum.text.replace('CNT+2:2', 'CNT+2:3'))
  && refusedIfcsum(sampleIfcsum.text.replace('CNT+7:1500', 'CNT+7:1400')));
const secondIfcsum = sampleIfcsum.text.slice(sampleIfcsum.text.indexOf('UNH+IFC1000'), sampleIfcsum.text.indexOf('UNZ+1'));
ok('IFCSUM requires exactly one message', refusedIfcsum(sampleIfcsum.text.replace('UNZ+1+15908', `${secondIfcsum}UNZ+2+15908`)));
ok('IFCSUM damaged envelope is refused, not partly read', refusedIfcsum(sampleIfcsum.text.replace('UNT+14', 'UNT+15'))
  && refusedIfcsum(sampleIfcsum.text.replace('UNZ+1+15908', 'UNZ+1+99999')));


// ---------- edi/practice: X12 211 bill of lading ----------
const sample211 = practiceEdiSample('sandbox', 'x12-211');
ok('211 sample is a simulated bill of lading', sample211.name === 'simulated-bill-of-lading-211.edi' && sample211.simulated === true && sample211.text.includes('ST*211*1001'));
ok('live workspace cannot get or read the 211 sample', throws(() => practiceEdiSample('live', 'x12-211')) && throws(() => readPracticeEdi('live', sample211.name, sample211.text, noShips, now)));
const read211 = (text: string): PracticeEdiResult => readEdi(sample211.name, text);
const bol211 = read211(sample211.text);
ok('211 returns a reviewable bill-of-lading candidate only', bol211.status === 'ok' && bol211.format === 'X12 211' && bol211.events.length === 0 && bol211.staging === null && !bol211.tenderCandidate && !bol211.dispatchCandidate && !bol211.shipNoticeCandidate && !bol211.shippingOrderCandidate && !bol211.loadTenderCandidate && !bol211.despatchAdviceCandidate && !bol211.transportInstructionCandidate && !bol211.functionalAckCandidate && !bol211.oceanStatusCandidate && !bol211.applicationErrorCandidate && !bol211.consolidationSummaryCandidate
  && JSON.stringify(bol211.counts) === JSON.stringify({ milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }));
ok('211 candidate carries header, parties, lines and totals', JSON.stringify(bol211.billOfLadingCandidate) === JSON.stringify({
  carrierCode: 'SIMC', paymentMethod: 'PP', billOfLading: 'SIM-BOL-211', date: '2026-12-16', time: '0600',
  carrierReference: 'SIM-PRO-211', purchaseOrder: 'SIM-PO-211',
  shipper: 'SIMULATED SHIPPER', consignee: 'SIMULATED CONSIGNEE',
  lines: [
    { line: 1, description: 'SIMULATED GOODS ONE', quantity: 10, packageType: 'CT', weightKg: 1000, freightClass: '70' },
    { line: 2, description: 'SIMULATED GOODS TWO', quantity: 5, packageType: 'CT', weightKg: 500, freightClass: '70' },
  ],
  totalQuantity: 15, totalWeightKg: 1500, simulated: true,
}));
const refused211 = (text: string) => { const r = read211(text); return r.status === 'rejected' && r.events.length === 0 && r.staging === null && !r.billOfLadingCandidate && !!r.reason; };
ok('211 extra or unknown segment is refused', refused211(sample211.text.replace('SE*13', 'ZZZ*XX~\nSE*14'))
  && refused211(sample211.text.replace('AT1*1', 'ZZZ*1')));
ok('211 unsupported header, purpose or reference is refused', refused211(sample211.text.replace('BOL*SIMC*PP', 'BOL*SIMC*CC'))
  && refused211(sample211.text.replaceAll('20261216*0600', '20260230*0600'))
  && refused211(sample211.text.replace('B2A*00', 'B2A*04'))
  && refused211(sample211.text.replace('L11*SIM-PO-211*PO', 'L11*SIM-BOL-211*PO')));
ok('211 incomplete parties or lines are refused', refused211(sample211.text.replace('N1*SH', 'N1*CN'))
  && refused211(sample211.text.replace('SIMULATED CONSIGNEE', 'SIMULATED SHIPPER'))
  && refused211(sample211.text.replace('AT2*10*CT*1000', 'AT2*0*CT*1000'))
  && refused211(sample211.text.replace('AT2*5*CT*500*K*70', 'AT2*5*CT*500*L*70'))
  && refused211(sample211.text.replace('SIMULATED GOODS TWO', 'SIMULATED GOODS ONE')));
const second211 = sample211.text.slice(sample211.text.indexOf('ST*211'), sample211.text.indexOf('GE*1'));
ok('211 requires exactly one transaction', refused211(sample211.text.replace('GE*1*905', `${second211}GE*2*905`)));
ok('211 damaged envelope is refused, not partly read', refused211(sample211.text.replace('SE*13', 'SE*14'))
  && refused211(sample211.text.replace('IEA*1*000000905', 'IEA*1*000000999')));


// ---------- edi/practice: EDIFACT IFTSAI forwarding schedule ----------
const sampleIftsai = practiceEdiSample('sandbox', 'iftsai');
ok('IFTSAI sample is a simulated forwarding schedule', sampleIftsai.name === 'simulated-forwarding-schedule-iftsai.edi' && sampleIftsai.simulated === true && sampleIftsai.text.includes('IFTSAI:D:00B:UN'));
ok('live workspace cannot get or read the IFTSAI sample', throws(() => practiceEdiSample('live', 'iftsai')) && throws(() => readPracticeEdi('live', sampleIftsai.name, sampleIftsai.text, noShips, now)));
const readIftsai = (text: string): PracticeEdiResult => readEdi(sampleIftsai.name, text);
const iftsai = readIftsai(sampleIftsai.text);
ok('IFTSAI returns a reviewable schedule candidate only', iftsai.status === 'ok' && iftsai.format === 'IFTSAI' && iftsai.events.length === 0 && iftsai.staging === null && !iftsai.tenderCandidate && !iftsai.dispatchCandidate && !iftsai.shipNoticeCandidate && !iftsai.shippingOrderCandidate && !iftsai.loadTenderCandidate && !iftsai.despatchAdviceCandidate && !iftsai.transportInstructionCandidate && !iftsai.functionalAckCandidate && !iftsai.oceanStatusCandidate && !iftsai.applicationErrorCandidate && !iftsai.consolidationSummaryCandidate && !iftsai.billOfLadingCandidate
  && JSON.stringify(iftsai.counts) === JSON.stringify({ milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }));
ok('IFTSAI candidate carries voyage, carrier, ports and dates', JSON.stringify(iftsai.scheduleCandidate) === JSON.stringify({
  documentId: 'SIM-SCHEDULE-001', documentDate: '2026-12-16', voyage: 'SIMVOY1', mode: 'maritime', carrier: 'SIMULATED CARRIER',
  loadPort: { code: 'INNSA', name: 'SIMULATED LOAD PORT' }, dischargePort: { code: 'INMUN', name: 'SIMULATED DISCHARGE PORT' },
  departureDate: '2026-12-18', arrivalDate: '2026-12-20', simulated: true,
}));
const refusedIftsai = (text: string) => { const r = readIftsai(text); return r.status === 'rejected' && r.events.length === 0 && r.staging === null && !r.scheduleCandidate && !!r.reason; };
ok('IFTSAI extra or unknown segment is refused', refusedIftsai(sampleIftsai.text.replace('UNT+10', "ZZZ+XX'\nUNT+11"))
  && refusedIftsai(sampleIftsai.text.replace('TDT+20', 'ZZZ+20')));
ok('IFTSAI unsupported header, dates or carriage is refused', refusedIftsai(sampleIftsai.text.replace('BGM+751', 'BGM+752'))
  && refusedIftsai(sampleIftsai.text.replace('IFTSAI:D:00B', 'IFTSAI:D:99B'))
  && refusedIftsai(sampleIftsai.text.replace('DTM+132:20261220', 'DTM+132:20261217'))
  && refusedIftsai(sampleIftsai.text.replace('TDT+20+SIMVOY1+1', 'TDT+20+SIMVOY1+3')));
ok('IFTSAI incomplete carrier or ports are refused', refusedIftsai(sampleIftsai.text.replace('NAD+CA', 'NAD+CZ'))
  && refusedIftsai(sampleIftsai.text.replace('LOC+11+INMUN', 'LOC+11+INNSA'))
  && refusedIftsai(sampleIftsai.text.replace('SIMULATED DISCHARGE PORT', '')));
const secondIftsai = sampleIftsai.text.slice(sampleIftsai.text.indexOf('UNH+SAI1000'), sampleIftsai.text.indexOf('UNZ+1'));
ok('IFTSAI requires exactly one message', refusedIftsai(sampleIftsai.text.replace('UNZ+1+15908', `${secondIftsai}UNZ+2+15908`)));
ok('IFTSAI damaged envelope is refused, not partly read', refusedIftsai(sampleIftsai.text.replace('UNT+10', 'UNT+11'))
  && refusedIftsai(sampleIftsai.text.replace('UNZ+1+15908', 'UNZ+1+99999')));

// ---------- edi/practice: EDIFACT COPARN container announcement ----------
const sampleCoparn = practiceEdiSample('sandbox', 'coparn');
ok('COPARN sample is a simulated container announcement', sampleCoparn.name === 'simulated-container-announcement-coparn.edi' && sampleCoparn.simulated === true && sampleCoparn.text.includes('COPARN:D:95B:UN'));
ok('live workspace cannot get or read the COPARN sample', throws(() => practiceEdiSample('live', 'coparn')) && throws(() => readPracticeEdi('live', sampleCoparn.name, sampleCoparn.text, noShips, now)));
const readCoparn = (text: string): PracticeEdiResult => readEdi(sampleCoparn.name, text);
const coparn = readCoparn(sampleCoparn.text);
ok('COPARN returns a reviewable announcement candidate only', coparn.status === 'ok' && coparn.format === 'COPARN' && coparn.events.length === 0 && coparn.staging === null && !coparn.scheduleCandidate && !coparn.tenderCandidate
  && JSON.stringify(coparn.counts) === JSON.stringify({ milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }));
ok('COPARN candidate carries booking, carrier, depots, dates and containers', JSON.stringify(coparn.announcementCandidate) === JSON.stringify({
  documentId: 'SIM-COPARN-001', documentDate: '2026-12-16', booking: 'SIM-BOOKING-COPARN', carrier: 'SIMULATED CARRIER',
  releasePlace: { code: 'INNSA', name: 'SIMULATED RELEASE DEPOT' }, returnPlace: { code: 'INMUN', name: 'SIMULATED RETURN DEPOT' },
  releaseDate: '2026-12-18', returnDate: '2026-12-25',
  containers: [{ id: 'SIMU1234567', type: '45G1' }, { id: 'SIMU7654321', type: '22G1' }], simulated: true,
}));
const refusedCoparn = (text: string) => { const r = readCoparn(text); return r.status === 'rejected' && r.events.length === 0 && r.staging === null && !r.announcementCandidate && !!r.reason; };
ok('COPARN extra or unknown segment is refused', refusedCoparn(sampleCoparn.text.replace('UNT+13', "ZZZ+XX'\nUNT+14"))
  && refusedCoparn(sampleCoparn.text.replace('EQD+CN+SIMU1234567', 'ZZZ+CN+SIMU1234567')));
ok('COPARN unsupported header, booking or dates are refused', refusedCoparn(sampleCoparn.text.replace('BGM+610', 'BGM+611'))
  && refusedCoparn(sampleCoparn.text.replace('COPARN:D:95B', 'COPARN:D:99B'))
  && refusedCoparn(sampleCoparn.text.replace('RFF+BN:SIM-BOOKING-COPARN', 'RFF+ON:SIM-BOOKING-COPARN'))
  && refusedCoparn(sampleCoparn.text.replace('DTM+2:20261225', 'DTM+2:20261217')));
ok('COPARN duplicated, untyped or miscounted containers are refused', refusedCoparn(sampleCoparn.text.replace('SIMU7654321', 'SIMU1234567'))
  && refusedCoparn(sampleCoparn.text.replace('+22G1', '+99Z9'))
  && refusedCoparn(sampleCoparn.text.replace('CNT+2:2', 'CNT+2:3')));
ok('COPARN incomplete carrier or depots are refused', refusedCoparn(sampleCoparn.text.replace('NAD+CA', 'NAD+CZ'))
  && refusedCoparn(sampleCoparn.text.replace('LOC+11+INMUN', 'LOC+11+INNSA'))
  && refusedCoparn(sampleCoparn.text.replace('SIMULATED RETURN DEPOT', '')));
const secondCoparn = sampleCoparn.text.slice(sampleCoparn.text.indexOf('UNH+COP1000'), sampleCoparn.text.indexOf('UNZ+1'));
ok('COPARN requires exactly one message', refusedCoparn(sampleCoparn.text.replace('UNZ+1+15908', `${secondCoparn}UNZ+2+15908`)));
ok('COPARN damaged envelope is refused, not partly read', refusedCoparn(sampleCoparn.text.replace('UNT+13', 'UNT+14'))
  && refusedCoparn(sampleCoparn.text.replace('UNZ+1+15908', 'UNZ+1+99999')));

// ---------- edi/practice: X12 300 ocean booking request ----------
const sample300 = practiceEdiSample('sandbox', 'x12-300');
ok('300 sample is a simulated ocean booking request', sample300.name === 'simulated-ocean-booking-request-300.edi' && sample300.simulated === true && sample300.text.includes('ST*300*1001'));
ok('live workspace cannot get or read the 300 sample', throws(() => practiceEdiSample('live', 'x12-300')) && throws(() => readPracticeEdi('live', sample300.name, sample300.text, noShips, now)));
const read300 = (text: string): PracticeEdiResult => readEdi(sample300.name, text);
const booking300 = read300(sample300.text);
ok('300 returns a reviewable booking-request candidate only', booking300.status === 'ok' && booking300.format === 'X12 300' && booking300.events.length === 0 && booking300.staging === null && !booking300.announcementCandidate && !booking300.tenderCandidate
  && JSON.stringify(booking300.counts) === JSON.stringify({ milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }));
ok('300 candidate carries carrier, booking, parties, ports, dates and equipment', JSON.stringify(booking300.bookingRequestCandidate) === JSON.stringify({
  carrierCode: 'SIMC', paymentMethod: 'PP', booking: 'SIM-BOOKING-300', purchaseOrder: 'SIM-PO-300',
  shipper: 'SIMULATED SHIPPER', consignee: 'SIMULATED CONSIGNEE',
  loadPort: { code: 'INNSA', name: 'SIMULATED LOAD PORT', country: 'IN' },
  dischargePort: { code: 'INMUN', name: 'SIMULATED DISCHARGE PORT', country: 'IN' },
  requestedShipDate: '2026-12-18', requestedDeliveryDate: '2026-12-25',
  equipment: [{ id: 'SIMU1234567', type: '45G1', count: 2 }, { id: 'SIMU7654321', type: '22G1', count: 1 }],
  totalEquipment: 3, simulated: true,
}));
const refused300 = (text: string) => { const r = read300(text); return r.status === 'rejected' && r.events.length === 0 && r.staging === null && !r.bookingRequestCandidate && !!r.reason; };
ok('300 extra or unknown segment is refused', refused300(sample300.text.replace('SE*12', 'ZZZ*XX~\nSE*13'))
  && refused300(sample300.text.replace('N7*SIMU1234567', 'ZZZ*SIMU1234567')));
ok('300 real-looking booking, carrier or equipment is refused', refused300(sample300.text.replace('SIM-BOOKING-300', 'REALBOOKING300'))
  && refused300(sample300.text.replace('SIMC', 'MAEU'))
  && refused300(sample300.text.replace('SIMU1234567', 'MSKU1234567')));
ok('300 unsupported header, parties, ports or dates are refused', refused300(sample300.text.replace('**PP', '**CC'))
  && refused300(sample300.text.replace('N1*CN', 'N1*SH'))
  && refused300(sample300.text.replace('R4*D*UN*INMUN', 'R4*D*UN*INNSA'))
  && refused300(sample300.text.replace('DTM*002*20261225', 'DTM*002*20261217')));
ok('300 duplicated, untyped or uncounted equipment is refused', refused300(sample300.text.replace('SIMU7654321', 'SIMU1234567'))
  && refused300(sample300.text.replace('*22G1*1', '*ZZZZ*1'))
  && refused300(sample300.text.replace('*45G1*2', '*45G1*0')));
const second300 = sample300.text.slice(sample300.text.indexOf('ST*300'), sample300.text.indexOf('GE*1'));
ok('300 requires exactly one transaction', refused300(sample300.text.replace('GE*1*905', `${second300}GE*2*905`)));
ok('300 damaged envelope is refused, not partly read', refused300(sample300.text.replace('SE*12', 'SE*13'))
  && refused300(sample300.text.replace('IEA*1*000000905', 'IEA*1*000000999')));

// ---------- edi/practice: rejection projection ----------
const rejection = (id: string, recordedAt: number, extra: Partial<KernelEvent> = {}): KernelEvent =>
  ({ id, aggregateId: ship.id, shipmentId: ship.id, type: 'PRACTICE_EDI_REJECTED', name: 'bad.edi', format: 'X12', reason: `why ${id}`, occurredAt: recordedAt, recordedAt, source: 'sim', actor: 'sim', ...extra } as KernelEvent);
const projected = projectPracticeEdiRejections([rejection('old', now - 1000), rejection('new', now), rejection('live-one', now + 1000, { ws: 'live' })]);
ok('rejections project newest first, live ones excluded', projected.map((e) => e.id).join() === 'new,old');
ok('projected rejections keep name, format and reason', projected[0].name === 'bad.edi' && projected[0].format === 'X12' && projected[0].reason === 'why new');
ok('other event types do not project as rejections', projectPracticeEdiRejections([creationEvent(p.id, p.plan, p.createdAt)]).length === 0);
ok('no events projects to no rejections', projectPracticeEdiRejections([]).length === 0);
const typed: PracticeEdiEvent = { type: 'PRACTICE_EDI_REJECTED', name: 'x.edi', format: 'IFTSTA', reason: 'bad envelope' };
ok('the rejection event type carries exactly its fields', Object.keys(typed).sort().join() === 'format,name,reason,type');

done();
