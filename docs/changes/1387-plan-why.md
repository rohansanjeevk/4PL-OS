## “Why not?” answered with a price (#1387)

In Orders → One plan, ask about any order: “Why this?” prices the other ways (another carrier, another day, a load of its
own), and “What if it…” prices one you pick: with or without a carrier, leaving on a day, together with or apart from
another order, through or clear of a port. Or type it: “why isn’t PO-KES-1 on Thursday’s truck?”. The change goes into the
model as a rule and the solver plans again, so the price is the difference between two plans, with its parts, the arrivals
that move and what the plan had gained: “₹14,200 more, and PO-NWA-2 arrives a day later. In the plan it shares one 32 ft
truck with PO-NWA-7.” Where the solver runs out of time, it gives the least the change could cost too.

- A change that can't be done names a smallest set of rules that clash, and what would lift each: “PO-KES-1 is not ready
  until Wed 30 Dec.” The solver finds them by planning again with the other rules switched off.
- Typed questions are matched by rules to those four kinds. Claude helps to read the words where it is on, and may return
  only ids from the plan. A question that fits none says so. No price or reason comes from a language model.
- A change kept is recorded with who asked and why. It holds in later plans while its orders are open, and can be taken back.
- The same wish on 3 of a client's orders is offered to an admin as a standing rule. Orders it can't fit are named and
  planned without it.
- Checked against every possible plan on 160 small books, against a full re-solve on practice books for every kind, and
  the clashes against every subset of the rules on 60 impossible wishes. On 48 orders an answer took under half a second in
  a test run; on 200 orders it can take the full 12 seconds.
