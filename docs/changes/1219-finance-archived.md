## Late invoices for archived shipments are now audited in the app, and an admin sets the tolerances (#1219, part two)

A carrier can bill after a delivered shipment has been compacted into the archive. The freight audit now finds it there and
checks the invoice against its contract and events as usual, instead of saying "no shipment". Where the archived record is
not enough to check a line, a person decides and nothing is asked of the carrier. A container used again is matched to the
shipment that carrier moved. The Intake desk also says when a paper is about an archived shipment.

An admin can now set how close a billed line must be to the contract to match, per charge, under Audit → Finance desk. It
starts at the tolerances the audit always had, shows who set it and when, and never changes an invoice already decided.
