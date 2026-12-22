## Test the shared lesson-step helpers (#1082)

`tests/logic/lessonstepstest.ts` covers `src/kernel/lessons/steps.ts` directly: only the learner’s own events pass `did`/`done`, `openScreen` names and checks its route, and `question` keeps the right answer among a fixed choice order. Test and note files only; no behaviour change.
