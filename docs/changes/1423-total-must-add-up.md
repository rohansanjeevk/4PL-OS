## An invoice whose lines do not add up to its total is never clean (#1423)

An invoice could match the contract on every line and still ask for more than its lines come to, and "Approve clean" paid the
full total. It now goes to review and says by how much, beyond rounding: ₹1, or ₹0.50 a line on a longer
invoice (0.05, or 0.005 a line, in other currencies). The Invoices tab,
the Finance desk, Before paying and the free audit use the one rule, `totalGap` in `kernel/audit.ts`. An invoice approved this
way before stays approved and is listed once under Recoveries, as "Approved above its lines", for a person to decide.
"Matched first time" no longer counts such an invoice.

The free audit used to ignore a gap of up to 0.1% of the invoice. That allowance is gone: on a large invoice it hid real money,
₹1,000 on ₹10 lakh, and rounding depends on the number of lines, not on the amount.
