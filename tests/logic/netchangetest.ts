// What-if network changes (#102): option figures from delivered legs, a no-op change gives no difference,
// moving volume mixes the two options in proportion, unknowns stay unknown, and cost, lateness and emissions
// stay apart.
import { ok, done } from './_ok';
import { optionStats, compareChange, sameOption, type OptionStats } from '../../src/kernel/netchange';

const H = 3600e3;
const leg = (party: string, from: string, to: string, transitD: number, lateH: number, mode = 'ocean') => ({ seq: 1, partyId: party, mode, from, to, details: {}, milestones: [{ code: 'X', plannedAt: 0, act: 0 }, { code: 'Y', plannedAt: transitD * 24 * H - lateH * H, act: transitD * 24 * H }] });
const ship = (l: any) => ({ id: Math.random().toString(36), plan: { weightKg: 8000 }, legs: [l], modes: [l.mode] }) as any;
const ships = [
  ...Array.from({ length: 10 }, (_, i) => ship(leg('MAEU', 'INNSA', 'NLRTM', 20 + i, i < 2 ? 72 : 0))),
  ...Array.from({ length: 10 }, (_, i) => ship(leg('HLCU', 'INNSA', 'NLRTM', 18 + i, i < 5 ? 48 : 0))),
];
const base = optionStats(ships, { mode: 'ocean', from: 'INNSA', to: 'NLRTM', partyId: 'MAEU' }, -1, new Map(), new Map(), 8000);
const alt = optionStats(ships, { mode: 'ocean', from: 'INNSA', to: 'NLRTM', partyId: 'HLCU' }, -1, new Map(), new Map(), 8000);
const anyC = optionStats(ships, { mode: 'ocean', from: 'INNSA', to: 'NLRTM' }, -1, new Map(), new Map(), 8000);
ok('an option counts only its own legs', base.legs === 10 && alt.legs === 10 && anyC.legs === 20);
ok('late share and days late come from its history', base.lateShare === 0.2 && base.daysWhenLate === 3 && alt.lateShare === 0.5 && alt.daysWhenLate === 2);
ok('transit shows the median with a range', base.transitP50 === 24.5 && base.transitP10! < base.transitP50! && base.transitP90! > base.transitP50!);
ok('the late share carries its range', base.lateLo! < 0.2 && base.lateHi! > 0.2);
ok('without a rate card the cost is unknown, not zero', base.costInr === null && base.priced === 0);
ok('emissions are estimated for a typical shipment', base.co2Kg! > 0 && alt.co2Kg! > 0);

const none = compareChange(base, base, 20, 0.5, 18000);
ok('moving to the same option changes nothing', none.share === 0 && JSON.stringify(none.before) === JSON.stringify(none.after));
const zero = compareChange(base, alt, 20, 0, 18000);
ok('moving nothing changes nothing', JSON.stringify(zero.before) === JSON.stringify(zero.after));
const half = compareChange(base, alt, 20, 0.5, 18000);
ok('late shipments mix in proportion', Math.abs(half.after.lateShipments! - (10 * 0.2 + 10 * 0.5)) < 1e-9 && Math.abs(half.before.lateShipments! - 20 * 0.2) < 1e-9);
ok('lateness cost is days late times the stated cost of a day', Math.abs(half.after.lateInr! - (10 * 0.2 * 3 + 10 * 0.5 * 2) * 18000) < 1e-6);
ok('an unknown cost stays unknown after the change and is said so', half.after.costInr === null && half.missing.some((m) => /rate card/.test(m)));
ok('the range of late shipments brackets the expectation', half.after.lateLo! < half.after.lateShipments! && half.after.lateHi! > half.after.lateShipments!);
const priced = (o: OptionStats, c: number): OptionStats => ({ ...o, costInr: c, priced: o.legs });
const pc = compareChange(priced(base, 100000), priced(alt, 90000), 20, 0.25, 18000);
ok('contract cost mixes the two options’ costs', pc.after.costInr === 15 * 100000 + 5 * 90000 && pc.before.costInr === 2000000);
ok('cost, lateness and emissions are kept as separate figures', ['costInr', 'lateInr', 'co2Kg'].every((k) => k in pc.after) && !('totalInr' in pc.after));
const empty = optionStats(ships, { mode: 'air', from: 'BOM', to: 'FRA' }, -1, new Map(), new Map(), 8000);
ok('an option with no history guesses nothing', empty.legs === 0 && empty.lateShare === null && compareChange(base, empty, 20, 0.5, 1).after.lateShipments === null);
ok('options are the same only when mode, lane and carrier all match', sameOption(base.option, { ...base.option }) && !sameOption(base.option, anyC.option));
done();
