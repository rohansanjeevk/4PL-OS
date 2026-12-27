## Client setup says what it could not place, and reads price tables with a column per carrier (#1463)

Intake → Client setup used to pass over what it could not read. Now a sentence, a row or a remark with something in it that no rule could place is listed under “Seen and not placed”, with its file and line, and a person says what it is or that it sets nothing up. A term that the words around a sentence only point at is offered as a question, with one press for several. A miss becomes a question and never a guess.

Two files, or two figures in one sentence, that say different things about the same term now open it as a question; before, the second one was not compared. An order line with no number, a date that fits both day first and month first, and what a draft addendum would set are asked about too.

Price tables with the lanes down the side and a carrier over each column are read, with the truck, currency, unit and dates wherever the sheet puts them.

On eight made-up clients it had never seen (357 values), old and new side by side: right 76 and 102, wrong 8 and 8, asked 61 and 232, missed 217 and 20. The wrong values were closed afterwards; the next unseen set has to prove it (`docs/SETUP_CREW.md`). Practice files only, in the sandbox only.
