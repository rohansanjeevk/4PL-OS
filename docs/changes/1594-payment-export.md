## The payment export keeps the paise in rupees (#1594)

An invoice approved at 43,500.55 was exported with 43501 in the INR column, while the accounting export said 43,500.55. The two
files now round in the same way and agree to the paisa, for rupee and foreign invoices.
