// #1472: date/parse sweep. Profiling intake at 10,000 shipments (seed 1472, 180 days) put the
// dominant date cost in readDate: a 10,000-row sheet's date cells are read again by the column
// check (holds), the order check (checkColumns) and the cleaning (cleanRows), and the regex
// chain cost about 0.9 µs a cell — 20,000 date cells about 18 ms, holds over all eight columns
// about 113 ms, cleanRows with two date columns about 43 ms. The shapes a sheet writes most
// (yyyy-mm-dd, dd/mm/yyyy, d Mon yyyy, those with a plain time, Excel day numbers) are now read
// by arithmetic, and anything else falls through to the same chain as before. The hashes below
// were captured from the old code, so every cell must read exactly as it did.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { cleanRows, findTable, readDate, type DateStyle } from '../../src/kernel/sheetclean';
import type { KernelEvent } from '../../src/kernel/types';

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};

// the seeded sheet: 2,000 shipments as a sheet someone sent, dates day-first as typed
const now = Date.UTC(2026, 11, 28, 12);
const events: KernelEvent[] = [];
for (let i = 0; i < 2000; i++) {
  const { id, plan, createdAt } = makePlan(i, 1472, now, 180);
  const created = creationEvent(id, plan, createdAt);
  const fake = project([created], now).get(id)!;
  const due = dueEvents(fake, new Set(), now);
  events.push(created, ...due, ...papersFor(id, plan, due, createdAt, now));
}
const f = (t: number) => { const d = new Date(t); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`; };
const raw: string[][] = [['Ref', 'Origin', 'Destination', 'Carrier', 'Depart', 'Arrive', 'Weight', 'Mode']];
for (const s of project(events, now).values())
  raw.push([s.plan.ref, s.plan.origin, s.plan.destination, s.legs[0]?.partyId ?? '', f(s.legs[0].milestones[0].plannedAt), f(s.plannedEta), String(s.plan.weightKg), s.modes[0]]);
const table = findTable(raw, []);
const clean = cleanRows(table, { depart: 'Depart', arrive: 'Arrive', weight: 'Weight' }, { dates: ['depart', 'arrive'], numbers: ['weight'], weight: 'weight' }, {});
ok('cleaned seeded sheet unchanged', hash(JSON.stringify(clean.rows)) === '66b59d54' && clean.bad.length === 2000 && clean.noTime.size === 2000);

// every day/month pairing either way round, leap years and the year bounds included
const sweep: string[] = [];
for (const y of [1999, 2000, 2026, 2028, 2100, 2101])
  for (let a = 0; a <= 32; a++)
    for (let b = 0; b <= 13; b++)
      for (const style of [undefined, 'dmy', 'mdy'] as (DateStyle | undefined)[])
        sweep.push(JSON.stringify(readDate(`${String(a).padStart(2, '0')}/${String(b).padStart(2, '0')}/${y}`, style)));
ok('day/month sweep unchanged', hash(sweep.join('|')) === '92706d4');

// Excel day numbers across the whole accepted range, with times
const serials: string[] = [];
for (let v = 20001; v < 80000; v += 37) serials.push(JSON.stringify(readDate(String(v))), JSON.stringify(readDate(`${v}.5`)), JSON.stringify(readDate(`${v}.25`)));
ok('Excel day numbers unchanged', hash(serials.join('|')) === '317eb709');

// the edge forms, as the old code read them
const edges: [string, DateStyle | undefined, string][] = [
  ['2026-12-03', undefined, '{"iso":"2026-12-03"}'],
  ['2026/12/3', undefined, '{"iso":"2026-12-03"}'],
  ['202612031430', undefined, '{"iso":"2026-12-03 14:30","hasTime":true}'],
  ['03/12/2026', 'dmy', '{"iso":"2026-12-03"}'],
  ['03/12/2026', 'mdy', '{"iso":"2026-03-12"}'],
  ['03/12/2026', undefined, '{"ambiguous":true}'],
  ['13/12/2026', undefined, '{"iso":"2026-12-13"}'],
  ['12/13/2026', undefined, '{"iso":"2026-12-13"}'],
  ['31/02/2026', 'dmy', '{}'],
  ['29/02/2028', 'dmy', '{"iso":"2028-02-29"}'],
  ['29/02/2100', 'dmy', '{}'],
  ['29/02/2000', 'dmy', '{"iso":"2000-02-29"}'],
  ['3 Dec 2026', undefined, '{"iso":"2026-12-03"}'],
  ['03 Dec 2026', undefined, '{"iso":"2026-12-03"}'],
  ['3rd December 2026', undefined, '{"iso":"2026-12-03"}'],
  ['Dec 3, 2026', undefined, '{"iso":"2026-12-03"}'],
  ['Mon 3 Dec 2026', undefined, '{"iso":"2026-12-03"}'],
  ['2026-12-03 14:30', undefined, '{"iso":"2026-12-03 14:30","hasTime":true}'],
  ['03/12/2026 14:30', 'dmy', '{"iso":"2026-12-03 14:30","hasTime":true}'],
  ['03/12/2026 14:30', undefined, '{"ambiguous":true}'],
  ['2026-12-03T14:30:05Z', undefined, '{"iso":"2026-12-03 14:30Z","hasTime":true}'],
  ['03/12/2026 2:30 pm', 'dmy', '{"iso":"2026-12-03 14:30","hasTime":true}'],
  ['03/12/2026 12:00 am', 'dmy', '{"iso":"2026-12-03 00:00","hasTime":true}'],
  ['03/12/2026 24:00', 'dmy', '{}'],
  ['03/12/2026 14:60', 'dmy', '{}'],
  ['46200', undefined, '{"iso":"2026-06-27","hasTime":false}'],
  ['46200.5', undefined, '{"iso":"2026-06-27 12:00","hasTime":true}'],
  ['20000', undefined, '{}'],
  ['80000', undefined, '{}'],
  ['12345', undefined, '{}'],
  ['', undefined, '{}'],
  ['  03/12/2026  ', 'dmy', '{"iso":"2026-12-03"}'],
  ['3/12/26', 'dmy', '{"iso":"2026-12-03"}'],
  ['2026-13-01', undefined, '{}'],
  ['1999-12-31', undefined, '{}'],
  ['2100-12-31', undefined, '{"iso":"2100-12-31"}'],
  ['hello', undefined, '{}'],
  ['CNSHA', undefined, '{}'],
  ['03/12/2026 hrs', 'dmy', '{"iso":"2026-12-03"}'],
  ['03/12/2026 14:30 IST', 'dmy', '{}'],
  ['03/12/2026 14:30+05:30', 'dmy', '{"iso":"2026-12-03 14:30+05:30","hasTime":true}'],
  ['03/12/2026 junk', 'dmy', '{}'],
  ['31 Apr 2026', undefined, '{}'],
];
for (const [rawCell, style, want] of edges) ok(`reads ${JSON.stringify(rawCell)} ${style ?? ''}`, JSON.stringify(readDate(rawCell, style)) === want, JSON.stringify(readDate(rawCell, style)));
done();
