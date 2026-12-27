---
section: session-log
---
- #1375 (agent team, outside world): `company/people.ts` (`makeWorld`) and `tests/logic/companypeopletest.ts`. All
  three levels show every behaviour, and the truth list matches what was sent. Through the real duties and gate, no
  bad message led to anything being posted or approved: the Intake desk sent all 25 to a person. `practicereplies.ts`
  now also exports `papersWanted` and `answerItem` (an additive change). The world reads its triggers by `recordedAt`,
  so the runner must stamp what the company does at the time it does it, never back-dated, and call `step` after
  writing a window's events. Next: the runner (#1374) and the score (#1376) use it.
