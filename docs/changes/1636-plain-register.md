## The invoice check reads an accounts register with no shipment, route or charge (#1636)

- A bill needs only its carrier, number, date and an amount. The shipment reference, route and charge are used when they are there. Tally's purchase register and SAP's vendor line items are read as they come: the supplier's own number is the one that counts, what is owed may be negative, and payments are left out, with a note saying so.
- With no route, bills received twice, sums and tax are checked, and every price is listed as not checked. A route in the description is read only when the whole of it is a lane in the given rates, and the report names those lines.
- A missing reference is never made up. Two equal trips on one bill are not a bill sent twice, and two bills with the same carrier, day and total and no reference are worth a look, with no amount.
- An amount that is exactly the agreed rate with a usual GST rate on it, in a file that shows no tax at all, is asked about and not claimed.
- A bill whose charges are all findings already is not listed a second time as a look-alike. One number from two carriers is two bills.
- **A whole bill sent again is one finding, for the bill with its tax, here and in the app's own freight audit:** the same number, or another number with every line the same. When only some lines repeat, it is those lines, before tax, and the evidence says so.
- Evidence says "agreed rate", gives a rate in the unit it came in, and names no unit where the file has none.
- The notes give exchange rates only when a line is in another currency, and count agreed rates.
- A file that is not a list of invoices is refused in plain words.
