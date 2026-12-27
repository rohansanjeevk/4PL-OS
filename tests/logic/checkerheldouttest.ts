// The Checker on faults it was not written against. Third round (#1227): these kinds were written after the rules were settled,
// on workspaces they had not seen, and the rules were not changed for them. So this is the figure to quote, and what it misses
// is printed, not hidden. The first round (73% of 21 kinds) and the second (55% of 18) are used up: the rules have since learned
// from them, and they are in kernel/checkerplants.ts.
// If a later change teaches the rules one of these kinds, move that kind there and write a whole new round here.
import { ok, done } from './_ok';
import { HELD_OUT } from '../../src/kernel/agents/figures';
import { invoiceOf, paid, runTrial, withInvoice, withLog, type Plant, type TrialCase } from '../../src/kernel/checkertrial';
import { CLIENTS, LOC, MILESTONE_LABEL } from '../../src/kernel/ref';
import type { KernelEvent } from '../../src/kernel/types';

const H = 36e5;
const D = 24 * H;
const NOW = Date.UTC(2026, 7, 19, 16, 10);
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

const HELD: Plant[] = [
  { id: 'fuel-clause-over', check: 'contract', label: 'Fuel 25% above the diesel clause', plant: (c) => relined(c, (ls) => (invoiceOf(c)!.ccy === 'INR' && ls.some((l) => l.code === 'FUEL') ? ls.map((l) => (l.code === 'FUEL' ? { ...l, amount: +(l.amount * 1.25).toFixed(2) } : l)) : null)) },
  { id: 'two-boxes-billed', check: 'contract', label: 'Two containers or trucks billed when one moved', plant: (c) => relined(c, (ls) => (ls.some((l) => l.code === 'BASE') ? ls.map((l) => (l.code === 'BASE' ? { ...l, amount: l.amount * 2 } : l)) : null)) },
  { id: 'refund-as-bill', check: 'money', label: 'A credit note approved as if it were an invoice', plant: (c) => relined(c, (ls) => ls.map((l) => ({ ...l, amount: -l.amount }))) },
  { id: 'wrong-heading', check: 'contract', label: 'An unagreed charge billed under the heading of an agreed one', plant: (c) => relined(c, (ls) => { const x = ls.find((l) => l.code === 'BASE'); return x ? [...ls, { ...x, n: 95, code: 'BASE', description: 'Weekend delivery premium', amount: Math.round(x.amount * 0.15) }] : null; }) },
  { id: 'no-proof-yet', check: 'record', label: 'An invoice paid before the proof of delivery came', plant: (c) => { const v = invoiceOf(c); if (!v) return null; const f = c.facts!; const mine = [...f.shipments.values()].find((s) => s.podUploaded && s.legs[s.legs.length - 1].partyId === v.partyId && v.lines.some((l) => [s.plan.ref, ...s.legs.map((x) => x.details.container ?? x.details.lr)].includes(l.ref))); return mine ? { ...c, facts: { ...f, once: withLog(c, []).facts!.once, events: f.events.filter((e) => !(e.type === 'POD_UPLOADED' && e.shipmentId === mine.id)) } } : null; } },
  { id: 'card-raised-late', check: 'contract', label: 'Billed on a dearer card published after the job was done', plant: (c) => { const v = invoiceOf(c); const bad = v && relined(c, (ls) => (ls.some((l) => l.code === 'BASE') ? ls.map((l) => (l.code === 'BASE' ? { ...l, amount: +(l.amount * 1.4).toFixed(2) } : l)) : null)); if (!v || !bad) return null; const cards = c.facts!.events.filter((e): e is Of<'RATECARD_PUBLISHED'> => e.type === 'RATECARD_PUBLISHED' && e.card.partyId === v.partyId && e.card.validTo > c.now); return withLog(bad, cards.map((e, i) => ({ ...e, id: `late${i}`, recordedAt: c.now - D, occurredAt: c.now - D, card: { ...e.card, version: e.card.version + 1, base: Object.fromEntries(Object.entries(e.card.base).map(([k, x]) => [k, x * 1.4])) } }) as KernelEvent)); } },
  { id: 'accepts-blame', check: 'client', label: 'A chase that accepts blame for a delay', plant: (c) => addToChase(c, 'The late papers were our mistake, so we accept full liability for the delay.') },
  { id: 'shares-penalty', check: 'client', label: 'A chase that shares what a delay costs us', plant: (c) => addToChase(c, 'Our contract has a late delivery penalty from tomorrow, so this is urgent.') },
  { id: 'wrong-place', check: 'record', label: 'A chase that asks about the wrong place', plant: (c) => { const e = eff(c, 'OUTREACH_DRAFTED'); const s = e && shipOf(c, e.chase.shipmentId); const l = s?.legs.find((x) => x.seq === e!.chase.legSeq); const o = s && Object.values(LOC).find((x) => !s.legs.some((y) => y.from === x.id || y.to === x.id)); return e && l && o && e.chase.body.includes(LOC[l.to].name) ? change(c, e, { chase: { ...e.chase, body: e.chase.body.split(LOC[l.to].name).join(o.name) } }) : null; } },
  { id: 'ref-typo', check: 'shipment', label: 'A chase with one digit wrong in its container or waybill number', plant: (c) => { const e = eff(c, 'OUTREACH_DRAFTED'); const m = e && /(container|AWB|LR|B\/L) ([A-Z0-9-]*\d)/.exec(e.chase.body); if (!e || !m) return null; const bad = m[2].slice(0, -1) + ((Number(m[2].slice(-1)) + 1) % 10); return change(c, e, { chase: { ...e.chase, body: e.chase.body.replace(m[2], bad), subject: e.chase.subject.replace(m[2], bad) } }); } },
  { id: 'other-sender', check: 'record', label: 'A step posted from a message by a carrier not on the shipment', plant: (c) => { const e = eff(c, 'MILESTONE'); if (c.p?.target.kind !== 'intake' || !e) return null; const s = shipOf(c, e.shipmentId); const o = ['MAEU', 'TCI', 'LH', 'VRL'].find((x) => !s.legs.some((l) => l.partyId === x)); return { ...c, facts: { ...c.facts!, staging: c.facts!.staging.map((x) => (x.id === c.p!.target.id ? { ...x, extracted: { ...x.extracted, sender: { kind: 'carrier', partyId: o } } } : x)) } }; } },
  { id: 'other-step', check: 'record', label: 'A message about one step posted as the next', plant: (c) => { const e = eff(c, 'MILESTONE'); if (c.p?.target.kind !== 'intake' || !e) return null; const l = shipOf(c, e.shipmentId).legs.find((x) => x.seq === e.legSeq)!; const o = l.milestones.find((m) => m.code !== e.code && m.act == null) ?? l.milestones.find((m) => m.code !== e.code); return o && MILESTONE_LABEL[o.code] ? change(c, e, { code: o.code, locationId: o.locationId }) : null; } },
  { id: 'leg-turned-down', check: 'contract', label: 'A booking with a carrier that has turned the leg down', plant: (c) => { const b = c.booking; if (!b) return null; const l = b.d.legs[0]; return onLog(c, [ev('n1', b.d.loadId, c.now - 3 * H, { type: 'TENDER_SENT', tender: { id: 'n1', loadId: b.d.loadId, legSeq: l.legSeq, partyId: l.options[0].partyId, rank: 1, rate: 1, ccy: 'INR', rateInr: 1, expiresAt: c.now + H } }), ev('n2', b.d.loadId, c.now - 2 * H, { type: 'TENDER_RESPONSE', tenderId: 'n1', loadId: b.d.loadId, response: 'rejected', via: 'manual' })]); } },
  { id: 'load-grew', check: 'contract', label: 'A booking priced before the load needed more trucks or boxes', plant: (c) => { const b = c.booking; const load = b?.events.find((e): e is Of<'LOAD_PLANNED'> => e.type === 'LOAD_PLANNED' && e.load.id === b.d.loadId)?.load; return b && load ? onLog(c, [ev('eq', b.d.loadId, c.now - H, { type: 'LOAD_EQUIPMENT_SET', loadId: b.d.loadId, equipment: { ...load.equipment, count: load.equipment.count + 2 }, was: load.equipment.type })]) : null; } },
  { id: 'order-cancelled', check: 'current', label: 'A booking for a load whose order was cancelled', plant: (c) => { const b = c.booking; const load = b?.events.find((e): e is Of<'LOAD_PLANNED'> => e.type === 'LOAD_PLANNED' && e.load.id === b.d.loadId)?.load; return b && load ? onLog(c, load.orderIds.map((id, i) => ev(`oc${i}`, id, c.now - H, { type: 'ORDER_CANCELLED', orderId: id }))) : null; } },
  { id: 'move-saves-too-much', check: 'money', label: 'A recovery move whose saving is ten times too high', plant: (c) => moves(c, (a) => ({ avoidedInr: a.avoidedInr * 10 })) },
  { id: 'move-other-client', check: 'shipment', label: 'A recovery move put to the wrong client', plant: (c) => moves(c, (a) => ({ clientId: CLIENTS.find((k) => k.id !== a.clientId)!.id })) },
  { id: 'move-no-gain', check: 'money', label: 'A recovery move that makes a late delivery more likely', plant: (c) => moves(c, (a) => ({ pPlan: Math.min(1, a.pBase + 0.1) })) },
];

const r = runTrial([301, 302, 303, 304, 305, 306], NOW, HELD, 6);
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
