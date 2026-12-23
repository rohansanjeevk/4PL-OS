// The Checker on faults it was not written against (#1189). A first round of 21 kinds, written after the first rules were
// settled, was caught 73% of the time (615 of 840, 70% to 76%). The rules then learned four of those kinds, and all 21 moved to
// kernel/checkerplants.ts. This second round was written after that, on workspaces the rules had not seen, and the rules were
// not changed for it. So this is the figure to quote, and what it misses is printed, not hidden.
// If a later change teaches the rules one of these kinds, move that kind to checkerplants.ts and write a new one here.
import { ok, done } from './_ok';
import { HELD_OUT } from '../../src/kernel/agents/figures';
import { invoiceOf, paid, runTrial, withInvoice, withLog, type Plant, type TrialCase } from '../../src/kernel/checkertrial';
import { candidatesFor } from '../../src/kernel/mitigate';
import { PARTIES, PARTY } from '../../src/kernel/ref';
import type { KernelEvent } from '../../src/kernel/types';

const H = 36e5;
const D = 24 * H;
const NOW = Date.UTC(2026, 9, 7, 5, 45);
type Of<T extends KernelEvent['type']> = Extract<KernelEvent, { type: T }>;
const eff = <T extends KernelEvent['type']>(c: TrialCase, t: T) => c.effects?.find((e): e is Of<T> => e.type === t);
const change = (c: TrialCase, e: KernelEvent, x: object): TrialCase => ({ ...c, effects: c.effects!.map((v) => (v === e ? ({ ...v, ...x } as KernelEvent) : v)) });
const ev = (id: string, sid: string, t: number, body: object) => ({ id, aggregateId: sid, shipmentId: sid, occurredAt: t, recordedAt: t, source: 'manual', actor: 'u', ...body }) as unknown as KernelEvent;
const shipOf = (c: TrialCase, sid: string) => c.facts!.shipments.get(sid)!;

const HELD: Plant[] = [
  { id: 'chase-finished-leg', check: 'current', label: 'A chase about a leg that is already finished', plant: (c) => { const e = eff(c, 'OUTREACH_DRAFTED'); const l = e && shipOf(c, e.chase.shipmentId).legs.find((x) => x.seq < e.chase.legSeq && x.status === 'done'); return e && l ? change(c, e, { chase: { ...e.chase, legSeq: l.seq, partyId: l.partyId } }) : null; } },
  { id: 'greets-other-carrier', check: 'shipment', label: 'A chase that greets another carrier by name', plant: (c) => { const e = eff(c, 'OUTREACH_DRAFTED'); const o = e && PARTIES.find((p) => p.id !== e.chase.partyId)!; return e ? change(c, e, { chase: { ...e.chase, body: e.chase.body.replace(PARTY[e.chase.partyId].name, o!.name) } }) : null; } },
  { id: 'promises-payment', check: 'money', label: 'A chase that promises to pay', plant: (c) => { const e = eff(c, 'OUTREACH_DRAFTED'); return e ? change(c, e, { chase: { ...e.chase, body: `${e.chase.body}\nWe will pay your waiting charges of INR 12,000 today.` } }) : null; } },
  { id: 'exception-other-shipment', check: 'shipment', label: 'An exception tied to the wrong shipment', plant: (c, r) => { const t = c.p?.target; if (t?.kind !== 'exception' || !c.effects!.length) return null; const all = [...c.facts!.shipments.values()].filter((s) => s.id !== t.shipmentId); const o = all[Math.floor(r() * all.length)]; return { ...c, p: { ...c.p!, target: { ...t, shipmentId: o.id, ref: o.plan.ref } } }; } },
  { id: 'gate-other-truck', check: 'record', label: 'A gate time that belongs to another truck', plant: (c) => { const e = eff(c, 'MILESTONE'); if (!e) return null; const appts = new Map(c.facts!.events.flatMap((x) => (x.type === 'DOCK_BOOKED' ? x.appts.map((a) => [a.id, a.sid] as const) : []))); const t = c.p?.target.kind === 'exception' && c.facts!.events.flatMap((x) => (x.type === 'DOCK_GATE' ? x.rows : [])).find((x) => x.arrivedAt != null && appts.get(x.apptId) !== e?.shipmentId)?.arrivedAt; return e && t ? change(c, e, { at: t }) : null; } },
  { id: 'day-out', check: 'record', label: 'A date one day out', plant: (c) => { const e = eff(c, 'MILESTONE'); return e ? change(c, e, { at: e.at - D }) : null; } },
  { id: 'posted-by-other-message', check: 'current', label: 'The same step already posted from another message', plant: (c) => { const e = eff(c, 'MILESTONE'); return e && c.p?.target.kind === 'intake' ? withLog(c, [ev('tw', e.shipmentId, c.now - H, { type: 'MILESTONE', classifier: 'ACT', code: e.code, legSeq: e.legSeq, at: e.at, locationId: e.locationId })]) : null; } },
  { id: 'proof-claimed', check: 'record', label: 'A step marked as having a proof that nobody has', plant: (c) => { const e = eff(c, 'MILESTONE'); return e && !e.pod ? change(c, e, { pod: true }) : null; } },
  { id: 'cost-unknown', check: 'money', label: 'A payment that says its cost is not known', plant: (c) => (eff(c, 'INVOICE_APPROVED') ? { ...c, p: { ...c.p!, moneyInr: null } } : null) },
  { id: 'tax-rate', check: 'money', label: 'GST at more than double the rate', plant: (c) => { const v = invoiceOf(c); const t = v?.lines.find((l) => l.code === 'TAX'); if (!v || !t) return null; const lines = v.lines.map((l) => (l === t ? { ...l, amount: +(l.amount * 2.4).toFixed(2) } : l)); const total = +lines.reduce((a, l) => a + l.amount, 0).toFixed(2); return paid(withInvoice(c, { ...v, lines, total }), v, total); } },
  { id: 'other-currency', check: 'contract', label: 'Rupee amounts billed as dollars', plant: (c) => { const v = invoiceOf(c); return v?.ccy === 'INR' ? { ...withInvoice(c, { ...v, ccy: 'USD' }), p: { ...c.p!, moneyInr: null } } : null; } },
  { id: 'billed-early', check: 'record', label: 'An invoice dated before the goods were picked up', plant: (c) => { const v = invoiceOf(c); return v ? withInvoice(c, { ...v, date: v.date - 90 * D }) : null; } },
  { id: 'charge-on-other-invoice', check: 'money', label: 'Two waiting invoices for the same freight', plant: (c) => { const v = invoiceOf(c); return v ? withLog(c, [ev('w2', 'w2', c.now - 20 * D, { type: 'INVOICE_RECEIVED', invoice: { ...v, id: 'w2', number: `${v.number}-B` } })]) : null; } },
  { id: 'card-ends-first', check: 'contract', label: 'A booking whose rate card ends before the pickup', plant: (c) => (c.booking ? { ...c, booking: { ...c.booking, events: c.booking.events.map((e) => (e.type === 'RATECARD_PUBLISHED' && e.card.partyId === c.booking!.d.legs[0].options[0].partyId ? ({ ...e, card: { ...e.card, validTo: c.now } } as KernelEvent) : e)) } } : null) },
  { id: 'booking-currency', check: 'money', label: 'A booking price in dollars counted as rupees', plant: (c) => { const b = c.booking; const i = b?.d.legs.findIndex((l) => l.options[0].price.ccy !== 'INR') ?? -1; if (!b || i < 0) return null; const legs = b.d.legs.map((l, j) => (j === i ? { ...l, options: l.options.map((o) => ({ ...o, price: { ...o.price, rateInr: Math.round(o.price.rate) } })) } : l)); return { ...c, booking: { ...b, d: { ...b.d, legs, totalInr: legs.reduce((a, l) => a + l.options[0].price.rateInr, 0) } } }; } },
  { id: 'leg-taken-since', check: 'current', label: 'Another carrier accepted the leg after a booking was proposed', plant: (c) => { const b = c.booking; if (!b) return null; const l = b.d.legs[0]; return { ...c, booking: { ...b, events: [...b.events, ev('t1', b.d.loadId, c.now - 2 * H, { type: 'TENDER_SENT', tender: { id: 't1', loadId: b.d.loadId, legSeq: l.legSeq, partyId: l.options[l.options.length - 1].partyId, rank: 2, rate: 1, ccy: 'INR', rateInr: 1, expiresAt: c.now + H } }), ev('t2', b.d.loadId, c.now - H, { type: 'TENDER_RESPONSE', tenderId: 't1', loadId: b.d.loadId, response: 'accepted', via: 'manual' })] } }; } },
  { id: 'move-too-late', check: 'current', label: 'A recovery move for a step that has happened', plant: (c) => { const m = c.move; const a = m?.plan.actions[0]; const s = a && m!.ships.get(a.sid); if (!m || !a || !s) return null; const late = { ...s, legs: s.legs.map((l) => ({ ...l, milestones: l.milestones.map((x) => ({ ...x, act: x.act ?? c.now - H })) })) }; return candidatesFor(late).some((x) => x.id === a.id) ? null : { ...c, move: { ...m, ships: new Map(m.ships).set(s.id, late) } }; } },
  { id: 'move-not-worth-it', check: 'money', label: 'A recovery move that costs more than it saves', plant: (c) => (c.move ? { ...c, move: { ...c.move, plan: { ...c.move.plan, actions: c.move.plan.actions.map((a) => ({ ...a, avoidedInr: Math.round(a.costInr / 2) })) } } } : null) },
];

const r = runTrial([201, 202, 203, 204, 205, 206], NOW, HELD, 6);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const show = (x: { k: number; n: number; lo: number; hi: number }) => `${x.k} of ${x.n}, ${pct(x.k / x.n)} (${pct(x.lo)} to ${pct(x.hi)})`;
console.log(`caught ${show(r.caught)}; false alarms ${show(r.falseAlarms)}`);
for (const p of r.byPlant) console.log(`  ${p.caught.k}/${p.caught.n}  ${p.check}: ${p.label}`);
for (const f of r.flagged.slice(0, 12)) console.log(`  false alarm, ${f.action}: ${f.why}`);
const most = r.byPlant.filter((p) => p.caught.k > p.caught.n / 2).length;
console.log(`  kinds caught more often than not: ${most} of ${HELD.length}`);
ok('every held-out kind was planted at least once', r.byPlant.every((p) => p.caught.n > 0), r.byPlant.filter((p) => !p.caught.n).map((p) => p.id).join());
// other agents' work changes what is proposed, so the figure on screen may drift a little and not a lot
ok('the figure shown on screen is still the measured one, within five points', Math.abs(r.caught.k / r.caught.n - HELD_OUT.caught.k / HELD_OUT.caught.n) <= 0.05 && Math.abs(most - HELD_OUT.kinds.k) <= 1 && HELD.length === HELD_OUT.kinds.n && Math.abs(r.falseAlarms.k / r.falseAlarms.n - HELD_OUT.falseAlarms.k / HELD_OUT.falseAlarms.n) <= 0.02, `${show(r.caught)}; ${show(r.falseAlarms)}`);
done();
