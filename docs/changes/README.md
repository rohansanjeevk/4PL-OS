# Changelog notes, one file per pull request

Do not edit `docs/CHANGELOG.md` in a pull request. Add a file here instead, so no two open pull requests touch the
same lines (#829). The artifact session folds every file here into the changelog with `pnpm changes:collect` in
the docs commit that records a published version, and the files are deleted then.

- **Name:** `<issue>-<slug>.md`, e.g. `829-change-fragments.md`, the same as your branch.
- **Content:** the entry exactly as it would read in the changelog: a `## ` heading with the issue number, a blank
  line, then the body. No `# ` headings. Front matter is not needed; an optional `date: YYYY-MM-DD` line in it
  sets the order, otherwise the order is when the file reached `main` (newest first).

Example, `docs/changes/829-change-fragments.md`:

```markdown
## Changelog and status notes as one file per pull request (#829)

Each pull request writes its changelog entry to `docs/changes/` and its STATUS notes to `docs/status.d/`, so open
pull requests no longer conflict over CHANGELOG.md and STATUS.md. `pnpm changes:collect` folds them in at publish time.
```

`README.md` and files starting with `.` or `_` are never collected.
