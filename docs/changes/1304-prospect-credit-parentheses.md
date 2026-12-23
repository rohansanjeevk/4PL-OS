## Prospect audit: credit amounts in parentheses read as negative (#1304)

Accounting exports often write a credit amount in parentheses, such as (20,000), instead of with a minus sign.
The sheet number reader now reads a fully parenthesised number as negative, so a credit note in that form
offsets the original invoice in the prospect audit instead of every line being refused as not a number.
