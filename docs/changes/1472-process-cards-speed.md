## Process map cards no longer sort the whole log (#1472)

The Process map tab was 2,867 ms at 10,000 simulated shipments. Three hub-card projections — master data governance, CAPA and contract life — each sorted the entire event log before reading only their own event types (~150 ms each offline at 10,000 shipments, 105,332 events). They now filter to the types they read first, which keeps the order among those events and so gives identical figures, pinned by a seeded hash test with planted same-millisecond ties.
