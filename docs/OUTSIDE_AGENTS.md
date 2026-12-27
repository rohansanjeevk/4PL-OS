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
