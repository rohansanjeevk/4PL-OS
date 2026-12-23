## Finance checks carrier invoices and follows disputes to the credit note (#1183)

The ops room's Finance desk now has everyday work, under Audit → Finance desk. For each carrier invoice it proposes one
next step: approve it when every line matches the contract and our own events, dispute the lines above the contract with
the contract's own words, or ask the carrier about a line the record cannot prove. A carrier's reply is pasted in and read
by rules; Finance then proposes to record the agreement, answer once, match the credit note or hand it to a person, and
chases when nothing comes. Each dispute shows its stages up to the matched credit note.

It starts in shadow and shows its answers only after a person has decided. Alone it can only approve an invoice that
matches in full, inside the limit an admin sets and once its record has earned it; settling, disputing and every message
to a carrier need a person. Nothing is sent from the OS. In the sandbox the carrier's replies are simulated.
