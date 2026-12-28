---
section: must-know
---

- **CI runs the browser tests in six parts, not four (#879).** The required check is still "Browser tests". Each part runs two tests at once, so a test's time costs half of that on one machine: please keep a new test that goes through every look, theme and width under 30 seconds, for example by checking the full set at one width only.
- **What a page shows is saved a moment later (0.3 s).** A browser test that reads `fourpl-os-local-v1` first waits, with `expect.poll`, until what it needs is there.
