## Practice year: the contract between runner, outside world and score (#1374)

`src/kernel/company/contract.ts` holds the types the practice year is built on (#1373): a run's settings (seed, start,
length, size, who decides, how rough the world is, the stand-in person who approves), the outside world and its truth
list of tricks and mistakes, a run's result, and the score and the four-way comparison. Types only; nothing runs yet.
Everything a run makes is simulated and stays in memory.
