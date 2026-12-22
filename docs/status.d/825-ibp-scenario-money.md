---
section: must-know
---
- #825 (Codex): `IBP_SCENARIO_SAVED.scenario.volume` optionally records clientId, percent (-50 to 100) and assumption; old scenarios remain valid. `cycleMoneyScenario` maps it to a scoped `MoneyScenario`. Shared site inbound and unmet quantities scale with the changed demand mix, an assumption, while stock targets remain unchanged. No new event type or KernelApi change.
