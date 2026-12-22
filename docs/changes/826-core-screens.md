## Tower, Shipments, Exceptions and My work, redrawn (#826, part 2)

- **Each screen opens with its answer.** Shipments and Exceptions now have a headline, as the Tower and My work do, and every heading, figure and table starts on the same left edge.
- **The Tower puts what to do first.** The headline figures come straight after the headline, then the briefing, then what is due next; stock at risk and the SLA budget follow.
- **Bars and tints that were blank now show.** A colour with an opacity (`bg-ink/70`) produced no style at all, so the bars on the Tower, Network, Orders and Sim & data, and tints in about 20 other places, had no colour. Fixed once, in `tailwind.config.js`.
- Shipments has taller rows and shows more of each place name on a wide screen; on a phone an exception's title wraps instead of being cut.
