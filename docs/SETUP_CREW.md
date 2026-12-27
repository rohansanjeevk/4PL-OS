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
because of it. This is the fair measure. The last set is the latest, so it is the one to go by.

| Set, in the order they were read | Values | Right | Wrong | Asked | Missed |
|---|---|---|---|---|---|
| 14 harder clients (`heldoutclients.ts`), all 14 | 413 | 100 | 6 | 32 | 275 |
| the last 7 of those, after work on the first 7 | 223 | 86 | 11 | 16 | 110 |
| 8 more (`freshclients.ts`), new words in the headings | 265 | 26 | 5 | 12 | 222 |
| **the last 6 (`lastclients.ts`)** | **215** | **100** | **2** | **71** | **42** |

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
| 14 harder clients | 356 | 0 | 55 | 2 |
| 8 more | 163 | 0 | 89 | 10 |
| the last 6 | 156 | 0 | 46 | 12 |

## What it does not do yet

- A grid with a carrier per column (towns down the side, carriers across the top) is not read; the file is asked about.
- Prices per tonne, and rates in currencies other than rupees, dollars and euros, are left as a question.
- A term set out over two or three sentences is often missed. It then stands under "What no file says" if it blocks something.
- Scans are not read as text here. A PDF has to carry its text.
- Orders and shipments are read for the rehearsal and not written; they come in through "Connect your data".
- The rehearsal prices base freight only, and takes one row as one container where a rate is by the container.
