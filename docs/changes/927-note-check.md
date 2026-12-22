## Badly formatted change notes fail their own pull request (#927)

The unit tests now check every file in `docs/changes/` and `docs/status.d/`, so a note in the wrong format fails the pull request that adds it instead of stopping the next publish. `collect-changes.mjs --help` prints its usage, and an unknown option is refused; neither changes a file.
