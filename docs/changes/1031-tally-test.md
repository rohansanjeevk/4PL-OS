## Test the Tally practice file refusals and writing (#1031)

`src/kernel/tally.ts` had a browser spec for the read/write round trip but no direct test in
`tests/logic`. The new `tallytest` covers both directions refusing live use, reading refusing a
DTD, an entity declaration and an oversized file before parsing, writing escaping names and
narration, the simulated-data warning and report names in the envelopes, deemed-positive
following the amount sign, and writing refusing an invalid ledger, an impossible date, a
malformed amount and a voucher with no lines. No behaviour change.
