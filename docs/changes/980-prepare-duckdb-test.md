## Test the prepare-duckdb script (#980)

`tests/logic/prepareduckdbtest.ts` runs a copy of `scripts/prepare-duckdb.mjs` in temporary folders: with no
`@duckdb/duckdb-wasm` installed it skips and exits 0 writing nothing, and with a fake installed package it gzips
the engine into `vendor/duckdb/` (round-tripping to the original bytes), copies the worker script, keeps a gzip
newer than the engine, and re-gzips a newer engine. No script, workflow or package change.
