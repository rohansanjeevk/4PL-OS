---
section: session-log
---

- 24 Dec, orchestration session (#879): reserving ports 54320–54329 (#1234) did not stop the Backend job's "address already in use" failures (3 on 23 Dec). The job now prints what holds the ports and starts Supabase a second time. If the warning "Supabase did not start the first time" appears, the lines after it name the cause.
