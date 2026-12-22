## Test the Academy lesson step helpers (#1015)

`tests/logic/opstepstest.ts` covers `src/kernel/lessons/opsteps.ts`, the shared step helpers behind the
Control tower, Road operations and Ocean and air Academy tracks, which no test imported directly. It checks
that opening a screen or the practice shipment passes only when the learner is really there, that `did`
counts only the learner's own matching events (with its optional extra predicate), and that `pick` reads
the choices a case stored in its facts. No behaviour change.
