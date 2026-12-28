// Direct checks for the stable orders, meaning and sensors exports the worked-example tests do not import (#1142):
// equipment capacities, ranking weights, tender windows, CSV headers, bare company names, the indexed documents,
// sensor rule names, client-limit application, the journey window, duration formatting and leg evidence.
import { ok, done } from './_ok';
import {
  ORDER_CSV_HEADERS,
  ORDER_EVENT_FAMILY,
  TENDER_WINDOW_H,
  activeWeights,
  bareName,
  oceanUnit,
  unitCapacityKg,
  type Equipment,
  type OrderEvent,
  type Weights,
} from '../../src/kernel/orders';
import { caseDoc, exceptionDoc, shipmentDoc, type DocKind, type Hit, type Vocab } from '../../src/kernel/meaning';
import {
  CLIENT_SENSOR_LIMITS,
  DEFAULT_GRACE_MIN,
  SENSOR_EVENT_FAMILY,
  SENSOR_RULE,
  SENSOR_RULE_NAME,
  applySensorLimits,
  fmtDur,
  journeyOf,
  sensorEvidence,
  type Excursion,
  type ReadingColumns,
  type SensorEvent,
  type SensorHit,
  type SensorMetric,
} from '../../src/kernel/sensors';
import type { Case } from '../../src/kernel/precedent';
import type { ExceptionState, ShipmentState } from '../../src/kernel/types';

const MIN = 60_000;
const H = 36e5;
const start = Date.UTC(2026, 11, 18, 0);

// ---------- orders ----------
ok('ocean units carry their usable volume and payload', oceanUnit('20GP').cbm === 28 && oceanUnit('20GP').kg === 21700 && oceanUnit('40GP').cbm === 58 && oceanUnit('40HC').cbm === 68 && oceanUnit('40HC').kg === 26500);
ok('an unknown ocean type falls back to the 40HC figures', oceanUnit('45R1').cbm === 68 && oceanUnit('').kg === 26500);
const eq = (mode: Equipment['mode'], type: string): Equipment => ({ mode, type, count: 1, utilVol: 0, utilWt: 0, label: type });
ok('one unit of equipment carries its payload in kg', unitCapacityKg(eq('ocean', '20GP')) === 21700 && unitCapacityKg(eq('road', 'Tata 407 (2.5 t)')) === 2500 && unitCapacityKg(eq('road', '32 ft MXL (15 t)')) === 15000);
ok('unknown equipment gets the mode default, and air has no units', unitCapacityKg(eq('ocean', '??')) === 26500 && unitCapacityKg(eq('road', '??')) === 24000 && unitCapacityKg(eq('air', 'ULD')) === 0 && unitCapacityKg(eq('warehouse', 'bay')) === 0);
const w: Weights = activeWeights();
ok('the active ranking weights are the three shares, summing to one', w.cost > 0 && w.onTime > 0 && w.accept > 0 && Math.abs(w.cost + w.onTime + w.accept - 1) < 1e-9, JSON.stringify(w));
ok('each call hands back its own weights object', activeWeights() !== activeWeights());
ok('tender windows give ocean a day and road two hours', TENDER_WINDOW_H.road === 2 && TENDER_WINDOW_H.air === 4 && TENDER_WINDOW_H.ocean === 24 && TENDER_WINDOW_H.warehouse === 12);
ok('the order CSV headers name every column once, in order', ORDER_CSV_HEADERS.split(',').join('|') === 'PO|Client|Origin|Destination|Ready|Required|Incoterm|SKU|Description|Qty|Weight kg|Volume cbm');
ok('a company name loses its legal form and punctuation', bareName('Himalaya Fresh Foods Pvt. Ltd.') === 'himalaya fresh foods' && bareName('Acme GmbH') === 'acme' && bareName('Beta & Co., Inc.') === 'beta');
ok('bare names keep the distinguishing words and numbers', bareName('  Route 66 Logistics LLP ') === 'route 66 logistics' && bareName('Ltd.') === '');
const orderTypes: OrderEvent['type'][] = ['ORDER_CREATED', 'ORDER_CANCELLED', 'ORDER_PICKUP_MOVED', 'LOAD_PLANNED', 'LOAD_CANCELLED', 'LOAD_EQUIPMENT_SET', 'SECURING_TICKED', 'TENDER_SENT', 'TENDER_RESPONSE', 'TENDER_WITHDRAWN', 'TENDER_PRICE_SET', 'LOAD_BOOKED', 'BOOKING_MESSAGE_WRITTEN', 'TRIP_APPROVED'];
ok('every order event is mapped to a family, booking messages with shipments', orderTypes.every((t) => ORDER_EVENT_FAMILY[t] === (t === 'BOOKING_MESSAGE_WRITTEN' ? 'shipments' : 'orders')) && Object.keys(ORDER_EVENT_FAMILY).length === orderTypes.length);

// ---------- meaning: the indexed documents, directly ----------
const ship = {
  id: 's1',
  plan: { ref: '4PL-1', clientId: 'KES', origin: 'CNSHA', destination: 'INNSA', refs: {} },
  legs: [
    { seq: 1, mode: 'ocean', partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', milestones: [{ act: start }, { act: start + 10 * H }] },
    { seq: 2, mode: 'road', partyId: 'MAEU', from: 'INNSA', to: 'INNSA', milestones: [{ act: start + 11 * H }] },
  ],
  modes: ['ocean', 'road'],
  status: 'At port',
  driftH: 30,
  disruptions: [{ kind: 'PORT_CONGESTION' }, { kind: 'PORT_CONGESTION' }, { kind: 'WEATHER' }],
  lastEventAt: start,
  events: [],
} as unknown as ShipmentState;
const sd = shipmentDoc(ship, ['Held for 3 days', 'Held for 3 days', 'Second', 'Third', 'Fourth']);
const sdKind: DocKind = sd.kind;
ok('a shipment document opens its own shipment', sdKind === 'shipment' && sd.id === 's1' && sd.sid === 's1' && sd.title.startsWith('4PL-1 · '), sd.title);
ok('its text names route, modes, carrier once, status, lateness and disruptions once', /by ocean and road, with Maersk\./.test(sd.text) && /Waiting at the port\. Running late\./.test(sd.text) && /Disruptions: port congestion, weather\./.test(sd.text), sd.text);
ok('its sense keeps at most three distinct open titles, without hour counts', sd.sense === 'Waiting at the port. Running late. Disruption: port congestion, weather. Held. Second. Third.', sd.sense);
const delivered = shipmentDoc({ ...ship, status: 'Delivered', driftH: 90, actualDelivery: start + 12 * H } as ShipmentState);
ok('a delivered shipment is not called late, however far it drifted', delivered.sense === 'Delivered. Disruption: port congestion, weather.' && !/late/i.test(delivered.text), delivered.sense);
const exc = { id: 'x1', shipmentId: 's1', title: 'Delivery running 2.2 d late', detail: 'Vessel held', comments: [{ at: 1, by: 'u', text: 'Broker chasing' }, { at: 2, by: 'u', text: 'Port replies tomorrow' }] } as unknown as ExceptionState;
const xd = exceptionDoc(exc, '4PL-1');
ok('an exception document carries title, detail and notes', xd.kind === 'exception' && xd.sid === 's1' && xd.title === '4PL-1 · Delivery running 2.2 d late' && xd.text === 'Delivery running 2.2 d late. Vessel held Broker chasing Port replies tomorrow', xd.text);
ok('its sense drops the day count but keeps the notes', xd.sense === 'Delivery running late. Broker chasing Port replies tomorrow', xd.sense);
const quiet = exceptionDoc({ ...exc, comments: [] } as unknown as ExceptionState, '4PL-1');
ok('an exception without notes ends at its detail', quiet.text === 'Delivery running 2.2 d late. Vessel held' && quiet.sense === 'Delivery running late.');
const cs = { id: 'c1', sid: 's1', ref: '4PL-1', rule: 'ETA_DRIFT', place: 'INNSA', carrier: 'MAEU', mode: 'ocean', action: 'Rerouted', saved: false } as unknown as Case;
const cd = caseDoc(cs);
ok('a case document names the rule, what was done and the outcome', cd.kind === 'case' && cd.id === 'case:c1' && cd.sid === 's1' && cd.title === '4PL-1 · Delivery ETA drift · Rerouted' && /What was done: Rerouted\. Then delivered late\./.test(cd.text), cd.text);
ok('a case not yet delivered, with an unknown rule, place and carrier, still reads plainly', caseDoc({ ...cs, rule: 'NEW_RULE', place: 'XX', carrier: 'YY', saved: null } as unknown as Case).text.includes('new rule at XX with YY by ocean') && caseDoc({ ...cs, saved: null } as unknown as Case).text.endsWith('Then not yet delivered.'));
const vocab: Vocab = { ids: new Map([['ship', 4]]), cls: 2, sep: 3, unk: 1, pad: 0 };
const hit: Hit = { doc: sd, score: 1, why: 'shares “port”' };
ok('the meaning types line up', vocab.ids.get('ship') === 4 && hit.doc === sd);

// ---------- sensors ----------
const metrics: SensorMetric[] = ['temp', 'humidity', 'shock', 'door'];
ok('each metric raises its own rule, named in plain words', metrics.map((m) => SENSOR_RULE[m]).join() === 'SENSOR_TEMP,SENSOR_HUMIDITY,SENSOR_SHOCK,SENSOR_DOOR' && SENSOR_RULE_NAME.temp === 'Temperature outside its limits' && SENSOR_RULE_NAME.door === 'Opened in transit');
ok('the default grace is fifteen minutes', DEFAULT_GRACE_MIN === 15);
const sensorTypes: SensorEvent['type'][] = ['SENSOR_READINGS', 'SENSOR_LIMITS_SET'];
const applyLimits = (events: unknown[]) => applySensorLimits(events as { type: string }[]);
ok('both sensor events sit in the sensors family', sensorTypes.every((t) => SENSOR_EVENT_FAMILY[t] === 'sensors') && Object.keys(SENSOR_EVENT_FAMILY).length === 2);
applyLimits([
  { type: 'SENSOR_LIMITS_SET', scope: 'client', key: 'AUR', limits: { tempMinC: 2, tempMaxC: 8 } },
  { type: 'SENSOR_LIMITS_SET', scope: 'shipment', key: 's1', limits: { tempMaxC: 4 } },
  { type: 'SENSOR_LIMITS_SET', scope: 'client', key: '', limits: { tempMaxC: 4 } },
  { type: 'OTHER', scope: 'client', key: 'KES', limits: { tempMaxC: 4 } },
]);
ok('client limits are applied, shipment-scoped and keyless ones are not', CLIENT_SENSOR_LIMITS.AUR?.tempMaxC === 8 && !('s1' in CLIENT_SENSOR_LIMITS) && !('' in CLIENT_SENSOR_LIMITS) && !('KES' in CLIENT_SENSOR_LIMITS));
applyLimits([{ type: 'SENSOR_LIMITS_SET', scope: 'client', key: 'AUR', limits: { tempMaxC: 9 } }]);
ok('applying again starts from the given events alone', CLIENT_SENSOR_LIMITS.AUR?.tempMaxC === 9 && CLIENT_SENSOR_LIMITS.AUR?.tempMinC === undefined);
applyLimits([
  { type: 'SENSOR_LIMITS_SET', scope: 'client', key: 'AUR', limits: { tempMaxC: 8 } },
  { type: 'SENSOR_LIMITS_SET', scope: 'client', key: 'AUR', limits: null },
]);
ok('clearing a client limit removes it', !('AUR' in CLIENT_SENSOR_LIMITS));
ok('durations read in minutes under two hours, then in hours', fmtDur(0) === '1 min' && fmtDur(30 * MIN) === '30 min' && fmtDur(119 * MIN) === '119 min' && fmtDur(2 * H) === '2 h' && fmtDur(2.5 * H) === '2.5 h');
const notStarted = { ...ship, legs: [{ seq: 1, milestones: [{}] }], actualDelivery: undefined } as unknown as ShipmentState;
ok('no reported step, no journey window', journeyOf(notStarted) === null);
ok('the journey runs from the first reported step to delivery or now, whichever is sooner', journeyOf(ship)?.from === start && journeyOf({ ...ship, actualDelivery: start + 12 * H } as ShipmentState)?.to === start + 12 * H && journeyOf(ship, start + 5 * H)?.to === start + 5 * H);
const columns: ReadingColumns = { t: [start + H, start + H + 15 * MIN, start + H + 30 * MIN], tempC: [10, 11, 5] };
const sensed = {
  ...ship,
  events: [
    { type: 'SENSOR_LIMITS_SET', scope: 'shipment', key: 's1', limits: { tempMaxC: 8, graceMin: 15 } },
    { type: 'SENSOR_READINGS', deviceId: 'TRK-1', provider: 'test', readings: columns },
  ],
} as unknown as ShipmentState;
const ev = sensorEvidence(sensed, 1);
ok('leg evidence summarises the readings, then names the excursion', ev.length === 2 && /^3 sensor readings on this leg from TRK-1, .*; temperature 5 to 11 °C$/.test(ev[0].what) && ev[0].at === start + H && ev[1].at === start + H && /^Sensor: Temperature reached 11 °C at .*outside .* for 30 min \(2 readings\)$/.test(ev[1].what), JSON.stringify(ev));
ok('a leg with no readings has no sensor evidence', sensorEvidence(sensed, 99).length === 0 && sensorEvidence(ship, 1).length === 0);
const excursion: Excursion = { metric: 'temp', legSeq: 1, from: start, to: start + H, ongoing: false, peak: 11, limit: '8 °C', readings: 2, deviceId: 'TRK-1' };
const sensorHit: SensorHit = { legSeq: 1, openedAt: start, severity: 'high', title: 't', detail: 'd' };
ok('the sensor types line up', excursion.peak === 11 && sensorHit.legSeq === 1 && columns.t.length === 3);
applyLimits([]);
ok('client limits are left cleared for the next test file', Object.keys(CLIENT_SENSOR_LIMITS).length === 0);

done();
