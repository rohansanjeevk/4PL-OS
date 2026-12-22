// Practice cases for the Academy's money, clients and carriers, and admin tracks (#543, part B). Each is a
// `SituationBuilder` (kernel/academy.ts): deterministic for the same learner, lesson, attempt and moment, built from
// the simulator's own pieces with `source: 'sim'`, dated before the lesson begins, and written only in the sandbox
// (`planLessonStart` refuses elsewhere). They register themselves in `SITUATIONS` when this file is imported
// (lessons/index.ts imports it), so academy.ts needs no change for them.
//
//   delivered-truck     a truck from Bhiwandi to Gurugram for Kestrel, delivered about a day ago, with the carrier's
//                       rate card for the lane (the same sample card and diesel prices the sandbox seeds, same ids)
//   overbilled-invoice  the delivered truck and the carrier's invoice for it, freight billed 8% above the rate card
//   no-pan-payable      a truck delivered five weeks ago, its invoice approved and now due, from a carrier whose PAN
//                       the team does not hold, so a payment run would deduct TDS at the no-PAN rate
//   approved-invoice    a truck delivered yesterday and its invoice approved today, for the accounting export
//   claim-near-deadline a truck delivered six days ago with goods damaged: a claim is open and the notice to the
//                       carrier has a contract reminder in about a day
//   portal-request      a request for a price from Kestrel's client portal, for a truck on the same lane
//   new-place           no events: the details of a new warehouse a client wants delivered to
//   new-item            no events: the details of a new item a client is about to ship
import type { KernelEvent } from '../types';
import { evtId, hash, H, D } from '../ids';
import { makePlan, sampleLines } from '../sim';
import { CLIENT, LOC, PARTY } from '../ref';
import { CHARGE_LABEL, legContract, projectAudit, type Invoice, type InvoiceLine } from '../audit';
import { project } from '../projector';
import { sampleSeed } from '../samplecards';
import { DEFAULT_TERMS } from '../payables';
import { LESSON_SEED, SITUATIONS, type Situation, type SituationInput, type Facts } from '../academy';

const sim = (aggregateId: string, shipmentId: string, at: number, recordedAt = at) => ({ aggregateId, shipmentId, occurredAt: at, recordedAt, source: 'sim' as const, actor: 'sim' });
/** Set-up events an admin would normally write (a rate card, an approval, tax details) carry the seed's own label. */
const sys = (aggregateId: string, shipmentId: string, at: number) => ({ aggregateId, shipmentId, occurredAt: at, recordedAt: at, source: 'sim' as const, actor: 'system' });
const keyOf = (s: SituationInput) => `${s.learner}|${s.lessonId}|${s.attempt}`;
const rupees = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

/** The first plan the simulator makes for its Bhiwandi to Gurugram lane from the lesson seed; the same for everyone. */
function laneIndex(now: number): number {
  let i = 0;
  while (makePlan(i, LESSON_SEED, now, 0, now).plan.sim?.profile !== 'DOM_FTL_N' && i < 500) i++;
  return i;
}

/** The sample rate card for a lane and the sample diesel prices, exactly as the sandbox's seed writes them. */
function laneCard(partyId: string, from: string, to: string, now: number): KernelEvent[] {
  const all = sampleSeed({ workspace: 'sandbox', now, cards: new Map(), dieselWeeks: new Set(), has: () => false });
  const id = `rc:${partyId}:${from}:${to}`;
  return all
    .filter((e) => (e.type === 'RATECARD_PUBLISHED' && (e as Extract<KernelEvent, { type: 'RATECARD_PUBLISHED' }>).card.id === id) || e.type === 'DIESEL_PRICE_SET')
    .map((e) => (e.recordedAt >= now ? { ...e, occurredAt: now - 60_000, recordedAt: now - 60_000 } : e));
}

export interface Truck {
  events: KernelEvent[];
  facts: Facts;
  shipmentId: string;
  partyId: string;
  deliveredAt: number;
}

/** A Kestrel truck from Bhiwandi to Gurugram, every step done on time give or take, delivered `agoH` hours ago. */
export function deliveredTruck(s: SituationInput, agoH: number, withCard = true): Truck {
  const i = laneIndex(s.now);
  const probe = makePlan(i, LESSON_SEED, s.now, 0, s.now);
  const lastOf = (p: typeof probe.plan) => p.legs[p.legs.length - 1].milestones.at(-1)!.plannedAt;
  const dur = lastOf(probe.plan) - probe.plan.legs[0].milestones[0].plannedAt;
  const made = makePlan(i, LESSON_SEED, s.now, 0, s.now - agoH * H - dur - 20 * 60_000);
  const key = keyOf(s);
  const id = `S${hash(`lesson:${key}`).slice(0, 9).toUpperCase()}`;
  const ref = `LSN-${hash(`ref:${key}`).slice(0, 5).toUpperCase()}`;
  const plan = made.plan;
  const seed = plan.sim!.seed;
  plan.clientId = 'KES';
  plan.ref = ref;
  plan.refs = { ...plan.refs, PO: plan.refs.PO.replace(/^PO-[A-Z]+-/, 'PO-KES-'), 'Practice case': 'Academy' };
  plan.lines = sampleLines(seed, 'KES', plan.legs, plan.refs.PO);
  delete plan.sim;
  const leg = plan.legs[0];
  const events: KernelEvent[] = [{ ...sim(id, id, made.createdAt), id: evtId('sim', id, 'CREATED'), type: 'SHIPMENT_CREATED', plan } as KernelEvent];
  for (const m of leg.milestones) {
    const at = m.plannedAt + 20 * 60_000;
    events.push({ ...sim(id, id, at, at + 15 * 60_000), id: evtId('sim', id, leg.seq, m.code, 'ACT'), type: 'MILESTONE', classifier: 'ACT', code: m.code, legSeq: leg.seq, at, locationId: m.locationId } as KernelEvent);
  }
  const deliveredAt = leg.milestones.at(-1)!.plannedAt + 20 * 60_000;
  events.push({ ...sim(id, id, deliveredAt + 30 * 60_000), id: evtId('sim', id, 'POD', leg.seq), type: 'POD_UPLOADED', legSeq: leg.seq } as KernelEvent);
  if (withCard) events.unshift(...laneCard(leg.partyId, leg.from, leg.to, s.now));
  const carrier = PARTY[leg.partyId]?.name ?? leg.partyId;
  return {
    events,
    shipmentId: id,
    partyId: leg.partyId,
    deliveredAt,
    facts: {
      shipmentId: id,
      ref,
      clientId: 'KES',
      client: CLIENT.KES?.name ?? 'Kestrel Home Appliances',
      clientShort: CLIENT.KES?.short ?? 'Kestrel',
      from: LOC[leg.from]?.name ?? leg.from,
      to: LOC[leg.to]?.name ?? leg.to,
      partyId: leg.partyId,
      carrier,
    },
  };
}

/**
 * The carrier's invoice for the truck: every charge the rate card expects, at the card's figure, with the freight
 * line multiplied by `baseFactor`, and GST at 12% on the lot, as Indian road carriers bill it.
 */
function invoiceFor(s: SituationInput, t: Truck, dateAt: number, baseFactor: number): { invoice: Invoice; billedBase: number; expectedBase: number } {
  const ships = project(t.events, s.now);
  const ship = ships.get(t.shipmentId)!;
  const audit = projectAudit(t.events, ships, new Map());
  const c = legContract(ship, 1, audit.cards, new Map(), audit.evidence);
  const leg = ship.legs[0];
  const ref = String(leg.details.lr ?? ship.plan.ref);
  const lines: InvoiceLine[] = [];
  let expectedBase = 0;
  let billedBase = 0;
  for (const e of c.expected) {
    if (e.amount <= 0 || e.ccy !== 'INR') continue;
    const amount = e.code === 'BASE' ? Math.round(e.amount * baseFactor) : Math.round(e.amount * 100) / 100;
    if (e.code === 'BASE') {
      expectedBase = e.amount;
      billedBase = amount;
    }
    lines.push({ n: lines.length + 1, code: e.code, description: e.code === 'BASE' ? 'Freight, full truck' : CHARGE_LABEL[e.code], ref, amount });
  }
  const sub = lines.reduce((a, x) => a + x.amount, 0);
  lines.push({ n: lines.length + 1, code: 'TAX', description: 'GST 12% (GTA)', ref, amount: Math.round(sub * 0.12 * 100) / 100 });
  const key = keyOf(s);
  const party = PARTY[t.partyId];
  const invoice: Invoice = {
    id: `I${hash(`lesson-inv:${key}`).slice(0, 9).toUpperCase()}`,
    partyId: t.partyId,
    number: `${party?.code ?? t.partyId}-${String(Number.parseInt(hash(`lesson-invno:${key}`).slice(0, 6), 36) % 9_000_000 + 1_000_000)}`,
    date: dateAt,
    ccy: 'INR',
    lines,
    total: Math.round(lines.reduce((a, x) => a + x.amount, 0) * 100) / 100,
  };
  return { invoice, billedBase, expectedBase };
}

const received = (inv: Invoice, at: number) => ({ ...sim(inv.id, inv.id, at), id: evtId('sim', 'lesson-inv', inv.id), type: 'INVOICE_RECEIVED', invoice: inv }) as KernelEvent;
const approved = (inv: Invoice, at: number) => ({ ...sys(inv.id, inv.id, at), id: evtId('sim', 'lesson-inv', inv.id, 'APPROVE'), type: 'INVOICE_APPROVED', invoiceId: inv.id, amount: inv.total, note: 'Matched contract and events (practice case)' }) as KernelEvent;

export function overbilledInvoice(s: SituationInput): Situation {
  const t = deliveredTruck(s, 30);
  const { invoice, billedBase, expectedBase } = invoiceFor(s, t, s.now - 4 * H, 1.08);
  return {
    events: [...t.events, received(invoice, s.now - 3 * H)],
    facts: { ...t.facts, invoiceId: invoice.id, invoiceNo: invoice.number, billedBase: rupees(billedBase), expectedBase: rupees(expectedBase), overBy: rupees(billedBase - expectedBase) },
  };
}

export function noPanPayable(s: SituationInput): Situation {
  // delivered five weeks ago and invoiced the next day, so with the usual 30 days' terms it fell due a few days ago
  const t = deliveredTruck(s, (DEFAULT_TERMS.carrier + 5) * 24);
  const { invoice } = invoiceFor(s, t, t.deliveredAt + D, 1);
  const tax = { ...sys(`_pay:lesson`, '_pay', s.now - 2 * H), id: evtId('sim', 'lesson-tax', keyOf(s)), type: 'CARRIER_TAX_SET', partyId: t.partyId, entity: 'other', panHeld: false, declarationFy: null } as KernelEvent;
  return {
    events: [...t.events, received(invoice, t.deliveredAt + D + H), approved(invoice, t.deliveredAt + 3 * D), tax],
    facts: { ...t.facts, invoiceId: invoice.id, invoiceNo: invoice.number },
  };
}

export function approvedInvoice(s: SituationInput): Situation {
  const t = deliveredTruck(s, 26);
  const { invoice } = invoiceFor(s, t, s.now - 3 * H, 1);
  return { events: [...t.events, received(invoice, s.now - 2 * H), approved(invoice, s.now - H)], facts: { ...t.facts, invoiceId: invoice.id, invoiceNo: invoice.number } };
}

export function claimNearDeadline(s: SituationInput): Situation {
  // a simulated contract gives a 7-day follow-up reminder; statutory notice must still be checked
  const t = deliveredTruck(s, 6 * 24 + 2, false);
  const id = `CL${hash(`lesson-claim:${keyOf(s)}`).slice(0, 8).toUpperCase()}`;
  const opened = {
    ...sim(id, t.shipmentId, s.now - 2 * H),
    id: evtId('sim', id, 'OPENED'),
    type: 'CLAIM_OPENED',
    claim: { id, shipmentId: t.shipmentId, legSeq: 1, partyId: t.partyId, kind: 'damage', amount: 18500, ccy: 'INR', description: 'Six cartons of washing machines crushed in transit; damage noted on the delivery receipt (practice case). Contract follow-up reminder: seven days.', from: 'manual', noticeDays: 7 },
  } as KernelEvent;
  const leftH = Math.round((t.deliveredAt + 7 * D - s.now) / H);
  return { events: [...t.events, opened], facts: { ...t.facts, claimId: id, leftH, amount: rupees(18500) } };
}

export function portalRequest(s: SituationInput): Situation {
  const i = laneIndex(s.now);
  const leg = makePlan(i, LESSON_SEED, s.now, 0, s.now).plan.legs[0];
  const key = keyOf(s);
  const id = `qr_${hash(`lesson-req:${key}`).replace(/[^a-z0-9]/g, '').slice(0, 10).padEnd(6, '0')}`;
  const day0 = Math.floor(s.now / D) * D;
  const request = { id, clientId: 'KES', mode: 'road' as const, from: leg.from, to: leg.to, readyAt: day0 + 3 * D + 6 * H, requiredAt: day0 + 6 * D + 6 * H, description: 'Washing machines, 120 cartons', pieces: 120, weightKg: 4200, volumeCbm: 28, incoterm: 'DAP', po: `PO-KES-${hash(`po:${key}`).slice(0, 6).toUpperCase()}`, note: 'Practice case' };
  const asked = { ...sim(`_quote:${id}`, '_quote', s.now - H), id: evtId('sim', 'lesson-req', id), type: 'QUOTE_REQUESTED', request, via: 'portal' } as KernelEvent;
  return {
    events: [...laneCard(leg.partyId, leg.from, leg.to, s.now), asked],
    facts: { requestId: id, po: request.po, clientId: 'KES', client: CLIENT.KES?.name ?? 'Kestrel Home Appliances', from: LOC[leg.from]?.name ?? leg.from, to: LOC[leg.to]?.name ?? leg.to },
  };
}

/** A new warehouse a client wants deliveries to: the place to add, with its position. */
export const NEW_PLACE = { name: 'Chakan warehouse', search: 'Chakan', kind: 'dc', country: 'IN', lat: 18.76, lon: 73.86 } as const;
/** A new item a client is about to ship. */
export const NEW_ITEM = { sku: 'KES-WM-7KG', description: 'Front-load washing machine, 7 kg', l: 0.65, w: 0.6, h: 0.9, grossKg: 68 } as const;

export const BUSINESS_CASES: Record<string, (s: SituationInput) => Situation> = {
  'delivered-truck': (s) => {
    const t = deliveredTruck(s, 30);
    return { events: t.events, facts: t.facts };
  },
  'overbilled-invoice': overbilledInvoice,
  'no-pan-payable': noPanPayable,
  'approved-invoice': approvedInvoice,
  'claim-near-deadline': claimNearDeadline,
  'portal-request': portalRequest,
  'new-place': () => ({ events: [], facts: { ...NEW_PLACE, client: CLIENT.KES?.name ?? 'Kestrel Home Appliances' } }),
  'new-item': () => ({ events: [], facts: { ...NEW_ITEM, client: CLIENT.KES?.name ?? 'Kestrel Home Appliances' } }),
};
Object.assign(SITUATIONS, BUSINESS_CASES);
