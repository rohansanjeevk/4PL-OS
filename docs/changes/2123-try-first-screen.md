## `/?try` first screen: fonts wait for idle (#2123)

#1621 and #1624 are on main, so this starts #2123. Measured from the entry: the first screen's own
files are held to the 1,800 KB budget in `scripts/bundle-limit.mjs`, but the Google Fonts stylesheet
`src/main.tsx` appended before drawing was outside that budget and competed with the first screen's
script on a slow line. It is now asked for only after the app is drawn and the browser is idle
(`requestIdleCallback`, two-second timeout, one-second timer where that is missing), so a mid-range
phone paints and becomes usable in the system font first and swaps when the fonts arrive, as
`display=swap` already allowed. `tests/logic/firstscreentest.ts` pins the ordering. The rest of
#2123 — a throttled phone-profile timing of the whole first screen — stays open.
