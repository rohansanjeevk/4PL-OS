## Branches: a private copy of the operation to try things in (#1380)

"Branches" in the top bar makes a copy of the workspace (as it stands, or at the earlier day being looked at) and opens
it. A branch is a `Backend` (`src/kernel/providers/branch.ts`): it reads the original's events recorded by the moment it
left and keeps every write in its own layer in this browser, so every screen and command works on it unchanged. Its
name, maker and colour show on every screen. "Move on" runs its clock 1, 7 or 10 days ahead; in a branch of the sandbox
the simulator plays what happens, labelled as simulated. A branch of live runs as live: no practice data and no
simulator, so real shipments copied from it do not move by themselves. Nothing leaves a branch: the backend's outward parts (links, alerts, webhooks,
sensors, the pooled store, the marketplace, the team) are absent, and there is no model and no connectors inside one,
so every feature takes its rule fallback. Nothing is written back to the workspace; bringing decisions back is #1381.
Branches live in the browser for now.
