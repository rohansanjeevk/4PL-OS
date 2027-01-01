## A public page where anyone can check a freight invoice (#1621)

- `check.html` runs the freight invoice check in the visitor's own browser, with no sign-in. One press shows a made-up company's report, marked as made up. For their own files there are three steps, one open at a time: add your invoices, add the rates you agreed, see what doesn't match.
- Files stay in the page. No request carries them and nothing is stored. The page has no tracking and is given no backend address.
- It works on the invoices alone too, and then says that no price was compared. Blank sheets can be downloaded and filled in; their example rows are left out.
- It speaks of what to ask the carrier about, not of money to recover, on the page, in its print and in the Excel file. It says what it can't tell.
- The check is one component, used by the page and by Freight audit → Prospect audit in the app.
- **Fixed, in the app too:** choosing your own file after opening the sample prospect kept the sample's rates, so real invoices could be checked against made-up ones. The sample's files are now cleared first.
- **In the app too:** when many rows are read from PDFs, only those in doubt are shown at first, the confirm button stays in reach, and freight terms have plainer names.
- The report opens on its answer, then what to do next, then the findings. It lists what was checked, by kind, and on how many bills. Finding nothing is never said as if the bills were right when no price was checked.
- The page asks only for the columns it could not find. A file that looks like a ledger or an estimate is called one, and the visitor has the last word. Where a column the page had guessed is chosen for something else, the visitor's choice wins, and the page says so.
- **In the app too:** the report's heading gives full dates, with the year.
