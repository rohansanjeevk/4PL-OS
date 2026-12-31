## Lane tenders: operator summary of open tenders, uncovered lanes and awards (#1819)

Lane tenders now opens with a summary over every recorded tender, defined once in `kernel/metrics.ts` with a catalogue definition: open tenders, lanes with no bid yet, tenders due within 7 days still uncovered, and over finished tenders the awarded share, median distinct carriers bidding and median days to award. No new events; bidding, ranking and award rules are unchanged.
