---
section: must-know
---
- **An invoice file for the prospect audit needs only carrier, number, date and amount (#1636).** `ProspectReport.routes` lists the lines whose route was read from the description, and `ReadAs.notes` says what was done to the file as a whole. A line with no reference has a key of its own inside the audit and is shown with none. `InvoiceState.repeatOf` is set when every line of a bill is on one earlier bill under another number; its tax lines are then `duplicate` too, so `overbilled` is the whole bill. In the report such a bill is one finding with `rows`. `pricesIn(rates)` counts the prices in a rate file. PDFs still ask a person for a route that was not found.
