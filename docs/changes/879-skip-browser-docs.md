## CI: pull requests with only docs or unit tests skip the browser and Backend tests (#879)

When a pull request changes nothing but documentation and `tests/logic`, the browser shards and the Backend job are
skipped; type checks, unit tests and both builds still run, and `main` always runs everything. Test: `appaffectedtest`.
