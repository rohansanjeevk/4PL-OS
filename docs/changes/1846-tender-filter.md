## Lane tenders: filter the tender list by queue (#1846)

The Lane tenders screen now has a queue filter (all, open, lanes with no bid yet, due within 7 days still uncovered, finished) with a shown count, so an operator can work one queue at a time. The filter rule is defined once in `kernel/rfq.ts` (`filterTenders`), using the same uncovered and due-soon meanings as the lane-tender summary. No metrics or README change; no new events; bidding, ranking and award rules unchanged.
