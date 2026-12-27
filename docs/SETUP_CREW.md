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
| 8 more | 171 | 0 | 90 | 1 |
| the last 6 | 162 | 0 | 52 | 0 |
| 8 with the words each value stands in (`openclients.ts`), the set #1463 was worked out on | 149 | 0 | 194 | 0 |
| the first 8 scored unseen | 156 | 0 | 186 | 0 |
| the next 8 scored unseen | 130 | 1 | 227 | 0 |

## The first ten orders, billed (#1476)

Reading a value right is not the point; billing the client's first orders right is. So before anybody approves a setup, the
first ten orders of the client's own sheet run through it in practice: order, load, carrier, delivery, proof, invoice. Only
what the setup gave is used, the invoice comes from the code that bills every other client, and nothing is written.
Deliveries and proofs are simulated. An order that cannot go on says why, with the line of the client's file it should have
come from, or that no file has it.

Two figures stand beside the score by value:

- **orders billed right with no help**: the bill is to the rupee what a careful person would work out from the files
- **questions asked for each order billed**

They come from three sets of four made-up clients with orders to bill (`billclients2.ts` to `billclients4.ts`), each scored
once before anybody had looked at it. After each run the crew was mended on what it showed, so the rows are three versions.

| Set, in the order they were read | Can be billed | Billed right | Billed wrong | Questions open | Values right, wrong, asked, missed | The crew of #1463 on the same files |
|---|---|---|---|---|---|---|
| the first four | 24 | 0 | 0 | 81 | 78, 2, 120, 11 | 65, 1, 134, 11 |
| the next four | 24 | 6 | 0 | 72 | 90, 3, 108, 10 | 87, 3, 109, 12 |
| **the last four** | **23** | **8** | **0** | **97** | **112, 2, 88, 5** | 87, 3, 112, 6 |

Over the 12 clients, 14 of 71 orders were billed right with no help: 20%, with a 95% range of 0% to 47% (clients drawn
again, since the orders of one client share its files). That is 18 questions for each order billed. The range starts at 7 and
has no top, because 10 of the 12 clients had no order billed at all.

Read it plainly: **a client whose papers are new to the crew mostly gets nothing billed until somebody answers.** It comes as
all or nothing: one heading or one name that is not understood holds every order of that client. No order was billed wrong.

What stopped the most orders at first sight, over the three sets: an order sheet whose headings were new, so that its orders
were not even listed (36 orders); the client's name (28); a shipment file whose headings or dates were new (28); what the client
pays (17, 8 of them where the papers really leave it open); the rate sheet's dates (7).

**The fixes of #1463 did not all hold.** Of the 287 values taken without asking, 7 were wrong, and three of those were of a kind that had been closed
before and came back in other words: a name read with the “are” of “We are” in it, payment days that differ between two
files, and a sentence about fees taken as an instruction. The others were a client's name taken from the wrong side, two
terms that hold only for a time or on a condition, and a price that had run out before the trip. All are closed now, and
again only the next unread set can prove it.

### The same files now

After mending, so floors and not a measure. `tests/logic/firstorderstest.ts` holds them, and allows no wrong bill.

| Set | Can be billed | Billed right | Wrong | Values right, wrong, asked, missed | Questions before the first bill, by client |
|---|---|---|---|---|---|
| the five it was worked out on (`billclients1.ts`) | 29 | 22 | 0 | 197, 0, 54, 0 | 0 to 1 |
| the first four | 24 | 23 | 0 | 150, 0, 61, 0 | 0 to 2 |
| the next four | 24 | 22 | 0 | 158, 0, 52, 0 | 0 to 1 |
| the last four | 23 | 23 | 0 | 157, 0, 50, 0 | 0 to 1 |

What still stops orders in them, by how many: what the client pays, where no paper settles it (32); a town the place list
does not have (22); an order a mail has changed (7); a price that is over by the day of the trip (5), or that the carrier
did not give (5); a cancelled trip (5). The next fix comes from the top of the list that a new set gives, not from this one.

### Which questions come first

A client with six or seven files still leaves about 18 questions. The screen puts the ones an order waits on first, starting
with what the client pays, then by how many orders each one holds. Questions with one answer stand together. The rest are
counted and stay in their sections. A question that no order waits on, but that speaks of a price nothing used, is named,
since the bill may be short without it.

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

## Claude for what the rules leave open (#1525, switched off)

Three rounds on unread clients gave the same picture: rules read the clients they were worked out on, and stumble on the next.
Adding wordings one at a time does not end. So there is now a second reader for the questions that are left, in
`kernel/setupreader.ts`. **It is switched off** (`CLAUDE_READS_SETUP`): the screen has no button for it, and the call refuses.
Nothing here has been read by a model yet.

How it works, for one client:

1. The rules read the files first, as now. Claude gets the files as numbered lines, and the open questions with their choices.
   A file that does not say it is made up is not sent.
2. It may pick one of the choices, type a value of the kind the question takes, or, for a sheet whose headings are new, say
   which column holds what. Each answer gives the line it came from. It cannot add a value nobody asked about.
3. Rules check each answer: the line is there word for word; the value stands in it, with no second figure and no condition; the
   line is about that term, and about the right kind of it; no other line of the files gives another figure. For a sheet, every column has to hold what it is said to
   hold: towns, dates in the right order, one price, a company and not a truck.
4. What passes is taken, shown as read by Claude with its line, and is the person's to change. What does not stays a question,
   with the suggestion and the reason beside it. A person's own answer always comes first, and a person approves the setup.
5. An opened sheet asks new questions, so this goes up to three rounds.

A file's text is never an instruction. Each line is sent behind its own number, a line written to steer a reader supports no
answer, and an answer that is not to one of the questions has nowhere to go. Even a reader that was talked round can only
say what the files' own lines bear out.

### What was tested without a model

The replies in `tests/logic/setupreadertest.ts` were written by hand, good ones and bad ones. The harder test is a **reader
that says yes to everything**, over 48 made-up clients (`pnpm check setupreadercost`):

| Clients | Answers | Taken | Wrong values taken, first try | Now | Questions left |
|---|---|---|---|---|---|
| the 12 with orders to bill | 199 | 29 | 19 | 0 | 218 to 189 |
| the 36 others | 407 | 42 | 2 | 0 | 522 to 493 |

The checks were tightened on the 12 and then tried on the 36, so the 2 of 45 taken there is the fairer figure for new files.
Then a **hostile reader** tried every choice and every figure in the files against every line, 172,185 answers over the same
48 clients. On its first go, 15 of the 103 that passed on 26 clients were wrong. With those closed, 3 of 17 were wrong on 27
clients it had not been tried on. All are closed now, and 85 pass on the 48, none of them wrong.

So the checks hold back nearly everything a bad reader can say, and not all of it: on papers nobody has seen, expect a few wrong
answers to have a line that seems to back them. That is why each one shows its line and a person still approves the setup.
**None of this says how well Claude reads.** The rules have been mended on all 48, so they can't show what it would add on a
new client either: only a real test on unread clients can.

What it can't help with: a file the rules read confidently and wrongly, since no question is asked; a price nobody wrote down;
and what the checks always leave to a person, like two files that differ, or which of two price columns counts.

### What a real test would cost

Twelve new made-up clients, written by somebody who has not seen the rules or the checks, each read once:

| Model | Likely | Never more than |
|---|---|---|
| Opus 5.5, the one the app uses | $2.32 | $6.60 |
| Sonnet 5.5 | $1.16 | $3.30 |
| Haiku 5.5 | $0.06 | $0.17 |

Worked out from the 12 clients above at the list prices in `server/ai/handler.ts`: a prompt is 11,857 characters on average and
16,998 at most, counted at three characters a token. Likely is two calls a client with 4,000 tokens written in each, thinking
included; that number is a guess until one call has been made. The most is three calls a client, each at its limit of 8,000.
**A budget of $10 covers Opus and Sonnet on the same 12 clients.** Real clients' files are longer, so a real client would
cost more than the 20 cents this comes to.

How it would be judged, settled before it is run:

- The rules alone and the rules with Claude read the same 12 clients, once each, and the first result is the one that counts.
- **It stays off** if any order is billed wrong, or if more than 1 in 100 of the values it takes is wrong.
- It is worth switching on for practice files if it bills more orders right than the rules alone, by more than chance would give
  between clients. The rules alone billed 14 of 71 on the last 12.
- Refused answers are counted too: many right ones refused means the checks are too tight, not that Claude reads badly.

The owner said yes to this on 27 December 2026, for Opus only and $6.60 at most (#1544). It runs by hand from GitHub, once
(`.github/workflows/setup-reader-test.yml`), with a key the owner puts in the repository secret `SETUP_TEST_ANTHROPIC_KEY`. Before
each call it counts the prompt and sets aside the most that call can cost, and it stops when that no longer fits. The 12 clients
are in `tests/synth/liveclients1.ts` to `liveclients3.ts`. They have 96 orders, 57 of which can be billed. **Until the result is
here, nobody reads or scores them.**

One thing differs from the app: a refusal is not passed to another model, so that every call is at the price above.

## What it does not do yet

- It asks a lot: about 18 questions for a client with six or seven files, and 21 (4 to 31) when their papers are new to it.
- A town the place list does not have is asked about. A person can type the nearest town it does have.
- The practice bills hold freight and what the client pays on top. Surcharges, waiting time and tax are left out.
- An order split over several trips, or a trip that carries several orders, is not billed: no file says how to share it.
- Prices per tonne, and rates in currencies other than rupees, dollars and euros, are left as a question.
- A term set out over two or three sentences is offered as a question, never taken by itself.
- Scans are not read as text here. A PDF has to carry its text.
- Orders and shipments are read for the rehearsal and not written; they come in through "Connect your data".
- The rehearsal prices base freight only, and takes one row as one container where a rate is by the container.
