## Retry expired practice early-payment offers (#1706)

The sandbox now replays an expired simulated lender offer before a later request for the same invoice. The earlier offer remains in the history, and accepted offers still hold the invoice. No money moves and no live lender is connected.
