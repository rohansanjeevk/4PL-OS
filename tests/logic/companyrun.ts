// The practice year's runner (#1374), as a diagnostic: 90 days of a company of about 200 shipments, run twice with the
// same settings, must give the same log. Prints how long each run took, and what the agents did. Simulated.
import { runCompany } from '../../src/kernel/company/run';
import type { DeciderKind, RunSettings } from '../../src/kernel/company/contract';

const days = Number(process.env.DAYS ?? 90);
const once = process.env.ONCE === '1'; // one run of each way, for a long run: says nothing about identical logs
const ways = (process.env.WAYS ?? 'nobody,rules,agents-propose,agents-alone').split(',') as DeciderKind[];
const base = (kind: DeciderKind): RunSettings => ({
  seed: 7,
  start: Date.UTC(2027, 0, 4),
  days,
  stepH: 6,
  size: { clients: 4, lanes: 8, shipmentsPerWeek: 16 },
  decider: { kind } as RunSettings['decider'],
  world: 'ordinary',
  approver: { hours: [9, 18], delayH: 4, minutesEach: 5, assumes: 'about five minutes a decision; not measured', errorRate: 0.05, perDay: 40 },
});
const fp = (log: { id: string }[]) => log.map((e) => e.id).join('|');
for (const kind of ways) {
  const t0 = performance.now();
  const a = runCompany(base(kind));
  const t1 = performance.now();
  const b = once ? a : runCompany(base(kind));
  const t2 = performance.now();
  const same = fp(a.log) === fp(b.log) && JSON.stringify(a.log) === JSON.stringify(b.log);
  const created = a.log.filter((e) => e.type === 'SHIPMENT_CREATED').length;
  const loads = a.log.filter((e) => e.type === 'LOAD_PLANNED').length;
  const booked = a.log.filter((e) => e.type === 'LOAD_BOOKED').length;
  const count = (t: string) => a.log.filter((e) => e.type === t).length;
  const proposals = a.log.reduce((n, e) => n + (e.type === 'AGENT_PROPOSED' && !e.shadow ? e.proposals.length : 0), 0);
  const alone = a.log.filter((e) => e.type === 'AGENT_DONE' && e.alone).length;
  console.log(`${kind}: ${days} days, ${created} shipments ran, and ${loads} orders were put out to tender, of which ${booked} were booked; ${a.log.length} events; runs took ${((t1 - t0) / 1000).toFixed(1)} s and ${((t2 - t1) / 1000).toFixed(1)} s; identical logs: ${once ? 'not checked' : same ? 'yes' : 'NO'}`);
  console.log(`  proposals ${proposals}, done alone ${alone}, done with a person ${count('AGENT_DONE') - alone}, decisions by the person ${a.decisions.length}, refusals ${a.refusals.length}, tenders ${count('TENDER_SENT')}, chases sent ${count('OUTREACH_SENT')}`);
  const made = a.log.filter((e) => e.type === 'AGENT_BOOKING_MADE');
  console.log(`  Carrier desk: proposed ${count('AGENT_BOOKING_PROPOSED')}, booked alone ${made.filter((e) => e.alone).length}, booked with a person ${made.filter((e) => !e.alone).length}, refused by the person ${a.log.filter((e) => e.type === 'AGENT_BOOKING_DECIDED' && e.decision === 'refused').length}`);
  const why = new Map<string, number>();
  for (const r of a.refusals) why.set(r.why.slice(0, 120), (why.get(r.why.slice(0, 120)) ?? 0) + 1);
  for (const [w, n] of [...why].sort((x, y) => y[1] - x[1]).slice(0, 6)) console.log(`  refused ${n}x: ${w}`);
  if (!same) process.exitCode = 1;
}
