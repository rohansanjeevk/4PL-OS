## Client setup takes a new client through to the first orders billed (#1476)

Intake → Client setup now runs the first ten orders of the client's own order sheet in practice before anybody approves: order, load, carrier, delivery, proof, invoice, using only what the setup gave. Each order is billed, or says what stops it, with the line of the client's file it should have come from, or that no file has it. The reasons are ranked by how many orders they stop. Deliveries and proofs are simulated, and nothing is written.

The questions an order waits on come first, starting with what the client pays, and the screen says how many have to be answered before the first bill. The rest can wait and are counted. A person can now type a charge (“6% + INR 350”) or the nearest town the place list knows. Approving a setup also saves what the client is billed.

On 12 made-up clients it had never seen, 14 of 71 orders were billed right with no help (20%, range 0% to 47%) and none was billed wrong: the last four clients gave 8 of 23. A client whose papers are new mostly gets nothing billed until somebody answers. Scores in `docs/SETUP_CREW.md`. Practice files only, in the sandbox only.
