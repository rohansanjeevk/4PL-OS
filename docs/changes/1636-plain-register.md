## The invoice check reads an accounts register with no shipment, route or charge (#1636)

- A bill needs only its carrier, number, date and an amount. The shipment reference, route and charge are used when they are there. Tally's purchase register and SAP's vendor line items are read as they come: the supplier's own number is the one that counts, what is owed may be negative, and payments are left out, with a note saying so.
- With no route, bills received twice, sums and tax are checked, and every price is listed as not checked. A route in the description is read only when the whole of it is a lane in the given rates, and the report names those lines.
- A missing reference is never made up. Two equal trips on one bill are not a bill sent twice, and two bills with the same carrier, day and total and no reference are worth a look, with no amount.
- An amount that is exactly the agreed rate with a usual GST rate on it, in a file that shows no tax at all, is asked about and not claimed.
- A bill whose charges are all findings already is not listed a second time as a look-alike. One number from two carriers is two bills.
- **A whole bill sent again is one finding, for the bill with its tax, here and in the app's own freight audit:** the same number, or another number with every line the same. When only some lines repeat, it is those lines, before tax, and the evidence says so.
- Evidence says "agreed rate", gives a rate in the unit it came in, and names no unit where the file has none.
- **Bills that are right are not accused:** a total is compared with its lines and the tax, wherever the file keeps the tax, and is not checked where the file never shows it. An entry, its reversal and its re-entry are one bill. Payments are left out. A column is judged by what it holds, so amounts under "Invoice" are not bill numbers, and the page is told which column gave the number.
- When one kind of finding comes up on more than three bills and more than a quarter of them, no amount is given for it: the report asks whether the columns were read rightly.
- The notes give exchange rates only when a line is in another currency, and count agreed rates.
- A file that is not a list of invoices is refused in plain words.
- **The drop-downs hold the file's own headings, unchanged.** Headings on two rows are joined, short forms and the field names of SAP and Tally are known, and a currency column is known by what it holds.
- An estimate, a ledger with no bill numbers and a statement are named for what they are, with the export to bring instead. A file's own total rows are left out with a note, and nothing is asked of the person.
- When no price could be checked and nothing was found, the first line says so, and does not read as a clean bill of health.
- Worth a look, and never claimed: one number written two ways at one amount, a tax that is not the rate its own row names, and a credit note entered as a plus. Quantity times rate is held against the amount where the two columns give it on most rows.
- **A repeat is claimed only when nothing in the file argues against it.** It is listed as worth a look, with the reason and no amount, when the carrier has a minus entry of about that size, a row of that number could not be read, the amount or the financial year differs, a row says it was cancelled or revised, the currency is in doubt, or the amount runs on like a balance. No money is asked for on a minus entry, and a cancellation under another reference takes its bill with it.
- Where a file has an amount in another currency and the same amount in rupees, the rupees are used.
