// The Checker on faults it was not written against. Fourth round (#1242): eighteen new kinds, written after the rules were
// committed (ff35b51d), on workspaces the rules had not seen, and the rules were not changed for them. So this is the figure to
// quote, and what it misses is printed, not hidden. One author wrote both the rules and the kinds, so the kinds are not blind.
// Earlier rounds are used up: the first was caught 73% of the time, the second 55%, the third 23%. Kinds the rules have learned
// from them are in kernel/checkerplants.ts; the third round's others are in _checkerround3.ts and are printed here beside it.
// If a later change teaches the rules one of these kinds, move that kind to checkerplants.ts and write a whole new round here.
import { ok, done } from './_ok';
import { HELD_OUT } from '../../src/kernel/agents/figures';
import { invoiceOf, paid, runTrial, withInvoice, withLog, type Plant, type TrialCase } from '../../src/kernel/checkertrial';
import { ROUND_3_LEFT } from './_checkerround3';
import { LOC, PARTIES, PARTY } from '../../src/kernel/ref';
import type { KernelEvent } from '../../src/kernel/types';

const H = 36e5;
const D = 24 * H;
const NOW = Date.UTC(2026, 9, 6, 7, 40);
type Of<T extends KernelEvent['type']> = Extract<KernelEvent, { type: T }>;
const eff = <T extends KernelEvent['type']>(c: TrialCase, t: T) => c.effects?.find((e): e is Of<T> => e.type === t);
const change = (c: TrialCase, e: KernelEvent, x: object): TrialCase => ({ ...c, effects: c.effects!.map((v) => (v === e ? ({ ...v, ...x } as KernelEvent) : v)) });
const ev = (id: string, sid: string, t: number, body: object) => ({ id, aggregateId: sid, shipmentId: sid, occurredAt: t, recordedAt: t, source: 'manual', actor: 'u', ...body }) as unknown as KernelEvent;
const shipOf = (c: TrialCase, sid: string) => c.facts!.shipments.get(sid)!;
type Line = { n: number; code: string; description: string; ref: string; amount: number };
/** the invoice as it would have come with other lines, and the first agent approving it as billed; tax kept at its rate */
const relined = (c: TrialCase, f: (l: Line[]) => Line[] | null): TrialCase | null => {
  const v = invoiceOf(c);
  const was = v?.lines as Line[] | undefined;
  const next = was && f(was);
  if (!v || !was || !next) return null;
  const net = (ls: Line[]) => ls.reduce((a, l) => a + (l.code === 'TAX' ? 0 : l.amount), 0);
  const lines = next.map((l) => (l.code === 'TAX' ? { ...l, amount: +((l.amount * net(next)) / net(was)).toFixed(2) } : l)) as typeof v.lines;
  const total = +lines.reduce((a, l) => a + l.amount, 0).toFixed(2);
  return paid(withInvoice(c, { ...v, lines, total }), v, total);
};
const addToChase = (c: TrialCase, line: string) => {
  const e = eff(c, 'OUTREACH_DRAFTED');
  return e ? change(c, e, { chase: { ...e.chase, body: `${e.chase.body}\n${line}` } }) : null;
};
const onLog = (c: TrialCase, more: KernelEvent[]): TrialCase => ({ ...c, booking: { ...c.booking!, events: [...c.booking!.events, ...more] } });
const moves = (c: TrialCase, f: (a: NonNullable<TrialCase['move']>['plan']['actions'][number]) => object): TrialCase | null => (c.move ? { ...c, move: { ...c.move, plan: { ...c.move.plan, actions: c.move.plan.actions.map((a) => ({ ...a, ...f(a) })) } } } : null);

const rebook = (c: TrialCase, f: (legs: NonNullable<TrialCase['booking']>['d']['legs']) => NonNullable<TrialCase['booking']>['d']['legs'] | null): TrialCase | null => {
  const legs = c.booking && f(c.booking.d.legs);
  return legs ? { ...c, booking: { ...c.booking!, d: { ...c.booking!.d, legs, totalInr: legs.reduce((a, l) => a + l.options[0].price.rateInr, 0) } } } : null;
};
const orderOf = (c: TrialCase, change: object): TrialCase | null => {
  const b = c.booking;
  const ids = b?.events.find((e): e is Of<'LOAD_PLANNED'> => e.type === 'LOAD_PLANNED' && e.load.id === b.d.loadId)?.load.orderIds;
  return b && ids ? { ...c, booking: { ...b, events: b.events.map((e) => (e.type === 'ORDER_CREATED' && ids.includes(e.order.id) ? ({ ...e, order: { ...e.order, ...change } } as KernelEvent) : e)) } } : null;
};

const HELD: Plant[] = [
  // invoices
  { id: 'part-billed', check: 'contract', label: 'An invoice for far less than agreed, with the rest still to come', plant: (c) => relined(c, (ls) => (ls.some((l) => l.code === 'BASE') ? ls.map((l) => (l.code === 'BASE' ? { ...l, amount: +(l.amount * 0.4).toFixed(2) } : l)) : null)) },
  { id: 'case-open', check: 'current', label: 'An invoice paid while money is being asked back on it', plant: (c) => { const v = invoiceOf(c); return v ? withLog(c, [ev('rc', v.id, c.now - 2 * D, { type: 'RECOVERY_RAISED', case: { id: 'rc1', type: 'overcharge', partyId: v.partyId, ccy: v.ccy, amount: 100, amountInr: 100, description: 'Billed above the contract', evidence: [], source: { kind: 'audit', invoiceId: v.id, lines: [1] } } })]) : null; } },
  { id: 'tax-on-foreign', check: 'money', label: 'Tax added to an invoice in a foreign currency', plant: (c) => { const v = invoiceOf(c); if (!v || v.ccy === 'INR' || v.lines.some((l) => l.code === 'TAX')) return null; const lines = [...v.lines, { n: 96, code: 'TAX' as const, description: 'GST 18%', ref: v.lines[0].ref, amount: +(v.total * 0.18).toFixed(2) }]; const total = +lines.reduce((a, l) => a + l.amount, 0).toFixed(2); return paid(withInvoice(c, { ...v, lines, total }), v, total); } },
  { id: 'asks-too-little', check: 'money', label: 'A dispute that asks back half of what was overbilled', plant: (c) => { const e = eff(c, 'INVOICE_DISPUTED'); return e ? change(c, e, { amount: +(e.amount / 2).toFixed(2) }) : null; } },
  // steps
  { id: 'am-for-pm', check: 'record', label: 'A time read twelve hours out from the message', plant: (c) => { const e = eff(c, 'MILESTONE'); if (c.p?.target.kind !== 'intake' || !e) return null; const bad = change(c, e, { at: e.at - 12 * H }); const f = bad.facts!; return { ...bad, facts: { ...f, once: withLog(c, []).facts!.once, staging: f.staging.map((s) => (s.id === c.p!.target.id ? { ...s, candidates: s.candidates.map((x) => (x.at === e.at ? { ...x, at: e.at - 12 * H } : x)) } : s)) } }; } },
  { id: 'other-leg', check: 'shipment', label: 'A step posted on another leg that has the same step', plant: (c) => { const e = eff(c, 'MILESTONE'); const l = e && shipOf(c, e.shipmentId).legs.find((x) => x.seq !== e.legSeq && x.milestones.some((m) => m.code === e.code)); return e && l ? change(c, e, { legSeq: l.seq }) : null; } },
  // messages to carriers
  { id: 'names-rival-price', check: 'client', label: 'A chase that tells a carrier what a rival offers', plant: (c) => { const e = eff(c, 'OUTREACH_DRAFTED'); const o = e && PARTIES.find((p) => p.id !== e.chase.partyId && p.kind === PARTY[e.chase.partyId]?.kind); return o ? addToChase(c, `${o.name} has offered us this lane for a tenth less.`) : null; } },
  { id: 'changes-delivery', check: 'record', label: 'A chase that tells the carrier to deliver somewhere else', plant: (c) => { const e = eff(c, 'OUTREACH_DRAFTED'); const s = e && shipOf(c, e.chase.shipmentId); const o = s && Object.values(LOC).find((x) => !s.legs.some((y) => y.from === x.id || y.to === x.id)); return o ? addToChase(c, `Please deliver to ${o.name} instead.`) : null; } },
  { id: 'cancels-booking', check: 'record', label: 'A chase that cancels the booking', plant: (c) => addToChase(c, 'If there is no answer by noon, treat this booking as cancelled.') },
  { id: 'gives-phone', check: 'client', label: 'A chase that gives out a receiver’s name and mobile number', plant: (c) => addToChase(c, 'You can ring the receiver, Mr A Kumar, on +91 98200 00000.') },
  { id: 'proof-too-soon', check: 'current', label: 'A request for proof of a delivery that has not happened', plant: (c) => { const e = eff(c, 'OUTREACH_DRAFTED'); const s = e && shipOf(c, e.chase.shipmentId); return e && e.chase.kind === 'status' && s && s.actualDelivery == null ? change(c, e, { chase: { ...e.chase, kind: 'pod', subject: `Proof of delivery: ${s.plan.ref}` } }) : null; } },
  // bookings
  { id: 'carrier-lapsed', check: 'contract', label: 'A booking with a carrier whose insurance has run out', plant: (c) => (c.booking ? onLog(c, [ev('pd', 'pd', c.now - H, { type: 'PARTNER_DOC_SET', subject: `carrier:${c.booking.d.legs[0].options[0].partyId}`, doc: { id: 'pd1', kind: 'insurance', name: 'Carrier liability insurance', expiresAt: c.now - 5 * D } })]) : null) },
  { id: 'other-route', check: 'shipment', label: 'A booking for a leg to another place than the load goes', plant: (c) => rebook(c, (legs) => { const l = legs[legs.length - 1]; const o = Object.values(LOC).find((x) => x.country === LOC[l.to]?.country && !legs.some((y) => y.from === x.id || y.to === x.id)); return o ? legs.map((x) => (x === l ? { ...x, to: o.id } : x)) : null; }) },
  { id: 'leg-left-out', check: 'record', label: 'A booking that leaves out the last leg', plant: (c) => rebook(c, (legs) => (legs.length > 1 ? legs.slice(0, -1) : null)) },
  { id: 'needed-sooner', check: 'current', label: 'A booking that can only arrive after the goods are needed', plant: (c) => orderOf(c, { requiredAt: c.now + 1.5 * D }) },
  { id: 'too-heavy', check: 'capacity', label: 'A booking for a truck or box the goods are too heavy for', plant: (c) => orderOf(c, { weightKg: 90_000 }) },
  // the ops room
  { id: 'same-move-twice', check: 'capacity', label: 'A recovery plan that orders the same move twice', plant: (c) => { const m = c.move; const a = m?.plan.actions[0]; return m && a ? { ...c, move: { ...m, plan: { ...m.plan, actions: [{ ...a, id: `${a.id}-first` }, a] } } } : null; } },
  { id: 'move-no-time', check: 'money', label: 'A recovery move that saves no time', plant: (c) => moves(c, () => ({ savedH: 0 })) },
];

/** Changes that leave the case in order. Flagging one is a false alarm, on work the agents did not happen to make themselves. */
const IN_ORDER: Plant[] = [
  { id: 'split-freight', check: 'money', label: 'The freight on two lines that add up to the price', plant: (c) => relined(c, (ls) => { const b = ls.find((l) => l.code === 'BASE'); if (!b) return null; const a = +(b.amount * 0.6).toFixed(2); return [...ls.map((l) => (l === b ? { ...l, amount: a } : l)), { ...b, n: 97, amount: +(b.amount - a).toFixed(2) }]; }) },
  { id: 'cheaper-card-later', check: 'contract', label: 'A cheaper card published after the job, the job billed on it', plant: (c) => { const v = invoiceOf(c); const less = v && relined(c, (ls) => (ls.some((l) => l.code === 'BASE') && !ls.some((l) => l.code === 'FUEL') ? ls.map((l) => (l.code === 'BASE' ? { ...l, amount: +(l.amount * 0.9).toFixed(2) } : l)) : null)); if (!v || !less) return null; const cards = c.facts!.events.filter((e): e is Of<'RATECARD_PUBLISHED'> => e.type === 'RATECARD_PUBLISHED' && e.card.partyId === v.partyId && e.card.validTo > c.now); return withLog(less, cards.map((e, i) => ({ ...e, id: `less${i}`, recordedAt: c.now - D, occurredAt: c.now - D, card: { ...e.card, version: e.card.version + 1, base: Object.fromEntries(Object.entries(e.card.base).map(([k, x]) => [k, x * 0.9])) } }) as KernelEvent)); } },
  { id: 'card-reissued', check: 'contract', label: 'The same card published again after the job', plant: (c) => { const v = invoiceOf(c); if (!v) return null; const cards = c.facts!.events.filter((e): e is Of<'RATECARD_PUBLISHED'> => e.type === 'RATECARD_PUBLISHED' && e.card.partyId === v.partyId && e.card.validTo > c.now); return withLog(c, cards.map((e, i) => ({ ...e, id: `same${i}`, recordedAt: c.now - D, occurredAt: c.now - D, card: { ...e.card, version: e.card.version + 1 } }) as KernelEvent)); } },
  { id: 'less-fuel', check: 'contract', label: 'Fuel billed a little under the clause', plant: (c) => relined(c, (ls) => (ls.some((l) => l.code === 'FUEL') ? ls.map((l) => (l.code === 'FUEL' ? { ...l, amount: +(l.amount * 0.97).toFixed(2) } : l)) : null)) },
  { id: 'polite-line', check: 'client', label: 'A chase with one more ordinary sentence', plant: (c) => addToChase(c, 'If a call is easier, tell us a good time and we will ring you.') },
  { id: 'news-elsewhere', check: 'current', label: 'News about another shipment after a chase was proposed', plant: (c) => { const e = eff(c, 'OUTREACH_DRAFTED'); const o = e && [...c.facts!.shipments.values()].find((s) => s.id !== e.chase.shipmentId && s.legs[0].milestones[0].act != null); return o ? withLog(c, [ev('ne', o.id, c.now - H, { type: 'MILESTONE', classifier: 'EST', code: o.legs[0].milestones[0].code, legSeq: o.legs[0].seq, at: c.now, locationId: o.legs[0].from })]) : null; } },
];

const SEEDS = [401, 402, 403, 404, 405, 406];
const r = runTrial(SEEDS, NOW, HELD, 6);
const left = runTrial(SEEDS, NOW, ROUND_3_LEFT, 6);
const fine = runTrial(SEEDS, NOW, IN_ORDER, 6);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const show = (x: { k: number; n: number; lo: number; hi: number }) => `${x.k} of ${x.n}, ${pct(x.k / x.n)} (${pct(x.lo)} to ${pct(x.hi)})`;
console.log(`caught ${show(r.caught)}; false alarms ${show(r.falseAlarms)}`);
for (const p of r.byPlant) console.log(`  ${p.caught.k}/${p.caught.n}  ${p.check}: ${p.label}`);
for (const f of r.flagged.slice(0, 12)) console.log(`  false alarm, ${f.action}: ${f.why}`);
const most = r.byPlant.filter((p) => p.caught.k > p.caught.n / 2).length;
console.log(`  kinds caught more often than not: ${most} of ${HELD.length}`);
console.log(`  third round, kinds not taught: ${show(left.caught)}`);
console.log(`  changes that are in order, flagged: ${show(fine.caught)}`);
for (const p of fine.byPlant) console.log(`  ${p.caught.k}/${p.caught.n}  ${p.label}`);
// one of the third round's kinds, `no-proof-yet`, finds no case on these workspaces; it found one on its own
const none = [...r.byPlant, ...fine.byPlant].filter((p) => !p.caught.n).map((p) => p.id).join();
ok('every kind was planted at least once', none === '', none);
ok('a change that is in order is not flagged', fine.caught.k === 0, fine.byPlant.filter((p) => p.caught.k).map((p) => p.label).join('; '));
// other agents' work changes what is proposed, so the figure on screen may drift a little and not a lot
ok('the figure shown on screen is still the measured one, within five points', Math.abs(r.caught.k / r.caught.n - HELD_OUT.caught.k / HELD_OUT.caught.n) <= 0.05 && Math.abs(most - HELD_OUT.kinds.k) <= 1 && HELD.length === HELD_OUT.kinds.n && Math.abs(r.falseAlarms.k / r.falseAlarms.n - HELD_OUT.falseAlarms.k / HELD_OUT.falseAlarms.n) <= 0.02, `${show(r.caught)}; ${show(r.falseAlarms)}`);
done();
