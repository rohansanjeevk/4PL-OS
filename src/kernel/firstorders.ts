// A new client's first ten orders, run in practice before anybody approves the setup (#1476). Each order of the client's
// own sheet goes through the usual steps: order, load, carrier, delivery, proof, invoice. Only what the setup gave is used
// (the records an approval would write), and the invoice comes from the same code that bills every other client
// (billing.ts, on the contract cost of audit.ts). Deliveries and proofs are simulated: on the planned day.
//
// An order that cannot go on says why, once for each reason, with the line of the client's file it should have come from,
// or that no file has it. Nothing is guessed to get past a stop, and nothing is written: the events live in this function.
import { conv, matchInvoices, projectAudit } from './audit';
import { mayCharge } from './setupcharge';
import { draftInvoice, projectBilling, revenueFor, type BillRow, type ClientInvoice, type ClientInvoiceState } from './billing';
import { orderPath, type PathStepId } from './orderpath';
import { projectOrders } from './orders';
import { fold } from './places';
import { project } from './projector';
import { APPROVED, planSetup, type SetupPlan } from './setupapply';
import { carrierOf, chargeOf, dayOf, openItems, orderKey, ordersIn, settled, stamp, type Crew, type Item, type OrderRow, type ShipRow, type Src } from './setupcrew';
import type { KernelEvent } from './types';

export const FIRST = 10;
export const STEPS = { order: 'Order', load: 'Load', carrier: 'Carrier', delivery: 'Delivery', proof: 'Proof', invoice: 'Invoice' } as const;
export type StepId = keyof typeof STEPS;
/** One reason an order cannot go on. The same reason on two orders has the same key. */
export interface Stop {
  key: string;
  step: StepId;
  what: string;
  /** the question that holds it, when the setup asks one */
  items: string[];
  /** the line of the client's file; absent when no file has it */
  src?: Src;
}
export interface FirstOrder {
  po: string;
  file: string;
  rows: number[];
  weightKg?: number;
  carrier?: string;
  route?: string;
  /** the steps it got through, each with what the setup gave for it */
  done: { step: StepId; text: string; at?: number }[];
  stops: Stop[];
  /** the invoice line, in rupees before tax; absent while something stops the order */
  bill?: { inr: number; how: string; freight: { amount: number; ccy: string; src?: Src }[] };
}
export interface FirstOrders {
  orders: FirstOrder[];
  /** what stopped them, the reason that stops most orders first */
  stops: (Stop & { orders: string[] })[];
  /** orders on the sheet beyond the first ten */
  more: number;
  invoice: ClientInvoice | null;
}

const H = 36e5;
const kgText = (n: number) => `${n.toLocaleString('en-IN')} kg`;
/** A truck or container size as it is compared: "40' HC", "40HC" and "40 ft high cube" are one. */
export function sizeKey(s: string): string {
  return s.toLowerCase().replace(/['’′]/g, ' ft ').replace(/high[\s-]?cube|\bhq\b/g, 'hc').replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').replace(/[^a-z0-9.]+/g, ' ').split(' ').filter((w) => w && !/^(?:ft|feet|foot|truck|trailer|lorry|vehicle|container|cntr|box|body|gp|dv|dc|std|standard|dry|general|purpose|x|one)$/.test(w)).map((w) => (/^(?:mt|ton|tons|tonne|tonnes)$/.test(w) ? 't' : w)).sort().join(' ');
}
/** The one price among a card's sizes that a trip's size means; undefined when none does, or more than one may. */
function priceFor(base: Record<string, number>, size: string | undefined): string | undefined {
  const keys = Object.keys(base);
  if (!size) return keys.length === 1 ? keys[0] : undefined;
  const want = sizeKey(size);
  const same = keys.filter((k) => sizeKey(k) === want);
  if (same.length === 1) return same[0];
  if (keys.length === 1 && keys[0] === '*') return '*';
  // "19 ft" on the shipment and "19 ft closed" on the sheet, where the sheet has one of 19 ft; a high cube is never taken for a plain box
  const part = (a: string, b: string) => { const [x, y] = [a.split(' '), b.split(' ')]; return x.every((w) => y.includes(w)); };
  const near = keys.filter((k) => { const have = sizeKey(k); return /\d/.test(want) && /\d/.test(have) && (part(want, have) || part(have, want)) && /\bhc\b/.test(want) === /\bhc\b/.test(have); });
  return near.length === 1 ? near[0] : undefined;
}

export function firstOrders(c: Crew, given: SetupPlan, now: number, limit = FIRST): FirstOrders {
  // with no name for the client nothing can be billed, and what else would stop an order is still worth knowing
  const named = !!given.client;
  const plan = named ? given : planSetup(c, new Set(APPROVED), { now, versions: { get: () => undefined }, standIn: 'Client to be named' });
  const open = openItems(c);
  const byPo = new Map<string, OrderRow[]>();
  for (const o of c.orders) if (o.po) byPo.set(orderKey(o.po), [...(byPo.get(orderKey(o.po)) ?? []), o]);
  const known = new Set(byPo.keys());
  const trips = new Map<string, ShipRow[]>();
  for (const s of [...c.shipments, ...c.dropped]) for (const k of s.order ? ordersIn(s.order, known) : []) trips.set(k, [...(trips.get(k) ?? []), s]);
  const rowOf = (x: { file: string; row: number }, passage: string): Src => ({ file: x.file, where: `row ${x.row}`, passage, by: 'rules' });
  /** the open questions about how a file of a kind is read: until they are answered its rows are not there */
  const about = (kind: 'rates' | 'shipments' | 'orders') => {
    const files = c.files.filter((f) => f.kind === kind || (f.kind === 'unknown' && !/out of date|draft/.test(f.why))).map((f) => f.name);
    const mine = open.filter((i) => i.section === 'files' && /^(?:kind|col|find|currency|basis|valid|ccy|what|fill|date|mixed|unit|planned):/.test(i.id) && files.some((f) => i.id.includes(f)));
    const kinds = c.files.filter((f) => f.kind === kind).map((f) => f.name);
    const sure = mine.filter((i) => kinds.some((f) => i.id.includes(f)));
    return sure.length ? sure : mine;
  };
  const srcOf = (i: Item | undefined) => i?.options.flatMap((o) => o.src).find((s) => s.passage);
  const charge = chargeOf(c);
  const starts = plan.clientRates.length ? Math.min(...plan.clientRates.map((r) => r.validFrom)) : 0;

  const sizesSeen = new Set([...c.rates.values()].map((r) => sizeKey(r.equipment)).filter(Boolean));
  const events: KernelEvent[] = [];
  const at0 = Math.min(now, ...plan.cards.map((x) => x.validFrom), starts);
  const say = (id: string, at: number) => ({ id, aggregateId: id, shipmentId: id, occurredAt: at, recordedAt: at, source: 'sim' as const, actor: 'practice' });
  for (const card of plan.cards) events.push({ ...say(`card:${card.id}:${card.version}`, at0), type: 'RATECARD_PUBLISHED', card } as KernelEvent);
  for (const rate of plan.clientRates) events.push({ ...say(`rate:${rate.id}`, at0), type: 'CLIENT_RATE_SET', rate } as KernelEvent);

  const orders: FirstOrder[] = [];
  const moved = new Map<string, FirstOrder>(); // shipment id -> its order
  let last = now;
  for (const [key, rows] of [...byPo].slice(0, limit)) {
    const o = rows[0];
    const f: FirstOrder = { po: o.po, file: o.file, rows: rows.map((r) => r.row), done: [], stops: [] };
    orders.push(f);
    const stop = (step: StepId, key1: string, what: string, items: (Item | undefined)[] = [], src?: Src) => {
      if (!f.stops.some((x) => x.key === key1)) f.stops.push({ key: key1, step, what, items: items.flatMap((i) => (i ? [i.id] : [])), ...(src ? { src } : {}) });
    };
    const ask = (id: string) => c.items.find((i) => i.id === id && i.ask && !settled(i));

    // ---- the order itself
    if (!named) stop('order', 'client', 'The client’s name is not settled', [ask('client:name')], srcOf(ask('client:name')));
    const off = (trips.get(key) ?? []).length > 0 && trips.get(key)!.every((s) => s.off); // a cancelled trip needs no other reason
    const held = off ? undefined : rows.find((r) => r.ask);
    if (held) stop('order', `order:${key}`, `Order ${o.po}: ${held.ask}`, [ask(`rows:${held.file}`), ask(`fill:${held.file}`)], rowOf(held, held.po));
    const weights = rows.map((r) => r.weightKg);
    const kg = weights.every((w) => w != null) ? +weights.reduce<number>((a, w) => a + w!, 0).toFixed(3) : undefined;
    if (kg) f.weightKg = kg;
    if (!held && named) f.done.push({ step: 'order', text: [o.po, kg ? kgText(kg) : 'weight not given', rows.length > 1 ? `${rows.length} lines` : ''].filter(Boolean).join(', ') });

    // ---- the load: the trip in the shipment file that carries it
    const all = trips.get(key) ?? [];
    const run = all.filter((s) => !s.off);
    if (!run.length) {
      if (all.length) stop('load', `off:${key}`, `Its trip ${all[0].ref || `on row ${all[0].row}`} is marked cancelled`, [], rowOf(all[0], `${all[0].ref} · ${all[0].order}`));
      else {
        const q = about('shipments');
        const linked = [...c.shipments, ...c.dropped].some((s) => s.order);
        stop('load', q.length ? 'trips' : linked ? `trip:${key}` : 'trips', q.length ? 'The shipment file is not read yet' : linked ? `No row of the shipment file carries order ${o.po}` : c.shipments.length ? 'The shipment file does not say which order each trip carries' : 'There is no shipment file, so no order has a trip', q, srcOf(q[0]));
      }
    }
    const charged = 'charge' in charge ? charge : null;
    if (run.length > 1 && charged?.charge.fee != null) stop('invoice', `split:${key}`, `It moves on ${run.length} trips, and the fixed amount may be for the order or for each trip`, [], rowOf(run[1], run[1].ref));
    for (const s of run) {
      const name = s.ref || `row ${s.row}`;
      const line = rowOf(s, [s.ref, s.order, s.carrier, `${s.from} to ${s.to}`, s.depart, s.arrive].filter(Boolean).join(' · '));
      if (s.ask) stop('load', `ship:${fold(name)}`, `Shipment ${name}: ${s.ask}`, [ask(`rows:${s.file}`)], line);
      const shared = ordersIn(s.order!, known);
      if (shared.length > 1) stop('load', `shared:${fold(name)}`, `Trip ${name} carries ${shared.length} orders, and no file says how its price is shared`, [], line);
      if (o.to && s.to && fold(o.to) !== fold(s.to) && c.shipments.some((x) => fold(x.to) === fold(o.to))) stop('load', `to:${key}`, `The order goes to ${o.to} and its trip to ${s.to}`, [], line);
      const units = s.units ?? o.units ?? 1;
      if (s.units && o.units && s.units !== o.units) stop('load', `units:${key}`, `The order sheet says ${o.units} trucks and the shipment file ${s.units}`, [], line);
      const size = s.equipment ?? o.equipment;
      const when = stamp(s.depart ?? s.planned ?? s.departed ?? s.arrive, 12);
      if (!Number.isFinite(when)) {
        const q = about('shipments');
        stop('load', q.length ? 'dates' : `date:${fold(name)}`, q.length ? 'The dates of the shipment file are not read yet' : `Shipment ${name} has no day it leaves`, q, srcOf(q[0]) ?? line);
      }
      f.carrier = s.carrier;
      f.route = `${s.from} to ${s.to}`;
      if (!s.ask) f.done.push({ step: 'load', text: `${units > 1 ? `${units} × ` : ''}${size || 'one load'} on ${name}`, ...(Number.isFinite(when) ? { at: when } : {}) });

      // ---- the carrier, and the price it has on this lane that day
      const partyId = s.carrier ? plan.ids.party(s.carrier) : undefined;
      const [from, to] = [plan.ids.place(s.from, s.mode), plan.ids.place(s.to, s.mode)];
      const ck = carrierOf(c, s.carrier);
      if (!s.carrier) stop('carrier', `nocarrier:${fold(name)}`, `Shipment ${name} names no carrier`, about('shipments'), line);
      else if (!partyId) {
        const q = open.filter((i) => i.id === `carrier:${ck}` || (i.id.startsWith('same:') && i.id.slice(5).split('|').includes(ck)));
        stop('carrier', `carrier:${ck}`, `Who “${s.carrier}” is, is still a question`, q, srcOf(q[0]) ?? line);
      }
      for (const [text, id] of [[s.from, from], [s.to, to]] as const) if (!id) {
        const own = open.filter((i) => i.id.startsWith('place:') && fold(i.label) === fold(text));
        // while nobody has said how the carrier moves freight, a port cannot be told from a town
        const q = own.length || s.mode ? own : open.filter((i) => i.id === `carrier:${ck}`);
        stop('carrier', `place:${fold(text)}`, text ? `Where “${text}” is, is still a question` : `Shipment ${name} does not say where it ${text === s.from ? 'starts' : 'ends'}`, q, srcOf(q[0]) ?? line);
      }
      const onLane = plan.cards.filter((x) => x.partyId === partyId && x.from === from && x.to === to);
      const cards = onLane.filter((x) => x.validFrom <= when && when <= x.validTo);
      // a sheet that prices by size leaves a trip with no size open, even where this carrier has one price
      const bySize = !size && sizesSeen.size > 1;
      const card = cards.find((x) => priceFor(x.base, size) != null && !(bySize && priceFor(x.base, size) !== '*'));
      const base = card && priceFor(card.base, size);
      const lane = `${s.carrier}, ${s.from} to ${s.to}`;
      const same = (r: { carrier: string; from: string; to: string }) => carrierOf(c, r.carrier) === ck && (plan.ids.place(r.from, s.mode) ?? fold(r.from)) === (from ?? fold(s.from)) && (plan.ids.place(r.to, s.mode) ?? fold(r.to)) === (to ?? fold(s.to));
      if (partyId && from && to && Number.isFinite(when) && !card) {
        // a price that a question holds; a price the sheet leaves empty; a price for other days or another size; or none at all
        const mine = open.filter((i) => i.id.startsWith('rate:') && i.options.some((x) => { const r = c.rates.get(`${i.id}|${x.id}`); return r && same(r) && (r.equipment === '*' || !size || priceFor({ [r.equipment]: 1 }, size) != null); }));
        const waits = mine.filter((i) => !i.sure);
        const none = c.unpriced.find((u) => same(u) && (!size || u.equipment === '*' || sizeKey(u.equipment) === sizeKey(size)));
        const q = about('rates');
        const old = [...onLane].filter((x) => priceFor(x.base, size) != null && !(when >= x.validFrom && when <= x.validTo)).sort((a, b) => Math.abs(a.validFrom - when) - Math.abs(b.validFrom - when))[0];
        const file = (x: { source?: string; passages?: { text: string }[] }): Src => ({ file: (x.source ?? '').replace(/^Client setup: /, ''), where: 'its row', passage: x.passages?.[0]?.text ?? '', by: 'rules' });
        const saysNone = c.files.flatMap((x) => x.problems.filter((p) => /^no price for/.test(p.msg) && [s.to, s.carrier.split(' ')[0]].every((w) => fold(p.msg).includes(fold(w)))).map((p) => ({ file: x.name, where: p.where, passage: p.msg, by: 'rules' as const })))[0];
        if (waits.length) stop('carrier', `rate:${waits[0].id}`, `The price of ${lane} is still a question`, waits, srcOf(waits[0]));
        else if (old) stop('carrier', `period:${old.id}`, `The price of ${lane} holds from ${dayOf(old.validFrom)} to ${dayOf(old.validTo)}, not on ${dayOf(when)}`, mine, file(old));
        else if (none || saysNone) stop('carrier', `noprice:${ck}|${fold(s.from)}|${fold(s.to)}|${sizeKey(size ?? '')}`, `The rate sheet names ${lane}${size ? `, ${size},` : ''} and gives no price`, [ask(`noprice:${none?.file}`)], saysNone ?? (none ? { file: none.file, where: 'its row', passage: `${none.carrier}, ${none.from} to ${none.to}`, by: 'rules' } : undefined));
        else if (onLane.length) stop('carrier', `size:${onLane[0].id}|${sizeKey(size ?? '')}`, size ? `There is a price for ${lane}, but not for ${size}` : `The price of ${lane} depends on the size, and no file gives the size of this trip`, [], size ? file(onLane[0]) : line);
        else if (q.length) stop('carrier', 'rates', 'The rate sheet is not read yet', q, srcOf(q[0]));
        else stop('carrier', `norate:${ck}|${fold(s.from)}|${fold(s.to)}`, `No file has a price for ${lane}`, []);
      }
      if (card && base != null && card.basis === 'kg') {
        if (kg == null) stop('invoice', `weight:${key}`, `The price is by the kilo, and order ${o.po} has no weight that can be used`, [...about('orders')], rowOf(o, o.po));
        else if (s.weightKg && Math.abs(s.weightKg - kg) > Math.max(1, kg * 0.005)) stop('invoice', `weights:${key}`, `The price is by the kilo: the order sheet says ${kgText(kg)} and the shipment file ${kgText(s.weightKg)}`, [], line);
        if (run.length > 1) stop('invoice', `kilos:${key}`, 'The price is by the kilo, and the order is split over several trips', [], line);
      }

      // ---- the client's bill
      if (!charged) {
        const w = 'waits' in charge ? charge.waits : [];
        const why = /[“](.+?)[”]/.exec(w[0]?.ask?.why ?? '')?.[1];
        const from1 = c.files.find((x) => w[0]?.ask?.why.startsWith(x.name))?.name;
        stop('invoice', 'charge', 'What the client pays on top of the carrier’s price is not settled', w, srcOf(w[0]) ?? (why && from1 ? { file: from1, where: '', passage: why, by: 'rules' } : undefined));
      } else if (Number.isFinite(when) && starts > when) stop('invoice', 'starts', `The agreement starts on ${dayOf(starts)}, after this trip`, [], srcOf(c.items.find((i) => i.id === 'term:startAt')));
      if (f.stops.length || !card || base == null || !plan.client || !partyId || !from || !to) continue;

      f.done.push({ step: 'carrier', text: `${s.carrier}, ${f.route}`, at: when });
      const reach = Math.max(when + H, stamp(s.arrive, 18) || when + 24 * H);
      const id = `practice:${key}:${s.row}`;
      const mode = s.mode ?? card.mode;
      const codes = mode === 'road' ? (['PICKED_UP', 'DELIVERED'] as const) : (['DEPARTED', 'DELIVERED'] as const);
      const created = Math.min(now, when);
      events.push(
        { ...say(`o:${id}`, created), type: 'ORDER_CREATED', order: { id: `o:${id}`, ref: o.po, clientId: plan.client.id, origin: from, destination: to, readyAt: when, requiredAt: reach, incoterm: '', lines: [], weightKg: kg ?? 0, volumeCbm: 0 } } as unknown as KernelEvent,
        { ...say(`l:${id}`, created + 1), type: 'LOAD_PLANNED', load: { id: `l:${id}`, ref: name, clientId: plan.client.id, orderIds: [`o:${id}`], laneId: '', equipment: { mode, type: base, count: units, utilVol: 0, utilWt: 0, label: `${units} × ${base}` }, startAt: when, simulated: true, autopilot: false } } as unknown as KernelEvent,
        { ...say(id, created + 2), type: 'SHIPMENT_CREATED', plan: { ref: name, clientId: plan.client.id, origin: from, destination: to, incoterm: '', refs: { PO: o.po }, weightKg: kg ?? 0, pieces: 0, legs: [{ seq: 1, mode, partyId, from, to, details: { equipment: base }, milestones: [{ code: codes[0], plannedAt: when, locationId: from }, { code: codes[1], plannedAt: reach, locationId: to }] }] } } as unknown as KernelEvent,
        { ...say(`l:${id}`, created + 3), id: `b:${id}`, type: 'LOAD_BOOKED', loadId: `l:${id}`, bookedShipmentId: id } as unknown as KernelEvent,
        ...([[codes[0], when, from], [codes[1], reach, to]] as const).map(([code, at, locationId]) => ({ ...say(`${id}:${code}`, at), aggregateId: id, shipmentId: id, type: 'MILESTONE', classifier: 'ACT', code, legSeq: 1, at, locationId }) as unknown as KernelEvent),
        { ...say(`${id}:POD`, reach + H), aggregateId: id, shipmentId: id, type: 'POD_UPLOADED', legSeq: 1 } as unknown as KernelEvent,
      );
      last = Math.max(last, reach + 2 * H);
      moved.set(id, f);
    }
  }

  // ---- delivered, proved and billed by the OS's own code
  const ships = project(events, last);
  const book = projectOrders(events, ships, last);
  const audit = matchInvoices(projectAudit(events, ships, book.loads), { party: (id) => plan.parties.find((p) => p.id === id) });
  const bill = projectBilling(events);
  /** whether an order got through a step, as every screen of the OS reads it (orderpath.ts) */
  const passed = (r: BillRow, step: PathStepId, invoices: ClientInvoice[] = []) => {
    const order = book.orders.get(`o:${r.s.id}`);
    const at = order && orderPath({ order, load: book.loads.get(`l:${r.s.id}`), shipment: r.s, bill: r, invoices: invoices.map((i) => ({ ...i, status: 'draft' as const, draftedAt: last, credits: [] }) as unknown as ClientInvoiceState), receivables: [], events }).steps.find((s) => s.id === step);
    return at?.done ? { at: at.at } : null;
  };
  const rows: BillRow[] = [...ships.values()].map((s) => {
    const cost = (seq: number) => { const x = audit.contractFor(s.id, seq); return x.source === 'none' ? null : x.expected.reduce((a, e) => a + conv(e.amount, e.ccy, 'INR'), 0); };
    const revenue = revenueFor(s, bill.rates, cost);
    return { s, revenue, revenueInr: revenue?.complete ? revenue.inr : null, costInr: null, marginInr: null };
  });
  for (const r of rows) {
    const f = moved.get(r.s.id)!;
    if (f.stops.length) continue;
    for (const [step, id, text] of [['delivery', 'delivered', 'on the planned day, simulated'], ['proof', 'proof', 'simulated']] as const) { const p = passed(r, id); if (p) f.done.push({ step, text, ...p }); }
    if (r.revenueInr == null || !passed(r, 'priced')) { f.stops.push({ key: `bill:${r.revenue?.missing[0] ?? ''}`, step: 'invoice', what: r.revenue?.missing[0] ?? 'No client rate covers it', items: [] }); continue; }
    const freight = audit.contractFor(r.s.id, 1);
    const had = f.bill;
    f.bill = { inr: Math.round(((had?.inr ?? 0) + r.revenueInr) * 100) / 100, how: [had?.how, r.revenue!.lines.map((l) => l.how).join('; ')].filter(Boolean).join('; '), freight: [...(had?.freight ?? []), ...freight.expected.map((e) => ({ amount: e.amount, ccy: e.ccy, src: { file: (plan.cards.find((x) => x.id === freight.card?.id && x.version === freight.card.version)?.source ?? '').replace(/^Client setup: /, ''), where: 'its row', passage: e.why, by: 'rules' as const } }))] };
    f.done.push({ step: 'invoice', text: f.bill.how });
  }
  for (const f of orders) if (f.stops.length) delete f.bill;
  const billed = rows.filter((r) => moved.get(r.s.id)!.bill);
  const invoice = plan.client && billed.length ? draftInvoice(billed, plan.client.id, 0, last + 1, 0, 1, 'practice', [], undefined, undefined, { requireProof: true }) : null;
  // a bill counts only when the order is on the invoice, with its proof
  for (const r of billed) if (!invoice || !passed(r, 'draft', [invoice])) { const f = moved.get(r.s.id)!; delete f.bill; f.stops.push({ key: 'invoice', step: 'invoice', what: 'It did not reach the practice invoice', items: [] }); }

  const stops = new Map<string, FirstOrders['stops'][number]>();
  for (const f of orders) for (const s of f.stops) { const had = stops.get(s.key); if (had) had.orders.push(f.po); else stops.set(s.key, { ...s, orders: [f.po] }); }
  return { orders, stops: [...stops.values()].sort((a, b) => b.orders.length - a.orders.length), more: Math.max(0, byPo.size - limit), invoice };
}

/** Questions to put first, because an order waits on them; one entry for all that one answer settles. */
export interface AskFirst {
  key: string;
  /** the questions of the setup that hold it; none when no question fits and the line itself is wrong or missing */
  items: Item[];
  stops: Stop[];
  /** the orders that wait on it */
  orders: string[];
}
export interface Asked {
  first: AskFirst[];
  /** questions about a price in the files that nothing used: no order waits on them, and the bill may be short without them */
  mayChange: Item[];
  later: Item[];
  /** how many of `first` have to be answered before one order can be billed; 0 when one already is, null when none can be */
  before: number | null;
}
/** The open questions in the order they are worth asking: what a first bill waits on, starting with what the client is
 *  charged, then the rest. None is dropped. */
export function askFirst(c: Crew, r: FirstOrders): Asked {
  const byId = new Map(openItems(c).map((i) => [i.id, i]));
  const groups: (AskFirst & { ids: Set<string> })[] = [];
  for (const s of r.stops) {
    const items = s.items.flatMap((id) => byId.get(id) ?? []);
    // the same passage doubting two prices, or one question over several rows, is answered once
    const ids = items.length ? items.map((i) => (i.id.startsWith('rate:') && i.ask ? `rate:${i.ask.why}` : i.id)) : [s.key];
    const had = groups.find((g) => ids.some((x) => g.ids.has(x)));
    if (!had) { groups.push({ key: s.key, items: [...items], stops: [s], orders: [...s.orders], ids: new Set(ids) }); continue; }
    had.stops.push(s);
    for (const x of ids) had.ids.add(x);
    for (const i of items) if (!had.items.includes(i)) had.items.push(i);
    for (const o of s.orders) if (!had.orders.includes(o)) had.orders.push(o);
  }
  const charge = (g: AskFirst) => (g.key === 'charge' ? 0 : 1);
  groups.sort((a, b) => charge(a) - charge(b) || b.orders.length - a.orders.length);
  const needs = r.orders.map((o) => (o.stops.some((s) => s.key.startsWith('off:')) ? Infinity : groups.filter((g) => g.orders.includes(o.po)).length));
  const used = new Set(groups.flatMap((g) => g.items.map((i) => i.id)));
  const rest = [...byId.values()].filter((i) => !used.has(i.id));
  const money = (i: Item) => (i.section === 'left' || i.section === 'handling') && i.options.some((o) => o.src.some((x) => mayCharge(x.passage)));
  const best = needs.length ? Math.min(...needs) : Infinity;
  return { first: groups.map(({ ids: _, ...g }) => g), mayChange: rest.filter(money), later: rest.filter((i) => !money(i)), before: Number.isFinite(best) ? best : null };
}
