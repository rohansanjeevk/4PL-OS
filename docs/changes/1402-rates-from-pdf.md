## Rate agreements from PDFs in the free invoice audit (#1402)

- The rates box of the prospect audit takes PDFs as well as Excel and CSV: ocean, air and road rate sheets, and agreements with surcharges, free time and dates in the text. They are read by rules in the page into the audit's own rate rows; no AI is used and nothing is sent.
- Every row is shown with the words it came from. A person corrects and confirms before the audit uses any.
- What the document does not say is asked for: the currency, the unit, the dates, free time, and whether a charge it does not list is allowed. A price under a container size is taken as per container, and the screen says so.
- A clause that names a charge or an amount and did not become a row is listed, and needs an answer: included in the rate, charged on top with no amount, a row to add, or not a charge.
- The audit itself: a charge a contract allows without one amount (Per is clause, or a surcharge priced by equipment, or several the audit has no code for) is listed as not checked. Before, an Excel sheet with loading at two truck prices was checked against whichever row came first.
- Minimum charges, from a PDF or a new Minimum charge column in Excel: a line is held to the larger of the minimum and the worked-out amount. Where the minimum's amount is not known, a line billed above the worked-out amount is listed as not checked, with both amounts, and nothing is claimed.
- Rates by weight break, freight with two rates for one lane, and demurrage in steps are listed as not checked and are never recoverable.
- A scanned agreement is held until a person has counted its rates and the number matches the rows ticked, or they say it is meant to differ.
- Known limits: scanned tables are read only in part. Weight breaks and stepped demurrage are not priced.
