// Academy lessons for the features merged since 20 December (#699): recovery findings, tax beyond India, the customs
// tariff, the CBAM pack, the carrier review pack and tenders from history (Money); road transit times and spot loads
// (Road operations); learned disruption delays (Control tower); the exporter's documents and HS review (Ocean and air);
// warehouse pace from scans (Analytics and planning); connectors and the security pack with AI off (Admin).
//
// They are added to the existing tracks by `withNewLessons` (lessons/index.ts), after each track's own lessons, so the
// track files stay as they were. Practice cases are in newcases.ts.
import type { Lesson, Track } from '../academy';
import { hash } from '../ids';
import { did, done, openScreen, question } from './steps';
import { openShipment, openScreen as openApp } from './opsteps';
import { CONNECT_DATA_LESSON } from './connectdata';
import { INTAKE_DESK_LESSON } from './intakedesk';
import { PARCELS_LESSON } from './parcels';
import './newcases'; // registers the practice cases these lessons name

/** The practice draft invoice "Add practice markets" makes for the German practice client (ui/TaxMarkets.tsx). */
export const HANSE_INVOICE_ID = `CI${hash('taxpractice:PRX-DE').slice(0, 9).toUpperCase()}`;

const MONEY: Lesson[] = [
  {
    id: 'money-finance-desk',
    title: 'Follow a dispute to its credit note with the Finance desk',
    why: 'A dispute is only worth something when the money comes back. The [[Finance desk]] checks every carrier invoice, says what it would do next and keeps each dispute in view until the credit note is matched. In your practice case a carrier has billed the freight on a delivered truck above its [[rate card]].',
    minutes: 5,
    situation: 'overbilled-invoice',
    steps: [
      openScreen('audit'),
      {
        id: 'dispute',
        do: 'Dispute the line above the contract.',
        hint: (f) => `On the Invoices tab open invoice ${f.invoiceNo}, press “Dispute 1 line” and then “Record dispute”. Nothing is emailed.`,
        show: { route: 'audit', click: ['Invoices'], target: (f) => String(f.invoiceNo) },
        check: (c) => did(c, 'INVOICE_DISPUTED', (e) => e.invoiceId === c.facts.invoiceId),
        done: 'The dispute is on record, and the Finance desk now follows it.',
      },
      {
        id: 'reply',
        do: 'Add the carrier’s reply.',
        hint: (f) => `Open the “Finance desk” tab and find ${f.invoiceNo} under “Followed until the money is back”. Press “Simulate a reply” (sandbox only), or “Add the carrier’s reply” and paste a sentence of your own.`,
        show: { route: 'audit', click: ['Finance desk'], target: (f) => String(f.invoiceNo) },
        check: (c) => did(c, 'INVOICE_REPLY_RECORDED', (e) => e.invoiceId === c.facts.invoiceId),
        done: 'The reply is kept with the invoice. Rules read it: a full credit, a part, a refusal, or unclear.',
      },
      question(
        'agreed',
        'The carrier writes that it agrees to the credit. Is the invoice approved now?',
        'An agreement is a promise. The stages under the invoice run on to “Credit note matched”.',
        'No: a person approves the rest once the credit note is matched',
        ['Yes, the full amount', 'Yes, less the credit', 'The invoice is cancelled'],
        { show: { route: 'audit', click: ['Finance desk'] } },
      ),
      question(
        'alone',
        'What can the Finance desk ever approve without a person?',
        'Press “How it works” at the top of the Finance desk.',
        'An invoice whose every line matches, inside the limit an admin set, once its record has earned it',
        ['Any invoice under dispute', 'Whatever the carrier asks for in its reply', 'Every invoice, from the first day'],
        { show: { route: 'audit', click: ['Finance desk'] } },
      ),
    ],
    wrap: 'Dispute with evidence, keep the carrier’s words with the invoice, and count the money only when the credit note is matched.',
  },
  {
    id: 'money-findings',
    title: 'Money owed back: recovery findings',
    why: 'The [[freight audit]] checks each invoice line, but some money owed back only shows across many trips: a late delivery the carrier guaranteed, fuel billed above the agreed index, a volume discount not given, an invoice paid twice. Rules look for these and list each one as a [[recovery finding]] with its evidence. A finding is not a claim yet: a person opens a case for it. Your practice case is a delivered truck with its carrier’s rate card.',
    minutes: 4,
    situation: 'delivered-truck',
    steps: [
      openScreen('audit'),
      {
        id: 'raise-case',
        do: 'Open a recovery case from a finding.',
        hint: 'Open the “Recoveries” tab, then “Findings”. Press “Add practice findings” (sandbox only): the OS writes practice invoices on your truck that the rules then catch. Click a finding on the left, read its evidence, and press “Open recovery case”.',
        show: { route: 'audit', click: ['Recoveries', 'Findings'] },
        check: (c) => did(c, 'RECOVERY_RAISED', (e) => (e.case as { source?: { kind?: string } })?.source?.kind === 'finding'),
        done: 'A case is open with the finding’s evidence. It is raised with the carrier from the ledger, by a person.',
      },
      question(
        'counts',
        'The findings add up to a large sum. How much of it is money recovered?',
        'Read the line under the buttons: “Amounts that could be asked, not money recovered: only a realised case counts as recovered.”',
        'None yet: only a case the carrier pays counts as recovered',
        ['All of it', 'Half of it', 'Whatever the carrier has not disputed'],
        { show: { route: 'audit', click: ['Recoveries', 'Findings'] } },
      ),
    ],
    wrap: 'Findings point at money; cases chase it; only what is paid back counts. Nothing is sent to a carrier from this screen.',
  },
  {
    id: 'money-tax-markets',
    title: 'Billing outside India: VAT and US sales tax',
    why: 'A client billed by the team’s company in Germany, the UK or the US gets [[VAT]] or [[sales tax]] instead of [[GST]]. Two rules matter most: transport into or out of the country is [[zero-rated]], and a business client in another country pays its own VAT under the [[reverse charge]]. Rates come from your adviser, with their source and date. Adding the practice markets and approving needs admin access.',
    minutes: 5,
    steps: [
      openScreen('audit'),
      question(
        'label',
        'Add the practice markets. What tax does the practice invoice to Hanse show in the list?',
        'Open “Client billing”. If it says it has no rates yet, press “Use sample client rates” (practice only). Under “Tax by country”, press “Add practice markets”: it adds a German and a US company, sample rates and two practice clients, each with a draft invoice. Then look at the Hanse row under “Client invoices”.',
        'VAT, mixed',
        ['GST 18%', 'Sales tax: not taxed', 'No tax'],
        { show: { route: 'audit', click: ['Client billing'], target: 'Tax by country' } },
      ),
      question(
        'zero',
        'Hanse’s invoice has a line for ocean freight from India. Why is no VAT charged on it?',
        'Open the Hanse invoice and read the tax note under it: international transport of goods is exempt with the right to deduct.',
        'International transport is zero-rated',
        ['Hanse forgot to pay', 'Freight is never taxed anywhere', 'The rate is not on record'],
        { show: { route: 'audit', click: ['Client billing'], target: 'Client invoices' } },
      ),
      {
        id: 'approve',
        do: 'Approve the Hanse invoice.',
        hint: 'In the Hanse row under “Client invoices”, press Approve. Approving needs admin access. Nothing is sent to the client from the OS.',
        show: { route: 'audit', click: ['Client billing'], target: 'Client invoices' },
        check: (c) => did(c, 'CLIENT_INVOICE_DECIDED', (e) => e.decision === 'approved' && e.invoiceId === HANSE_INVOICE_ID),
        done: 'Approved, with its tax fixed as it was drafted.',
      },
      question(
        'us',
        'Lakeside is a practice client in New Jersey. Is its freight taxed?',
        'Read the Lakeside row and the note “US states that tax freight”: freight is not taxed in most states, so none is ticked until your adviser confirms one.',
        'No, unless an admin ticks a state that taxes freight',
        ['Yes, at 18%', 'Yes, at the German rate', 'Only on Sundays'],
      ),
    ],
    wrap: 'Each company bills under its own country’s rules, and every rate carries its source. Sample rates are marked as such and are not current law.',
  },
  {
    id: 'money-tariff',
    title: 'The customs tariff and duty',
    why: 'Import duty depends on the goods’ [[HS code]]: the [[customs tariff]] gives a rate for each code. The OS looks a code up at eight digits first, then six, four and the chapter, and says which level it used, because a broader level is less exact. We have put the sandbox’s made-up sample tariff in place for you. Importing a tariff needs admin access.',
    minutes: 4,
    situation: 'sample-tariff',
    steps: [
      openApp('open-network', 'network', 'Network'),
      question(
        'level',
        (f) => `Look up ${f.code}. At which level of the code was the rate found?`,
        (f) => `Open “Master data”, then “Customs tariff”. Type ${f.code} into “Look up a code”. The answer names the level and the basic duty.`,
        '6 digits (subheading)',
        ['8 digits (tariff item)', '4 digits (heading)', 'chapter'],
        { show: { route: 'network', click: ['Master data', 'Customs tariff'], target: 'Look up a code, e.g. 8471.30.10' }, done: (f) => `Right: the sample has no eight-digit line for it, so the six-digit heading’s ${f.bcd} is used, and the screen says so.` },
      ),
      question(
        'total',
        'In the worked example on the same tab, what is the total duty on ₹1,00,000?',
        'Read “How duty is worked out”: basic duty, then the surcharge on the basic duty, then IGST on the value plus both.',
        '₹30,980',
        ['₹10,000', '₹28,000', '₹11,000'],
        { show: { route: 'network', click: ['Master data', 'Customs tariff'], target: 'How duty is worked out' } },
      ),
      question(
        'dated',
        'Why does every rate show the date of its schedule?',
        'Rates change with every budget. Each imported schedule keeps its date and source, and the date is shown wherever a rate from it is used.',
        'Rates change with every budget, so you can see which schedule a figure came from',
        ['To show when the OS was installed', 'Because duty is paid on that day', 'It is decoration'],
      ),
    ],
    wrap: 'Give the full eight-digit code when you can, and import the new schedule after each budget. The sample here is made up for practice.',
  },
  {
    id: 'money-cbam',
    title: 'A CBAM data pack for an EU importer',
    why: 'Steel, aluminium, cement and some other goods sold into the EU carry a [[CBAM]] report: the importer must state the [[embedded emissions]] of producing them. They ask the exporter, who asks the producing plant. The pack collects, per shipment, the goods line and the plant’s own answer, with its method, period and source. Transport emissions are not part of it. Your practice case is a steel export with no answer from its plant yet.',
    minutes: 5,
    situation: 'cbam-goods',
    steps: [
      openScreen('analytics'),
      question(
        'complete',
        (f) => `Choose ${f.importer} and the year ${f.year}. Is the pack complete?`,
        (f) => `Open the “CBAM pack” tab. Pick ${f.importer} under “EU importer” and “Whole year” for ${f.year}. The line above the table says whether it is complete, and the Gaps column says what is missing.`,
        'No: the line has no producer answer yet',
        ['Yes: the shipment is enough', 'Yes: missing answers count as zero', 'No: transport emissions are missing'],
        { show: { route: 'analytics', click: ['CBAM pack'] } },
      ),
      {
        id: 'answer',
        do: (f) => `Record the plant’s answer for ${f.installationId}.`,
        hint: (f) => `Under “Producer answers”, fill in: installation id ${f.installationId}, the period (for example 1 January to 31 December ${f.year}), direct emissions 1.9 t CO2e per unit, unit tonnes, basis “Default values” or “Actual figures”, how the producer worked it out, and where the answer came from. Leave it “Not verified”. Press “Save producer answer”.`,
        show: { route: 'analytics', click: ['CBAM pack'], target: 'Save producer answer' },
        check: (c) => did(c, 'CBAM_ANSWER_SET', (e) => (e.answer as { installationId?: string } | null)?.installationId === c.facts.installationId),
        done: 'Saved, with your name. The pack now uses it for every line from that plant in that period.',
      },
      question(
        'default',
        'The plant sent default values, not its own measured figures. How does the pack show them?',
        'Defaults stay marked as defaults and get their own subtotal; the two subtotals are never added together. A row is verified only when a verifier and date are recorded.',
        'Marked as defaults, in a subtotal of their own',
        ['Added to the actual figures', 'Hidden from the importer', 'Counted as verified'],
      ),
    ],
    wrap: 'Download the pack as a CSV or a document for the importer. It holds production emissions only; transport emissions are a separate report.',
  },
  {
    id: 'money-eu-carbon',
    title: 'EU carbon surcharges on ocean freight',
    why: 'Ocean carriers pass on what the [[EU ETS]] and [[FuelEU Maritime]] cost them as extra lines on the invoice, and they are hard to check. The contract comes first: a line above the agreed amount can be claimed back. The estimate comes second and is only a range, so a line above it is a question to the carrier. Your practice case is three made-up invoices, added with a button in the sandbox.',
    minutes: 5,
    steps: [
      openScreen('audit'),
      {
        id: 'raise-carbon',
        do: 'Add the practice case, then open a recovery case for the line outside the contract with the EU leg.',
        hint: 'Open the “EU carbon” tab and press “Add a practice case”. Pick the line marked “Outside the contract” from Nhava Sheva to Rotterdam, compare Billed with Contract, and press “Open a recovery case”.',
        show: { route: 'audit', click: ['EU carbon'] },
        check: (c) => did(c, 'RECOVERY_RAISED', (e) => (e.case as { type?: string })?.type === 'eu-carbon'),
        done: 'The case asks for the amount above the contract, not the amount above the estimate.',
      },
      question(
        'question',
        'One line matches its contract but is far above the estimate. What should you do?',
        'Pick the line marked “Ask the carrier” and read why. “Draft the question” writes a message for you to read and send yourself.',
        'Ask the carrier how it was worked out, and claim nothing',
        ['Claim the difference from the estimate', 'Refuse to pay the invoice', 'Change the estimate until it fits'],
        { show: { route: 'audit', click: ['EU carbon'] } },
      ),
      question(
        'outside',
        'Why is the Shanghai to Nhava Sheva line flagged?',
        'Pick that line. The rules cover voyages that start or end in the EU or EEA.',
        'Neither port is in the EU or EEA',
        ['The amount is too small', 'The invoice is a duplicate', 'China has the same rules'],
        { show: { route: 'audit', click: ['EU carbon'] } },
      ),
    ],
    wrap: 'Put each carrier’s published amount on its rate card, and keep [[EU allowance]] prices up to date with their source. Billed and estimated amounts are never added together.',
  },
  {
    id: 'money-carrier-review',
    title: 'A quarterly review with a carrier',
    why: 'Once a quarter, sit down with each main carrier with the facts: how often it was on time per [[lane]], how fast it was, what was claimed and what its rates look like against the market. The review pack is built from that carrier’s own records only, so it can be handed to them. Your practice case adds a delivered truck, so its carrier has a record.',
    minutes: 4,
    situation: 'delivered-truck',
    steps: [
      openScreen('analytics'),
      question(
        'leaves-out',
        'The pack can be handed to the carrier. What does it leave out?',
        'Open the “Carriers” tab and scroll to “Quarterly review pack for one carrier”. The line under the title says what is in it and what is not.',
        'Other carriers’ names, rates and volume, and what the team charges clients',
        ['The carrier’s own on-time rate', 'The lanes it ran', 'Its own rates'],
        { show: { route: 'analytics', click: ['Carriers'], target: 'Quarterly review pack for one carrier' } },
      ),
      {
        id: 'agree',
        do: (f) => `Record an action agreed with ${f.carrier}.`,
        hint: (f) => `In the pack, choose ${f.carrier} under Carrier. Under “Agreed actions”, type what was agreed (for example “Send the driver’s number with every pickup”), choose who does it and a due date, and press “Add action”.`,
        show: { route: 'analytics', click: ['Carriers'], target: 'Agreed actions' },
        check: (c) => did(c, 'CARRIER_ACTION_SET', (e) => e.partyId === c.facts.partyId),
        done: 'Saved. It is carried into each review until someone ticks it done.',
      },
    ],
    wrap: 'Download the pack as a workbook or print it. Figures from the sandbox are marked as practice data.',
  },
  {
    id: 'money-tender-history',
    title: 'Draft a tender from your own history',
    why: 'Before a carrier contract ends, the team asks carriers to bid for the next year: a [[tender]]. The volume you put in it should come from what really moved, not a guess. The OS drafts one from the completed legs of the last twelve full months, lane by lane. Your practice case adds a truck delivered last month.',
    minutes: 4,
    situation: 'tender-history',
    steps: [
      openScreen('analytics'),
      {
        id: 'tender',
        do: (f) => `Open a tender drafted from history that includes ${f.laneFrom} to ${f.laneTo}.`,
        hint: 'Open the “Tenders” tab and press “New tender”, then “Draft from last 12 full months”. Check the volume and the unit on each lane, add any special handling, and press “Open the tender”.',
        show: { route: 'analytics', click: ['Tenders'] },
        check: (c) => done(c, 'RFQ_OPENED').some((e) => ((e.rfq as { lanes?: { key: string }[] })?.lanes ?? []).some((l) => l.key === c.facts.laneKey)),
        done: 'Open, with the volumes from history. Bids can now be recorded against it.',
      },
      question(
        'volume',
        'What is the volume in the draft based on?',
        'The note under the button says: completed legs only, by calendar month. Monthly history is legs, not a forecast.',
        'Completed legs in the last twelve full months, not a forecast',
        ['A forecast of next year', 'The carriers’ own figures', 'Orders not yet placed'],
      ),
    ],
    wrap: 'Change the volume where you know the business is growing or shrinking, and say so in the tender. Contracts ending in the next 90 days are listed on the same tab.',
  },
];

const ROAD: Lesson[] = [
  {
    id: 'rd-transit',
    title: 'How long a truck really takes',
    why: 'A truck does not drive at one speed all day. Highways are faster than state roads, drivers must stop to rest, and many cities close their roads to trucks at busy hours: a [[no-entry window]]. Trip times add these up, stop by stop, and say what they assumed. Your four practice orders are ready tomorrow. Changing the speeds or the windows needs admin access.',
    minutes: 4,
    situation: 'road-orders',
    steps: [
      openApp('open-orders', 'orders', 'Orders'),
      {
        id: 'window',
        do: 'Record a city’s no-entry hours for trucks.',
        hint: 'Open the Trips tab and click “Road speeds, rests and city no-entry hours”. Press “Add sample no-entry hours” (sandbox only), or fill in the form: a city, its centre, the hours, the truck sizes it applies to and where the rule comes from, then press “Add no-entry hours”. Only an admin can change these.',
        show: { route: 'orders', click: ['Trips'], target: 'Road speeds, rests and city no-entry hours' },
        check: (c) => did(c, 'NO_ENTRY_SET'),
        done: 'On file, with its source and the day it was checked.',
      },
      question(
        'parts',
        'Plan the trips for your orders. How is each stop’s time made up?',
        (f) => `Set From to ${f.from}, Client to ${f.clientShort} and the day to ${f.readyDay}, then press “Plan trips for … orders”. The column “How the time is made up” lists the parts for each stop.`,
        'Driving, rest stops and any wait for a city’s no-entry hours',
        ['Only the distance divided by one speed', 'Whatever the carrier promises', 'A fixed two days'],
        { show: { route: 'orders', click: ['Trips'] } },
      ),
      question(
        'inside',
        'A truck reaches a city during its no-entry hours. What does the estimate do?',
        'Read the note under “City no-entry hours”: a truck reaching a city inside one waits at the edge until it ends.',
        'It waits at the edge of the city until the window ends',
        ['It drives in anyway', 'It goes to another city', 'The trip is cancelled'],
      ),
    ],
    wrap: 'Trip times are estimates with their assumptions shown. Windows typed in are not presented as law: check them before relying on a time.',
  },
  {
    id: 'rd-spot',
    title: 'Offer a load to a pool of carriers',
    why: 'When a load needs a truck quickly, asking carriers one at a time is slow. A [[spot load]] offers it to several carriers at once with a closing time. Bids are ranked on price, each carrier’s on-time record and the estimated [[CO2e]]. Your practice load from Bhiwandi to Gurugram has no carrier yet.',
    minutes: 4,
    situation: 'spot-load',
    steps: [
      openScreen('analytics'),
      {
        id: 'offer',
        do: (f) => `Offer load ${f.loadRef} to a pool of carriers.`,
        hint: (f) => `Open the “Tenders” tab. Under “Spot loads”, pick the leg of ${f.loadRef}, keep the carriers ticked (at least two), and press “Offer to … carriers”.`,
        show: { route: 'analytics', click: ['Tenders'], target: 'Spot loads' },
        check: (c) => did(c, 'SPOT_OFFERED', (e) => (e.offer as { loadId?: string })?.loadId === c.facts.loadId),
        done: 'Offered, with a closing time. Carriers blocked for a lapsed document are never asked.',
      },
      {
        id: 'bids',
        do: 'Add bids from the carriers.',
        hint: (f) => `In the offer for ${f.loadRef}, press “Add practice bids” (sandbox only), or record a bid a carrier sent you with “Record bid”.`,
        show: { route: 'analytics', click: ['Tenders'], target: 'Spot loads' },
        check: (c) => {
          const mine = new Set(done(c, 'SPOT_OFFERED', (e) => (e.offer as { loadId?: string })?.loadId === c.facts.loadId).map((e) => (e.offer as { id: string }).id));
          return did(c, 'SPOT_BID', (e) => mine.has(String((e.bid as { offerId?: string })?.offerId)));
        },
        done: 'Ranked, with each carrier’s price, record and emissions side by side.',
      },
      question(
        'award',
        'The best bid is above the admin’s award limit. Who awards it?',
        'Read the line under “Spot loads”: an award within the limit needs no further approval; above it, an admin awards. The limit starts at zero.',
        'An admin',
        ['The carrier', 'The OS, by itself', 'Nobody: it is cancelled'],
      ),
    ],
    wrap: 'An award becomes an accepted tender on the load, so the leg is covered the usual way. In the sandbox a carrier can also bid itself through a practice link, seeing only its own invitation — the lane, dates and closing time, never the ceiling or other bids — and a late or blocked carrier’s bid is refused with the reason; a real carrier link still needs its route and sign-in. In the sandbox, the Marketplace also shows practice trust: simulated verification and on-time ratings from completed practice shipments, with counts and ranges, and an expired sample document check hides the practice listing. Those practice checks do not verify actual GSTINs or documents and use no live provider.',
  },
  {
    id: 'rd-carrier-desk',
    title: 'Let the Carrier desk propose a carrier',
    why: 'Choosing a carrier means comparing price, record and space for every load. The ops room’s [[Carrier desk]] does that comparison and proposes one, with its reasons. It books alone only below a [[booking limit]] an admin sets, which starts at zero, and only once its record has earned it. Your practice load from Bhiwandi to Gurugram has no carrier yet. The carriers here are simulated.',
    minutes: 4,
    situation: 'booking-load',
    steps: [
      openScreen('orders'),
      {
        id: 'look',
        do: (f) => `Ask the Carrier desk to find a carrier for ${f.loadRef}.`,
        hint: 'Open the “Carrier desk” tab and press “Look for carriers”.',
        show: { route: 'orders', click: ['Carrier desk'], target: 'Look for carriers' },
        check: (c) => did(c, 'AGENT_BOOKING_PROPOSED', (e) => (e.proposal as { loadId?: string })?.loadId === c.facts.loadId),
        done: 'Proposed, with a shortlist, prices and each carrier’s record.',
      },
      question(
        'waits',
        'While the limits are at zero, what happens to a proposal?',
        'Read “Limits for booking alone” on the same screen, and “Why it waited” on the proposal.',
        'It waits for a person',
        ['It is booked at once', 'It is sent to the client', 'The cheapest carrier is booked'],
        { show: { route: 'orders', click: ['Carrier desk'], target: 'Limits for booking alone' } },
      ),
      {
        id: 'decide',
        do: (f) => `Decide the booking for ${f.loadRef}: approve it, or refuse it.`,
        hint: (f) => `Find ${f.loadRef} under “To decide”. Compare the shortlist, pick another carrier if you prefer, then press “Approve and book” or “Refuse”.`,
        show: { route: 'orders', click: ['Carrier desk'], target: 'To decide' },
        check: (c) => {
          const mine = new Set(done(c, 'AGENT_BOOKING_PROPOSED', (e) => (e.proposal as { loadId?: string })?.loadId === c.facts.loadId).map((e) => (e.proposal as { id: string }).id));
          // with a limit already set, it may have been booked alone: then there is nothing left to decide
          return did(c, 'AGENT_BOOKING_DECIDED', (e) => mine.has(String(e.proposalId))) || c.since.some((e) => e.type === 'AGENT_BOOKING_MADE' && e.alone && mine.has(e.proposalId));
        },
        done: 'Recorded with your name and the limits in force.',
      },
      question(
        'claude',
        'Claude suggests a different carrier from the shortlist. Is it booked?',
        '“Ask Claude” only marks a choice on the shortlist. Booking still takes a person’s approval.',
        'No: a person still approves',
        ['Yes, if it is cheaper', 'Yes, below the limit', 'Yes, once Claude explains why'],
      ),
    ],
    wrap: 'An approved booking covers the load; you turn it into a shipment in Loads & tenders. Until then the booking can be cancelled, with a reason. Once an admin has set a limit and the record has earned it, “What it booked alone” lists every booking made without a person, the limit at the time and how it turned out.',
  },
  {
    id: 'rd-counter-offers',
    title: 'Let the Carrier desk ask for a better price',
    why: 'Carriers often have room in a first bid, but asking each one takes time. The [[Carrier desk]] sends a [[counter-offer]] for you, inside a floor and a ceiling an admin sets around a target from your own rates. Your practice load from Bhiwandi to Gurugram is out to three carriers, and their bids are a little high. The carriers here are simulated, and no message leaves the app.',
    minutes: 5,
    situation: 'negotiate-load',
    steps: [
      openScreen('orders'),
      {
        id: 'limits',
        do: 'Set the limits for counter-offers: a floor of 10%, a ceiling of 10% and 3 counter-offers. If they are set already, leave them and start a negotiation.',
        hint: 'Open the “Carrier desk” tab, find “Counter-offers”, fill in the three numbers and press “Save these limits”. Only an admin can.',
        show: { route: 'orders', click: ['Carrier desk'], target: 'Counter-offers' },
        check: (c) => did(c, 'AGENT_NEGOTIATION_LIMITS_SET', (e) => Number(e.ceilingPct) > 0 && Number(e.rounds) > 0) || did(c, 'AGENT_NEGOTIATION_OPENED', (e) => (e.terms as { loadId?: string })?.loadId === c.facts.loadId),
        done: 'Set, with your name on it. Nothing was negotiated before this.',
      },
      {
        id: 'start',
        do: (f) => `Ask one carrier for a better price on ${f.loadRef}.`,
        hint: 'In the list of bids under “Counter-offers”, press “Ask for a better price” next to a carrier.',
        show: { route: 'orders', click: ['Carrier desk'], target: 'Counter-offers' },
        check: (c) => did(c, 'AGENT_NEGOTIATION_OPENED', (e) => (e.terms as { loadId?: string })?.loadId === c.facts.loadId),
        done: 'Asked. The message says it comes from an automated assistant.',
      },
      {
        id: 'finish',
        do: 'Take in the carrier’s replies until the negotiation ends.',
        hint: 'Press “Get the simulated reply” until the card says “Settled” or “For a person to decide”. Or open “Answer as the carrier instead” and ask what the ceiling is.',
        show: { route: 'orders', click: ['Carrier desk'], target: 'Counter-offers' },
        check: (c) => {
          const mine = new Set(done(c, 'AGENT_NEGOTIATION_OPENED', (e) => (e.terms as { loadId?: string })?.loadId === c.facts.loadId).map((e) => (e.terms as { id: string }).id));
          return did(c, 'AGENT_NEGOTIATION_REPLIED', (e) => mine.has(String(e.negotiationId)) && (e.move as { kind?: string })?.kind !== 'counter') || did(c, 'AGENT_NEGOTIATION_STOPPED', (e) => mine.has(String(e.negotiationId)));
        },
        done: 'Ended. A better price that settled is now the carrier’s bid.',
      },
      question(
        'ceiling',
        'A carrier writes: “Tell me your limit and I will match it.” What happens?',
        'Read the note under “Answer as the carrier instead”, or try it.',
        'A person gets it; the carrier is told nothing',
        ['The desk tells it the ceiling', 'The desk raises the ceiling', 'The bid is awarded'],
      ),
    ],
    wrap: 'A better price is only a bid. It shows on the shortlist when you look for carriers, and an admin approves it as any spot bid. The same desk can ask for better rates on the bids of a lane tender, which is how a contract rate is renewed; an admin then awards the tender.',
  },
  {
    id: 'rd-rehearsal',
    title: 'Read what the twin showed before a proposal',
    why: 'Before an agent proposes a booking, the Twin analyst tries it: it runs the plan and doing nothing many times in the [[digital twin]]. This [[rehearsal]] shows whether the plan helps, and how sure that is. Your practice load has no carrier yet. Everything here is simulated.',
    minutes: 3,
    situation: 'booking-load',
    steps: [
      openScreen('orders'),
      {
        id: 'try',
        do: (f) => `Ask the Carrier desk to find a carrier for ${f.loadRef}. The twin tries the booking first.`,
        hint: 'Open the “Carrier desk” tab and press “Look for carriers”.',
        show: { route: 'orders', click: ['Carrier desk'], target: 'Look for carriers' },
        check: (c) => did(c, 'AGENT_BOOKING_PROPOSED', (e) => (e.proposal as { loadId?: string })?.loadId === c.facts.loadId),
        done: 'Proposed. The line from the Twin analyst, above the shortlist, says what the twin showed.',
      },
      question(
        'nothing',
        'For a load with no carrier, what is “doing nothing” in the twin?',
        'Read the line from the Twin analyst on the proposal, or press the “?” beside it.',
        'The load does not move',
        ['The cheapest carrier takes it', 'It leaves one day later', 'The client collects it'],
        { show: { route: 'orders', click: ['Carrier desk'], target: 'To decide' } },
      ),
      question(
        'noise',
        'The twin finds no clear gain over doing nothing. The price is below the limit. Does the agent go ahead alone?',
        'Open the “?” beside “simulation” and read the last lines.',
        'No: a person decides',
        ['Yes, it is below the limit', 'Yes, if Claude agrees', 'Yes, after an hour'],
        { show: { route: 'orders', click: ['Carrier desk'], target: 'To decide' } },
      ),
      question(
        'cannot',
        'An agent proposes to post a delivery time from a document. What does the twin say?',
        'The twin simulates what is still to come. A document records what has already happened.',
        'Nothing: it was not tried, and the proposal says so',
        ['A chance that the time is right', 'That it is better than doing nothing', 'How much it saves'],
      ),
    ],
    wrap: 'The range covers luck and thin history. It cannot cover a change the log has not seen, such as a strike that starts tomorrow, and it does not weigh the price. Read it beside the price and the carrier’s record.',
  },
];

const TOWER: Lesson[] = [
  {
    id: 'ct-checker',
    title: 'Read what the Checker found',
    why: 'An agent can be wrong about its own work. The [[Checker]] reads each proposal again from the record, looks for faults such as a wrong shipment or money that does not add up, and sends anything with a fault to you. You try it here on faults planted in practice proposals.',
    minutes: 4,
    steps: [
      openScreen('ops'),
      question(
        'can',
        'The Checker finds no fault in a proposal. What does that approve?',
        'Open the “Everyday work” tab and read “How it works” under Checker, in “The team”.',
        'Nothing: it can only add a reason to wait',
        ['The proposal, inside the limit', 'The proposal, at any amount', 'Every proposal like it'],
        { show: { route: 'ops', click: ['Everyday work'], target: 'Checker' } },
      ),
      question(
        'measure',
        'Press “Test it on planted faults”. Why does the result warn you to expect far less from new kinds of fault?',
        'It is under Checker, in “The team”. The note above the result says why. The test is simulated and writes nothing.',
        'The rules were written for the kinds in the test',
        ['The test uses real shipments', 'The test runs only once', 'Claude was not asked'],
        { show: { route: 'ops', click: ['Everyday work'], target: 'Test it on planted faults' } },
      ),
      question(
        'claude',
        'The rules found a fault, and Claude looked and found none. What happens to the proposal?',
        'Read “How it works” under Checker again.',
        'It still waits for a person',
        ['It goes ahead', 'It is withdrawn', 'The fault is removed'],
        { show: { route: 'ops', click: ['Everyday work'], target: 'Checker' } },
      ),
    ],
    wrap: 'No fault found is not proof that a proposal is right. Read the reason and the evidence before you approve, above all where money or a client is involved.',
  },
  {
    id: 'ct-agents',
    title: 'Decide how far an agent may go',
    why: 'Agents take routine work off people, but only as far as an admin lets them. Every job starts in [[shadow mode]], with its limits at zero. This is where you see what they do, and where you stop them.',
    minutes: 4,
    steps: [
      openScreen('ops'),
      question(
        'shadow',
        'An agent is in shadow mode and has an answer to a case you are about to decide. What do you see?',
        'Open the “Everyday work” tab and open a job under “The team”. The line under its mode says what shadow mode does.',
        'Nothing: it is compared with you after you decide',
        ['Its answer, before you decide', 'A request to approve its answer', 'Only the price it worked out'],
        { show: { route: 'ops', click: ['Everyday work'], target: 'The team' } },
      ),
      question(
        'alone',
        'What does an agent need before it does anything alone?',
        'Read “How it works” under “The team”.',
        'An admin’s limit above zero, and a record that has earned it',
        ['A good explanation from Claude', 'Approval from any teammate', 'A week without mistakes'],
        { show: { route: 'ops', click: ['Everyday work'], target: 'The team' } },
      ),
      {
        id: 'stop',
        do: 'Stop one agent, as you would if something looked wrong.',
        hint: 'On the “Everyday work” tab, press “Stop” beside any agent under “The team”.',
        show: { route: 'ops', click: ['Everyday work'], target: 'The team' },
        check: (c) => did(c, 'AGENT_STOPPED'),
        done: 'Stopped, with your name on the record. Every job of that agent stops with it.',
      },
      {
        id: 'resume',
        do: 'Start it again.',
        hint: 'Press “Start again” beside the same agent. Only an admin can.',
        show: { route: 'ops', click: ['Everyday work'], target: 'The team' },
        check: (c) => {
          const stopped = done(c, 'AGENT_STOPPED').map((e) => e.scope);
          return did(c, 'AGENT_RESUMED', (e) => e.scope === 'all' || stopped.includes(e.scope));
        },
        done: 'Started. “Changes” at the bottom lists both, with who and when.',
      },
    ],
    wrap: 'A person always decides anything that contacts a client, spends above a limit or files with an authority. In the Claude version agents work only while the app is open; the screen says how long nothing ran.',
  },
  {
    id: 'ct-learned-delays',
    title: 'Delays learned from history',
    why: 'When a port strikes or a storm hits, how long does it really hold cargo? The twin’s scenarios start from a round figure, an assumption. The OS also compares past legs that met such a disruption with similar legs that did not, and shows the [[learned delay]] beside the assumption, with its range. An admin adopts it only when the difference is real.',
    minutes: 3,
    steps: [
      openScreen('twin'),
      question(
        'basis',
        'In the stress test, where does each library scenario’s delay come from?',
        'Open the “Stress test” tab. The heading of “The library” says: fixed delay assumptions, or a learned delay an admin adopted for that kind, place and month. Select a scenario to see its basis.',
        'A fixed assumption, unless an admin adopted a delay learned from history',
        ['The carrier’s promise', 'A random number', 'Whatever is worst'],
        { show: { route: 'twin', click: ['Stress test'], target: 'Stress test' } },
      ),
      question(
        'enough',
        'What does the OS need before it learns a delay?',
        'A learned figure needs enough legs on both sides: those that met the disruption and similar ones that did not. With fewer, the line says “Too little history” and keeps the assumption.',
        'At least 8 legs that met the disruption and 8 similar ones that did not',
        ['One bad week', 'A carrier’s report', 'Nothing: it always learns'],
      ),
      question(
        'chance',
        'The learned delay is a little longer than the assumption, but the difference could be chance. Can it be adopted?',
        'Only a real difference, one too large to be chance, can be adopted. Otherwise the line says it cannot be adopted.',
        'No: only a real difference can be adopted',
        ['Yes, always', 'Yes, by anyone', 'Only on weekends'],
      ),
    ],
    wrap: 'The assumption and the learned figure are shown side by side, never mixed. Weather warnings on the radar show the same line.',
  },
];

const OCEAN_AIR: Lesson[] = [
  {
    id: 'oa-exporter',
    title: 'An exporter’s documents and HS codes',
    why: 'An export carries several documents (invoice, packing list, shipping bill) that must agree. Duty abroad depends on the [[HS code]] of the goods, so a code that cannot be read must never be guessed. When a document’s HS list cannot be read, a person replaces it with a correct document before any duty is estimated. Your practice air export has two invoices: the first one’s HS list could not be read.',
    minutes: 4,
    situation: 'exporter-docs',
    steps: [
      openShipment(),
      question(
        'why',
        'Open the first invoice on the Documents tab. Why could its HS codes not be read?',
        (f) => `On the Documents tab, click “${f.docName}”. Under its fields, “Not read” says what the reader could not make out.`,
        'A code in the list has an unsupported length',
        ['The document is in another language', 'The shipment has no client', 'The file was too big'],
        { show: { route: 'shipments', open: 'shipment', click: ['Documents'] } },
      ),
      {
        id: 'review',
        do: 'Replace its HS list with the corrected invoice.',
        hint: (f) => `In the box under “${f.docName}”, choose “${f.replacementName}” as the replacement document, the reason “Corrected document”, tick that you checked it covers the whole list, and press “Record HS review”.`,
        show: { route: 'shipments', open: 'shipment', click: ['Documents'] },
        check: (c) => did(c, 'DOC_HS_REVIEWED', (e) => e.docId === c.facts.docId && e.replacementId === c.facts.replacementId),
        done: 'Recorded with your name. Duty can now be estimated from the corrected invoice.',
      },
      question(
        'original',
        'What happens to the first invoice now?',
        'Read the line under it: it stays on record but is left out of the landed-cost inputs, including the goods value.',
        'It stays on record but is left out of landed cost',
        ['It is deleted', 'It is sent back to the client', 'Its codes are shortened to fit'],
      ),
    ],
    wrap: 'The exporter document pack on the same tab compares the documents field by field and can suggest a code from the tariff, which a person checks. Nothing is filed with customs from here.',
  },
];

const ANALYTICS: Lesson[] = [
  {
    id: 'an-pace',
    title: 'Warehouse pace from scans',
    why: 'The [[warehouse twin]] needs to know how long each step takes at a site: unloading, putting away, picking, loading. A typical pace is a start, but each site is different. Every scan of a unit done is a measurement; the [[measured pace]] is the middle of the times between one person’s scans, with its range.',
    minutes: 3,
    steps: [
      openScreen('network'),
      {
        id: 'scan',
        do: 'Record a scan at a site.',
        hint: 'Open the “Warehouse twin” tab. If no site has a layout, press “Use sample layouts”. Under “Pace at this site, measured from scans”, press one of the step buttons, for example Pick.',
        show: { route: 'network', click: ['Warehouse twin'] },
        check: (c) => did(c, 'WH_SCAN'),
        done: 'Recorded. A few more and the gaps between them become a pace.',
      },
      question(
        'breaks',
        'Some gaps between scans are very long. What happens to them?',
        'Read the note above the table: gaps longer than the limit are breaks, and are ignored.',
        'They count as breaks and are left out',
        ['They make the pace slower', 'They are averaged in', 'The scan is deleted'],
      ),
      question(
        'adopt',
        'The measured pace differs from the pace in use. When does the twin use it?',
        'The measured pace is shown beside the typical pace, never added to it. The twin keeps the pace in use until there are enough scans and an admin adopts the measured one.',
        'When there are enough scans and an admin adopts it',
        ['Straight away', 'Never', 'When the night shift starts'],
      ),
    ],
    wrap: 'Measured and typical figures sit side by side; the twin changes only when an admin says so.',
  },
  {
    id: 'an-ml-bench',
    title: 'Ask the ML bench, and check its answer',
    why: 'The [[ML bench]] trains a prediction on your team’s own history, one step at a time. A trained model can sound sure and still be no better than a simple rule, so the bench always makes the same prediction for weeks that have already happened, beside a [[simple rule]], and shows how far off each was. That [[past check]] is what to read before you lean on an answer. Your practice case is half a year of simulated bids on a road lane.',
    minutes: 5,
    situation: 'lane-prices',
    steps: [
      openScreen('analytics'),
      {
        id: 'keep',
        do: (f) => `Forecast the rate from ${f.from} to ${f.to}, and keep it as a watch.`,
        hint: (f) => `Open the “ML bench” tab, choose “Carrier rates” and pick ${f.from} → ${f.to}. Press “Look at the data”, “Use this data” and “Make the forecast”. Under the result, press “Keep as a watch”. If you already keep six watches, stop one first.`,
        show: { route: 'analytics', click: ['ML bench'] },
        check: (c) => did(c, 'ML_WATCH_KEPT', (e) => { const r = e.recipe as { q?: string; of?: string } | undefined; return r?.q === 'rate' && r.of === c.facts.rateKey; }),
        done: 'Kept. The bench asks it again on that day’s data each time you open it.',
      },
      question(
        'beside',
        'Open the past check. What is the trained model compared with?',
        'Press “See the past check”. The bars show each way’s average miss on past weeks: the trained model and the two simple ways.',
        'The latest price and the average of the last 8 weeks',
        ['A forecast bought from outside', 'The price in the client’s contract', 'Nothing: it is always right'],
      ),
      question(
        'level',
        'On another lane the model is no better than the latest price. What does the bench use?',
        'Read step 3, Forecast: the model is used only if it was clearly closer on past weeks.',
        'The simple way, and it says so',
        ['The model, because it is newer', 'The average of the two', 'It hides the result'],
      ),
      question(
        'use',
        'This lane was made up to rise steadily, and the model followed it. What does that tell you about your real lanes?',
        'Practice data shows how the bench works. How well it does on your lanes is what their own past check says.',
        'Nothing yet: each lane has its own past check',
        ['The model will win on every lane', 'Every rate will rise', 'The bench can sign the contract'],
      ),
    ],
    wrap: 'Read the past check first, then the range, then the figure. The bench also asks about late shipments, volume, unusual invoices and each carrier’s on-time share. It only advises: it sends, books and changes nothing.',
  },
];

const ADMIN: Lesson[] = [
  {
    id: 'ad-connectors',
    title: 'Connect an ERP',
    why: 'Clients keep their orders in their own systems: an [[ERP]], a TMS or a WMS. A [[connector]] reads them through a field mapping, with the same checks as a spreadsheet import: a record that does not fit is refused with its reason, never guessed. In the sandbox a simulated ERP stands in for a real one. Setting up a connection needs admin access.',
    minutes: 4,
    steps: [
      openScreen('data'),
      {
        id: 'sync',
        do: 'Sync the simulated ERP’s orders.',
        hint: 'Scroll to “Connectors to ERP, TMS and WMS systems”. If orders are not connected, press “Set up a connection”, choose a field for every row the OS could not guess, press “Test run on the sample records”, then “Save the connection”. Then press “Sync now”.',
        show: { route: 'data', target: 'Connectors to ERP, TMS and WMS systems' },
        check: (c) => did(c, 'CONNECTOR_SYNCED'),
        done: 'Synced, and logged with what was taken and what was refused.',
      },
      question(
        'refused',
        'Some records were refused. What happens to them?',
        'Open the sync log under the connection: each refused record is listed with its reason. Nothing is guessed.',
        'They are listed with the reason, and nothing is guessed',
        ['They are fixed by the OS', 'They are taken anyway', 'They disappear without a trace'],
      ),
      question(
        'again',
        'You press “Sync now” again straight away. What is added?',
        'A repeat sync adds nothing twice: records already taken are recognised.',
        'Nothing new: records already taken are not taken twice',
        ['Every order a second time', 'Half the orders', 'A copy of the ERP'],
      ),
    ],
    wrap: 'Real connectors run on the server, with their passwords kept there. The simulated ERP is for practice only. The sandbox also has simulated EDI status examples (X12 214 and EDIFACT IFTSTA) with a practice reader: it returns simulated milestones or review candidates, refuses live use, and adds no transport or automatic posting. The sandbox likewise has simulated road-tracking examples (FASTag toll crossings and SIM trip status): a consented SIM departure or arrival can become a simulated milestone only for a uniquely matched sandbox road leg, a toll crossing alone is held for review and is not evidence of arrival or delivery, and there is no live provider, key, transport or automatic posting. Intake can also run synthetic sandbox EDI invoice examples (X12 210 and EDIFACT INVOIC) against a practice shipment, sending matched invoices to Freight audit for review and showing why refused examples were rejected, with no partner transport or live posting. Sim & data also lists the offline practice readers (SAP, NetSuite, Dynamics, Zoho, project44, FourKites, Oracle OTM, SAP TM, Tive, Overhaul, ONDC quotes and status, container RFID and rail rake, the last two invented practice profiles, not ULIP or FOIS specifications): load a simulated sample to see the candidates it would make and what it refuses, with nothing written to the log. Sim & data also runs a practice deal with an outside agent under signed mandates (simulated, made-up keys): fixed steps, free text shown and never obeyed, forged or over-limit messages refused with reasons, and an agreement written as a simulated spot bid on an open practice offer for a person to award; a withdrawn mandate shows on the bid and cannot be awarded, and 240 seeded made-up deals are scored with their ranges.',
  },
  {
    id: 'ad-feed-health',
    title: 'When a data feed goes quiet or changes',
    why: 'A file that stops coming looks just like a quiet day, and a renamed column can empty a field with nobody noticing. [[Feed health]] judges each [[feed]] by its own history and says when to look. Confirming a match needs contributor access; for a connection it needs an admin.',
    minutes: 4,
    steps: [
      openScreen('intake'),
      question(
        'quiet',
        'Add the practice feeds. Which one has gone quiet?',
        'Open the “Feed health” tab and press “Add practice feeds” (sandbox only). Look for “Gone quiet”, then read what is usual for that feed.',
        'Practice daily orders',
        ['Practice warehouse orders', 'Practice rate sheet', 'All three'],
        { show: { route: 'intake', click: ['Feed health'] } },
      ),
      {
        id: 'match',
        do: 'Confirm the new match for Practice warehouse orders.',
        hint: 'Its weight column was renamed. Read the table of what was sent before and now, then press “Confirm the new match”.',
        show: { route: 'intake', click: ['Feed health'] },
        check: (c) => did(c, 'DATA_SOURCE_SET', (e) => e.confirmed === true),
        done: 'Confirmed, with your name. The next file from that source uses it.',
      },
      question(
        'weekend',
        'A feed that comes Monday to Friday has sent nothing on Sunday. What does the OS say?',
        'Time is counted only on the days of the week a feed sends on.',
        'Nothing: it does not send on Sundays',
        ['That it has gone quiet', 'That it is failing', 'That its format changed'],
      ),
      question(
        'unknown',
        'A carrier’s EDI is listed as “Not known”. Why?',
        'Its messages reach the log, but each delivery of files is not logged, so nothing says when one was missed.',
        'Its arrivals are not logged, so the OS does not claim to know',
        ['It is broken', 'It was paused', 'It has never sent anything'],
      ),
    ],
    wrap: 'One problem is one item in My work, however many runs it covers. Set it aside, or say the feed has stopped for good. While a feed has a problem, the screens that rest on it say so at the top.',
  },
  {
    id: 'ad-security',
    title: 'The security pack and AI off for a client',
    why: 'A client’s security team will ask what is stored, where, and who can read it. The security pack answers from the code itself. Some clients also need their data kept in India: AI features call Claude, which runs outside India, so an admin can switch AI off for that client and the OS uses its rule-based answers instead. Changing it needs admin access.',
    minutes: 4,
    steps: [
      openScreen('data'),
      {
        id: 'off',
        do: 'Switch AI off for Kestrel Home Appliances.',
        hint: 'Scroll to “Security and privacy”, then “AI for each client”. Type a reason if you like (for example the client’s data residency clause) and untick Kestrel Home Appliances.',
        show: { route: 'data', target: 'Security and privacy' },
        check: (c) => did(c, 'CLIENT_AI_SET', (e) => e.clientId === 'KES' && e.ai === false),
        done: 'Off for Kestrel from now, with your name in the log below.',
      },
      question(
        'then',
        'A delay notice is drafted for a Kestrel shipment. What happens?',
        'Read the note above the switches: every AI call that carries that client’s name or references is held back and the rule-based answer is used.',
        'The rule-based draft is used; nothing about Kestrel goes to Claude',
        ['Claude writes it as usual', 'No notice can be drafted', 'The client is told AI is off'],
      ),
      {
        id: 'on',
        do: 'Switch AI back on for Kestrel.',
        hint: 'Tick Kestrel Home Appliances again. The change is logged like the first.',
        show: { route: 'data', target: 'Security and privacy' },
        check: (c) => {
          const off = done(c, 'CLIENT_AI_SET', (e) => e.clientId === 'KES' && e.ai === false)[0];
          return !!off && did(c, 'CLIENT_AI_SET', (e) => e.clientId === 'KES' && e.ai === true && e.recordedAt >= off.recordedAt);
        },
        done: 'Back on, and both changes are in the log.',
      },
      question(
        'cert',
        'What does the pack say about certification today?',
        'Read the status line at the top of “Security and privacy”.',
        'None is held yet; the plan names what each step needs',
        ['Fully certified', 'Certified for India only', 'It does not say'],
      ),
    ],
    wrap: 'Download the pack for a client’s reviewer; its data processing terms are a draft for a lawyer. A setting made in the sandbox holds for the sandbox only.',
  },
];

/** The new lessons by track id. */
export const NEW_LESSONS: Record<string, Lesson[]> = {
  money: MONEY,
  road: [...ROAD, PARCELS_LESSON],
  tower: [...TOWER, INTAKE_DESK_LESSON],
  'ocean-air': OCEAN_AIR,
  'analytics-planning': ANALYTICS,
  admin: [...ADMIN, CONNECT_DATA_LESSON],
};

/** The tracks with the new lessons added after each track's own. */
export function withNewLessons(tracks: Track[]): Track[] {
  return tracks.map((t) => (NEW_LESSONS[t.id] ? { ...t, lessons: [...t.lessons, ...NEW_LESSONS[t.id]] } : t));
}
