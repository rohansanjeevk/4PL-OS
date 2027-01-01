## Brand returns: filter the list by status (#1840)

The Brand returns list now has a status filter — all returns, waiting for pickup, pickup booked, checked in, or lost or damaged — with a shown count, so an operator can work one queue at a time. The filter rule is defined once in `kernel/brandreturns.ts`. No new events; routing, pickup, check-in, held webhook and claim rules are unchanged. Part of #564.
