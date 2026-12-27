# Client setup from a pile of files: how well it reads (#1384)

Intake → Client setup turns the files a new client sent into one setup a person approves. The rule it is held to is that
**a wrong value is worse than a question**. So each value in a set of made-up files is counted one of four ways, and the
four are never added into one score:

- **right**: the value the files give
- **wrong**: another value, or one the files do not give
- **asked**: put to a person as a question
- **missed**: nothing said about it

Every file is made up. No real client file has been read, and none is until the owner opens it (`PRACTICE_ONLY` in
`kernel/setupcrew.ts`). These figures say nothing yet about real paperwork, which is likely to be harder.

## Files it had never seen

Each set below was written by somebody who had not seen the crew's rules, and scored once before any rule was changed
because of it. This is the fair measure. The first four are the crew as it was in #1384; the last two compare that crew
with the one of #1463 on the same new files.

| Set, in the order they were read | Values | Right | Wrong | Asked | Missed |
|---|---|---|---|---|---|
| 14 harder clients (`heldoutclients.ts`), all 14 | 413 | 100 | 6 | 32 | 275 |
| the last 7 of those, after work on the first 7 | 223 | 86 | 11 | 16 | 110 |
| 8 more (`freshclients.ts`), new words in the headings | 265 | 26 | 5 | 12 | 222 |
| the last 6 (`lastclients.ts`) | 215 | 100 | 2 | 71 | 42 |

What #1463 changed, on two sets nobody had looked at. Each was scored once, by the same scorer, old crew and new:

| Set | Values | Crew | Right | Wrong | Asked | Missed |
|---|---|---|---|---|---|---|
| 8 new clients (`blindclients1.ts`) | 342 | #1384 | 105 | 4 | 59 | 175 |
| | | #1463, first version | 120 | 3 | 180 | 40 |
| **8 more (`blindclients2.ts`, `blindclients3.ts`)** | **357** | #1384 | 76 | 8 | 61 | 217 |
| | | **#1463, after the first 8** | **102** | **8** | **232** | **20** |

These sets are harder than the ones before (terms spread over sentences, price tables with a column per carrier), which is
why the old crew does worse on them. In them a value counts as asked only if an open question shows the very words it
stands in, so a general question about a file does not count.

Read it plainly: far less is passed over in silence, and nearly all of that became questions, not answers. **The number of
wrong values did not fall on the last set.** Of its 8, three were real mistakes (a time to solve read as 3 hours where the
sentence said 3 to answer and 36 to fix; a payment term taken from the agreement while a mail said it had changed; “We are”
taken as part of a name), two were titles of care sheets taken as instructions, and three were sentences about the load that
the key does not name. All but one are now closed, which only the next unseen set can prove.

A value the files do not give counts as wrong on top of the values in the set, so a set's totals can differ by a few.

What the 8 taught: a list of known headings does not carry to the next company. Since then a sheet whose headings are
new is read by what stands in its cells (two columns of towns, a column of dates, a number that never repeats), and that
reading is put to a person as one question. On the last 6, saying yes to 8 such questions gave 138 right, 2 wrong, 33 asked
and 42 missed. The two wrong values were a penalty cap read as a penalty, and a gross weight below the net weight on the
same row; both kinds are now caught.

## The same files now, and the ten from #1385

After the rules were changed because of those files, so these are floors that a later change must not lose, not a measure of
how it does on new files. `tests/logic/setupcrewtest.ts` holds them.

| Set | Right | Wrong | Asked | Missed |
|---|---|---|---|---|
| the ten client packs (`clientpacks.ts`), a set of ten | 104 | 0 | 17 | 0 |
| the same ten, with the older readers alone | 26 | 4 | 0 | 91 |
| 14 harder clients | 356 | 0 | 56 | 1 |
| 8 more | 169 | 0 | 92 | 1 |
| the last 6 | 162 | 0 | 52 | 0 |
| 8 with the words each value stands in (`openclients.ts`), the set #1463 was worked out on | 143 | 0 | 200 | 0 |
| the first 8 scored unseen | 155 | 0 | 187 | 0 |
| the next 8 scored unseen | 110 | 1 | 247 | 0 |

## Seen and not placed

Whatever the crew read and could not use is now a question, so that a miss is seen by somebody:

- A sentence with an amount, a time, a share, a date or a duty in it that no rule placed is listed under “Seen and not
  placed”, with its file and line. A person says what it is, or that it sets nothing up. It is never turned into a value.
- A term the words around a sentence point at is offered as a question with its passage, one press for several.
- A row that could not be used, a line of an order with no number, a date that fits both ways, a remark beside a site and
  what a draft would set are shown the same way.
- A settled value is opened again when another file, or the same sentence, gives a second figure for it.
- Sentences about the company itself (staff, turnover, insurance) are listed with the file and not asked about.

## Price tables with a column per carrier

Lanes down the side, or in one column, and a carrier over each column of prices: read as one rate per price. The truck, the
currency, the unit and the dates may stand in a second row of headings, in the lines above, in a column or in the name of
the file. Columns that may be something else (months, towns, weight breaks, old and new) are never read as carriers, and
names that nothing else says are carriers are asked about first. A cell with no quote gives no rate.

## What it does not do yet

- It asks a lot: about 30 questions for a client with six or seven files, some of them about lines that set nothing up.
- Prices per tonne, and rates in currencies other than rupees, dollars and euros, are left as a question.
- A term set out over two or three sentences is offered as a question, never taken by itself.
- Scans are not read as text here. A PDF has to carry its text.
- Orders and shipments are read for the rehearsal and not written; they come in through "Connect your data".
- The rehearsal prices base freight only, and takes one row as one container where a rate is by the container.
