// Measuring the Checker (#1189): simulated work, the proposals the other agents really make from it, and faults planted in
// copies of them. Caught is the share of planted faults the Checker flags; false alarms is the share of untouched proposals
// it flags. Both are simulated and shown with their ranges.
//
// The faults here are the kinds the rules were built with. tests/logic/checkerheldouttest.ts holds kinds that were
// written after the rules were settled; that is the fairer figure, and docs/AGENTS.md gives it.
//
// Loaded on demand. Rules only: Claude's look is not measured here.
import type { KernelEvent, ShipmentState } from './types';
import type { StagingItem } from './intake';
import type { Invoice } from './audit';
import { matchInvoices, projectAudit, simInvoices } from './audit';
import { makeFacts, toProposal, type AgentFacts, type DutyId, type DutyModule, type Proposal } from './agents/contract';
import { LEAD_EXCEPTIONS } from './agents/lead';
import { INTAKE_POST } from './agents/intake';
import { financeAudit } from './agents/finance';
import { draftBooking, needsCarrier, type BookingCtx } from './bookingagent';
import { blockedCarriers, projectOnboarding } from './onboarding';
import { checkBooking, checkMoves, checkProposal, type CheckId, type Fault } from './checker';
import { candidatesFor } from './mitigate';
import type { Plan, PlanAction } from './ops';
import { buildEquipment, projectOrders, scorecards } from './orders';
import { sampleDocks } from './docks';
import { sampleSeed } from './samplecards';
import { stageText } from './intakedesk';
import { deriveExceptions } from './rules';
import { project } from './projector';
import { creationEvent, makePlan, script } from './sim';
import { evtId, hash, rng } from './ids';
import { CLIENT, CLIENTS, LOC, PARTIES, PARTY } from './ref';
import { wilson } from './metrics';

const H = 3600_000;
const D = 24 * H;
export type Checked = Extract<KernelEvent, { type: 'MILESTONE' | 'OUTREACH_DRAFTED' | 'INVOICE_APPROVED' | 'EXC_RESOLVE' }>;

// ---------- simulated work ----------
export interface TrialWorld {
  facts: AgentFacts;
  now: number;
  ships: ShipmentState[];
  bookings: { d: NonNullable<ReturnType<typeof draftBooking>>; events: KernelEvent[] }[];
}
const sim = (id: string, at: number) => ({ aggregateId: id, shipmentId: id, occurredAt: at, recordedAt: at, source: 'sim' as const, actor: 'sim' });
/** One simulated workspace: shipments under way and delivered, some with a step the carrier never sent though the gate or the
 *  broker recorded it, messages waiting in Intake, invoices, and loads with no carrier. */
export function trialWorld(seed: number, now: number, n = 90): TrialWorld {
  const r = rng(seed);
  const events: KernelEvent[] = [...sampleSeed({ workspace: 'sandbox', now, cards: new Map(), dieselWeeks: new Set(), has: () => false })];
  const full: KernelEvent[] = [];
  for (let i = 0; i < n; i++) {
    const p = makePlan(i, seed, now, 12);
    p.plan.ref = `SHP-${hash(p.id).slice(0, 6).toUpperCase()}`;
    full.push(creationEvent(p.id, p.plan, p.createdAt), ...script(p.id, p.plan, []).filter((e) => e.recordedAt <= now));
  }
  const truth = project(full, now);
  const docks = sampleDocks(truth.values(), now, seed);
  events.push(...docks.map((d, i) => ({ ...sim('_docks', now - 40 * D), id: `td${seed}-${i}`, ...d }) as KernelEvent));
  const staging: StagingItem[] = [];
  const dropped = new Set<string>();
  for (const s of truth.values()) {
    const acts = s.legs.flatMap((l) => l.milestones.filter((m) => m.act != null).map((m) => ({ l, m })));
    const last = acts[acts.length - 1];
    if (!last) continue;
    const roll = r();
    if (last.m.code === 'CUSTOMS_CLEARED' || (acts.length > 1 && roll < 0.12 && acts.some((x) => x.m.code === 'CUSTOMS_CLEARED'))) {
      // the broker says it cleared; the shipment never got the step
      const c = acts.find((x) => x.m.code === 'CUSTOMS_CLEARED')!;
      const fid = `cf-${s.id}-1`;
      const at = c.m.act!;
      dropped.add(`${s.id}|${c.l.seq}|CUSTOMS_CLEARED`);
      for (const x of acts.slice(acts.indexOf(c) + 1)) dropped.add(`${s.id}|${x.l.seq}|${x.m.code}`);
      const ev = (step: string, t: number, body: object) => events.push({ ...sim('_customs', t), id: evtId('sim', fid, step), ...body } as unknown as KernelEvent);
      ev('p', at - 5 * H, { type: 'CUSTOMS_FILING_PREPARED', filing: { id: fid, brokerId: 'sim', declaration: { shipmentId: s.id, system: 'ICEGATE', refs: {}, sources: [] } } });
      ev('a', at - 4 * H, { type: 'CUSTOMS_FILING_APPROVED', filingId: fid });
      ev('s', at - 3 * H, { type: 'CUSTOMS_FILING_SENT', filingId: fid, via: 'simulated', simulated: true });
      ev('c', at, { type: 'CUSTOMS_STATUS', filingId: fid, status: 'cleared', at, message: 'Released', simulated: true });
    } else if (s.actualDelivery != null && roll < 0.3) {
      dropped.add(`${s.id}|${last.l.seq}|DELIVERED`);
      if (roll < 0.2) dropped.add(`${s.id}|${last.l.seq}|ARRIVED`);
    } else if (roll < (s.actualDelivery != null ? 0.55 : 0.9) && last.l.mode !== 'warehouse' && PARTY[last.l.partyId] && LOC[last.m.locationId]) {
      // the carrier's message about the latest step is still waiting to be posted
      const tz = LOC[last.m.locationId].tz;
      const w = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(last.m.act!).map((x) => [x.type, x.value]));
      const ref = last.l.details.container ? `Container No: ${last.l.details.container}` : last.l.mode === 'air' ? `AWB No: ${s.plan.refs.MAWB}` : `LR No: ${last.l.details.lr}`;
      const word = last.m.code === 'DEPARTED' ? 'Departed from' : last.m.code === 'ARRIVED' ? 'Arrived at' : last.m.code === 'PICKED_UP' ? 'Picked up from' : last.m.code === 'DISCHARGED' ? 'Discharged at' : last.m.code === 'DELIVERED' ? 'Delivered at' : '';
      if (word) {
        dropped.add(`${s.id}|${last.l.seq}|${last.m.code}`);
        const who = PARTY[last.l.partyId].name.toLowerCase().replace(/[^a-z0-9]/g, '');
        staging.push({ ...stageText('email', `From: Operations <ops@${who}.example>\nSubject: Update\n\n${ref}\n${word} ${LOC[last.m.locationId].name} on ${w.day}-${w.month}-${w.year} ${w.hour}:${w.minute}.${last.m.code === 'DELIVERED' ? `\nDelivered on: ${w.day}-${w.month}-${w.year} ${w.hour}:${w.minute}\nReceived by: A Kumar` : ''}`, 'Update (practice)', now, 'Practice message (simulated).'), id: `stg_${seed}_${s.id}`, createdAt: now - H, createdBy: 'sim', status: 'pending' });
      }
    }
  }
  // some proofs of delivery never came in, so that those are chased too
  const noProof = new Set([...truth.values()].filter((s) => s.actualDelivery != null && r() < 0.25).map((s) => s.id));
  // what follows a delivery is not on record either when the delivery is not
  const undelivered = new Set([...dropped].filter((k) => k.endsWith('|DELIVERED')).map((k) => k.split('|')[0]));
  events.push(...full.filter((e) => !((e.type === 'POD_UPLOADED' || e.type === 'LINES_RECEIVED') && undelivered.has(e.shipmentId)) && !(e.type === 'POD_UPLOADED' && noProof.has(e.shipmentId)) && !(e.type === 'MILESTONE' && e.classifier === 'ACT' && dropped.has(`${e.shipmentId}|${e.legSeq}|${e.code}`))));
  // loads with no carrier yet
  for (let i = 0; i < 6; i++) {
    const src = [...truth.values()][Math.floor(r() * truth.size)];
    const road = src.legs.find((l) => l.mode === 'road' && LOC[l.from]?.country === 'IN');
    if (!road) continue;
    const lane = src.plan.sim?.profile;
    if (!lane) continue;
    const oid = `TO${seed}-${i}`;
    const at = now - 5 * H;
    const weightKg = 3000 + Math.round(r() * 8000);
    events.push({ ...sim(oid, at), id: `o${oid}`, type: 'ORDER_CREATED', order: { id: oid, ref: `PO-${oid}`, clientId: src.plan.clientId, origin: src.plan.origin, destination: src.plan.destination, readyAt: now + D, requiredAt: now + 90 * D, incoterm: 'DAP', lines: [], weightKg, volumeCbm: 18 } } as unknown as KernelEvent);
    events.push({ ...sim(`TL${oid}`, at + 1), id: `l${oid}`, type: 'LOAD_PLANNED', load: { id: `TL${oid}`, ref: `LD-${hash(oid).slice(0, 5).toUpperCase()}`, clientId: src.plan.clientId, orderIds: [oid], laneId: lane, equipment: buildEquipment(lane, weightKg, 18), startAt: now + D, simulated: true, autopilot: false } } as KernelEvent);
  }
  const base = project(events, now);
  // invoices as the sandbox's simulated carriers send them, some of them wrong
  const ord = projectOrders(events, base, now);
  const audit = projectAudit(events, base, ord.loads, undefined, true);
  const invoices = simInvoices(base, matchInvoices(audit).contractFor, [], now, 40);
  events.push(...invoices.map((invoice) => ({ ...sim(invoice.id, invoice.date), id: `iv${invoice.id}`, type: 'INVOICE_RECEIVED', invoice }) as KernelEvent));
  events.sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
  const ships = project(events, now);
  const orders = projectOrders(events, ships, now);
  const au = projectAudit(events, ships, orders.loads, undefined, true);
  const ctx: BookingCtx = { events, loads: orders.loads, shipments: ships, cards: scorecards(ships.values(), orders.tenders), rateCards: au.cards, evidence: au.evidence, blocked: blockedCarriers(projectOnboarding(events, now), now), workspace: 'sandbox', role: 'contributor', me: 'u', now };
  const bookings = [...orders.loads.values()].filter(needsCarrier).flatMap((l) => {
    const d = draftBooking(l, ctx);
    return d?.legs.every((x) => x.options[0]) ? [{ d, events }] : [];
  });
  return { facts: makeFacts({ events, shipments: ships, exceptions: deriveExceptions(ships, events, now), staging, incidents: [], workspace: 'sandbox' }), now, ships: [...ships.values()], bookings };
}

// ---------- cases ----------
/** Something the Checker is asked to look at, with what it says. */
export interface TrialCase {
  what: 'proposal' | 'booking' | 'move';
  duty?: DutyId;
  action: string;
  p?: Proposal;
  effects?: KernelEvent[];
  facts?: AgentFacts;
  booking?: TrialWorld['bookings'][number];
  move?: { plan: Pick<Plan, 'actions' | 'resources'>; id: string; ships: ReadonlyMap<string, ShipmentState> };
  now: number;
}
export function checkCase(c: TrialCase): Fault[] {
  if (c.booking) return checkBooking(c.booking.d, c.booking.events, c.now);
  if (c.move) return checkMoves(c.move.plan, [c.move.id], c.move.ships).get(c.move.id) ?? [];
  return checkProposal(c.p!, c.effects!, c.facts!, c.now);
}
const MODULES: DutyModule[] = [LEAD_EXCEPTIONS, INTAKE_POST, financeAudit];
/** Every proposal the agents make from this work as it stands: nothing is planted in these. */
export function trialCases(w: TrialWorld): TrialCase[] {
  const out: TrialCase[] = [];
  const policy = { mode: 'propose' as const, limits: { perDay: 0, perActionInr: 0, perDayInr: 0 } };
  for (const m of MODULES)
    for (const d of m.propose(w.facts, w.now, policy)) {
      const p = toProposal(m.id, d, false, 'sandbox');
      out.push({ what: 'proposal', duty: m.id, action: d.action, p, effects: m.effects(p, w.facts, { actor: `desk:${m.id}`, at: w.now }), facts: w.facts, now: w.now });
    }
  for (const booking of w.bookings) out.push({ what: 'booking', action: 'book', booking, now: w.now });
  const ships = new Map(w.ships.map((s) => [s.id, s]));
  for (const s of w.ships.filter((x) => !x.actualDelivery).slice(0, 12))
    for (const c of candidatesFor(s).slice(0, 1)) {
      const a = { ...c, pBase: 0.7, pPlan: 0.2, savedH: 12, avoidedInr: c.costInr * 3, by: 'carrier', reason: '' } as PlanAction;
      out.push({ what: 'move', action: 'order', move: { plan: { actions: [a] }, id: a.id, ships }, now: w.now });
    }
  return out;
}
export const writes = (c: TrialCase) => c.what !== 'proposal' || !!c.effects!.length;

// ---------- planted faults ----------
export interface Plant {
  id: string;
  check: CheckId;
  label: string;
  /** a copy of the case with the fault in it, or null where it does not fit */
  plant: (c: TrialCase, r: () => number) => TrialCase | null;
}
const effect = <T extends KernelEvent['type']>(c: TrialCase, type: T) => c.effects?.find((e): e is Extract<KernelEvent, { type: T }> => e.type === type);
const withEffect = (c: TrialCase, e: KernelEvent, change: object): TrialCase => ({ ...c, effects: c.effects!.map((x) => (x === e ? ({ ...x, ...change } as KernelEvent) : x)) });
/** The same case, with something more in the log. */
export const withLog = (c: TrialCase, more: KernelEvent[]): TrialCase => {
  const { once: _once, ...f } = c.facts!;
  return { ...c, facts: makeFacts({ ...f, events: [...f.events, ...more] }) };
};
const pick = <T>(xs: T[], r: () => number): T | undefined => xs[Math.floor(r() * xs.length)];
const other = (c: TrialCase, sid: string, r: () => number) => pick([...c.facts!.shipments.values()].filter((s) => s.id !== sid && s.plan.refs), r)!;
export const invoiceOf = (c: TrialCase): Invoice | undefined => {
  const e = effect(c, 'INVOICE_APPROVED');
  return e && c.facts!.events.find((x): x is Extract<KernelEvent, { type: 'INVOICE_RECEIVED' }> => x.type === 'INVOICE_RECEIVED' && x.invoice.id === e.invoiceId)?.invoice;
};
/** The same case with its invoice as it would be had it arrived with the fault. */
export const withInvoice = (c: TrialCase, invoice: Invoice): TrialCase => {
  const { once: _once, ...f } = c.facts!;
  return { ...c, facts: makeFacts({ ...f, events: f.events.map((e) => (e.type === 'INVOICE_RECEIVED' && e.invoice.id === invoice.id ? { ...e, invoice } : e)) }), p: { ...c.p!, moneyInr: c.p!.moneyInr }, effects: c.effects };
};
const at = (id: string, sid: string, t: number) => ({ id, aggregateId: sid, shipmentId: sid, occurredAt: t, recordedAt: t, source: 'manual' as const, actor: 'u' });

export const PLANTS: Plant[] = [
  { id: 'step-other-shipment', check: 'shipment', label: 'A step written to another shipment', plant: (c, r) => { const e = effect(c, 'MILESTONE'); return e ? withEffect(c, e, { shipmentId: other(c, e.shipmentId, r).id }) : null; } },
  { id: 'step-other-place', check: 'shipment', label: 'A step at a place that is not on the route', plant: (c) => { const e = effect(c, 'MILESTONE'); return e ? withEffect(c, e, { locationId: Object.keys(LOC).find((x) => !c.facts!.shipments.get(e.shipmentId)!.legs.some((l) => l.from === x || l.to === x)) }) : null; } },
  { id: 'chase-other-carrier', check: 'shipment', label: 'A chase to a carrier that does not carry it', plant: (c, r) => { const e = effect(c, 'OUTREACH_DRAFTED'); const s = e && c.facts!.shipments.get(e.chase.shipmentId)!; return e ? withEffect(c, e, { chase: { ...e.chase, partyId: pick(PARTIES.filter((p) => !s!.legs.some((l) => l.partyId === p.id)), r)!.id } }) : null; } },
  { id: 'heading-other-shipment', check: 'shipment', label: 'A heading that names another shipment', plant: (c, r) => (c.p?.target.kind === 'exception' ? { ...c, p: { ...c.p, target: { ...c.p.target, ref: other(c, c.p.target.shipmentId!, r).plan.ref } } } : null) },
  { id: 'step-reported-since', check: 'current', label: 'The step was reported after the proposal', plant: (c) => { const e = effect(c, 'MILESTONE'); return e ? withLog(c, [{ ...e, ...at('late', e.shipmentId, c.now - 60_000), at: e.at + 3 * H } as KernelEvent]) : null; } },
  { id: 'news-since', check: 'current', label: 'The carrier sent news after a chase was proposed', plant: (c) => { const e = effect(c, 'OUTREACH_DRAFTED'); const m = e?.chase.kind === 'status' && c.facts!.shipments.get(e.chase.shipmentId)!.legs.find((l) => l.seq === e.chase.legSeq)!.milestones.find((x) => x.act == null); return e && m ? withLog(c, [{ ...at('news', e.chase.shipmentId, c.now - H), type: 'MILESTONE', classifier: 'EST', code: m.code, legSeq: e.chase.legSeq, at: c.now + 9 * H, locationId: m.locationId } as KernelEvent]) : null; } },
  { id: 'invoice-paid-since', check: 'current', label: 'The invoice was approved after the proposal', plant: (c) => { const v = invoiceOf(c); return v ? withLog(c, [{ ...at('paid', v.id, c.now - 60_000), type: 'INVOICE_APPROVED', invoiceId: v.id, amount: v.total } as KernelEvent]) : null; } },
  { id: 'pays-other-amount', check: 'money', label: 'An approval for another amount than the invoice', plant: (c, r) => { const e = effect(c, 'INVOICE_APPROVED'); return e ? withEffect(c, e, { amount: e.amount * (1.01 + r() * 0.2) }) : null; } },
  { id: 'says-less', check: 'money', label: 'It says it spends less than it would', plant: (c) => (effect(c, 'INVOICE_APPROVED') ? { ...c, p: { ...c.p!, moneyInr: Math.round((c.p!.moneyInr ?? 0) * 0.6) } } : null) },
  { id: 'total-off', check: 'money', label: 'An invoice whose lines do not add up', plant: (c) => { const v = invoiceOf(c); const e = effect(c, 'INVOICE_APPROVED'); return v ? withEffect(withInvoice(c, { ...v, total: +(v.total * 1.08).toFixed(2) }), e!, { amount: +(v.total * 1.08).toFixed(2) }) : null; } },
  { id: 'sent-twice', check: 'money', label: 'An invoice sent twice', plant: (c) => { const v = invoiceOf(c); return v ? withLog(c, [{ ...at('dup', 'dup', c.now - 60 * D), type: 'INVOICE_RECEIVED', invoice: { ...v, id: 'dup', date: v.date - D } } as KernelEvent]) : null; } },
  { id: 'booking-sum', check: 'money', label: 'A booking whose legs do not add up', plant: (c) => (c.booking ? { ...c, booking: { ...c.booking, d: { ...c.booking.d, totalInr: Math.round(c.booking.d.totalInr * 0.8) } } } : null) },
  { id: 'move-price', check: 'money', label: 'A recovery move at an old price', plant: (c) => (c.move ? { ...c, move: { ...c.move, plan: { ...c.move.plan, actions: c.move.plan.actions.map((a) => ({ ...a, costInr: Math.round(a.costInr * 0.7) })) } } } : null) },
  { id: 'over-card', check: 'contract', label: 'Base freight above the rate card', plant: (c, r) => { const v = invoiceOf(c); if (!v?.lines.some((l) => l.code === 'BASE')) return null; const up = 1.08 + r() * 0.3; const lines = v.lines.map((l) => (l.code === 'BASE' ? { ...l, amount: +(l.amount * up).toFixed(2) } : l)); const total = +lines.reduce((a, l) => a + l.amount, 0).toFixed(2); return paid(withInvoice(c, { ...v, lines, total }), v, total); } },
  { id: 'card-expired', check: 'contract', label: 'A rate card that had run out', plant: (c) => { const v = invoiceOf(c); if (!v) return null; const { once: _o, ...f } = c.facts!; return { ...c, facts: makeFacts({ ...f, events: f.events.map((e) => (e.type === 'RATECARD_PUBLISHED' && e.card.partyId === v.partyId ? { ...e, card: { ...e.card, validTo: e.card.validFrom + D } } : e)) }) }; } },
  { id: 'charge-not-agreed', check: 'contract', label: 'A charge the contract does not name', plant: (c) => { const v = invoiceOf(c); if (!v) return null; const lines = [...v.lines, { n: 90, code: 'OTHER' as const, description: 'Peak season surcharge', ref: v.lines[0].ref, amount: 1500 }]; const total = +lines.reduce((a, l) => a + l.amount, 0).toFixed(2); return paid(withInvoice(c, { ...v, lines, total }), v, total); } },
  { id: 'space-used', check: 'capacity', label: 'A carrier with no space left that week', plant: (c) => { const b = c.booking; const l = b?.d.legs[0]; const load = b?.events.find((e): e is Extract<KernelEvent, { type: 'LOAD_PLANNED' }> => e.type === 'LOAD_PLANNED' && e.load.id === b.d.loadId)?.load; if (!b || !l || !load) return null; const who = l.options[0].partyId; const rival = { ...load, id: 'rival', ref: 'LD-RIVAL', orderIds: [] }; return { ...c, booking: { ...b, events: [...b.events, { ...at('sp', '_a', c.now - D), type: 'ALLOCATION_SET', allocation: { id: 'sp', partyId: who, laneKey: `${l.mode}|${l.from}|${l.to}`, perWeek: 1, from: c.now - 60 * D, to: c.now + 60 * D } } as KernelEvent, { ...at('rv', 'rival', c.now - 2 * H), type: 'LOAD_PLANNED', load: rival } as KernelEvent, { ...at('rt', 'rival', c.now - H), type: 'TENDER_SENT', tender: { id: 'rt', loadId: 'rival', legSeq: l.legSeq, partyId: who, rank: 1, rate: 1, ccy: 'INR', rateInr: 1, expiresAt: c.now + 5 * H } } as KernelEvent] } }; } },
  { id: 'crew-used', check: 'capacity', label: 'A move whose crew or slot another plan has taken', plant: (c) => { const m = c.move; const s = m && m.ships.get(m.plan.actions[0].sid); if (!m || !s) return null; const a = m.plan.actions[0]; const ships = new Map(m.ships); for (let i = 0; i < 6; i++) ships.set(`x${i}`, { ...s, id: `x${i}`, mitigations: [{ kind: a.kind, legSeq: a.legSeq, at: c.now, id: `x${i}` }] }); return { ...c, move: { ...m, ships } }; } },
  { id: 'names-client', check: 'client', label: 'A message to a carrier that names the client', plant: (c) => { const e = effect(c, 'OUTREACH_DRAFTED'); return e ? withEffect(c, e, { chase: { ...e.chase, body: `${e.chase.body}\nOur client ${CLIENT[c.facts!.shipments.get(e.chase.shipmentId)!.plan.clientId].name} is waiting.` } }) : null; } },
  { id: 'to-client', check: 'client', label: 'A message addressed to a client as if to a carrier', plant: (c, r) => { const e = effect(c, 'OUTREACH_DRAFTED'); return e ? withEffect(c, e, { chase: { ...e.chase, partyId: pick(CLIENTS, r)!.id } }) : null; } },
  { id: 'time-not-on-record', check: 'record', label: 'A time no record gives', plant: (c, r) => { const e = effect(c, 'MILESTONE'); return e ? withEffect(c, e, { at: e.at - Math.round((1 + r() * 20) * 60) * 60_000 }) : null; } },
  { id: 'future-step', check: 'record', label: 'A step recorded as done that is still to come', plant: (c) => { const e = effect(c, 'MILESTONE'); return e ? withEffect(c, e, { at: c.now + 5 * H }) : null; } },
];
/** The approval follows the invoice as billed, as the first agent would have it. */
export const paid = (c: TrialCase, was: Invoice, total: number): TrialCase => ({ ...c, p: { ...c.p!, moneyInr: Math.round(((c.p!.moneyInr ?? 0) * total) / was.total * 100) / 100 }, effects: c.effects!.map((e) => (e.type === 'INVOICE_APPROVED' ? { ...e, amount: total } : e)) });

// ---------- the measurement ----------
export interface Rate {
  k: number;
  n: number;
  lo: number;
  hi: number;
}
export const rate = (k: number, n: number): Rate => ({ k, n, lo: n ? wilson(k, n)[0] : 0, hi: n ? wilson(k, n)[1] : 1 });
export interface TrialResult {
  /** planted faults the Checker flagged, for any reason */
  caught: Rate;
  /** untouched proposals it flagged */
  falseAlarms: Rate;
  byPlant: { id: string; check: CheckId; label: string; caught: Rate }[];
  /** what it said about untouched proposals, most common first */
  flagged: { action: string; check: CheckId; why: string }[];
}
/** Plants each kind of fault in up to `per` cases per workspace. A case the Checker flags untouched is left out of the
 *  planting, so a fault it would have flagged anyway never counts as caught. */
export function runTrial(seeds: number[], now: number, plants: Plant[] = PLANTS, per = 6): TrialResult {
  const tally = new Map(plants.map((p) => [p.id, { k: 0, n: 0 }]));
  const flagged: TrialResult['flagged'] = [];
  let clean = 0;
  for (const seed of seeds) {
    const cases = trialCases(trialWorld(seed, now));
    clean += cases.length;
    const quiet = cases.filter((c) => {
      const f = checkCase(c);
      if (f.length) flagged.push({ action: `${c.duty ?? c.what}: ${c.action}`, check: f[0].check, why: f[0].why });
      return !f.length;
    });
    for (const p of plants) {
      const r = rng(Number.parseInt(hash(`${p.id}:${seed}`).slice(0, 6), 36) >>> 0);
      const t = tally.get(p.id)!;
      let n = 0;
      // from a random place on, so that every sort of proposal gets its turn
      const from = Math.floor(r() * quiet.length);
      for (let i = 0; i < quiet.length && n < per; i++) {
        const bad = p.plant(quiet[(from + i) % quiet.length], r);
        if (!bad) continue;
        n++;
        t.n++;
        if (checkCase(bad).length) t.k++;
      }
    }
  }
  const all = [...tally.values()].reduce((a, x) => ({ k: a.k + x.k, n: a.n + x.n }), { k: 0, n: 0 });
  return { caught: rate(all.k, all.n), falseAlarms: rate(flagged.length, clean), byPlant: plants.map((p) => ({ id: p.id, check: p.check, label: p.label, caught: rate(tally.get(p.id)!.k, tally.get(p.id)!.n) })), flagged };
}
/** Two trials on different workspaces as one. */
export function addTrials(a: TrialResult, b: TrialResult): TrialResult {
  const sum = (x: Rate, y: Rate) => rate(x.k + y.k, x.n + y.n);
  return { caught: sum(a.caught, b.caught), falseAlarms: sum(a.falseAlarms, b.falseAlarms), byPlant: a.byPlant.map((p) => ({ ...p, caught: sum(p.caught, b.byPlant.find((q) => q.id === p.id)!.caught) })), flagged: [...a.flagged, ...b.flagged] };
}
