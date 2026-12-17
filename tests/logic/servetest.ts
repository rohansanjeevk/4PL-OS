// Cost to serve (#123): contribution per shipment from measured parts, estimates kept apart, roll-ups with the
// middle half of margins, and the price rise that would reach the target.
import { ok, done } from './_ok';
import { serveRows, serveGroups, DEFAULT_ASSUMPTIONS } from '../../src/kernel/costserve';

const H = 3600e3;
const ship = (id: string, clientId: string, lateH = 0) => ({ id, plan: { ref: id.toUpperCase(), clientId, origin: 'INNSA', destination: 'NLRTM' }, modes: ['ocean'], legs: [{ seq: 1, mode: 'ocean', from: 'INNSA', to: 'NLRTM', partyId: 'MAEU' }], plannedEta: 1000 * H, actualDelivery: (1000 + lateH) * H }) as any;
const row = (s: any, revenueInr: number | null, costInr: number | null, recoveredInr = 0) => ({ s, revenueInr, costInr, marginInr: null, recoveredInr, revenue: null });
const rows = [row(ship('a', 'KES'), 100000, 80000), row(ship('b', 'KES', 72), 100000, 95000, 2000), row(ship('c', 'AUR'), 50000, 60000), row(ship('d', 'AUR'), null, 40000), row({ ...ship('e', 'AUR'), actualDelivery: undefined }, 1, 1)];
const lc = (s: any) => (s.plan.clientId === 'KES' ? { perDay: 5000, perLate: 10000, cap: 20000, parts: [], assumed: false } : { perDay: 18000, perLate: 0, parts: [], assumed: true });
const exc = [{ shipmentId: 'b' }, { shipmentId: 'b' }, { shipmentId: 'c' }] as any;
const { rows: r, unpriced } = serveRows({ rows: rows as any, dndByShipment: new Map([['b', 6000]]), exceptions: exc, lateCost: lc as any, assume: DEFAULT_ASSUMPTIONS });
ok('only delivered shipments priced on both sides are counted; the rest are reported', r.length === 3 && unpriced === 1);
const b = r.find((x) => x.id === 'b')!;
ok('contribution is revenue − freight − demurrage and detention + recovered', b.contributionInr === 100000 - 95000 - 6000 + 2000);
ok('handling is an estimate from the stated assumptions, not in the contribution', b.handlingInr === (2 * 20 * 600) / 60 && b.exceptions === 2);
ok('a late shipment takes the client’s agreed penalty, capped', b.latePenaltyInr === 20000);
ok('no penalty is counted where only the fallback is known', serveRows({ rows: [row(ship('z', 'AUR', 72), 10, 5)] as any, dndByShipment: new Map(), exceptions: [], lateCost: lc as any, assume: DEFAULT_ASSUMPTIONS }).rows[0].latePenaltyInr === 0);
ok('an on-time shipment has no penalty', r.find((x) => x.id === 'a')!.latePenaltyInr === 0);

const g = serveGroups(r, 'client', 0.1);
const kes = g.find((x) => x.key === 'KES')!,
  aur = g.find((x) => x.key === 'AUR')!;
ok('groups come worst margin first', g[0].key === 'AUR');
ok('a group’s margin is its contribution over its revenue', Math.abs(kes.margin! - 21000 / 200000) < 1e-9 && kes.shipments === 2);
ok('the range is the middle half of the shipments’ own margins', Math.abs(kes.marginLo! - (0.01 + 0.25 * 0.19)) < 1e-9 && Math.abs(kes.marginHi! - (0.01 + 0.75 * 0.19)) < 1e-9);
ok('a group at the target needs no repricing', kes.repriceBy === null);
ok('a losing group shows the price rise that reaches the target', aur.losing === 1 && Math.abs(aur.repriceBy! - (60000 / 0.9 / 50000 - 1)) < 1e-9);
ok('the estimates are summed apart from the measured figures', kes.handlingInr === 400 && kes.latePenaltyInr === 20000 && kes.contributionInr === 21000);
ok('rolling up by lane, mode and carrier keeps every shipment', (['lane', 'mode', 'carrier'] as const).every((by) => serveGroups(r, by, 0.1).reduce((a, x) => a + x.shipments, 0) === 3));
done();
