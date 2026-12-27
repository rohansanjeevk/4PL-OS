## Prospect audit reads the currency in the amount (#1311)

An invoice or rate amount written with its own currency sign or code ("$1,700", "USD 1,700") and no currency column was read as rupees, because the sign was stripped and a blank currency defaulted to INR. The prospect readers now take the currency from the amount itself when the column is blank, and refuse a row whose amount and currency column disagree, with the reason. Simulated regression in prospecttest.
