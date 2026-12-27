## An amount typed with paise is no longer 100 times too large (#1545)

**Check the carrier invoices you typed in and the rate cards you edited by hand.** In Enter invoice, the decimal point vanished
as it was typed, so 52000.75 was recorded as 52,00,075. Amounts read from a document or a spreadsheet, or pasted in whole,
were not affected.

The same happened when a rate card was edited (base rate, surcharges, demurrage, fuel clause, loading and detention, service
credit, volume discount), in the should-cost inputs, and in a warehouse layout's metres and minutes. These boxes now keep what
is typed. An amount such as 52,75, which could be read two ways, is not taken for 5275.
