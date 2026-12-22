## Test the page error reporter (#1012)

`src/kernel/errorreport.ts` now has a logic test: nothing is sent before install or without a backend, install builds the errors endpoint and registers the listeners, a report posts only kind, message, build and a sanitised screen, duplicates and empty messages are dropped, messages are truncated, at most five reports go per page load, and a failing fetch never throws. No behaviour change.
