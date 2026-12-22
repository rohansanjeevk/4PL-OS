// Practice cases for the Control tower, Road operations and Ocean and air tracks (#543, part A). Each builder is
// deterministic for the same learner, lesson, attempt and time: it builds its shipments from the simulator's own
// pieces (`makePlan`, `sampleLines`), with ids and `LSN-` references from the learner and attempt, `source: 'sim'`,
// no `plan.sim` (so the simulator leaves them alone), and every event dated before the lesson starts. They are
// registered in `SITUATIONS` (academy.ts) when this file loads, which happens whenever `TRACKS` is imported.
import type { KernelEvent, MilestoneCode, ShipmentPlan } from '../types';
import { evtId, hash, H } from '../ids';
import { makePlan, sampleLines } from '../sim';
import { CLIENT, LOC, PARTY, SAMPLE_SKUS } from '../ref';
import { deriveExceptions, excId } from '../rules';
import { project } from '../projector';
import { FIELD_LABEL, mismatches, readDocByRules, sampleDoc, type Doc } from '../docs';
import { LEVER } from '../mitigate';
import { warningId, WEATHER_KIND_LABEL, type WeatherWarning } from '../weather';
import type { Order } from '../orders';
import type { Plan } from '../ops';
import { LESSON_SEED, SITUATIONS, lateTruck, type Facts, type Situation, type SituationBuilder, type SituationInput } from '../academy';

const D = 24 * H;
const MIN = 60_000;
const IST = 5.5 * H;
const sim = (aggregate: string, at: number, recordedAt = at) => ({ aggregateId: aggregate, shipmentId: aggregate, occurredAt: at, recordedAt, source: 'sim' as const, actor: 'sim' });
const keyOf = (s: SituationInput, tag = '') => `${s.learner}|${s.lessonId}|${s.attempt}${tag ? `|${tag}` : ''}`;
const refOf = (key: string) => `LSN-${hash(`ref:${key}`).slice(0, 5).toUpperCase()}`;
const placeName = (id: string) => LOC[id]?.name ?? id;
const partyName = (id: string) => PARTY[id]?.name ?? id;
/** Three wrong answers made from the right one by changing its last characters, fixed for the same answer. */
function decoys(right: string, n = 3): string[] {
  const out: string[] = [];
  for (let i = 1; out.length < n && i < 40; i++) {
    const tail = hash(`${right}:${i}`).replace(/[^0-9]/g, '').padEnd(4, '7').slice(0, 4);
    const d = right.slice(0, Math.max(0, right.length - 4)) + tail;
    if (d !== right && !out.includes(d)) out.push(d);
  }
  return out;
}
/** Answer choices: the right one among others, in a fixed order. */
const choices = (right: string, others: string[]) => [...new Set([right, ...others])].slice(0, 4).sort().join('|');

interface ShipOpts {
  /** a sample lane (`samplelanes.ts`) */
  profile: string;
  clientId: string;
  /** the milestone that fixes the timing: leg index, code, and when it is planned */
  anchor: { leg: number; code: MilestoneCode; at: number };
  /** milestones planned at or before this time have happened (about 20 minutes after plan); it moves with the anchor */
  doneUpTo: number;
  /** a second shipment in the same case needs its own tag */
  tag?: string;
  pieces?: number;
}
interface Ship {
  id: string;
  ref: string;
  plan: ShipmentPlan;
  events: KernelEvent[];
}

/** A practice shipment on a sample lane, timed so `anchor` falls when the lesson needs it. */
export function practiceShip(s: SituationInput, o: ShipOpts): Ship {
  const find = (start: number) => {
    for (let i = 0; i < 3000; i++) {
      const m = makePlan(i, LESSON_SEED, s.now, 0, start);
      if (m.plan.sim?.profile === o.profile) return { i, m };
    }
    throw new Error(`No sample shipment on ${o.profile}`);
  };
  const first = find(s.now);
  const start0 = first.m.plan.legs[0].milestones[0].plannedAt;
  const at0 = first.m.plan.legs[o.anchor.leg]?.milestones.find((x) => x.code === o.anchor.code)?.plannedAt;
  if (at0 == null) throw new Error(`${o.profile} has no ${o.anchor.code} on leg ${o.anchor.leg + 1}`);
  const made = makePlan(first.i, LESSON_SEED, s.now, 0, o.anchor.at - (at0 - start0));
  // makePlan rounds the start to 15 minutes: move the "done up to" line with the anchor, so the anchor's own
  // step is done or not done exactly as the case asks, whatever the time the lesson starts
  const anchored = made.plan.legs[o.anchor.leg].milestones.find((x) => x.code === o.anchor.code)!.plannedAt;
  const doneUpTo = o.doneUpTo + (anchored - o.anchor.at);
  const key = keyOf(s, o.tag);
  const id = `S${hash(`lesson:${key}`).slice(0, 9).toUpperCase()}`;
  const ref = refOf(key);
  const plan = made.plan;
  const seed = plan.sim!.seed;
  plan.clientId = o.clientId;
  plan.ref = ref;
  plan.refs = { ...plan.refs, PO: plan.refs.PO.replace(/^PO-[A-Z]+-/, `PO-${o.clientId}-`), 'Practice case': 'Academy' };
  plan.lines = sampleLines(seed, o.clientId, plan.legs, plan.refs.PO);
  if (o.pieces) plan.pieces = o.pieces;
  delete plan.sim;
  const created = Math.min(made.createdAt, s.now - 2 * H);
  const events: KernelEvent[] = [{ ...sim(id, created), id: evtId('sim', id, 'CREATED'), type: 'SHIPMENT_CREATED', plan }];
  for (const leg of plan.legs)
    for (const m of leg.milestones) {
      if (m.plannedAt > doneUpTo) continue;
      const at = Math.min(m.plannedAt + 20 * MIN, s.now - 10 * MIN);
      events.push({ ...sim(id, at, Math.min(at + 10 * MIN, s.now - 5 * MIN)), id: evtId('sim', id, leg.seq, m.code, 'ACT'), type: 'MILESTONE', classifier: 'ACT', code: m.code, legSeq: leg.seq, at, locationId: m.locationId, ...(m.code === 'DELIVERED' ? { pod: true } : {}) });
    }
  return { id, ref, plan, events };
}

const kes = { clientId: 'KES', client: CLIENT.KES?.name ?? 'Kestrel Home Appliances', clientShort: CLIENT.KES?.short ?? 'Kestrel' };

// ---------- control tower ----------

/** Two late trucks for the same client: one far behind plan, one a little. The exceptions differ in severity. */
export function towerSeverity(s: SituationInput): Situation {
  const far = lateTruck({ ...s, lessonId: `${s.lessonId}:far` }, 72);
  const near = lateTruck({ ...s, lessonId: `${s.lessonId}:near` }, 6);
  const events = [...far.events, ...near.events];
  const ships = project(events, s.now);
  const excs = deriveExceptions(ships, events, s.now);
  const sev = (id: string | number) => excs.find((x) => x.id === id)?.severity ?? 'medium';
  return {
    events,
    facts: {
      ...kes,
      ref: `${far.facts.ref} and ${near.facts.ref}`,
      shipmentId: far.facts.shipmentId,
      urgentRef: far.facts.ref,
      urgentShipment: far.facts.shipmentId,
      urgentExc: far.facts.exceptionId,
      urgentSev: sev(far.facts.exceptionId),
      otherRef: near.facts.ref,
      otherShipment: near.facts.shipmentId,
      otherExc: near.facts.exceptionId,
      otherSev: sev(near.facts.exceptionId),
      exceptionId: far.facts.exceptionId,
      refChoices: [String(far.facts.ref), String(near.facts.ref)].sort().join('|'),
      to: far.facts.to,
    },
  };
}

/** A truck on its way to Gurugram and a dense fog warning on Gurugram while it is due there. */
export function towerWeather(s: SituationInput): Situation {
  const ship = practiceShip(s, { profile: 'DOM_FTL_N', clientId: 'KES', anchor: { leg: 0, code: 'PICKED_UP', at: s.now - 4 * H }, doneUpTo: s.now });
  const leg = ship.plan.legs[0];
  const from = Math.floor((s.now - 2 * H) / (15 * MIN)) * 15 * MIN;
  const base = { region: `${placeName(leg.to)} and around`, places: [leg.to], kind: 'fog' as const, level: 'orange' as const, from, to: from + 3 * D, source: `Practice case ${ship.ref}: made up for the Academy`, issuedAt: s.now - 3 * H };
  const warning: WeatherWarning = { id: warningId(base), ...base };
  const events: KernelEvent[] = [...ship.events, { ...sim('_wx', s.now - 3 * H, s.now - 3 * H + MIN), id: evtId('sim', 'WX', warning.id), type: 'WEATHER_WARNING_SET', warning, via: 'Academy practice case' } as KernelEvent];
  return {
    events,
    facts: {
      ...kes,
      shipmentId: ship.id,
      ref: ship.ref,
      from: placeName(leg.from),
      to: placeName(leg.to),
      warningId: warning.id,
      kind: warning.kind,
      kindLabel: WEATHER_KIND_LABEL[warning.kind],
      kindChoices: Object.values(WEATHER_KIND_LABEL).slice(0, 4).join('|'),
      region: warning.region,
    },
  };
}

/** The late truck of the first day, with a plan the ops room drafted for it: team drivers on the rest of the road. */
export function towerOpsPlan(s: SituationInput): Situation {
  const t = lateTruck(s, 20);
  const f = t.facts;
  const created = t.events[0] as Extract<KernelEvent, { type: 'SHIPMENT_CREATED' }>;
  const leg = created.plan.legs[0];
  const planned = leg.milestones[leg.milestones.length - 1].plannedAt;
  const key = keyOf(s);
  const id = `plan_${hash(`plan:${key}`).slice(0, 9)}`;
  const at = s.now - 10 * MIN;
  const ref = `OPS-${String(f.ref).slice(4)}`;
  const actionId = `${id}:EXPRESS_ROAD:${f.shipmentId}`;
  const msg = (agent: Plan['transcript'][number]['agent'], text: string, i: number) => ({ agent, at: at - (6 - i) * MIN, text, byRule: true });
  const plan: Plan = {
    id,
    ref,
    incidentId: `practice:${hash(key).slice(0, 8)}`,
    incidentTitle: `Practice: truck broken down on the way to ${f.to} (${f.ref})`,
    createdAt: at,
    by: 'sim',
    mode: 'rules',
    transcript: [
      msg('lead', `Practice case, simulated. ${f.ref} for ${f.clientShort} has broken down and is about ${f.delayH} hours behind plan. What can we still do?`, 0),
      msg('twin', `I priced one move still open: team drivers on the rest of the road, which wins back about 7 hours. It still arrives late, but less.`, 1),
      msg('carrier', `${f.carrier} can put a second driver on the truck from the breakdown point.`, 2),
      msg('finance', `The move costs ₹18,000 against about ₹24,000 of lateness avoided. Within the budget.`, 3),
      msg('comms', `I drafted a notice for ${f.clientShort} with the new time. A person approves it before it goes.`, 4),
      msg('lead', `Plan: team drivers for ${f.ref}, and tell ${f.clientShort}. Waiting for a person to approve.`, 5),
    ],
    options: 1,
    actions: [
      {
        id: actionId,
        kind: 'EXPRESS_ROAD',
        sid: String(f.shipmentId),
        ref: String(f.ref),
        clientId: 'KES',
        legSeq: leg.seq,
        costInr: 18000,
        where: `${f.from} → ${f.to}`,
        co2Kg: 40,
        uses: [{ resource: `teams:${leg.from}`, qty: 1 }],
        pBase: 0.97,
        pPlan: 0.9,
        savedH: 7,
        avoidedInr: 24000,
        by: 'carrier',
        reason: `Carrier desk: ${LEVER.EXPRESS_ROAD.what}.`,
      },
    ],
    notices: [{ clientId: 'KES', subject: `Practice: ${f.ref} delayed by a breakdown`, body: `Practice notice, simulated.\n\nYour delivery ${f.ref} from ${f.from} to ${f.to} has been held up by a truck breakdown. We have arranged a second driver and now expect it about ${Number(f.delayH) - 7} hours later than planned. We will update you if that changes.` }],
    carrierAsk: `Please confirm a second driver for ${f.ref} from the breakdown point, and send the revised arrival time.`,
    summary: `Practice plan, simulated: put team drivers on the rest of the road for ${f.ref} to win back about 7 hours, and tell ${f.clientShort} the new time.`,
    watch: [`${f.ref}: the carrier’s revised arrival`],
    forecast: { ships: 1, lateBase: 1, latePlan: 1, exposureBase: 54000, exposurePlan: 30000, costInr: 18000, costBasis: 'flat' },
    perShip: [{ sid: String(f.shipmentId), ref: String(f.ref), clientId: 'KES', plannedEta: planned, pBase: 0.97, pPlan: 0.9, etaPlan: planned + (Number(f.delayH) - 7) * H }],
    exceptions: [{ id: String(f.exceptionId), sid: String(f.shipmentId) }],
    budgetInr: 60000,
  };
  const ev = { id: evtId('sim', 'ops', id), aggregateId: id, shipmentId: '_ops', occurredAt: at, recordedAt: at, source: 'sim', actor: 'sim', type: 'OPS_PLAN', plan } as KernelEvent;
  return { events: [...t.events, ev], facts: { ...f, planId: id, planRef: ref, move: LEVER.EXPRESS_ROAD.label, moveChoices: [LEVER.EXPRESS_ROAD.label, LEVER.PRIORITY_CUSTOMS.label, LEVER.HOT_BOX.label, 'Cancel the delivery'].sort().join('|') } };
}

// ---------- road operations ----------

/** Four open orders for Kestrel from Bhiwandi to Gurugram, ready tomorrow morning: enough to share a truck. */
export function roadOrders(s: SituationInput): Situation {
  const key = keyOf(s);
  const ref = refOf(key);
  const tomorrow = Math.floor((s.now + IST) / D) * D - IST + D;
  const readyAt = tomorrow + 8 * H;
  const skus = SAMPLE_SKUS.KES;
  const orders: Order[] = [0, 1, 2, 3].map((n) => {
    const [sku, description] = skus[n % skus.length];
    const weightKg = [1450, 980, 1220, 760][n];
    const volumeCbm = +(weightKg / 220).toFixed(1);
    return {
      id: `O${hash(`order:${key}:${n}`).slice(0, 9).toUpperCase()}`,
      ref: `${ref}-${n + 1}`,
      clientId: 'KES',
      origin: 'BHW',
      destination: 'GGN',
      readyAt,
      requiredAt: readyAt + 3 * D,
      incoterm: 'DAP',
      lines: [{ sku, description, qty: Math.round(weightKg / 45), weightKg, volumeCbm }],
      weightKg,
      volumeCbm,
    };
  });
  const at = s.now - 30 * MIN;
  const events = orders.map((o) => ({ ...sim(o.id, at), id: evtId('sim', 'order', o.id), type: 'ORDER_CREATED', order: o }) as KernelEvent);
  return {
    events,
    facts: {
      ...kes,
      ref,
      orderIds: orders.map((o) => o.id).join('|'),
      orderRefs: orders.map((o) => o.ref).join(', '),
      count: orders.length,
      kg: orders.reduce((a, o) => a + o.weightKg, 0),
      from: placeName('BHW'),
      to: placeName('GGN'),
      toChoices: [placeName('GGN'), placeName('BLR'), placeName('INNSA'), placeName('DUS')].sort().join('|'),
      readyDay: new Date(tomorrow + IST).toISOString().slice(0, 10),
    },
  };
}

/** A truck for Kestrel from Bhiwandi to Gurugram, to be picked up in an hour, booked with 12 pieces. */
export function roadPickup(s: SituationInput): Situation {
  const ship = practiceShip(s, { profile: 'DOM_FTL_N', clientId: 'KES', anchor: { leg: 0, code: 'PICKED_UP', at: s.now + H }, doneUpTo: s.now - 3 * D, pieces: 12 });
  const leg = ship.plan.legs[0];
  return {
    events: ship.events,
    facts: { ...kes, shipmentId: ship.id, ref: ship.ref, pieces: 12, pieceChoices: '12|20|40|8', from: placeName(leg.from), to: placeName(leg.to), carrier: partyName(leg.partyId), pieceExc: excId(ship.id, 'PIECES_SHORT', 0) },
  };
}

/** Re-planning (#696): a trip approved yesterday for two Kestrel orders from Bhiwandi to Gurugram on a 7 t truck,
 *  leaving tomorrow at 06:00; one of the orders has since been cancelled, so a light truck carries the rest. */
export function roadReplan(s: SituationInput): Situation {
  const key = keyOf(s);
  const ref = refOf(key);
  const tomorrow = Math.floor((s.now + IST) / D) * D - IST + D;
  const departAt = tomorrow + 6 * H;
  const skus = SAMPLE_SKUS.KES;
  const orders: Order[] = [0, 1].map((n) => {
    const [sku, description] = skus[n % skus.length];
    const weightKg = [1500, 1400][n];
    const volumeCbm = +(weightKg / 220).toFixed(1);
    return { id: `O${hash(`order:${key}:${n}`).slice(0, 9).toUpperCase()}`, ref: `${ref}-${n + 1}`, clientId: 'KES', origin: 'BHW', destination: 'GGN', readyAt: departAt, requiredAt: departAt + 4 * D, incoterm: 'DAP', lines: [{ sku, description, qty: Math.round(weightKg / 45), weightKg, volumeCbm }], weightKg, volumeCbm };
  });
  const loadId = `L${hash(`load:${key}`).slice(0, 9).toUpperCase()}`;
  const truck = '20 ft SXL (7 t)';
  const at = s.now - 26 * H;
  const events = [
    ...orders.map((o) => ({ ...sim(o.id, at), id: evtId('sim', 'order', o.id), type: 'ORDER_CREATED', order: o }) as KernelEvent),
    { ...sim(loadId, at + MIN), id: evtId('sim', loadId, 'PLANNED'), type: 'LOAD_PLANNED', load: { id: loadId, ref: `${ref}-LD`, clientId: 'KES', orderIds: orders.map((o) => o.id), laneId: 'DOM_FTL_N', equipment: { mode: 'road', type: truck, count: 1, utilVol: 0.4, utilWt: 0.41, label: `1 × ${truck}` }, startAt: departAt, simulated: true, autopilot: false } } as KernelEvent,
    { ...sim(loadId, at + 2 * MIN), id: evtId('sim', loadId, 'TRIP'), type: 'TRIP_APPROVED', loadId, origin: 'BHW', stops: [{ destination: 'GGN', orderIds: orders.map((o) => o.id) }], truck, km: 1420, departAt, serviceMin: 45 } as KernelEvent,
    { ...sim(orders[1].id, s.now - 20 * MIN), id: evtId('sim', orders[1].id, 'CANCEL'), type: 'ORDER_CANCELLED', orderId: orders[1].id } as KernelEvent,
  ];
  return {
    events,
    facts: { ...kes, ref, loadId, loadRef: `${ref}-LD`, cancelledRef: orders[1].ref, orderIds: orders.map((o) => o.id).join('|'), from: placeName('BHW'), to: placeName('GGN'), truck },
  };
}

const RECEIVERS = ['Anita Desai', 'Farhan Qureshi', 'Meera Pillai', 'Joseph Mathew'];
/** A truck delivered three hours ago; the driver sent the signature and a photo from the delivery link. */
export function roadPod(s: SituationInput): Situation {
  const ship = practiceShip(s, { profile: 'DOM_FTL_N', clientId: 'KES', anchor: { leg: 0, code: 'DELIVERED', at: s.now - 3 * H }, doneUpTo: s.now });
  const leg = ship.plan.legs[0];
  const delivered = ship.events.find((e) => e.type === 'MILESTONE' && e.code === 'DELIVERED') as Extract<KernelEvent, { type: 'MILESTONE' }>;
  const signedBy = RECEIVERS[0];
  const capturedAt = delivered.at + 2 * MIN;
  const cap = hash(`pod:${keyOf(s)}`).slice(0, 10);
  const events: KernelEvent[] = [
    ...ship.events,
    {
      ...sim(ship.id, capturedAt + MIN, Math.min(capturedAt + 2 * MIN, s.now - MIN)),
      actor: 'driver:Ramesh Yadav',
      id: evtId('sim', ship.id, 'POD', cap),
      type: 'POD_CAPTURED',
      legSeq: leg.seq,
      captureId: cap,
      signedBy,
      capturedAt,
      receivedAt: capturedAt + MIN,
      photo: { path: `practice/${ship.id}/photo.jpg`, sha256: hash(`photo:${cap}`) },
      signature: { path: `practice/${ship.id}/signature.png`, sha256: hash(`sign:${cap}`) },
      milestone: 'known',
    } as KernelEvent,
  ];
  return { events, facts: { ...kes, shipmentId: ship.id, ref: ship.ref, signedBy, signedChoices: [...RECEIVERS].sort().join('|'), driver: 'Ramesh Yadav', to: placeName(leg.to) } };
}

// ---------- ocean and air ----------

const VESSELS = ['Maersk Kensington', 'Hapag Express', 'CMA CGM Tage', 'ONE Harmony', 'Seaspan Lotus'];
/** A container from Shanghai on a ship that arrived at Nhava Sheva this morning; it is being discharged now. */
export function oceanArriving(s: SituationInput): Situation {
  const at = s.now - 90 * MIN;
  const ship = practiceShip(s, { profile: 'IMP_OCEAN_CN', clientId: 'KES', anchor: { leg: 0, code: 'DISCHARGED', at }, doneUpTo: at - 4 * H });
  const leg = ship.plan.legs[0];
  const vessel = String(leg.details.vessel ?? '');
  const container = String(leg.details.container ?? ship.plan.refs.Container ?? '');
  return {
    events: ship.events,
    facts: {
      ...kes,
      shipmentId: ship.id,
      ref: ship.ref,
      vessel,
      vesselChoices: choices(vessel, VESSELS.filter((v) => v !== vessel)),
      container,
      containerChoices: choices(container, decoys(container)),
      mbl: ship.plan.refs.MBL ?? '',
      from: placeName(leg.from),
      port: placeName(leg.to),
      carrier: partyName(leg.partyId),
    },
  };
}

/** Facts about a document's first difference from the booking: the field and three other fields as wrong answers. */
function diffFacts(events: KernelEvent[], now: number, sid: string, doc: Doc) {
  const s = project(events, now).get(sid)!;
  const mm = mismatches(s, [doc], new Map());
  const field = mm[0] ? FIELD_LABEL[mm[0].field] : FIELD_LABEL.grossWeightKg;
  return { diffField: field, diffChoices: choices(field, [FIELD_LABEL.consignee, FIELD_LABEL.incoterm, FIELD_LABEL.pieces, FIELD_LABEL.shipper].filter((x) => x !== field)), diffCount: mm.length };
}

/** An air export from Chennai to Frankfurt, flying now. The learner attaches its air waybill and reads it by rules. */
export function airExport(s: SituationInput): Situation {
  const ship = practiceShip(s, { profile: 'EXP_AIR_EU', clientId: 'AUR', anchor: { leg: 1, code: 'DEPARTED', at: s.now - 3 * H }, doneUpTo: s.now });
  const st = project(ship.events, s.now).get(ship.id)!;
  const text = sampleDoc(st).text;
  const doc: Doc = { id: 'Dpreview', name: 'preview', sha256: '', ...readDocByRules(text) };
  const air = ship.plan.legs[1];
  return {
    events: ship.events,
    facts: { clientId: 'AUR', client: CLIENT.AUR?.name ?? 'Aurora', clientShort: CLIENT.AUR?.short ?? 'Aurora', shipmentId: ship.id, ref: ship.ref, from: placeName(air.from), to: placeName(air.to), airline: partyName(air.partyId), mawb: ship.plan.refs.MAWB ?? '', ...diffFacts(ship.events, s.now, ship.id, doc) },
  };
}

/** A container at sea from Shanghai, with its bill of lading already read: the weight on it differs from the booking. */
export function oceanDoc(s: SituationInput): Situation {
  const ship = practiceShip(s, { profile: 'IMP_OCEAN_CN', clientId: 'KES', anchor: { leg: 0, code: 'DEPARTED', at: s.now - 2 * D }, doneUpTo: s.now });
  const st = project(ship.events, s.now).get(ship.id)!;
  const sd = sampleDoc(st);
  const sha = hash(`doc:${sd.text}`);
  const doc: Doc = { id: `D${sha.slice(0, 10)}`, name: sd.name, sha256: sha, ...readDocByRules(sd.text, 'BL'), kind: 'BL' };
  const at = s.now - 3 * H;
  const events: KernelEvent[] = [...ship.events, { ...sim(ship.id, at), id: evtId('sim', 'doc', ship.id, sha), type: 'DOC_ATTACHED', doc } as KernelEvent];
  const leg = ship.plan.legs[0];
  return {
    events,
    facts: {
      ...kes,
      shipmentId: ship.id,
      ref: ship.ref,
      from: placeName(leg.from),
      port: placeName(leg.to),
      docName: sd.name,
      declared: 'USD 48,200',
      declaredChoices: 'USD 48,200|USD 4,820|INR 48,200|USD 482,000',
      exceptionId: excId(ship.id, 'DOC_MISMATCH', 0),
      ...diffFacts(events, s.now, ship.id, doc),
    },
  };
}

/** A container discharged at Nhava Sheva six and a half days ago and still in the terminal: demurrage is running. */
export function oceanFreeTime(s: SituationInput): Situation {
  const disc = s.now - 6.5 * D;
  const ship = practiceShip(s, { profile: 'IMP_OCEAN_CN', clientId: 'KES', anchor: { leg: 0, code: 'DISCHARGED', at: disc }, doneUpTo: disc + MIN });
  const leg = ship.plan.legs[0];
  const port = placeName(leg.to);
  return {
    events: ship.events,
    facts: {
      ...kes,
      shipmentId: ship.id,
      ref: ship.ref,
      port,
      carrier: partyName(leg.partyId),
      exceptionId: excId(ship.id, 'FREE_TIME', leg.seq),
      whereChoices: [`In the terminal at ${port}`, `On a truck to ${placeName(ship.plan.destination)}`, 'Still at sea', 'Returned empty'].sort().join('|'),
      where: `In the terminal at ${port}`,
    },
  };
}

/** The practice cases of the three tracks, by name. */
export const OPS_CASES: Record<string, SituationBuilder> = {
  'tower-severity': towerSeverity,
  'tower-weather': towerWeather,
  'tower-ops-plan': towerOpsPlan,
  'road-orders': roadOrders,
  'road-pickup': roadPickup,
  'road-replan': roadReplan,
  'road-pod': roadPod,
  'ocean-arriving': oceanArriving,
  'air-export': airExport,
  'ocean-doc': oceanDoc,
  'ocean-free-time': oceanFreeTime,
};
Object.assign(SITUATIONS, OPS_CASES);

/** The order ids of a case, from its facts. */
export const orderIdsOf = (f: Facts) => String(f.orderIds ?? '').split('|').filter(Boolean);
