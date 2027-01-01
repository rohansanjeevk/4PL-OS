## Evolution controller loads after the first paint (#2123)

The Evolution controller wrapped the shell, so the try page's first screen downloaded it although it
never shows it. A light context now carries the autonomous badge the shell reads, and the controller
loads after the first paint at idle — or at once when a screen that uses it opens — mounting beside
the shell so nothing remounts and its bench and autonomous effects run as before. First screen:
1,496,880 bytes (1,462 KB) to 1,457,910 bytes (1,424 KB), about 38 KB less before the first paint
(local artifact build; the base includes #2171's practice readers, still in flight). Pinned in
`tests/logic/firstscreentest.ts`.
