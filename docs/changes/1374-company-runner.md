## Practice year: the runner (#1374)

`src/kernel/company/run.ts` runs one made-up company step by step on a clock of its own, in memory and with no browser:
the simulator's shipments, orders and tenders, milestones and papers as they fall due, the outside world's answers, then
whoever decides. There are four ways to decide: nobody, the app's rules with a stand-in person, the agents proposing, and
the agents acting alone inside their limits. Every agent write goes through the real gate (`agents/gate.ts`), and
anything the gate refuses is recorded with its reason. The same settings always give the same run.
`pnpm check companyrun` runs 90 days of a company of about 200 shipments twice, each way, and prints the timings.
Everything in a run is simulated.
