## A credit note is no longer read as billed twice (#1296)

A negative invoice line is a credit against an earlier billing. The freight audit no longer flags it as a
duplicate or a charge without basis, it does not claim the billed slot for that charge, and the prospect
report adds no finding for it, so a credit note no longer cuts the recoverable amount. Billed totals stay
net of the credit.
