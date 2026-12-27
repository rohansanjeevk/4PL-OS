// Shared loads across clients (#420): part-loads of two clients on one lane and week pool into one load, the cost is
// split by the admin's rule, each client's saving is shown, conflicting goods are refused with the reason, an
// opted-out client is never pooled, and what one client sees never names or prices the other.
import { ok, done } from './_ok';
import { approvalErrors, basisOf, clientShare, findSharedLoads, goodsConflict, goodsOf, palletsOf, pricePool, projectSharedLoads, sharedBooking, sharedOffers, splitBill, stepErrors, type SharedPool } from '../../src/kernel/sharedloads';
import { draftInvoice, sharedRevenue, type BillRow } from '../../src/kernel/billing';
import { bookLegs } from '../../src/kernel/sim';
import { findConsolidations } from '../../src/kernel/consolidate';
import { projectOrders, sampleOrders, scorecards, type Order, type OrderState } from '../../src/kernel/orders';
import { applyLanes, laneById, laneDuration, lanesFor } from '../../src/kernel/lanes';
import { cleanTerms, type ClientTerms } from '../../src/kernel/clientcontract';
import { portalCsv, portalEvents, portalView } from '../../src/kernel/portal';
import { CLIENT, SAMPLE_SKUS } from '../../src/kernel/ref';
import type { Instruction } from '../../src/kernel/instructions';
import type { KernelEvent } from '../../src/kernel/types';
import { creationEvent, makePlan } from '../../src/kernel/sim';
import { project as projectShips } from '../../src/kernel/projector';
import { trackingView, weekly } from '../../src/kernel/client';
import { buildFeed, clientBook } from '../../src/kernel/feed';

const D = 864e5, H = 36e5, now = Date.UTC(2026, 11, 15, 10);
const cards = scorecards([], []);
const ev = (o: Order, i: number): KernelEvent => ({ id: `e${i}`, aggregateId: o.id, shipmentId: o.id, type: 'ORDER_CREATED', order: o, occurredAt: now, recordedAt: now, source: 'manual', actor: 'u' }) as KernelEvent;
const project = (os: Order[], extra: KernelEvent[] = []) => projectOrders([...os.map(ev), ...extra], new Map(), now).orders;
const mod = (type: string, body: Record<string, unknown>, i = 0, live = false) => ({ id: `m${type}${i}`, aggregateId: '_pool', shipmentId: '_pool', type, ...body, occurredAt: now, recordedAt: now + i, source: 'manual', actor: 'u', ...(live ? { ws: 'live' } : {}) }) as unknown as KernelEvent;

const lane = lanesFor('BHW', 'GGN')[0].id;
const dur = (o: string, d: string) => laneDuration(lanesFor(o, d)[0].id);
const sku = (c: string, i = 0) => SAMPLE_SKUS[c][i];
const mk = (id: string, client: string, readyD: number, kg: number, slackH = 96, route: [string, string] = ['BHW', 'GGN'], skuI = 0): OrderState => {
  const [s, desc] = sku(client, skuI);
  const at = now + readyD * D;
  return { id, ref: `PO-${client}-${id}`, clientId: client, origin: route[0], destination: route[1], readyAt: at, requiredAt: at + 2 * H + dur(...route) + slackH * H, incoterm: 'DAP', weightKg: kg, volumeCbm: kg / 220, lines: [{ sku: s, description: desc, qty: 10, weightKg: kg, volumeCbm: kg / 220 }], createdAt: now, createdBy: 'u', source: 'manual', status: 'Open' };
};

// ---------- two clients' part-loads pool into one ----------
const A = mk('A', 'KES', 1, 3200), B = mk('B', 'NWA', 2, 2600);
const f1 = findSharedLoads(project([A, B]).values(), cards, now);
const p = f1.pools[0];
ok('two clients\' part-loads on one lane and week pool into one load', f1.pools.length === 1 && p.orderIds.join() === 'A,B' && p.shares.length === 2 && p.laneId === lane, JSON.stringify(f1.pools.map((x) => x.orderIds)));
ok('one load costs less than each client moving alone', !!p && p.costTogether < p.costSeparately && p.savingInr > 0 && Math.abs(p.costSeparately - p.shares.reduce((a, s) => a + s.aloneInr, 0)) < 1e-6, p ? `₹${Math.round(p.costTogether)} against ₹${Math.round(p.costSeparately)}` : '');
ok('every client saves', !!p && p.shares.every((s) => s.savingInr > 0 && Math.abs(s.savingInr - (s.aloneInr - s.costInr)) < 1e-6));
ok('the shares add up to the one load\'s cost', !!p && Math.abs(p.shares.reduce((a, s) => a + s.costInr, 0) - p.costTogether) < 1e-6 && Math.abs(p.shares.reduce((a, s) => a + s.share, 0) - 1) < 1e-9);
const kes = p?.shares.find((s) => s.clientId === 'KES');
ok('split by weight by default', !!kes && p.rule === 'weight' && Math.abs(kes.share - 3200 / 5800) < 1e-9, kes ? `${(kes.share * 100).toFixed(1)}%` : '');
ok('the wait is shown and nobody misses a date', !!p && Math.abs(p.members.find((m) => m.orderId === 'A')!.waitH - 24) < 1e-6 && p.members.every((m) => m.spareH >= 0));
ok('CO2e per client adds up to the pool\'s, with one truck off the road', !!p && Math.abs(p.co2SavedKg - p.shares.reduce((a, s) => a + s.co2SavedKg, 0)) < 1e-6 && p.co2SavedKg > 0, p ? `${Math.round(p.co2SavedKg)} kg` : '');
ok('the consolidation finder still never mixes clients', findConsolidations(project([A, B]).values(), cards, now).length === 0);

// ---------- the split rules ----------
const V1 = { ...mk('V1', 'KES', 1, 3000), volumeCbm: 4 }, V2 = { ...mk('V2', 'NWA', 1, 1000), volumeCbm: 8 };
const byW = pricePool([V1, V2], lane, 'weight', cards, now), byV = pricePool([V1, V2], lane, 'volume', cards, now), byP = pricePool([V1, V2], lane, 'pallets', cards, now);
const sh = (x: SharedPool, c: string) => x.shares.find((s) => s.clientId === c)!.share;
ok('by weight, by volume and by pallet space split differently', Math.abs(sh(byW, 'KES') - 0.75) < 1e-9 && Math.abs(sh(byV, 'KES') - 4 / 12) < 1e-9 && Math.abs(sh(byP, 'KES') - palletsOf(V1) / (palletsOf(V1) + palletsOf(V2))) < 1e-9, `${sh(byW, 'KES')}, ${sh(byV, 'KES')}, ${sh(byP, 'KES')}`);
ok('pallet space rounds up per order', palletsOf({ volumeCbm: 4 }) === 3 && palletsOf({ volumeCbm: 0.2 }) === 1 && basisOf(V2, 'pallets') === 5);
ok('the one load costs the same whatever the rule', byW.costTogether === byV.costTogether && byV.costTogether === byP.costTogether);
const f2 = findSharedLoads(project([A, B]).values(), cards, now, { rule: 'volume' });
ok('the admin\'s rule is used', f2.rule === 'volume' && f2.pools[0]?.rule === 'volume');

// ---------- refusals and exclusions ----------
const cold = mk('C1', 'AUR', 1, 2400, 96, ['CHN', 'BLR'], 0); // API drums, cold chain
const amb = mk('C2', 'KES', 1, 2600, 96, ['CHN', 'BLR']);
const f3 = findSharedLoads(project([cold, amb]).values(), cards, now);
ok('a conflicting pair is refused, with the reason', f3.pools.length === 0 && f3.refused.length === 1 && /chilled/.test(f3.refused[0].reason) && /ambient/.test(f3.refused[0].reason), f3.refused.map((r) => r.reason).join(' | '));
const tabs = mk('T1', 'AUR', 1, 2400, 96, ['CHN', 'BLR'], 1), parts = mk('T2', 'VEL', 1, 2600, 96, ['CHN', 'BLR']);
const dg: Instruction = { id: 'i1', scope: 'item', value: parts.lines[0].sku, step: 'LOADED', text: 'Dangerous goods class 8: keep upright', from: now - D };
ok('dangerous goods are read from an item instruction', goodsOf(parts, [dg]).hazard === '8' && goodsOf(parts).hazard === null);
const f4 = findSharedLoads(project([tabs, parts]).values(), cards, now, { instructions: [dg] });
ok('dangerous goods never travel beside medicines', f4.pools.length === 0 && /medicines/.test(f4.refused[0]?.reason ?? ''), f4.refused[0]?.reason);
ok('without the instruction, the same two pool', findSharedLoads(project([tabs, parts]).values(), cards, now).pools.length === 1);
ok('two different dangerous-goods classes conflict', !!goodsConflict(tabs, parts, { temp: 'ambient', hazard: '3', sensitive: false }, { temp: 'ambient', hazard: '8', sensitive: false }) && !goodsConflict(tabs, parts, { temp: 'ambient', hazard: '3', sensitive: false }, { temp: 'ambient', hazard: '3', sensitive: false }));

const optOut = new Map<string, { terms: ClientTerms }>([['NWA', { terms: cleanTerms({ sharedLoads: false }) }]]);
ok('a contract keeps the opt-out', cleanTerms({ sharedLoads: false }).sharedLoads === false && cleanTerms({}).sharedLoads === undefined);
const N2 = mk('N2', 'NWA', 1, 2000), V3 = mk('V3', 'VEL', 2, 2800);
const f5 = findSharedLoads(project([A, B, N2, V3]).values(), cards, now, { contracts: optOut });
ok('an opted-out client is never pooled', !f5.pools.some((x) => x.shares.some((s) => s.clientId === 'NWA')) && f5.excluded.some((x) => x.clientId === 'NWA' && /opted out/.test(x.reason)));
ok('the others still pool', f5.pools.some((x) => x.orderIds.join() === 'A,V3'), JSON.stringify(f5.pools.map((x) => x.orderIds)));
const dedicated: Instruction = { id: 'i2', scope: 'client', value: 'VEL', step: 'LOADED', text: 'Dedicated vehicle only for Velo loads', from: now - D };
const f6 = findSharedLoads(project([A, V3]).values(), cards, now, { instructions: [dedicated] });
ok('an order under a handling instruction against shared loads is left out, with the instruction', f6.pools.length === 0 && f6.excluded.some((x) => x.orderId === 'V3' && /Dedicated vehicle/.test(x.reason)));

// a lane the book keeps for one client is not used for another
applyLanes([{ ...laneById(lane)!, id: 'KES_ONLY', clients: ['KES'] }, ...lanesFor('BHW', 'GGN').map((l) => ({ ...l, removed: true }))], true);
const f7 = findSharedLoads(project([A, B]).values(), cards, now);
ok('a lane kept for one client is never used to pool another client', f7.pools.length === 0 && f7.refused.some((r) => /No lane/.test(r.reason)), JSON.stringify(f7.refused.map((r) => r.reason)));
applyLanes([], true);

const late = mk('L1', 'NWA', 1, 2600, 2); // ready with A, but cannot wait for anyone later
const f8 = findSharedLoads(project([mk('E1', 'KES', 3, 3000), late]).values(), cards, now);
ok('an order the wait would make late is not pooled', f8.pools.length === 0);
const far = mk('F1', 'NWA', 1 + 8, 2600);
ok('orders more than a week apart do not pool', findSharedLoads(project([A, far]).values(), cards, now).pools.length === 0);

// ---------- approval, the orders and cancelling ----------
const approve = mod('SHARED_LOAD_APPROVED', { pool: p }, 1);
const after = project([A, B], [approve]);
ok('an approved pool plans its orders as one shared load', after.get('A')?.status === 'Planned' && after.get('A')?.poolId === p.id && after.get('B')?.poolId === p.id);
ok('an approved pool is not offered again', findSharedLoads(after.values(), cards, now).pools.length === 0);
const cancelled = project([A, B], [approve, mod('SHARED_LOAD_CANCELLED', { poolId: p.id, reason: 'client asked' }, 2)]);
ok('cancelling returns the orders to open', cancelled.get('A')?.status === 'Open' && !cancelled.get('A')?.poolId);
const st = projectSharedLoads([mod('SHARED_LOAD_RULE_SET', { rule: 'pallets' }, 0), approve, mod('SHARED_LOAD_RULE_SET', { rule: 'nonsense' }, 3)]);
ok('the projection keeps the rule and the pool', st.rule === 'pallets' && st.pools.get(p.id)?.status === 'approved' && st.pools.get(p.id)?.approvedBy === 'u');
ok('a pool still on offer can be approved', approvalErrors(p, f1.pools).length === 0);
ok('a pool no longer on offer cannot', approvalErrors(p, []).length > 0);
ok('a pool with an opted-out client cannot', approvalErrors(p, f1.pools, { contracts: optOut }).some((x) => /opted out/.test(x)));
ok('a pool worked out under another rule cannot', approvalErrors(p, f2.pools).some((x) => /rule/.test(x)) || f2.pools[0]?.id !== p.id);

// ---------- what each client sees ----------
const words = (c: string) => [CLIENT[c].name, CLIENT[c].short, c, ...SAMPLE_SKUS[c].flat()];
for (const [me, other] of [['KES', 'NWA'], ['NWA', 'KES']]) {
  const v = clientShare(p, me)!;
  const all = JSON.stringify(v);
  const theirs = p.members.filter((m) => m.clientId === other).map((m) => m.ref);
  ok(`${me} sees its own orders and share only`, v.orders.length === 1 && v.orders.every((r) => r.includes(me)) && /your share \d+% by weight/.test(v.text), v.text);
  ok(`${me} never sees the other client's name, goods or orders`, !words(other).some((w) => all.includes(w)) && !theirs.some((r) => all.includes(r)), all);
  ok(`${me} sees no cost or price (rule 11)`, !/₹|INR|cost|price|margin/i.test(all) && !all.includes(String(Math.round(p.costTogether))));
}
ok('a client not in the pool gets nothing', clientShare(p, 'VEL') === null);

// the client portal's copy never holds a pool, so neither client's portal shows the other
const ship = (i: number, client: string) => {
  const { id, plan } = makePlan(i, 420, now, 1);
  return { ...creationEvent(id, { ...plan, clientId: client, ref: `SH-X${i}` }, now - 6 * H), ws: 'live' } as KernelEvent;
};
const log = [ship(1, 'KES'), ship(2, 'NWA'), mod('SHARED_LOAD_APPROVED', { pool: p }, 1, true)];
ok('no pool event reaches the portal copy', portalEvents(log).every((e) => !e.type.startsWith('SHARED_LOAD')));
for (const [me, other] of [['KES', 'NWA'], ['NWA', 'KES']]) {
  let out = '';
  try {
    const v = portalView(log, me, now);
    out = JSON.stringify({ rows: v.rows, updates: v.updates }) + portalCsv(log, me, now);
  } catch (e) {
    out = `error ${e}`;
  }
  ok(`${me}'s portal and export never show ${other}'s goods or orders`, !out.startsWith('error') && out.includes(`SH-X${me === 'KES' ? 1 : 2}`) && !out.includes(`SH-X${other === 'KES' ? 1 : 2}`) && !out.includes(`PO-${other}`) && !out.includes(p.id), out.slice(0, 200));
}

// client updates and the client feed are the same with or without the pool events
const plain = log.filter((e) => !e.type.startsWith('SHARED_LOAD'));
const clientOut = (evs: KernelEvent[], c: string) => {
  const ships = [...projectShips(evs, now).values()];
  return JSON.stringify([trackingView(ships, c), weekly(ships, c, now, []), buildFeed(clientBook(evs, c, now), { from: now - 90 * D, to: now + 1, now, scope: { kind: 'client', clientId: c } })]);
};
for (const c of ['KES', 'NWA']) ok(`${c}'s client updates and feed are unchanged by a shared load`, clientOut(log, c) === clientOut(plain, c) && !clientOut(log, c).includes(p.id));

// ---------- sample orders ----------
const sample = project(sampleOrders(120, now, 42042));
const t0 = Date.now();
const fs = findSharedLoads(sample.values(), cards, now);
const ms = Date.now() - t0;
console.log(`     120 sample orders: ${fs.pools.length} shared loads, ₹${Math.round(fs.pools.reduce((a, x) => a + x.savingInr, 0)).toLocaleString('en-IN')} saving, ${fs.refused.length} pairs refused, ${ms} ms`);
ok('sample orders yield shared loads', fs.pools.length > 0);
const seen = fs.pools.flatMap((x) => x.orderIds);
ok('each order is in one shared load at most', new Set(seen).size === seen.length);
ok('every shared load holds two clients, saves each of them and keeps every date', fs.pools.every((x) => x.shares.length >= 2 && x.shares.every((s) => s.savingInr > 0) && x.members.every((m) => m.spareH >= 0)));
ok('every shared load is within the week, on one route', fs.pools.every((x) => {
  const os = x.orderIds.map((id) => sample.get(id)!);
  return Math.max(...os.map((o) => o.readyAt)) - Math.min(...os.map((o) => o.readyAt)) <= 7 * D && os.every((o) => o.origin === x.origin && o.destination === x.destination);
}));
ok('no shared load holds goods that conflict', fs.pools.every((x) => {
  const os = x.orderIds.map((id) => sample.get(id)!);
  return os.every((a) => os.every((b) => a.clientId === b.clientId || !goodsConflict(a, b, goodsOf(a), goodsOf(b))));
}));
ok('biggest saving first', fs.pools.every((x, i) => !i || fs.pools[i - 1].savingInr >= x.savingInr));
ok('fast enough to recompute on every change', ms < 1000, `${ms} ms`);
// ---------- approval to two invoices (#1469) ----------
for (const rule of ['weight', 'volume', 'pallets'] as const) {
  const priced = pricePool([A, B], lane, rule, cards, now);
  const parts = splitBill(priced, 100001);
  ok(`shares add up to the carrier bill to the rupee (${rule})`, parts.reduce((a, x) => a + x.shareInr, 0) === 100001 && parts.every((x) => Number.isInteger(x.shareInr)));
}
const offers = sharedOffers(p, cards, now);
ok('the one load is offered to the best-ranked carrier on each leg', offers.length >= 1 && offers.every((o) => o.partyId && o.rateInr > 0 && o.expiresAt > now));
const offered = mod('SHARED_LOAD_OFFERED', { poolId: p.id, offers }, 3);
const agreed = offers.map((o, i) => mod('SHARED_LOAD_RESPONSE', { poolId: p.id, legSeq: o.legSeq, response: 'accepted' }, 4 + i));
const covered = projectSharedLoads([approve, offered, ...agreed]).pools.get(p.id)!;
ok('every leg agreed covers the load', covered.status === 'covered' && covered.offers!.every((o) => o.response === 'accepted'));
ok('an opted-out client stops the next step', stepErrors(covered, { contracts: optOut }).some((x) => /opted out/.test(x)));
const booking = sharedBooking(covered, (c) => `SH-${c}`);
ok('the carrier bill comes once and the shares equal it', booking.billInr === offers.reduce((a, o) => a + o.rateInr, 0) && booking.shipments.reduce((a, x) => a + x.shareInr, 0) === booking.billInr);
const bookedEv = mod('SHARED_LOAD_BOOKED', { poolId: p.id, booking }, 9);
const bookedState = projectSharedLoads([approve, offered, ...agreed, bookedEv]).pools.get(p.id)!;
ok('booking points each client at its own shipment on the same booking', bookedState.status === 'booked' && booking.shipments.length === 2 && new Set(booking.shipments.map((x) => x.shipmentId)).size === 2);
const afterBook = project([A, B], [approve, offered, ...agreed, bookedEv, mod('SHARED_LOAD_CANCELLED', { poolId: p.id, reason: 'too late' }, 10)]);
ok('cancelling after booking does not free the orders', afterBook.get('A')?.status === 'Booked' && afterBook.get('A')?.shipmentId === 'SH-KES' && afterBook.get('B')?.shipmentId === 'SH-NWA');
// each client's shipment: same carrier legs, own orders only; delivery and proof are per client
const { legs } = bookLegs(p.laneId, p.startAt, booking.legs.map((l) => l.partyId), 1469, p.equipment.type);
const shipEvents: KernelEvent[] = booking.shipments.flatMap((mine) => {
  const os = [A, B].filter((o) => mine.orderIds.includes(o.id));
  const plan = { ref: `SHR-${mine.clientId}`, clientId: mine.clientId, origin: p.origin, destination: p.destination, incoterm: 'DAP', refs: { PO: os.map((o) => o.ref).join(', '), Load: booking.bookingRef }, legs: structuredClone(legs), weightKg: os.reduce((a, o) => a + o.weightKg, 0), pieces: 10, sim: { seed: 1469, profile: p.laneId }, lines: os.flatMap((o) => o.lines.map((l) => ({ sku: l.sku, description: l.description, qty: l.qty, needBy: o.requiredAt, site: o.destination, po: o.ref }))) };
  const last = legs[legs.length - 1];
  const deliveredAt = last.milestones[last.milestones.length - 1].plannedAt;
  return [
    { id: `c-${mine.shipmentId}`, aggregateId: mine.shipmentId, shipmentId: mine.shipmentId, type: 'SHIPMENT_CREATED', plan, occurredAt: now, recordedAt: now, source: 'manual', actor: 'u' },
    { id: `m-${mine.shipmentId}`, aggregateId: mine.shipmentId, shipmentId: mine.shipmentId, type: 'MILESTONE', legSeq: last.seq, code: last.milestones[last.milestones.length - 1].code, classifier: 'ACT', at: deliveredAt, occurredAt: deliveredAt, recordedAt: deliveredAt, source: 'sim', actor: 'sim', pod: true },
  ] as unknown as KernelEvent[];
});
const ships = projectShips(shipEvents, now + 30 * D);
ok('a carrier milestone reaches every shipment in the load, proof per client', [...ships.values()].every((x) => x.actualDelivery != null && x.podUploaded) && new Set([...ships.values()].map((x) => x.legs.map((l) => l.partyId).join())).size === 1);
const rows: BillRow[] = booking.shipments.map((mine) => {
  const s = ships.get(mine.shipmentId)!;
  const revenue = sharedRevenue(mine.shareInr, clientShare(p, mine.clientId)!.text);
  return { s, revenue, revenueInr: mine.shareInr, costInr: mine.shareInr, marginInr: 0 };
});
const invoices = ['KES', 'NWA'].map((c, i) => draftInvoice(rows, c, now, now + 60 * D, 18, 1, `INV-${i}`, [], undefined, undefined, { requireProof: true })!);
ok('two clients, two separate invoices for their shares', invoices.every(Boolean) && invoices[0].lines.length === 1 && invoices[1].lines.length === 1 && invoices.reduce((a, x) => a + x.subtotalInr, 0) === booking.billInr);
for (const [i, me, other] of [[0, 'KES', 'NWA'], [1, 'NWA', 'KES']] as const) {
  const seen = JSON.stringify([invoices[i], clientShare(p, me), ships.get(`SH-${me}`)?.plan]);
  ok(`${me}'s invoice, notice and shipment never name ${other}`, !words(other).some((w) => seen.includes(w)) && !seen.includes(`PO-${other}`), seen.slice(0, 200));
}
done();
