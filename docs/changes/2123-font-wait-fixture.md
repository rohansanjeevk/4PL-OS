## Revert #2165 to fix red main (#2123)

#2165 asked for the Google Fonts stylesheet only once the browser was idle, and #2174 first tried
waiting for that request in the browser-test fixture. Idle time rarely comes on the busy test pages,
or comes late, so 73 browser tests timed out in the fixture's wait and main stayed red. This reverts
#2165 plainly: `src/main.tsx` asks for the fonts at module start again, the fonts assertion #2165
added to `tests/logic/firstscreentest.ts` is removed, and the fixture wait is taken back out, so no
browser test changes at all. The bigger first-screen wins in #2168 and #2171 stay. Fonts can be
revisited later with a low-priority request that starts at once.
