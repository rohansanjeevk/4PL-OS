## An invoice whose lines do not add up to its total is never clean (#1423)

An invoice could match the contract on every line and still ask for more than its lines come to, and "Approve clean" paid the
full total. It now goes to review and says by how much, beyond a rounding of ₹1 (0.05 in other currencies). The Invoices tab,
the Finance desk, Before paying and the free audit use the one rule, `totalGap` in `kernel/audit.ts`. An invoice approved this
way before stays approved and is listed once under Recoveries, as "Approved above its lines", for a person to decide.
