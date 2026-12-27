## The agents' limits and receipts, checked over whole practice years (#1474)

Nine simulated years with every agent that may spend acting alone, in calm, ordinary and rough worlds, at small, middle and generous
limits: 13,548 actions done alone, no 24 hours over the worst day (the closest came within ₹40 of ₹1,10,000), and all 12,390 receipts
passed the separate checker. The table and what it does not show are in `docs/AGENTS.md`.

- **It checks each action, not the totals.** Every rupee spent alone is matched to one action, every 24 hours is compared with the worst
  day of the limits then in force, and every receipt names the limit that let the step through. The autopilot's tenders have none: the tender
  is its own record.
- **An admin changes the limits while it runs**, twelve times: up, down, to nothing and back. Now and then an agent does not ask first
  and writes anyway, and the write is refused.
- **The check can fail.** With limits skipped, two bookings sharing one record of money, a move with no money behind it, a receipt for
  something that never happened, one left out, given twice or changed, each is found. A short version runs with the unit tests;
  `pnpm check limitsyear` runs the whole years.
- **Several tenders in one document are judged one after another** (#1396). The autopilot's writes were each judged alone, so a few
  that fitted one by one could pass the day's limit together. No screen wrote them that way.
- A practice run with agents that spend is about a third quicker, and gives exactly the same log.
- **Not shown:** two people's pages that write in the same instant, and live data. The ops room's and the carrier desk's good record, and
  the twin's yes to each move and booking, are given to them: this tests the limits, not whether a decision was wise.
