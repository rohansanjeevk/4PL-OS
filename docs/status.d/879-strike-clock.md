---
section: must-know
---

- **A browser test that waits for the simulator can move the clock instead (#879).** Call `movableClock(page)` from `./fixtures` before opening the app, then `ahead(page, locator, message)` where the test would wait a minute or more. Do not call `page.clock.install()` directly in a test that draws a map or a 3D view: it replaces the browser's frame timer and made a screenshot take up to a minute.
