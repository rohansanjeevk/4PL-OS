## Test the Academy paths lesson directly (#1092)

`tests/logic/pathlessontest.ts` covers `src/kernel/lessons/paths.ts` directly: home and choose steps pass only on the learner's own saved non-empty paths, and the reach question keeps search/Everything as the answer. Test and note files only; no behaviour change.
