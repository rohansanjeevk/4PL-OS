// Fuel priced ahead (#1390): a leg in a week with no diesel price yet is priced at the latest price on record and called
// an estimate, as a booking made at the weekend for Monday is; a week that has passed never borrows a price (the freight
// audit), and an estimated price never books alone.
import { ok, done } from './_ok';
import { dieselAhead, dieselFor, fuelLine, weekStart } from '../../src/kernel/surcharges';
import { sampleDieselWeeks } from '../../src/kernel/samplecards';
import type { RateCard } from '../../src/kernel/audit';

const D = 864e5;
const IST = 19_800_000;
// Saturday, Sunday and Monday (11:30 India time) around the week of 28 December 2026
const days = { saturday: Date.UTC(2026, 11, 26, 6), sunday: Date.UTC(2026, 11, 27, 6), monday: Date.UTC(2026, 11, 28, 6) };
ok('the days are the weekdays they say', new Date(days.saturday + IST).getUTCDay() === 6 && new Date(days.sunday + IST).getUTCDay() === 0 && new Date(days.monday + IST).getUTCDay() === 1);

const card = { id: 'rc:test', version: 1, ccy: 'INR', fuel: { baseInrPerL: 80, stepInr: 1, pctPerStep: 1 } } as unknown as RateCard;
for (const [name, now] of Object.entries(days)) {
  const prices = new Map(sampleDieselWeeks(now).map((p) => [p.weekStart, p]));
  const nextMonday = weekStart(now) + 7 * D + 9 * 36e5;
  const leg = { milestones: [{ plannedAt: nextMonday }] } as never;
  // the practice prices stop at the current week, so next week has none yet
  ok(`${name}: next week has no price of its own`, !dieselFor(prices, nextMonday));
  const a = dieselAhead(prices, nextMonday, now);
  ok(`${name}: priced ahead at the latest price on record, as an estimate`, !!a && a.estimate && a.price.weekStart === weekStart(now));
  const f = fuelLine(card, leg, 100_000, prices, now);
  ok(`${name}: the fuel line is worked out and says it is an estimate`, !!f && !!f.estimate && /estimate/.test(f.why) && f.amount >= 0, f?.why);
  ok(`${name}: without pricing ahead (the audit) the same leg has no fuel line`, fuelLine(card, leg, 100_000, prices) === null);
  const own = fuelLine(card, { milestones: [{ plannedAt: now }] } as never, 100_000, prices, now);
  ok(`${name}: a leg this week uses its own week's price, not an estimate`, !!own && !own.estimate);
}
// a week that has passed never borrows a price, even when pricing ahead
const now = days.monday;
const prices = new Map(sampleDieselWeeks(now).map((p) => [p.weekStart, p]));
const past = weekStart(now) - 14 * D;
prices.delete(past);
ok('a past week with no price stays without one', dieselAhead(prices, past + D, now) === null);
ok('with no price on record at all there is nothing to estimate from', dieselAhead(new Map(), now + 7 * D, now) === null);
done();
