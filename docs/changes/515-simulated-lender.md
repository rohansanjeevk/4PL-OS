## Early payment for carriers with a simulated lender (#515, sandbox part)

Payables and cash has an Early payment section in the sandbox. An approved carrier invoice that is unpaid, in no live
payment run and due at least 3 days ahead can be offered to a simulated lender, which answers at once with made-up
terms: what it pays the carrier the next day, its fee (1.5% of the net for each 30 days plus ₹250), when the payment
run repays it, and 48 hours to decide; or a refusal with the reason. An admin accepts or declines for the carrier.
Accepted, the invoice's payout instruction goes to the lender; once the approved run's date passes it is settled, and
our fee is recorded only from the lender's statement (internal). The carrier, the payer and the lender each have a view
of only their part (`carrierView`, `payerView`, `lenderView`). No money moves, nothing is an offer of credit, and the
lender seam (`sources.lenders`) has no real lender: that needs an RBI-regulated lender and legal advice first.
