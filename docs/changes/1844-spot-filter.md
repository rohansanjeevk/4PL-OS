## Spot loads: filter the offer list by queue (#1844)

The Spot loads list now has a queue filter (all, open, closing within 4 hours with no bid yet, finished) with a shown count, so an operator can work one queue at a time. The filter rule is defined once in `kernel/spot.ts` (`filterSpotOffers`), using the same closing-with-no-bid meaning as the spot summary, so the queue and the summary count never disagree. No metrics or README change; no new events; bidding, limits and award rules are unchanged.
