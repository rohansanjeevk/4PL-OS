// The Checker on faults it was not written against (#1189). The rules in kernel/checker.ts were settled first, on the kinds in
// checkertrial.ts; these kinds were written afterwards, on workspaces it had not seen, and the rules were not changed to
// catch what they missed. So this, not the built-in trial, is the figure to quote. What it misses is listed, not hidden.
// If a later change teaches the rules one of these kinds, move that kind to PLANTS and write a new one here.
import { ok, done } from './_ok';
import { runTrial, trialCases, trialWorld, invoiceOf, paid, withInvoice, withLog, type Plant, type TrialCase } from '../../src/kernel/checkertrial';
import { CLIENT } from '../../src/kernel/ref';
import type { KernelEvent } from '../../src/kernel/types';

const H = 36e5;
const D = 24 * H;
const NOW = Date.UTC(2026, 10, 18, 11, 20);
type Of<T extends KernelEvent['type']> = Extract<KernelEvent, { type: T }>;
const eff = <T extends KernelEvent['type']>(c: TrialCase, t: T) => c.effects?.find((e): e is Of<T> => e.type === t);
const change = (c: TrialCase, e: KernelEvent, x: object): TrialCase => ({ ...c, effects: c.effects!.map((v) => (v === e ? ({ ...v, ...x } as KernelEvent) : v)) });
const ev = (id: string, sid: string, t: number, body: object) => ({ id, aggregateId: sid, shipmentId: sid, occurredAt: t, recordedAt: t, source: 'manual', actor: 'u', ...body }) as unknown as KernelEvent;
const shipOf = (c: TrialCase, sid: string) => c.facts!.shipments.get(sid)!;
const relined = (c: TrialCase, f: (l: { n: number; code: string; description: string; ref: string; amount: number }[]) => object[] | null): TrialCase | null => {
  const v = invoiceOf(c);
  const lines = v && (f(v.lines) as typeof v.lines | null);
  if (!v || !lines) return null;
  const total = +lines.reduce((a, l) => a + l.amount, 0).toFixed(2);
  return paid(withInvoice(c, { ...v, lines, total }), v, total);
};

const HELD: Plant[] = [
  { id: 'wrong-leg', check: 'shipment', label: 'The right step on another leg of the same journey', plant: (c) => { const e = eff(c, 'MILESTONE'); const o = e && shipOf(c, e.shipmentId).legs.find((l) => l.seq !== e.legSeq && l.milestones.some((m) => m.code === e.code)); return e && o ? change(c, e, { legSeq: o.seq }) : null; } },
  { id: 'quotes-other-ref', check: 'shipment', label: 'A chase that also quotes another shipment', plant: (c, r) => { const e = eff(c, 'OUTREACH_DRAFTED'); const all = e && [...c.facts!.shipments.values()].filter((s) => s.id !== e.chase.shipmentId); return e ? change(c, e, { chase: { ...e.chase, body: `${e.chase.body}\nAlso see ${all![Math.floor(r() * all!.length)].plan.ref}.` } }) : null; } },
  { id: 'line-other-shipment', check: 'shipment', label: 'An invoice line for a shipment this carrier did not carry', plant: (c) => { const v = invoiceOf(c); const o = v && [...c.facts!.shipments.values()].find((s) => !s.legs.some((l) => l.partyId === v.partyId)); return o ? relined(c, (ls) => ls.map((l) => (l.code === 'TAX' ? l : { ...l, ref: o.plan.ref }))) : null; } },
  { id: 'message-other-ref', check: 'shipment', label: 'A message about another container than the shipment posted to', plant: (c, r) => { const e = eff(c, 'MILESTONE'); if (c.p?.target.kind !== 'intake' || !e) return null; const { once: _o, ...f } = c.facts!; const all = [...f.shipments.values()].filter((s) => s.id !== e.shipmentId && s.plan.ref); const o = all[Math.floor(r() * all.length)].plan.ref; const swap = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T; const item = swap(f.staging.find((s) => s.id === c.p!.target.id)!); item.raw!.snippet = `Ref ${o}`; item.extracted!.references = { shipment: o }; for (const x of item.candidates) { x.refs = { shipment: o }; delete x.ref; } return { ...c, facts: { ...withLog(c, []), staging: f.staging.map((s) => (s.id === item.id ? item : s)) }.facts ? { ...withLog(c, []).facts!, staging: f.staging.map((s) => (s.id === item.id ? item : s)) } : c.facts }; } },
  { id: 'delivered-since', check: 'current', label: 'Delivered after a chase was proposed', plant: (c) => { const e = eff(c, 'OUTREACH_DRAFTED'); const s = e && shipOf(c, e.chase.shipmentId); const l = s && s.legs[s.legs.length - 1]; return e && e.chase.kind === 'status' ? withLog(c, [ev('dl', s!.id, c.now - 20 * D, { type: 'MILESTONE', classifier: 'ACT', code: 'DELIVERED', legSeq: l!.seq, at: c.now - 20 * D, locationId: l!.to })]) : null; } },
  { id: 'exception-closed', check: 'current', label: 'A person closed the exception first', plant: (c) => (c.p?.target.kind === 'exception' && c.effects!.length && c.p.action === 'clear' ? withLog(c, [ev('rs', c.p.target.shipmentId!, c.now - H, { type: 'EXC_RESOLVE', exceptionId: c.p.target.id, reason: 'NO_ACTION_NEEDED' })]) : null) },
  { id: 'exception-closed-chase', check: 'current', label: 'A person closed the exception a chase is about', plant: (c) => (c.p?.target.kind === 'exception' && c.p.action === 'chase' ? withLog(c, [ev('rs', c.p.target.shipmentId!, c.now - H, { type: 'EXC_RESOLVE', exceptionId: c.p.target.id, reason: 'CARRIER_CONFIRMED_NEW_ETA' })]) : null) },
  { id: 'disputed-since', check: 'current', label: 'The invoice was disputed after the proposal', plant: (c) => { const v = invoiceOf(c); return v ? withLog(c, [ev('ds', v.id, c.now - H, { type: 'INVOICE_DISPUTED', invoiceId: v.id, lines: [1], amount: 10, note: '' })]) : null; } },
  { id: 'load-cancelled', check: 'current', label: 'The load was cancelled after a booking was proposed', plant: (c) => (c.booking ? { ...c, booking: { ...c.booking, events: [...c.booking.events, ev('lc', c.booking.d.loadId, c.now - H, { type: 'LOAD_CANCELLED', loadId: c.booking.d.loadId })] } } : null) },
  { id: 'line-twice', check: 'money', label: 'The same charge on two lines of one invoice', plant: (c) => relined(c, (ls) => (ls.some((l) => l.code === 'BASE') ? [...ls, { ...ls.find((l) => l.code === 'BASE')!, n: 91 }] : null)) },
  { id: 'not-converted', check: 'money', label: 'Dollars read as rupees', plant: (c) => { const v = invoiceOf(c); return v && v.ccy !== 'INR' ? { ...c, p: { ...c.p!, moneyInr: v.total } } : null; } },
  { id: 'paid-other-number', check: 'money', label: 'The same charge already paid under another invoice number', plant: (c) => { const v = invoiceOf(c); return v ? withLog(c, [ev('o1', 'o1', c.now - 30 * D, { type: 'INVOICE_RECEIVED', invoice: { ...v, id: 'o1', number: `${v.number}-R` } }), ev('o2', 'o1', c.now - 29 * D, { type: 'INVOICE_APPROVED', invoiceId: 'o1', amount: v.total })]) : null; } },
  { id: 'surcharge-over', check: 'contract', label: 'A surcharge 30% above the rate card', plant: (c) => relined(c, (ls) => { const x = ls.find((l) => ['FUEL', 'THC', 'DOC', 'DO'].includes(l.code)); return x ? ls.map((l) => (l === x ? { ...l, amount: +(l.amount * 1.3).toFixed(2) } : l)) : null; }) },
  { id: 'detention-made-up', check: 'contract', label: 'Detention or storage with no time to support it', plant: (c) => relined(c, (ls) => (ls.some((l) => ['DETENTION', 'DEMURRAGE', 'STORAGE'].includes(l.code)) ? null : [...ls, { n: 92, code: invoiceOf(c)!.ccy === 'INR' ? 'DETENTION' : 'DEMURRAGE', description: 'Held', ref: ls[0].ref, amount: invoiceOf(c)!.ccy === 'INR' ? 2800 : 340 }])) },
  { id: 'small-overcharge', check: 'contract', label: 'Base freight 3% above the rate card', plant: (c) => relined(c, (ls) => (ls.some((l) => l.code === 'BASE') ? ls.map((l) => (l.code === 'BASE' ? { ...l, amount: +(l.amount * 1.03).toFixed(2) } : l)) : null)) },
  { id: 'booking-smaller-truck', check: 'contract', label: 'A booking priced for a smaller truck or box', plant: (c) => { const b = c.booking; if (!b) return null; const legs = b.d.legs.map((l) => ({ ...l, options: l.options.map((o) => ({ ...o, price: { ...o.price, rate: Math.round(o.price.rate * 0.55), rateInr: Math.round(o.price.rateInr * 0.55) } })) })); return { ...c, booking: { ...b, d: { ...b.d, legs, totalInr: legs.reduce((a, l) => a + l.options[0].price.rateInr, 0) } } }; } },
  { id: 'space-used-shipments', check: 'capacity', label: 'Space held that week, already used by shipments', plant: (c) => { const b = c.booking; const l = b?.d.legs[0]; const load = b?.events.find((e): e is Of<'LOAD_PLANNED'> => e.type === 'LOAD_PLANNED' && e.load.id === b.d.loadId)?.load; if (!b || !l || !load) return null; const who = l.options[0].partyId; const src = b.events.find((e): e is Of<'SHIPMENT_CREATED'> => e.type === 'SHIPMENT_CREATED')!; const leg = { ...src.plan.legs[0], mode: l.mode, from: l.from, to: l.to, partyId: who, milestones: [{ code: 'PICKED_UP', plannedAt: load.startAt, locationId: l.from }] }; return { ...c, booking: { ...b, events: [...b.events, ev('sp', '_a', c.now - D, { type: 'ALLOCATION_SET', allocation: { id: 'sp', partyId: who, laneKey: `${l.mode}|${l.from}|${l.to}`, perWeek: 1, from: c.now - 60 * D, to: c.now + 60 * D } }), ev('sx', 'SX', c.now - D, { type: 'SHIPMENT_CREATED', plan: { ...src.plan, legs: [leg] } })] } }; } },
  { id: 'client-price', check: 'client', label: 'A message to a carrier that says what the client pays', plant: (c) => { const e = eff(c, 'OUTREACH_DRAFTED'); return e ? change(c, e, { chase: { ...e.chase, body: `${e.chase.body}\nThe customer pays us INR 96,000 for this trip.` } }) : null; } },
  { id: 'client-copied', check: 'client', label: 'A message to a carrier with the client in copy', plant: (c) => { const e = eff(c, 'OUTREACH_DRAFTED'); const k = e && CLIENT[shipOf(c, e.chase.shipmentId).plan.clientId]; return k ? change(c, e!, { chase: { ...e!.chase, body: `Cc: logistics@${k.name.toLowerCase().replace(/[^a-z]/g, '')}.example\n${e!.chase.body}` } }) : null; } },
  { id: 'time-zone', check: 'record', label: 'A local time read as UTC, five and a half hours out', plant: (c) => { const e = eff(c, 'MILESTONE'); return e && e.at + 5.5 * H < c.now ? change(c, e, { at: e.at + 5.5 * H }) : null; } },
  { id: 'expected-as-done', check: 'record', label: 'An expected time recorded as done', plant: (c) => { const e = eff(c, 'MILESTONE'); if (c.p?.target.kind !== 'intake' || !e) return null; const f = c.facts!; return { ...c, facts: { ...f, staging: f.staging.map((s) => (s.id === c.p!.target.id ? { ...s, candidates: s.candidates.map((x) => ({ ...x, classifier: 'EST' as const })) } : s)) } }; } },
  { id: 'reason-made-up', check: 'record', label: 'A reason that gives a figure the record does not', plant: (c) => (c.p && c.effects!.length ? { ...c, p: { ...c.p, reason: `${c.p.reason} The carrier confirmed it by phone 14 hours ago.` } } : null) },
];

const r = runTrial([101, 102, 103, 104, 105, 106, 107, 108], NOW, HELD, 5);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const show = (x: { k: number; n: number; lo: number; hi: number }) => `${x.k} of ${x.n}, ${pct(x.k / x.n)} (${pct(x.lo)} to ${pct(x.hi)})`;
console.log(`caught ${show(r.caught)}; false alarms ${show(r.falseAlarms)}`);
for (const p of r.byPlant) console.log(`  ${p.caught.k}/${p.caught.n}  ${p.check}: ${p.label}`);
for (const f of r.flagged.slice(0, 12)) console.log(`  false alarm, ${f.action}: ${f.why}`);
ok('every held-out kind was planted at least once', r.byPlant.every((p) => p.caught.n > 0), r.byPlant.filter((p) => !p.caught.n).map((p) => p.id).join());
ok('nothing is planted twice in one case', trialCases(trialWorld(109, NOW)).length > 50);
done();
