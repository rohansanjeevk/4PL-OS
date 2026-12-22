## CI: the test browser comes from a cache (#879)

The CI and Security jobs that need a browser no longer install system packages for it: a slow package mirror once held
one job for 19 minutes. Playwright's Chromium is cached by version (`.github/actions/browser`).
