## Brand returns: operator summary of waiting, checked-in and lost or damaged returns (#1836)

The Brand returns screen now opens with a summary defined once in `kernel/metrics.ts`: returns waiting for pickup, pickups booked but not checked in, checked-in returns with grade A share and median days from request to check-in, and lost or damaged returns with their item value and how many have a carrier claim opened. No new events; routing, pickup, check-in, held webhook and claim rules are unchanged. Part of #564.
