---
section: must-know
---
- #879 (orchestration session): a pull request that touches only Markdown in `docs/` or at the top level, and
  `tests/logic`, skips the browser shards and Backend (`scripts/app-affected.sh`); `Browser tests` still reports and
  passes. Any other file runs everything; a feature still
  brings its tests and notes in the same pull request.
