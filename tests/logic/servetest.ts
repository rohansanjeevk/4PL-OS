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
// ---- TDABC (#721): estimated activity cost apart from measured, whale curve, what-ifs ----
import { DEFAULT_RATES, profileGroups, projectTdabc, rateErrors, tdabcRows, tdabcWhatIf, whaleCurve } from '../../src/kernel/costserve';
const rich = ship('f', 'KES');
rich.plan.pieces = 40; rich.plan.lines = [{ sku: 'A' }, { sku: 'B' }, { sku: 'C' }];
rich.legs.push({ seq: 2, mode: 'warehouse', from: 'INNSA', to: 'INNSA', partyId: 'W', milestones: [{ code: 'WH_IN', plannedAt: 0, act: 0 }, { code: 'WH_OUT', plannedAt: 0, act: 2 * 24 * H }] });
const td = serveRows({ rows: [row(rich, 200000, 150000), row(ship('g', 'AUR'), 30000, 45000)] as any, dndByShipment: new Map(), exceptions: [{ shipmentId: 'f' }] as any, lateCost: lc as any, assume: DEFAULT_ASSUMPTIONS, claimsByShipment: new Map([['f', 1]]) });
const f = td.rows.find((x) => x.id === 'f')!;
ok('drivers are counted from the shipment facts', f.pieces === 40 && f.lines === 3 && f.dwellDays === 2 && f.claims === 1 && f.exceptions === 1);
ok('the order profile names mode, size band and service level', f.profile === 'ocean · 11–100 pieces · penalty terms');
const est = tdabcRows(td.rows, DEFAULT_RATES);
const ef = est.find((x) => x.id === 'f')!;
const act = (a: string) => ef.activities.find((x) => x.activity === a)!;
ok('a time equation is base minutes plus minutes per driver unit', act('handling').minutes === 15 + 0.5 * 40 && act('picking').minutes === 5 + 3 * 3 && act('storage').minutes === 6 * 2);
ok('estimated activity cost is minutes times the rate', Math.abs(act('claims').costInr - (90 * 600) / 60) < 1e-9);
ok('an activity that never touches the order costs no base minutes', tdabcRows([td.rows.find((x) => x.id === 'g')!], DEFAULT_RATES)[0].activities.find((x) => x.activity === 'picking')!.costInr === 0);
ok('estimated handling is never added to measured contribution', f.contributionInr === 50000 && !('totalCostInr' in ef) && ef.estimatedActivityInr > 0);
const doubled = tdabcRows(td.rows, DEFAULT_RATES.map((r) => ({ ...r, costPerHourInr: r.costPerHourInr * 2 })));
ok('changing the rates moves only the estimate, never the measured figures', Math.abs(doubled[0].estimatedActivityInr - 2 * est[0].estimatedActivityInr) < 1e-6 && td.rows[0].contributionInr === 50000);
const pg = profileGroups(td.rows, est);
ok('cost per order by profile keeps measured and estimated in separate fields', pg.length === 2 && pg.every((g) => g.estimatedActivityPerOrderInr > 0 && g.revenuePerOrderInr > 0) && pg[0].contributionPerOrderInr < pg[1].contributionPerOrderInr);
const whale = whaleCurve(td.rows);
ok('the whale curve peaks at the profitable clients and the tail is given back', whale.peakClients === 1 && whale.peakInr === 50000 && whale.tailInr === 15000 && whale.points[1].cumulativeContributionInr === 35000);
const wi = tdabcWhatIf(td.rows, DEFAULT_RATES, { minOrderInr: 50000, consolidationShare: 0.5, serviceMinutesFactor: 1 });
ok('a minimum order reports below-minimum measured and estimated apart', wi.ordersBelowMin === 1 && wi.belowMinContributionInr === -15000 && wi.belowMinEstimatedInr > 0);
ok('delivering less often saves estimated base time only', wi.estimatedWhatIfInr < wi.estimatedNowInr);
ok('a higher service level spends more estimated exception and admin time', tdabcWhatIf(td.rows, DEFAULT_RATES, { serviceMinutesFactor: 2 }).estimatedWhatIfInr > wi.estimatedNowInr);
ok('rates need a source and a positive cost per hour', rateErrors(DEFAULT_RATES.map((r) => ({ ...r, source: '' }))).length === 6 && rateErrors(DEFAULT_RATES).length === 0);
const ev = (rates: any, at: number) => ({ type: 'TDABC_RATES_SET', rates, recordedAt: at, actor: 'admin-1' }) as any;
ok('the latest valid admin rates win; invalid ones are ignored', projectTdabc([ev(DEFAULT_RATES.map((r) => ({ ...r, source: 'Time study, Dec' })), 1), ev([{ activity: 'handling' }], 2)]).setByAdmin === true && projectTdabc([]).setByAdmin === false);

done();
