# STATUS notes, one file per pull request

Do not edit `docs/STATUS.md` in a pull request to add a contract note or a session log line. Add a file here
instead, so no two open pull requests touch the same lines (#829). The artifact session folds every file here into
STATUS with `pnpm changes:collect` in the docs commit that records a published version, and the files are deleted then.

- **Name:** `<issue>-<slug>.md`; a second note for another section gets a suffix, e.g. `829-change-fragments-log.md`.
- **Front matter:** a `section:` line saying where the note goes. Only these two are accepted; anything else stops
  the collection with nothing changed:
  - `must-know` – "What the other session must know" (contracts: a new event type, a changed seam or `KernelApi` member)
  - `session-log` – "Session log" (what was done, what was left, what to do next)
- **Body:** the bullet(s) exactly as they would read in STATUS, starting with `- `. No headings.
- Notes go at the top of their section, newest first (by an optional `date: YYYY-MM-DD` line, otherwise by when
  the file reached `main`).

Example, `docs/status.d/829-change-fragments.md`:

```markdown
---
section: must-know
---
- #829 (artifact session): changelog and STATUS notes are now files in `docs/changes/` and `docs/status.d/`,
  folded in by `pnpm changes:collect` at publish time. No event, seam or `KernelApi` change.
```

And a session log line, `docs/status.d/829-change-fragments-log.md`:

```markdown
---
section: session-log
---
- **2026-12-22 · artifact session** – #829 change fragments: script, test and instructions. Not published.
```

Other STATUS sections (order of work, the published-version table) are still edited directly, by the session that
owns them. `README.md` and files starting with `.` or `_` are never collected.
