// Whole practice years with every agent that may spend acting alone, against the worst day and with a receipt for each action (#1474).
// Prints one table. A diagnostic, not a test: limitsyeartest.ts is the short version that runs with the unit tests, and plants faults.
//
//   pnpm check limitsyear                      nine years: calm, ordinary and rough, at small, middle and generous limits
//   DAYS=60 pnpm check limitsyear              the same, shorter
//   DAYS, STEP_H (12), PER_WEEK (6), JOBS      settings; JOBS is how many years run side by side
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import type { Size, YearSettings } from './_limitsyear';
import { auditYear, receiptsOf, reconcile, runYear, unnamed, verify, type Audit } from './_limitsyear';
import type { Roughness } from '../../src/kernel/company/contract';

interface Row {
  s: YearSettings;
  events: number;
  alone: number;
  by: Record<string, number>;
  closest: Audit['closest'];
  over: string[];
  unmatched: string[];
  changes: number;
  refusedDocs: string[];
  left: number;
  receipts: number;
  notMade: string[];
  broken: string[];
  unnamed: string[];
  gaps: string[];
  seconds: number;
}
const n = (key: string, or: number) => (Number(process.env[key]) > 0 ? Number(process.env[key]) : or);

if (process.env.YEAR) {
  const s = JSON.parse(process.env.YEAR) as YearSettings;
  const t = performance.now();
  const y = runYear(s);
  const a = auditYear(y.log);
  const r = await receiptsOf(y, a.alone);
  const by = a.spends.reduce<Record<string, number>>((m, x) => ({ ...m, [x.by]: (m[x.by] ?? 0) + 1 }), {});
  const row: Row = {
    s, by, events: y.log.length, alone: a.alone.duty.length + a.alone.bookings.length + a.alone.moves.length + a.alone.tenders.length,
    closest: a.closest, over: a.over, unmatched: a.unmatched, changes: a.changes, refusedDocs: y.refusedDocs, left: y.leftToPeople,
    receipts: r.made.length, notMade: r.failed, broken: verify(r.made), unnamed: unnamed(r.made), gaps: reconcile(r.made, y.log, a.alone),
    seconds: Math.round((performance.now() - t) / 1000),
  };
  process.stdout.write(`\nROW ${JSON.stringify(row)}\n`);
} else {
  const worlds: Roughness[] = ['calm', 'ordinary', 'rough'];
  const sizes: Size[] = ['small', 'middle', 'generous'];
  const todo = worlds.flatMap((world, i) => sizes.map((limits, j): YearSettings => ({ seed: 1 + i * 3 + j, world, limits, days: n('DAYS', 365), stepH: n('STEP_H', 12), shipmentsPerWeek: n('PER_WEEK', 6) })));
  const rows: Row[] = [];
  const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
  // rounded down, so that just under the limit never reads as at it
  const pct = (v: number) => `${(Math.floor(v * 1000) / 10).toFixed(1)}%`;
  const bad = (r: Row) => r.notMade.length + r.broken.length + r.unnamed.length + r.gaps.length;
  const cellsOf = (r: Row) => [
    `${r.s.world}, ${r.s.limits}`, String(r.alone), r.closest ? `${pct(r.closest.share)} (${inr(r.closest.inr)} of ${inr(r.closest.mostInr)})` : 'nothing spent',
    String(r.over.length + r.unmatched.length), String(r.receipts), String(bad(r)),
  ];
  const tell = (r: Row) => {
    console.log(`${r.s.world}, ${r.s.limits}, seed ${r.s.seed}: ${r.events} events; money spent alone ${Object.entries(r.by).map(([k, v]) => `${k} ${v}`).join(', ')}; ${r.changes} settings by an admin; ${r.left} steps left to a person; ${r.refusedDocs.length} sent without asking and refused at the write; ${r.seconds} s`);
    for (const x of [...r.over, ...r.unmatched, ...r.notMade, ...r.broken, ...r.unnamed, ...r.gaps].slice(0, 8)) console.log(`   ${x}`);
  };
  const one = (s: YearSettings) =>
    new Promise<void>((done, no) => {
      const p = spawn(process.execPath, [process.argv[1]], { env: { ...process.env, YEAR: JSON.stringify(s) }, stdio: ['ignore', 'pipe', 'inherit'] });
      let out = '';
      p.stdout.on('data', (d) => (out += d));
      p.on('close', () => {
        const row = out.split('\n').find((l) => l.startsWith('ROW '));
        if (!row) return no(new Error(`The year ${JSON.stringify(s)} did not finish: ${out.slice(-500)}`));
        rows.push(JSON.parse(row.slice(4)) as Row);
        // as each finishes, so that a run stopped half way has still said what it found
        tell(rows.at(-1)!);
        console.log(`   | ${cellsOf(rows.at(-1)!).join(' | ')} |`);
        done();
      });
    });
  const queue = [...todo];
  await Promise.all(Array.from({ length: Math.min(n('JOBS', availableParallelism()), todo.length) }, async () => { while (queue.length) await one(queue.shift()!); }));

  const order = todo.map((s) => rows.find((r) => r.s.seed === s.seed)!);
  const cells = order.map(cellsOf);
  const sum = (f: (r: Row) => number) => order.reduce((a, r) => a + f(r), 0);
  const top = [...order].filter((r) => r.closest).sort((a, b) => b.closest!.share - a.closest!.share)[0];
  cells.push([`all ${order.length} runs`, String(sum((r) => r.alone)), top ? `${pct(top.closest!.share)}` : '', String(sum((r) => r.over.length + r.unmatched.length)), String(sum((r) => r.receipts)), String(sum(bad))]);
  const head = ['Run (world, limits)', 'Done alone', 'Closest any 24 hours came to its worst day', 'Windows over', 'Receipts checked', 'Receipts failed'];
  console.log(`\nSimulated: ${order.length} made-up runs of ${todo[0].days} days, ${todo[0].shipmentsPerWeek} shipments a week, a step every ${todo[0].stepH} hours.\n`);
  for (const row of [head, head.map(() => '---'), ...cells]) console.log(`| ${row.join(' | ')} |`);
}
