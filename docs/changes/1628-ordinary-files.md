## The free invoice check reads ordinary freight files, and a wrong column cannot make a claim (#1628)

- A register with one row a bill and a column for each charge is read as it is: each charge becomes its own line, tax and total are kept apart, and advance, balance and TDS are left out. One Route column, several LRs on one bill, tax inside each line, and a tariff with a column for each container size are read too. The file's own sums decide which column is the total.
- A column that cannot be what it was chosen for is refused, with the reason: trucks as the charge, a bill's total as the amount, one column for two fields.
- "This doesn't look right yet" takes the place of every amount, on the page and in the Excel file, when the charges do not add up to the totals, most of a carrier's freight is twice the agreed rate or more, or half or less, no freight line finds a rate, or 15% or more of the money has no basis.
- A rate file with freight only no longer makes other charges look wrong: they are listed as not checked, unless the person says the file lists every charge agreed.
- Charges the audit has no code for (a seal fee, a notify fee) are held to the agreed price of the same name, and charges priced by container size to the price for that size.
- With no vehicle or container on the bill, the only rate for that lane is used and the difference is asked about, not claimed. A rate in a unit the audit cannot work out, such as per tonne per km, is named as the reason.
- **GST, in this check and in the app's own freight audit:** a rupee invoice is taken as right at 5% or 18% on everything, at 5% on freight and 18% on other charges, or with tax on the freight alone; at 12% only before 22 September 2025. Tax above 18% of everything is still a finding. Anything else is now a question, "The tax doesn't match any usual rate", and shows as "Needs evidence" in the audit. These are the usual rates, not a ruling. Made-up road invoices in the practice workspace now carry 18%.

**Tried on test sets with answers other people wrote.** Three public sets of freight invoices, each made up by its author with planted errors and an answer key. All are US road freight in dollars, turned into the check's three sheets by a script outside the product. "Can check" means the kinds of error this check claims to find; the rest (fuel by the diesel price, weight breaks, waiting time and the like) were planted too and are not counted as found.

| Set | Found before, of those it can check | Found after | Correct invoices wrongly accused, before and after |
|---|---|---|---|
| marwahzahra/freight-invoice-audit, rate per mile turned into a trip rate | 227 of 232 | 227 of 232 | 244 of 5,415, both |
| The same, rate left per mile | 61 of 61 | 61 of 61 | 0 of 5,415, both |
| chasebuilds/freight-audit | 28 of 46 | 46 of 46 | 0 of 1,994, both |
| AashishTetali/freight-invoice-audit, small | 30 of 30 | 30 of 30 | 0 of 646, both |
| AashishTetali/freight-invoice-audit, full | 526 of 526 | 526 of 526 | 0 of 12,786, both |

The 244 are loads with an approved special price that the converted files leave out; each finding now asks whether one was agreed. The 5 missed have freight at the agreed minimum, and the overcharge is in fuel per mile. These figures describe made-up data, not any real carrier's invoices.
