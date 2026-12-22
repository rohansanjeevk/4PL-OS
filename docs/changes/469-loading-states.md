## Animated loading states wherever the app waits for data (#469)

Waits used to be grey text, so a slow start looked frozen. One shared animation now marks every wait:
`Waiting` in `src/ui/bits.tsx` (a parcel travelling a dashed route between two stops, with the words beside it,
announced as a status) and `Spin`, a small ring for buttons, which `Btn` shows with its new `busy` prop. Pure CSS in
`src/index.css`, no new library; under reduced motion the parcel stands still and the words carry the meaning. The
connect screen ("Connecting to the shared store…") fills the main area and, after 8 seconds, says that a long team
history takes longer the first time. Also on: screens and panels loading on demand, the Lanes map, its live flows and
the place map, the 3D dock and yard, Ask the OS and every Claude read or draft, the twin, radar, globe and stress test
runs, DuckDB, search by meaning, email intake, the alert, feed key and team panels, the inbox, the client portal and
sign-in. `waiting.spec.ts` checks the animation runs while a screen's file is on its way and stops under reduced
motion. Making the start itself faster is #368.
