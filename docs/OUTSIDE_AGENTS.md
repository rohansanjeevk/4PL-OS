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
