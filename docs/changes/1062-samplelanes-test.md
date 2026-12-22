## Test the sample lane boundaries (#1062)

Added `tests/logic/samplelanestest.ts`, a direct logic test for `src/kernel/samplelanes.ts`: unique lane ids, weights summing to 96, sample shippers with lanes open to every client, leg continuity, customs only on ocean and air legs, the five-hour road transit floor, the warehouse dwell, and `km`/`kmBasis` at the same-place and estimated-pair edges. No behaviour change.
