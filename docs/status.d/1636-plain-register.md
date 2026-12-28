---
section: must-know
---
- **An invoice file for the prospect audit needs only carrier, number, date and amount (#1636).** `ProspectReport.routes` lists the lines whose route was read from the description, and `ReadAs.notes` says what was done to the file as a whole. A line with no reference has a key of its own inside the audit and is shown with none. PDFs still ask a person for a route that was not found.
