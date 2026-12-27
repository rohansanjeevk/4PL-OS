---
section: must-know
---
- #1481 (fourth builder): **a figure from an `agents-propose` or `agents-alone` practice run made before this fix has to be run again**
  (#1376, #1471): the Checker was reading an old log in it. `checker.ts` keeps what it read with the log's length. Anything else that
  keeps a result by the log's array needs the same, since a practice run adds to one array.
