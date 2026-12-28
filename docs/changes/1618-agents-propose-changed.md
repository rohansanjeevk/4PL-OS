## Agents propose only for what changed (#1618)

Each duty now proposes only for the targets whose events changed since its last look, instead of every target at every step. The proposals and ids are the same event by event as a full run, proved by the extended incremental-vs-full test. Second slice of #1543; timings are reported honestly on the pull request.
