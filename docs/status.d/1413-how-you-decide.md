---
section: must-know
---
- #1413 (artifact session): new event `HABIT_SET` (in `KnowHowEvent`, family workspace, contributor): the writer's own setting
  for one kind of decision, read only for its own actor. `kernel/habits.ts` reads decisions (`decisionCases`), finds patterns
  (`habitsOf`) and says what to put first (`offerFor`). It changes the order of choices and nothing else. No seam or `KernelApi` change.
