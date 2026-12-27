## An amount typed with paise is no longer 100 times too large (#1545)

In Enter invoice, the decimal point vanished as it was typed, so 52000.75 was recorded as 52,00,075. The same happened to the
base rate, surcharges and demurrage when a rate card was edited, and to a warehouse layout's metres and minutes. These boxes
now keep what is typed. An amount such as 52,75, which could be read two ways, is not taken for 5275.
