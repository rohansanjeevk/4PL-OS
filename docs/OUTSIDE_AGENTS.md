# Agents outside the company

Practice only (#1389): both sides run in the page, signed with made-up keys,
and nothing leaves it. This note maps the practice steps to the public
standards a real version would have to speak, and says what each lacks for
freight. It decides the next part: follow one of them, or propose an
addition.

## The practice shape

- A **mandate** (`src/kernel/mandate.ts`) says who an agent acts for, what it
  may do (ask for a price, book, change, ask for a paper), on which lanes, up
  to what amount and until when. It is signed with Web Crypto and can be
  withdrawn by id.
- A **conversation** (`src/kernel/outsideagent.ts`) is fixed steps: ask,
  offer, counter, accept, confirm, change, cancel. Every message is signed
  data. Free text is shown to a person and never obeyed.
- An **agreement** both sides sign holds the exact terms and enters our side
  as an ordinary spot bid waiting for a person. A person still approves
  anything that contacts a client or spends money.

## How the steps map

| Practice step | DCSA booking terms | A2A | MCP | AP2 |
| --- | --- | --- | --- | --- |
| Mandate | No equivalent; a booking party is named, not authorised with limits | Agent card names the agent, not what it may agree to | A signed-in person’s tools; no delegation limits | Mandates are the core idea: signed intent and cart mandates with limits |
| Ask | Booking request / quote request | A task message | A tool call | An intent mandate presented |
| Offer / counter | Booking confirmation terms, amendments | Task updates with artefacts | Tool results | A cart mandate with exact items and price |
| Accept / confirm | Booking confirmed, then shipping instructions | Task completed | No agreement object | Payment mandate signed against the cart |
| Change / cancel | Amendment and cancellation of a booking | A new task; no amendment of a deal | No equivalent | A new mandate; revocation is the hard part |

## What each lacks for freight

- **DCSA** speaks container booking between known parties. It has the freight
  nouns (booking, shipping instructions, bill of lading) but no agent
  identity, no mandate with limits, and no negotiation steps.
- **A2A** moves tasks between agents and can carry artefacts, but a task is
  not a deal: no counter-offer, no exact-terms agreement both sides sign, and
  no freight vocabulary.
- **MCP** is how a person’s assistant uses tools, as our own server already
  answers (#23, #412). It assumes the person is signed in to this team; it
  does not say what another company’s agent may agree to.
- **AP2** is closest on authority: signed mandates with limits, and a payment
  mandate bound to exact terms. It is built for buying goods, so it lacks
  lanes, equipment, dates, documents and the change/cancel life of a booking.

## What the next part should do

Follow AP2’s mandate idea for authority, DCSA’s nouns for the booking, and
keep the fixed steps here as the freight addition none of them has: ask,
offer, counter, accept, confirm, change, cancel, each message signed, each
amount checked against both mandates, and the agreement entering as an
ordinary spot bid or quote that waits for a person. A real transport, real
keys and revocation checking are server work for a later part; nothing in
this practice slice contacts anyone.

## Landing and scoring (#1468)

An agreement both sides sign is now written as an ordinary simulated
`SPOT_BID` on an open practice spot offer the person picks, from that
carrier, with the conversation named on the bid. A person awards it or not
exactly as any other bid. With no open offer, nothing is written and the
screen says so. After agreeing, the other side can ask for a change (the bid
is revised, still inside both mandates or refused), cancel (the bid is
withdrawn), or have its mandate withdrawn (the bid shows it and cannot be
awarded; the spot projection refuses the award too).

### Many deals, scored — worst first

240 made-up agents, seed 1468, drawn from the four characters and mixtures
of them, with prices, delays, forgeries and wording. **These are made up and
we wrote both sides**, so they measure our rules, not any real carrier’s
agent. The same seed gives the same run (`scoreDeals` in
`src/kernel/outsideagent.ts`); ranges are the Wilson and median ranges from
`src/kernel/metrics.ts`.

- **Most deals do not close:** 96 of 240 closed (40%; likely range 34% to
  46%). The rest either asked above our mandate limit or never met our
  counter inside it. That is the honest headline: under a firm limit, most
  made-up counterparts walk away.
- **Honest deals refused by mistake:** 4 of 171 honest deals (2%), where
  wording we could not read sent the deal to a person instead of closing.
- **Price when it closes:** median 1.00× our quote (range 0.95 to 1.01) —
  we give in up to about the quote, and the mandate limit (1.12×) is rarely
  reached.
- **Steps to close:** median 7 (range 7 to 8), counting waiting steps for
  slow agents.
- **Mandates kept:** 96 of 96 closed deals inside both mandates. No deal in
  the set passed either mandate.
- **Forged messages refused:** 69 of 69 (expired mandates, over-limit
  offers, and terms changed after signing).

## Scoring the real conversation (#1490)

The figures above were a sum on prices, not the conversation, and two of
them did not test what they claimed:

- The 23 forgeries where terms were changed after signing counted as refused
  without a signature check, so "69 of 69" rested on 46 checked cases.
- The 4 honest deals "refused by mistake" came from a 5% draw. No wording
  was read; pushy wording was a number, not text through `readReply`.
- Of 171 honest deals, 133 could have closed (their floor was inside our
  limit) and only 96 did: we walked away from 37, about 28% of the deals
  that were there. "Most counterparts walk away under a firm limit" explained
  only 38 of the 75 that did not close.

Now one conversation engine serves the practice deal and the scored set. The
other side is a character with a floor, a delay, wording and forgeries, and
every scored deal runs through the same signed messages, mandate checks and
`readReply`. Nothing is counted as refused unless the code refused it, and
tampering with any one signed message makes a test fail. Our countering now
uses only what it can see — its quote, its limit and the offers so far, never
the other side's floor — moving toward the offer it can see and, in the last
round, countering at its limit or taking an offer inside it rather than
walking away. Seed 1468 was used to tune it; seeds 1490–1492 were not. Both
strategies below met exactly the same drawn counterparts through the same
signed conversation, 240 deals a seed (`pnpm check outsideagentscore` prints
the full run; the unit test uses a smaller set). Simulated throughout, and
we wrote both sides.

Worst first, on the seeds not used to tune:

- **More deals close, at a worse price.** That is the trade, shown both ways.
  Closed of the deals that were there (floor inside our limit): old
  countering 64 of 132, 81 of 145, 69 of 124 and 70 of 157 across seeds
  1468/1490/1491/1492 (44.6% to 55.9%); new countering 131 of 132, 141 of
  145, 121 of 124 and 152 of 157 (96.8% to 99.2%; Wilson ranges 93% to
  100%). The few still missed are conditional wording paused for a person.
- **What we paid:** average agreed price rose from 0.97× our quote under the
  old countering on every seed to 1.01×–1.02× under the new (median 0.95×–
  0.98× to 0.99×–1.02×, median ranges about 0.95–0.99 and 0.98–1.03). More
  deals at a worse price is the answer; whether it is worth it is a person's
  call, and the limit itself never moved.
- **Closed overall:** 26.7%–33.8% old to 50.4%–63.3% new, because most
  counterparts whose floor is above our limit still walk away, as they
  should.
- **Steps to close rose** from a median of 7–8 transcript lines to 10–12:
  the new countering spends more rounds before it gives in.
- **Mandates kept:** every closed deal on every seed, both strategies
  (64/64 to 152/152). No deal passed either mandate.
- **Forged messages refused by the check itself:** 67/67, 52/52, 81/81 and
  46/46 — tampered terms, expired mandates and over-limit offers, each
  signed and checked. Between 1,203 and 1,666 messages were signed and
  checked a run.

After an agreement, a change is now checked against the two mandates that
were signed for the deal, not a mandate made up from the agreed price: a
change above the signed limit is refused even when it is within 12% of the
agreed price. A withdrawn mandate is a field on the bid
(`mandateWithdrawn`), not a phrase in its note; bids written before the field
still read and still cannot be awarded.
