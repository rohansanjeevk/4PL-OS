## The invoice check reads the carrier's own bill number, sums by weight, credit notes and foreign amounts (#2142)

- **The carrier's own number is read where the file has it.** A column named after the supplier, vendor or carrier comes before the company's own voucher, document or entry number, and a bill or invoice number comes before those too. Where only the company's number is there, the report says that a bill sent twice can't show, and doesn't say that it looked for repeats.
- **Weight times rate is tested,** by the kg or the tonne, where it gives the amount on nearly every row. An amount above it is claimed on an ordinary load and asked about on a light one, which may have a minimum charge.
- **A tax rate in a heading ("GST 5%", "CGST 2.5%") is held against the tax under it.** More than the heading says is asked about.
- **A credit note entered as a plus is known by any type column, by its words anywhere on the row, or by its number.** A number alone is only asked about, since a carrier may number its consignment notes CN, and the bill still counts. "Credit note awaited" is no credit note. It is also said when the note takes its own bill away.
- **Asked about, never claimed:** rupees that are not the row's own foreign amount at its rate, a total out of step with the others where the tax is inside it, and tax charged on a bill marked as under reverse charge.
- A foreign amount column chosen by hand is read in its own currency, and never shown as rupees.
- Two columns of tax under one heading are both read. The same doubt about the tax on more than three bills and a quarter of them is one question about the column.
- **A question about many bills lists their numbers,** ten on the page and all in the workbook, without amounts.
- **A column chosen that is something else is said to be.** Amounts, words or the same few values chosen as the bill number, and a tax or a single charge chosen as the amount, are asked about, and nothing is claimed from that reading. A date column that holds amounts, or dates before 2000 or more than about a year ahead, is refused with the reason.
- Tax deducted at source, payments, receipts and opening or closing balances take no bill back, unless they say so or are for exactly its amount.
- A charge with no agreed price is still held to its own quantity or weight times its rate.
