## What the app said, against what happened (#1404)

- Analytics → Prediction quality opens with a **prediction scorecard**, read from the event log alone: arrival times, late
  risk, invoice findings, exception moves and bookings, each with how often it was right and its 95% range, how far off it
  was, how many outcomes are not known, and what a person refused with how things went without it. A line opens to what
  counts as right, the weeks, and the latest cases.
- Under 8 known outcomes there is a count and no rate. An outcome nobody recorded is never right or wrong. A shipment counts
  from a week after its planned delivery, so early arrivals cannot flatter the rate.
- An arrival prediction is worked out again from the events recorded up to 3 days and 1 day before the planned delivery, with
  fixed settings. A test cuts the log at 120 moments and gets the same predictions each time.
- What the log does not keep (the 80% range shown on a shipment, what a learned model said, every line the audit flags) is
  listed as not scored, with the reason.
- An Academy lesson, a glossary term and the tour text go with it. No new event.
