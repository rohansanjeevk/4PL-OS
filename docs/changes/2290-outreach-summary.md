## Carrier outreach summary (#2290)

Chase carriers opens with an operator summary of recorded chases: waiting for a person with the oldest wait, approved but not sent, sent (how many went alone, and the median draft to send with its range and count when enough are sent for a range) and dismissed; the summary line is labelled (simulated) in the sandbox. The figure is outreachSummary in kernel/metrics.ts with its catalogue definition. Practice chases are simulated and counted as recorded; the summary sends and approves nothing, and clients are never contacted from here.
