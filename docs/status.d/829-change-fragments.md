---
section: must-know
---
- #829 (artifact session): **changelog and STATUS notes are files now.** Do not add lines to `docs/CHANGELOG.md` or `docs/STATUS.md` in a pull request: write `docs/changes/<issue>-<slug>.md` (the entry: `## Title (#issue)`, blank line, body) and, for a contract note or a session log line, `docs/status.d/<issue>-<slug>.md` with front matter `section: must-know` or `section: session-log` and the bullet as it would read here. The artifact session runs `pnpm changes:collect` in the docs commit that records a published version; it folds them in (newest first, at the top of the changelog and of each section) and deletes them. Formats and examples: the README in each folder. No event, seam or `KernelApi` change.
