## Test the network panel simulation (#1021)

`src/kernel/panel.ts` — the simulated wider book of business behind the radar — now has a direct logic test
(`tests/logic/paneltest.ts`): the panel echoes its window and never returns more journeys than the window allows,
journey identities are stable across rebuilds and after `resetPanel()`, nothing is reported from the future, and an
empty window returns no ships. No behaviour change.
