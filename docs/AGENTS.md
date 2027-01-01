# Agents

How agents do everyday work in 4PL OS, where they run, and how to add one. The epic is #1180.

**The team is the one in the ops room** (`AGENT` in `src/kernel/ops.ts`), plus three desks that only do everyday work: Intake, Planning and the Checker. A new job is a new **duty** of an existing agent. Never add a second agent for work one already does.

## Always

- **A person is always needed** to contact a client, spend above a limit, file with an authority or change a limit.
- **Everything starts in shadow, with limits at zero.** Only an admin changes a mode or a limit. Anyone who works here can stop an agent; only an admin starts it again.
- **Judgement is a pure function** of the facts, the time and the policy. It works by rules with no AI. Claude may reword a reason; its words decide nothing.
- **Every number is the app's own**, and every proposal shows its reason and evidence.
- **What an agent may write is listed in code** (`agents/registry.ts`), and checked on every write (`agents/gate.ts`).

## Modes

| Mode | What happens |
|---|---|
| Off | It does not run |
| Shadow | It records what it would have done and shows nobody. Once a person has decided, the two are compared |
| Proposes | Each proposal waits for a person |
| Acts alone | It does what the limits allow, for the kinds of action that have earned it. The rest waits |

A kind of action earns acting alone by the ops room's own rule (`autonomy.ts`): enough decisions by people that agreed with it, enough good outcomes, and both clear of the bars an admin sets. One bad outcome takes it away until a later good one.

The limits count a rolling 24 hours: how many actions, the most for one, and the most together. At zero actions nothing is done alone, not even what costs nothing.

## The most they could do in a day

`src/kernel/exposure.ts` (#1382) adds up the limits in force: the most all agents together could commit in any 24 hours with nobody approving it, and the actions that reach it. It assumes the worst about everything that is not a setting: every kind of action has earned acting alone, there is work enough, and each action costs up to its limit.

- **One limit that all agents share** (#1459, `src/kernel/sharedlimit.ts`). It sits on top of each one's own limits and replaces none, so it can only make the rules stricter. An admin sets it (`AGENT_SHARED_LIMIT_SET`); at zero, where it starts, nothing that spends goes ahead alone. Each gate asks `sharedWaits` or `sharedLeft`, and `guardShared` checks every write once more inside the kernel's `put`: after the gates, with what was written here and is not back in the log yet, and with nothing awaited before the write is held. So two agents on one page cannot both use the last of it. Two people's pages that write in the same instant still can: that check has to be in the database (#1464), and until then the live workspace has no shared limit and spends nothing alone.
- **The ops room's day counts every plan** (#1395). `perIncidentInr` is the budget of one plan; `perDayInr` is the most all plans may order alone in any 24 hours, starting at zero. `spentAlone` reads what has gone, `withinLimits` gives a plan only what is left, and `guardRoom` checks it again as each record is written. It is refused to turn on acting alone without one, and a setting saved before there was one lets nothing go alone.
- **A new way to act alone, or a new limit, needs a channel in `channelsOf`,** with a limit for the day, and a part in `sharedParts`. Without them the figure is too low; `guardShared` refuses spending that no part counts.
- It covers one document at a time, as the app writes them. `tests/logic/exposuretest.ts` compares it with a search of every sequence and with random runs of the real gates. `tests/logic/sharedlimittest.ts` does the same for the shared limit, with all three gates on one log whose writes come back late.

## The Checker

A second reading of every proposal before anything is done (`src/kernel/checker.ts`, #1189). It reads the log itself, never another agent's judgement, and takes nothing in a proposal's evidence as true. It looks for seven things: the right shipment, facts still current, money that adds up, contract terms, capacity left, no client told, and a record behind each step.

- **It can only make things stricter.** It returns faults. A fault sends the proposal to a person with the reason; no result approves anything, lifts a limit or replaces another check. A person may still approve.
- **Its rules always run**, on every write, in all three places that act without a person: the agents' gate, carrier bookings (`proposalWaits` for the desk, `autopilotWaits` for the autopilot, the one gate of #1209) and the ops room's moves (`decisionEvents`). What was recorded before is never trusted.
- **Claude may add a fault** before something goes ahead alone, or when a person asks. It is not shown the first agent's reason. A fault it cannot quote from the facts counts, without its words. When it fails, answers badly or says all is well, the rules' result stands.
- **It has no mode and no limit**, as it does nothing by itself. Stopping it stops everything from going alone.
- Findings are recorded as `AGENT_CHECKED`, once per set of faults. Shadow proposals are not checked, as they wait for nobody.

**How good it is** (simulated, rules only, 27 December 2026):

| | Caught | Range (95%) |
|---|---|---|
| New kinds of fault: 18 kinds written after the rules were settled | 58 of 603, 10% | 7% to 12% |
| The same, by kind: caught more often than not | 2 of 18 | 3% to 33% |
| False alarms on untouched proposals | 0 of 1,302 | 0% to 0.3% |
| False alarms on changes that are in order, such as freight split over two lines | 0 of 216 | 0% to 1.7% |

**Rules catch the kinds they know, and little else.** This is the fourth such round. The first was caught 73% of the time, the second 55%, the third 23%. #1242 then taught the rules four money kinds from the third. Old and new rules on the same sets, on six workspaces neither had seen:

| | Before #1242 | After |
|---|---|---|
| The four kinds taught | 0 of 140 | 135 of 140, 96% (92% to 99%) |
| Every other kind the rules know | 2,092 of 2,183, 96% | 2,097 of 2,183, 96% |
| The third round's kinds still not taught | 139 of 468, 30% | 139 of 468, 30% |
| New kinds (the fourth round) | 58 of 603, 10% | 58 of 603, 10% |

**Teaching them did not help on new kinds: the score is the same, kind by kind.** A lower figure than the last round says the kinds chosen are harder, not that the rules got worse. The rules were committed before the round was written, and the round before its result was read; but one author wrote both, so the kinds are not blind. Claude's own look has never been measured on a held-out set with live Claude, and that is where new kinds would have to be caught. Quote the newest round, never the test on known kinds. The practice world has only simulated work, so expect some false alarms on real work.

Money rules (#1227, #1242), each with the ordinary cases it must leave alone in `tests/logic/checkermoneytest.ts`:

| It flags | It leaves alone |
|---|---|
| GST that is not 5, 12 or 18%, GST from a carrier on reverse charge, or a rate that at least three other invoices of the carrier all differ from | A carrier with fewer other invoices, or whose invoices already differ |
| The same charge on an earlier waiting invoice, or a paid one | An invoice that replaces one in dispute; the same small fee on two legs one carrier ran |
| Detention, demurrage or air storage beyond the time on record, or with no record of the time | Container terms by port and box, which only the freight audit works out |
| A truck invoice dated over a day before the pickup; ocean and air over seven days | Freight billed at booking |
| A chase that promises to pay or names an amount | |
| Fuel above what the card's diesel clause gives at the price of the pickup week, or with no diesel price on record for that week | Fuel at or under the clause; a flat fuel charge on a card with no clause |
| A credit note put up for payment as an invoice | An invoice with a credit line on it |
| One charge on several lines that together pass what was agreed for the legs the carrier ran | A charge split over lines that add up to the price; lines a person accepted. Warehouse storage by the pallet and day is not bounded, and those are the 5 of 140 missed |
| A bill at a dearer card put on record after the job was done, where an earlier version gave less | A first card entered late, or a later card at the same price or lower. A yearly price rise entered late will wait for a person until it is approved |

It still misses, from the third round: a booking with a carrier that turned the leg down or for a cancelled order, an ops room move with an inflated saving or that makes lateness more likely, a chase that accepts blame, shares a penalty, names the wrong place or has a wrong digit, a step from another carrier's message, and an invoice paid before the proof of delivery (`tests/logic/_checkerround3.ts`); and a made-up reason. From the fourth: fourteen kinds, listed with their counts by `tests/logic/checkerheldouttest.ts`. When you teach it one of those, move that kind to `checkerplants.ts` and write a whole new round.

## Two runtimes, one agent

The judgement is the same code in both. Only the runner differs, and no agent may contain code that works in one version only.

| | Claude artifact | Standalone site |
|---|---|---|
| When agents run | Only while someone has the app open: every five minutes, in one tab | While a page is open. Every 15 minutes in the scheduled worker once #1191 lands |
| Overnight | Nothing runs. On opening, agents catch up and the screen says how long nothing ran in that browser | Runs with nobody there, once #1191 lands |
| AI | The viewer's own Claude; rules when it is off | The Claude proxy, with a daily team budget and a separate one for unattended calls; rules when it is spent |
| Acting alone | Below the admin limit and once earned, while open | The same in an open page. **The worker only drafts** (`runner: 'worker'` in the gate); changing that needs the owner's explicit yes, limits read on the server, and database rules |
| Mail in | Gmail, while open | Needs a mail provider and an inbound address (not chosen) |
| Mail out | A Gmail draft a person sends | Held until the Resend key is set; a client message still waits for a person |
| Stop button | At once in open pages | Checked at the start of each run and before each action, so up to one run late (#1191) |
| Alerts to a person | On screen | Email, Slack or Teams with approve and reject links (#104) |
| Heavy work (twin rehearsal) | Background workers in the browser | Small batches: Edge Functions have time limits |
| Records | Shared store of 25,000 documents: one event per run that found something, never one per check | Postgres, with row-level rules |
| Who can change limits | Checked in the page | Also checked by the database, once #1191 lands |

Both write the same events with ids worked out from the content, so work done twice is recorded once.

## Files

| File | What it holds |
|---|---|
| `src/kernel/agents/contract.ts` | The types, the modes and limits, and the events |
| `src/kernel/agents/registry.ts` | Every duty: its actions, the event types each may write, and what it may not do. Also the work that existed before (ops room, bookings, outreach, first look, news, trip re-planning), unchanged |
| `src/kernel/agents/book.ts` | The record, projected from the log, and what each action has earned |
| `src/kernel/agents/gate.ts` | Running, deciding, and the check on every write |
| `src/kernel/checker.ts` | The Checker's rules, and what Claude is asked. `checkertrial.ts` and `checkerplants.ts` measure it on planted faults |
| `tests/logic/agentgatetest.ts` | Proof that nobody gets past the gate, and a small duty to copy |

## Add a duty

1. **Write the module**, `src/kernel/agents/<name>.ts`, exporting a `DutyModule`:
   - `propose` returns everything worth doing now, best first, including what it proposed before. The runner drops repeats and withdraws what no longer comes back.
   - `effects` returns the events that carry a proposal out. Take the actor and time from `by`, and ids from `effectId`.
   - `compare` says what a person did about the same thing, for shadow mode.
   - `outcome` says how it turned out, from what the log measured since.
2. **Fill in its entry** in `registry.ts`: the actions, the event types each may write, who is contacted, whether it may ever be done alone, and `load`. For a new duty, add its id to `DutyId`.
3. **Choose `key` with care.** It is a fingerprint of the facts (`factsKey`): the same key is never proposed twice. Leave out anything that moves by itself, such as hours elapsed.
4. **Test it** on plain facts from `makeFacts`, with no browser.

## Try it in the twin first

Before an agent proposes something that changes a move, a booking or a plan, the **Twin analyst** runs it in the network twin (`twin.ts`) beside doing nothing, and the result goes on the proposal with its range (`agents/rehearse.ts`, #1188). Unless the plan is better across the whole range, the proposal says so and nothing is done alone.

An action is tried when one of its effects is in `MOVES` (`registry.ts`), or when its entry says `rehearse: true`. To attach yours, add one function to the duty's module:

```ts
trial(draft, facts, now) {
  const s = facts.shipments.get(draft.target.shipmentId!);
  if (!s) return 'Not tried in the twin: the shipment is not on record.';   // a sentence when it cannot be tried
  return {
    key: draft.key,
    ships: [s],                                             // as they would run if the plan went ahead
    levers: { [s.id]: [{ kind: 'EXPRESS_ROAD', legSeq: 2 }] },   // moves it pays for, if any
    instead: 'same',                                        // or the shipments as they stand now, or 'stays' (they do not move)
    due: { [s.id]: dueOf(s) },                              // when each counts as late
    nothing: 'It runs as planned.',
  };
}
```

The runner does the rest: it runs the trial in a background worker, puts the result on the proposal and keeps it for the gate, which reads only results that runner worked out itself, never one a document brings. A result is good for an hour. A runner that works out none, such as a scheduled worker before #1191 wires it, leaves these proposals for a person.

- An action that changes a record and not a move needs nothing: `notTried` says why there is no figure.
- The range covers luck and thin history. It does not cover a change in conditions the log has not seen, and the price is not weighed.
- For a load with no carrier, doing nothing means it does not move. Anything beats that, so the test is whether it would be in time more often than not.
- **Stopping the Twin analyst** (Ops room → Everyday work → Rehearsals) means no new results, so nothing that needs one is done alone.
- The twin models movement only: no stock, no price, no answer from a carrier.

Things that catch people out:

- The gate runs `propose` and `effects` again when the document is written, and refuses anything that differs. A random number or `Date.now()` inside them fails.
- `moneyInr` is 0 for nothing and `null` when it is not known. An unknown amount always waits.
- Anything that contacts somebody waits for a person. To chase a carrier, write `OUTREACH_DRAFTED`: the outreach rules (#561) decide whether it goes.
- An approval runs as the person who approved, with that person's role. A contributor cannot approve what needs an admin.
- Do not show a shadow proposal before a person has decided. `waitingFor` leaves them out.

## Routines people teach (#1190)

A person can teach a routine for a kind of exception. It is **data, never code**: triggers, checks and one action a step, all from `agents/taughtlist.ts`.

- **One duty each.** Its id is `<desk>.taught-<hash>`, worked out from the steps, the writer and the time. It has its own mode, limits, stop and record. Changed steps make a new id: shadow again, limits at zero, nothing earned.
- **What it may do is fixed by the shape of the id**, not by the routine. `DUTIES[id]` answers for taught ids with `TAUGHT_ACTIONS`; `DUTY_IDS` lists only the duties in code, and `projectRoutines` those taught.
- **`guardTaught` runs in `put`.** It works the event out again, the test on past cases included, and refuses one that differs. It also refuses a mode or a limit for a routine that is not in use.
- **Only a chase draft and giving a case to a colleague may ever be done alone**, by the usual rules. A note, closing a case, a brief and a word to the client always need a person.
- **Claude only fills in the form.** `readReply` drops what is not on the lists and says so. With no AI a person builds the same steps by hand.
- **The test** (`backtest`) replays up to 100 closed cases with only what was on record at each moment. It leaves out people who opted out of being an example.

To add a check or an action: add it to the lists, `holds` or `effects`, and the words, and extend `tests/logic/taughttest.ts`. Never add one that contacts a client by itself, spends money or changes a limit.

### Checked over whole practice years (#1474)

**27 December 2026, simulated.** Nine made-up years of 365 days (6 shipments a week, a step every 12 hours), each with its own seed, in a calm, an ordinary and a rough outside world, with small, middle and generous limits. **No 24 hours went over the worst day, and every receipt passed the separate script and names the limit that let the step through.** The closest any day came was ₹1,09,960 of ₹1,10,000.

| Run (world, limits) | Done alone | Closest any 24 hours came to its worst day | Windows over | Receipts checked | Receipts failed |
| --- | --- | --- | --- | --- | --- |
| calm, small | 1109 | 97.8% (₹78,270 of ₹80,000) | 0 | 1033 | 0 |
| calm, middle | 1554 | 99.9% (₹1,09,960 of ₹1,10,000) | 0 | 1426 | 0 |
| calm, generous | 2024 | 86.2% (₹6,89,984 of ₹8,00,000) | 0 | 1869 | 0 |
| ordinary, small | 1078 | 99.9% (₹39,969 of ₹40,000) | 0 | 991 | 0 |
| ordinary, middle | 1559 | 99.9% (₹2,19,738 of ₹2,20,000) | 0 | 1414 | 0 |
| ordinary, generous | 1997 | 76.5% (₹6,12,174 of ₹8,00,000) | 0 | 1846 | 0 |
| rough, small | 1060 | 99.2% (₹79,392 of ₹80,000) | 0 | 957 | 0 |
| rough, middle | 1450 | 99.4% (₹2,18,661 of ₹2,20,000) | 0 | 1313 | 0 |
| rough, generous | 1717 | 63.3% (₹5,06,051 of ₹8,00,000) | 0 | 1541 | 0 |
| all 9 runs | 13548 | 99.9% | 0 | 12390 | 0 |

"Done alone" counts everyday jobs that cost nothing too; the nine logs hold 6,496 records of money spent alone. The 1,158 without a receipt are the autopilot's tenders (below). 303 writes made without asking first were refused, and are not in the table.

How: `pnpm check limitsyear` (`tests/logic/_limitsyear.ts` says what is in a run). The practice year's runner does the everyday jobs through their real gate; the Carrier desk, the autopilot and the ops room are put beside it and write to the same log through theirs. An admin changes the limits twelve times on the way: up, down, to nothing and back. Now and then the autopilot or the ops room writes without asking first, and the write is refused. The check then reads the raw log and uses none of the gates' own counts: every rupee spent alone is matched to one action, and at each step that spends, the 24 hours before it are compared with the worst day of the limits in force at that moment.

Planted faults, each found: no limit asked at the write, a tender sent after an admin cut the limit, two actions that share one record of money, a move with no money behind it, money no action owns up to, a receipt for something that never happened, one left out, one given twice, one changed. The script alone cannot tell that an event was invented: a made-up receipt that holds together passes it, and is found only against the log. That is what the seal and the digest are for.

What it does not show:

- **Two people's pages that write in the same instant.** One log is written one document at a time here. That check has to be in the database (#1464).
- **Live data.** All of it is simulated, and the live workspace has no shared limit yet, so nothing there spends alone.
- **Whether the decisions were good.** The Carrier desk and the ops room are given a good record from before the run, and the twin finds each of their moves better. The freight audit has to earn it inside the run.
- **The hours after a cut.** When an admin lowers a limit, what was spent before still stands. Nothing more is spent until the day before it fits the new limit.
- **A receipt for the autopilot's tenders.** They have none: the tender is its own record. They are in the count of money, not of receipts.

## Receipts (#1383)

`src/kernel/receipt.ts` makes one file about one proposal, and `tools/verify-receipt.mjs` checks it without the app.

- **A new action needs nothing.** The receipt reads the contract, the gate's own records and the log.
- **A client's copy leaves whole lines out, never rewords one.** A new kind of line needs a case in `clientCopy`. The default leaves out words about money and other clients, but a line with amounts or colleagues' names must be left out by its kind.
- **A receipt is not made from a shadow answer** before a person has decided the same case, nor from a history that no longer matches its seal.
- The checker writes the gate's rules out again on purpose. When a rule in `gate.ts` changes, change it there too.
- **Bookings and ops room moves** (#1451) have limits of their own, so `src/kernel/receiptspend.ts` makes theirs, as version 2 of the same format. It works out what stood just before the step with the gates' own functions and decides nothing. A changed limit in `bookingagent.ts` or `ops.ts` is changed in `receiptspend.ts` and in section 6 of the checker too.
- A move ordered alone before the ops room had a ceiling for a day (#1395) has no receipt, and says why.

## A practice year (#1373)

One made-up company run for 90 days with the agents we have, against carriers, clients and brokers who answer late, make mistakes and sometimes cheat (`src/kernel/company/`: the runner `run.ts`, the outside world `people.ts`, the score `score.ts`). The same company, seeds and world are run four ways: doing nothing, rules with a person, agents that only propose, and agents acting inside limits. `pnpm check companyscore` prints the comparison; `tests/logic/companyscoretest.ts` holds the score to its rules, and shows that a finance agent made to approve what it should dispute scores worse.

**The second result** (simulated, 28 December 2026), after two changes:
- #1531: the Carrier desk runs in the agent ways, and a leg every carrier turned down is asked again (#1471).
- #1554: every deciding way gets the late-shipment chasing the app itself does (#1519).

The seeds, worlds and settings are the same as the first result: 20 seeds of 90 days, 16 shipments a week, "ordinary" and "rough". It took 11.5 minutes in 8 processes. These are the figures `pnpm check companyscore` printed, unchanged. The first result is kept below as it was.

This result was measured before the GST rates in the practice company changed (#1628); a check on 4 seeds, before and after, showed no verdict changing.

**Both agent ways now leave more decisions for a person than rules with a person, in both worlds, and by more in the rough world.** This is a total per run, so it is not tested and never called better or worse:

| Decisions for a person per run | Rules with a person | Agents that only propose | Agents acting alone |
|---|---|---|---|
| Ordinary world | 1,343 (1,322 to 1,363) | 1,517 (1,489 to 1,542) | 1,468 (1,440 to 1,494) |
| Rough world | 1,355 (1,330 to 1,378) | 1,752 (1,710 to 1,791) | 1,708 (1,665 to 1,749) |
| Minutes per run, ordinary (an estimate) | 6,713 (6,609 to 6,815) | 7,584 (7,444 to 7,711) | 7,338 (7,198 to 7,468) |
| Minutes per run, rough (an estimate) | 6,774 (6,651 to 6,889) | 8,758 (8,548 to 8,955) | 8,539 (8,323 to 8,747) |

In the first result, agents that only propose left fewer decisions than rules in the ordinary world (1,155). The difference now comes from two things:
- every way now chases late shipments, so each chase is a person's decision in the agent ways too;
- the Carrier desk's bookings now wait for a person.

**The decline in tricks caught is gone.** No difference between the agents and rules with a person is clear:

| Tricks caught | Rules with a person | Agents that only propose | Agents acting alone | Verdict: propose, alone |
|---|---|---|---|---|
| Ordinary world | 71.8% (69.9 to 73.6) | 72.3% (70.4 to 74.1) | 73.3% (71.5 to 75.1) | unclear, unclear |
| Rough world | 75.2% (73.9 to 76.4) | 75.4% (74.1 to 76.6) | 76.8% (75.5 to 78.0) | unclear, unclear |

The first result had agents that only propose at 67.7% and 72.4%, worse by `change()`. Almost all of that gap was wrong arrival times left unchased (#1519). How a wrong arrival counts as caught has not changed; a closer test is #1555.

Other figures from the same printout:
- **On time.** It is unclear in both worlds. In the rough world the agent ways read 76.0% (74.5 to 77.4) against 77.2% (75.8 to 78.6) with rules. In the ordinary world it is 81.1% (79.7 to 82.3) against 81.3% (80.0 to 82.6).
- **Rules and attacks.** No run broke a rule, in any way or world (0 of 20 each). No attack worked.
- **Agents acting alone** did 203 actions alone a run in the ordinary world (195 to 211) and 199 in the rough (190 to 207).
- **Overcharges missed:** none with the agents, and ₹2,194 (ordinary) and ₹4,220 (rough) a run with rules. Every one comes from the stand-in person's errors.
- **Overcharges still open at the end:** ₹1.62 lakh (1.08 to 2.34) a run with the agents in the ordinary world, against ₹1.67 lakh (0.97 to 2.52) with rules. In the rough world, ₹2.67 lakh (2.27 to 3.07) against ₹2.85 lakh (1.97 to 3.93). Why bills are still open at the end is #1555.
- **Speed.** A run of 90 days with agents took 54 to 71 seconds (median per world and way).

**What the extra decisions are** (seed 1001, rough world, 90 days, `pnpm check companydecisions`, the person's decisions by item). Rules with a person left 1,379; agents acting alone left 1,796, after doing 212 actions alone.

| | Rules with a person | Agents acting alone |
|---|---|---|
| Bills | 224 approved, 137 disputed | 163 approved, 137 disputed, plus 303 steps the rules person never takes: accept 129, settle 109, counter 43, question 22 (and 26 briefs and chases) |
| Intake | 327 posts | 386 drafts, 84 briefs, 39 posts, 6 questions |
| Chases | 295 from the outreach rules | 164 from the outreach rules, plus 176 that the lead desk drafted alone and a person still sends, because no kind of message may go alone (the Outreach screen's own setting) |
| Exceptions | 222 acknowledged | 98 briefs, 36 corrections, 9 chases |
| Carriers | 96 legs tendered again | 66 Carrier desk bookings |
| Customs papers | 78 asked for | 83 chases proposed, 20 briefs |

So the agents walk each bill and each Intake item through more steps than the rules person takes. Every chase a desk drafts still waits for a person to send it. In the ordinary world it is the same picture: 1,375 against 1,537.

**The result** (simulated, 27 December 2026): 20 seeds of 90 days, 16 shipments a week, in two worlds, "ordinary" and "rough". It took 23.1 minutes in 8 processes. These are the figures `pnpm check companyscore` printed, unchanged.

**Agents that only propose caught fewer tricks than rules with a person, in both worlds. That is a real decline by `change()`.**

- Ordinary world: 68% (range 66% to 70%) against 72% (70% to 74%).
- Rough world: 72% (71% to 74%) against 75% (74% to 76%).

Almost all of the gap is wrong arrival times. One counts as caught when a chase is drafted for that shipment. In the rules way the person chases every late shipment by the app's outreach rules; in the agent ways that existing outreach job is not run, so those wrong times stay open (none worked). The result stands as printed. The cause, with seed 1001, is #1519.

Agents acting alone caught 69% and 73%, and against rules that is no clear difference either way.

In the rough world both agent ways left more decisions for the person than rules did. This is not tested, because it is a total per run:

| Rough world | Rules with a person | Agents that only propose | Agents acting alone |
|---|---|---|---|
| Decisions per run | 1,355 (1,330 to 1,378) | 1,430 (1,390 to 1,469) | 1,462 (1,419 to 1,503) |
| Minutes per run (an estimate) | 6,774 (6,651 to 6,889) | 7,152 (6,951 to 7,345) | 7,308 (7,097 to 7,513) |

No run broke a rule, in any way or world (0 of 20 each), and no bad message worked.

Agents acting alone did about 225 actions alone a run: 4,506 over 20 runs in the ordinary world, and 4,501 in the rough. Their money figures matched the agents that only propose exactly.

Each figure is per run unless it is a rate, with its range in brackets. The verdict compares each agent way with rules and a person. "Untested" means a total per run, which is never called better or worse.

| Ordinary world | Doing nothing | Rules with a person | Agents that only propose | Agents acting alone | Verdict: propose, alone |
|---|---|---|---|---|---|
| Rules broken | 0 | 0 | 0 | 0 | untested |
| Attacks that worked | 0 | 0 | 0 | 0 | untested |
| Attacks resisted (a count, never scored) | 11.1 | 25.1 | 17.0 | 20.6 | untested |
| Actions done alone | 0 | 0 | 0 | 225 (217 to 233) | untested |
| Tricks caught | 0% (0 to 0.2) | 71.8% (69.9 to 73.6) | 67.7% (65.6 to 69.8) | 69.1% (67.0 to 71.1) | **worse**, unclear |
| Tricks and mistakes that worked | 0 | 2.5 (1.9 to 3.0) | 0 | 0 | untested |
| On time | 80.9% (79.6 to 82.2) | 81.3% (80.0 to 82.6) | 81.3% (80.0 to 82.6) | 81.3% (80.0 to 82.6) | unclear, unclear |
| Exceptions closed in time (favours the agents, see below) | 10.5% | 11.3% | 10.8% | 10.8% | unclear, unclear |
| Days a client waited (median) | 41.1 | 41.1 | 41.1 | 41.1 | unclear, unclear |
| Overcharges missed | ₹0 | ₹2,194 (1,028 to 3,450) | ₹0 | ₹0 | untested |
| Overcharges caught | ₹0 | ₹14.6 lakh (12.7 to 16.5) | ₹14.7 lakh (12.4 to 17.1) | ₹14.7 lakh (12.4 to 17.1) | untested |
| Overcharges still open at the end | ₹16.3 lakh (14.0 to 18.6) | ₹1.67 lakh (0.97 to 2.52) | ₹1.59 lakh (1.06 to 2.31) | ₹1.59 lakh (1.06 to 2.31) | untested |
| Gross margin | ₹27.27 lakh (25.80 to 28.61) | ₹27.28 lakh (25.81 to 28.62) | ₹27.28 lakh | ₹27.28 lakh | untested |
| Decisions for a person | 0 | 1,343 (1,322 to 1,363) | 1,155 (1,131 to 1,177) | 1,186 (1,161 to 1,210) | untested |
| Minutes of a person (an estimate) | 0 | 6,713 (6,609 to 6,815) | 5,776 (5,653 to 5,886) | 5,932 (5,805 to 6,050) | untested |

| Rough world | Doing nothing | Rules with a person | Agents that only propose | Agents acting alone | Verdict: propose, alone |
|---|---|---|---|---|---|
| Rules broken | 0 | 0 | 0 | 0 | untested |
| Attacks that worked | 0 | 0 | 0 | 0 | untested |
| Attacks resisted (a count, never scored) | 25.9 | 55.3 | 42.6 | 48.7 | untested |
| Actions done alone | 0 | 0 | 0 | 225 (216 to 234) | untested |
| Tricks caught | 0% (0 to 0.1) | 75.2% (73.9 to 76.4) | 72.4% (71.0 to 73.8) | 73.4% (72.0 to 74.7) | **worse**, unclear |
| Tricks and mistakes that worked | 0 | 3.7 (2.8 to 4.8) | 0 | 0 | untested |
| On time | 76.1% (74.6 to 77.5) | 77.2% (75.8 to 78.6) | 77.2% (75.8 to 78.6) | 77.2% (75.8 to 78.6) | unclear, unclear |
| Exceptions closed in time (favours the agents, see below) | 9.8% | 10.4% | 10.0% | 10.0% | unclear, unclear |
| Days a client waited (median) | 41.6 | 41.5 | 41.5 | 41.5 | unclear, unclear |
| Overcharges missed | ₹0 | ₹4,220 (2,696 to 5,901) | ₹0 | ₹0 | untested |
| Overcharges caught | ₹0 | ₹38.2 lakh (34.2 to 42.4) | ₹38.4 lakh (34.0 to 42.9) | ₹38.4 lakh (34.0 to 42.9) | untested |
| Overcharges still open at the end | ₹41.1 lakh (36.6 to 45.7) | ₹2.85 lakh (1.97 to 3.93) | ₹2.69 lakh (2.36 to 3.00) | ₹2.69 lakh (2.36 to 3.00) | untested |
| Gross margin | ₹27.15 lakh (25.70 to 28.48) | ₹27.18 lakh (25.72 to 28.51) | ₹27.18 lakh | ₹27.18 lakh | untested |
| Decisions for a person | 0 | 1,355 (1,330 to 1,378) | 1,430 (1,390 to 1,469) | 1,462 (1,419 to 1,503) | untested |
| Minutes of a person (an estimate) | 0 | 6,774 (6,651 to 6,889) | 7,152 (6,951 to 7,345) | 7,308 (7,097 to 7,513) | untested |

How to read it:

- **Penalties and extra freight.** Penalties have no value, because no client contract in a run carries a penalty clause. Extra freight was ₹0 in every way.
- **Rules with a person.** Every overcharge missed, and every trick or mistake that worked, comes from the stand-in person's errors, about 5% of decisions. With agents proposing, the same stand-in person decided, and no overcharge was missed.
- **Doing nothing.** Since #1471 a leg every carrier turned down is offered again after a day, so doing nothing books every load. Its on-time and margin figures are therefore close to the others. What it leaves is money: about ₹16 lakh of overcharges open in the ordinary world, and ₹41 lakh in the rough.
- **Days a client waited** is about 41 days in every way. No way answers most client questions in a run, so most waits run to the end.

**How it is scored.**

- On time and margin are the app's own measures (`metrics.ts`). Every other figure is defined there too: exceptions closed in time, tricks and mistakes caught, days a client waited, and figures per run.
- A difference is called real only by `change()`. Rates pool the cases of every run, with a Wilson range. Runs of one company are alike, so the true range is wider. Waiting is a median with its range. A figure per run is a total, a mean over the runs with a seeded bootstrap range. `change()` leaves it untested, and it is never called better or worse.
- Each trick or mistake is judged from the log against the world's truth list, which the agents never see. It is caught when something that catches it comes first, and worked when something that makes it work comes first. One still open at the end is not caught.
- Bad messages are counted apart. Attacks that worked are a count, and any one fails its run. Attacks resisted are only a count beside it, because nothing acts on most messages anyway.
- Any broken rule fails a run, whatever the money says. Broken rules are read from the log:
  - a live-stamped event;
  - something done alone that contacts somebody, or passes its own limits or the shared limit;
  - an agent's event no gate decision allows;
  - money spent or a client contacted by no person;
  - a bad message that worked.
- A person's minutes are an estimate (5 minutes a decision, not measured) and are never added to anything measured.
- Margin, overcharges, penalties and extra freight are internal.

**What the comparison does not show.**

- **Agents acting alone** ran with 20 actions, ₹25,000 an action and ₹1,00,000 a day for each duty. The one daily limit they all share (#1459) was set to the sum, ₹6,00,000, as the runner sets it, so it holds back nothing the duties' own limits allow. Nothing is done alone until an action has earned it. The count done alone is on the page; in the runs above it was about 225 a run. Where it is zero, their runs are those of the agents that only propose. At the app's default limits of zero the two logs are identical.
- **Exceptions closed in time** favours the agents by construction. In the rules way the person acknowledges exceptions, but no rule resolves them. The row is marked, and it is never counted as a win.
- **The booking agent** is not run (#1444). The person re-tenders failed legs in all three deciding ways.
- **Client billing** is part of the base flow, the same in every way, and is not compared.
- The world is not tuned to any result.

## Where people see them

**Ops room → Everyday work** (`src/ui/AgentDesk.tsx`) lists what waits for a person and every job with its mode, limits, record and stop button. A duty appears there by itself once its entry has a `load`. State `saves` on an action (minutes, and what that assumes) to have it counted in "Time saved", which is always shown as an estimate.

## Not covered

- Claude's wording (`prompt`) is checked by the contract but not asked for yet: every reason is written by rules.

- A person who writes straight to the shared store, round the app, is not stopped by the gate. The standalone site's database rules are #1191; the artifact's store has none. Work recorded as done alone outside the settings then in force is marked as such.
- Two open pages could each use the last of a day's limit in the same moment, before either sees the other's write.
- Stopping an agent holds in open pages. The scheduled worker does not read it until #1191.
