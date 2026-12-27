## A receipt for anything an agent did, that anyone can check (#1383)

Ops room → Everyday work now has a Receipt on each proposal and each finished action: what the agent knew at that moment, the
rule and limits in force, what the Checker and the network twin said, who decided, and how it turned out. It saves as a file or
prints, and `node tools/verify-receipt.mjs receipt.json <digest>` checks it with none of the app's code.

- **It names what was changed.** A changed, moved, added or dropped line fails, and so does a record that no longer matches its
  shipment's sealed history, or work done alone outside its limits or without having earned it.
- **A client's copy** leaves out costs, limits, colleagues' names, internal records and anything that names another client, and
  says why at each. It has the same digest as the full copy, so both can be shown to be the same receipt.
- **What it does not prove** is on the page and in the file: that the facts were true, that nothing was left unsaid, that the
  decision was good, or who made the file. The agents' own records are in no sealed history, so only the digest covers them.
- Carrier desk bookings and ops room moves have no receipt yet.
