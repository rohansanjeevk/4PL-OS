// #1472: Intl formatters built per call dominated per-row text. A date with
// options costs ~62 µs a call here and a number with options ~27 µs, against
// under 1 µs for a kept formatter, so parsing 10,000 intake rows spent about
// 2.1 s building DateTimeFormats (two per zonedToUtc). The kernel now keeps
// formatters through intl.ts (dateFormat/numberFormat) instead of building
// one per shipment, leg or row. Hashes below were captured from the old code
// on this seeded log (2,000 shipments, 180 days, seed 1472), so every date,
// amount and working string must stay byte-identical. Plain
// toLocaleString('en-IN') with no options is already cheap (the engine keeps
// it) and is left alone, as are the day-label caches in predscore/surcharges.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { parseWhen, sampleFile, zonedToUtc } from '../../src/kernel/intake';
import { practiceMail } from '../../src/kernel/intakedesk';
import { simErpOrders } from '../../src/kernel/connectors';
import { weekly, weeklyByRules, delayNoticeByRules } from '../../src/kernel/client';
import { rateText } from '../../src/kernel/negotiation';
import { inr } from '../../src/kernel/clientcontract';
import { rupees } from '../../src/kernel/exposure';
import { dayOf } from '../../src/kernel/setupcrew';
import { dayText } from '../../src/kernel/planwhy';
import { when } from '../../src/kernel/dispute';
import { measure } from '../../src/kernel/freetime';
import { localAt } from '../../src/kernel/roadtime';
import { extrasFor } from '../../src/kernel/surcharges';
import { LOC } from '../../src/kernel/ref';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 28, 12);
const events: KernelEvent[] = [];
for (let i = 0; i < 2000; i++) {
  const { id, plan, createdAt } = makePlan(i, 1472, now, 180);
  const created = creationEvent(id, plan, createdAt);
  const fake = project([created], now).get(id)!;
  const due = dueEvents(fake, new Set(), now);
  events.push(created, ...due, ...papersFor(id, plan, due, createdAt, now));
}
const ships = project(events, now);
const list = [...ships.values()];
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
// one dated row per shipment, read in its first leg's zone, as an import does
const rows = list.map((s, i) => {
  const d = new Date(now - (i % 170) * 864e5 - (i % 23) * 36e5);
  const dd = String(d.getUTCDate()).padStart(2, '0'), mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return { raw: `${dd}-${mm}-${d.getUTCFullYear()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`, tz: LOC[s.legs[0].from]?.tz ?? 'Asia/Kolkata' };
});
const parsed = rows.map((r) => parseWhen(r.raw, r.tz));
ok('seeded rows parse', parsed.every((v) => v != null), String(parsed.filter((v) => v == null).length));
ok('intake dates unchanged', hash(parsed.join(',')) === '4bce70cd', hash(parsed.join(',')));
// wall-clock conversions across zones and daylight-saving edges, plus a bad zone
const zones = ['Asia/Kolkata', 'Europe/Berlin', 'America/New_York', 'Australia/Sydney', 'UTC', 'Not/AZone'];
const zoned: number[] = [];
for (const tz of zones) for (let m = 1; m <= 12; m++) for (const d of [1, 15, 28]) zoned.push(zonedToUtc(2026, m, d, 2, 30, tz), zonedToUtc(2026, m, d, 23, 59, tz));
ok('zoned conversions unchanged', hash(zoned.join(',')) === 'ae68806f', hash(zoned.join(',')));
// client text: weekly summaries for every client, delay notices for 500 shipments
const clients = [...new Set(list.map((s) => s.plan.clientId))];
const clientText = clients.map((c) => weeklyByRules(weekly(list, c, now, []), true)).concat(list.slice(0, 500).map((s) => delayNoticeByRules(s, true)));
ok('client dates unchanged', hash(JSON.stringify(clientText)) === '807f6a5', hash(JSON.stringify(clientText)));
// amounts with options: ties, lakh/crore grouping, negatives, paise
const vals = [0, 1, 999, 1000, 1234.565, 1234.575, 99999.995, 100000, 1234567.891, 12345678.5, -1234.565, -100000.25, 0.005, 0.015, 2.675, 1e9 + 0.125];
const amounts = vals.flatMap((v) => [rateText(v, 'INR'), rateText(v, 'USD'), rateText(v, 'EUR'), inr(v), rupees(v), rupees(Math.round(v))]);
ok('amounts unchanged', hash(amounts.join('|')) === 'd52f460b', hash(amounts.join('|')));
// the same amounts swept against Intl itself, so grouping and ties match by construction
let swept = 0, differs = 0;
for (let i = -20000; i <= 20000; i += 7) {
  const v = i * 37.125;
  swept++;
  if (rateText(v, 'INR') !== `INR ${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`) differs++;
  if (inr(v) !== `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`) differs++;
}
ok('amounts match Intl over a sweep', differs === 0, `${swept} values, ${differs} differ`);
// day labels and place times over the seeded legs
const legText = list.flatMap((s) => s.legs.map((l) => ({ l, at: (l as { arriveAt?: number }).arriveAt })).filter((x) => Number.isFinite(x.at)).map(({ l, at }) => `${dayOf(at!)}|${dayText(new Date(at!).toISOString().slice(0, 10))}|${when(at!, l.to)}|${localAt(at!, LOC[l.to]?.tz ?? 'Asia/Kolkata').min}/${localAt(at!, LOC[l.to]?.tz ?? 'Asia/Kolkata').day}`));
ok('leg day labels unchanged', hash(legText.join('\n')) === '811c9dc5', hash(legText.join('\n')));
// free-time measure with weekend/holiday skipping, per ocean leg
const sched = { direction: 'import', kind: 'demurrage', port: 'INNSA', equipment: '40HC', freeDays: 5, perDay: 5000, slabs: [{ through: 7, rate: 5000 }, { through: null, rate: 9000 }], ccy: 'INR', holidays: ['2026-12-25'], skipWeekends: true } as never;
const ocean = list.flatMap((s) => s.legs.filter((l) => l.mode === 'ocean').map((l) => (l as { arriveAt?: number }).arriveAt).filter((at): at is number => Number.isFinite(at)));
const measured = ocean.map((at) => measure(at - 20 * 864e5, at, sched));
ok('free-time figures unchanged', hash(JSON.stringify(measured)) === '741638a5', hash(JSON.stringify(measured)));
// per-tonne extra why text, per shipment
const card = { version: 3, extras: [{ code: 'OTHER', rate: 250, ccy: 'INR', unit: 'tonne' }] } as never;
const extras = list.map((s) => extrasFor(card, s, s.legs[0], undefined).expected[0]?.why ?? '');
ok('extra charge text unchanged', hash(extras.join('\n')) === 'df84f98', hash(extras.join('\n')));
// sample import files, practice mail and the simulated ERP orders write local dates per row
const samples = [sampleFile('dcsa', list, now), sampleFile('fsu', list, now), sampleFile('road', list, now), ...practiceMail(list, now), simErpOrders(now)];
ok('sample local dates unchanged', hash(JSON.stringify(samples)) === '6d39181a', hash(JSON.stringify(samples)));
done();
