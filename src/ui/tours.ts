// The guide's tours (#118). Each tour is a chapter; each step opens a screen, may click a tab on it, points at
// the part it describes, and says what it is for. Some steps ask the user to try something and tick off when
// they have, read from the kernel's state. Targets are found by aria-label or by the visible text a control
// starts with, or by a CSS selector after `sel:`; tests/browser/guide.spec.ts walks every step and checks each
// target is found, so a renamed button shows up as a failing test rather than a guide that points at nothing.
import type { KernelApi } from '@/kernel/kernel';
import type { Route } from './Shell';
import { demoSend } from './demoBus';
import { findTarget } from './guideTarget';

export interface GuideStep {
  title: string;
  body: string;
  route: Route;
  /** controls to click on arrival, in order: tabs, a first row */
  click?: string[];
  /** the part of the screen this step is about */
  target?: string;
  /** what the screen shows in the target's place while there is no data for it; the guide points at this and says so */
  empty?: string;
  enter?: () => void;
  action?: { label: string; run: () => Promise<void> | void; done: boolean; disabled?: boolean };
  status?: string | null;
  /** something to do by hand, ticked when the kernel shows it done */
  try?: { label: string; done: boolean };
  /** the Academy lesson that practises this step (#699), offered on the step as "Practise it" */
  lesson?: string;
}
export interface Tour {
  id: string;
  title: string;
  blurb: string;
  steps: GuideStep[];
  /** the Academy lesson that practises the same ground (#542), offered at the end of the tour */
  lesson?: string;
}

const PORT = 'INNSA';
const FIRST_ROW = 'sel:main tbody tr';
const FIRST_EXC = 'sel:main [role="listbox"] [role="option"] button';

export function tours(k: KernelApi): Tour[] {
  const delivered = k.list.filter((s) => s.actualDelivery).length + k.archived.size;
  const strike = k.overlays.find((o) => o.loc === PORT && o.end > Date.now() && o.kind === 'Port strike');
  const incident = k.radar?.incidents.find((x) => x.locs.includes(PORT) && x.kind !== 'carrier');
  const plan = incident ? k.plans.find((p) => p.incidentId === incident.id && k.now - p.createdAt < 864e5) : undefined;
  const loaded = k.list.length >= 60 && delivered >= 20;
  const needData = loaded ? null : 'Load the demo data first: the first step of “The story in ten steps”.';
  const decided = k.plans.some((p) => p.decided && !p.decided.rejected);
  const anyPlan = k.plans.some((p) => k.now - p.createdAt < 864e5);

  const story: Tour = {
    id: 'story',
    title: 'The story in ten steps',
    blurb: 'A port strike nobody announces: sensed, sized, answered with a plan a person approves. Start here; it also loads the demo data.',
    steps: [
      {
        title: 'Load a network',
        body: 'A 4PL’s book for four clients: about 100 shipments in flight by ocean, air and road between India, Europe, China, the Gulf and the US, plus 60 days of delivered history. All of it is simulated.',
        route: 'tower',
        status: `${k.list.length} shipments tracked, ${delivered} delivered`,
        action: {
          label: 'Load the demo data',
          done: loaded,
          run: async () => {
            if (k.list.filter((s) => !s.actualDelivery).length < 60) await k.simGenerate(100);
            if (delivered < 20) await k.simGenerate(150, undefined, 60);
          },
        },
      },
      {
        title: 'The network, live',
        body: 'Every tracked shipment on its real sea lane, air arc or road leg, coloured by status. The small lights are the wider network: thousands of other journeys through the same ports. Columns show how much delay each place is adding right now. Drag to turn it; click a shipment to open it.',
        route: 'globe',
        target: 'Time',
      },
      {
        title: 'Lanes coloured by a measure',
        body: 'Colour every lane by delay, on-time rate, exceptions, cost per kg or emissions over the last 30, 90 or 180 days. One colour from dim (best) to bright (worst), with the values at each end in the legend. Hover a lane for its value and range; click it to open the lane with every measure and its shipments.',
        route: 'globe',
        target: 'Colour lanes by',
      },
      {
        title: 'Now break something',
        body: 'Start a five-day port strike at Nhava Sheva in the simulated world. Nothing announces it to the OS. In this demo carriers’ revised schedules arrive in about a minute; normally they take up to fifteen.',
        route: 'globe',
        status: strike ? 'The strike is on. The OS has not been told.' : null,
        action: { label: 'Trigger the strike', done: !!strike, disabled: !k.canWrite, run: () => k.triggerWorldEvent('Port strike', PORT, 5, 110, true) },
      },
      {
        title: 'While the news travels, ask the twin',
        body: 'The digital twin runs 400 futures of every shipment in flight, with and without a strike like this one, and says which deliveries, clients and costs would be hit. It has learned how delays behave from the event log alone.',
        route: 'twin',
        enter: () => demoSend('twin-run', { kind: 'Port strike', loc: PORT, startD: 0, days: 5, sev: 1 }),
        target: 'How many deliveries end up late',
      },
      {
        title: 'The radar finds it',
        body: 'The radar compares what every port, customs point and carrier is doing with its own recent normal. It picks this one out of carriers’ revised schedules without knowing the cause, and lists which of our shipments are heading into it and whether their carrier has said anything yet.',
        route: 'radar',
        target: 'Network pulse',
        status: incident ? `Found: ${incident.title}. ${incident.affected.length} of ours in its path, ${incident.unadvised} with no word from the carrier.` : strike ? 'Listening… schedules are still being revised. It usually takes a minute or two.' : 'Trigger the strike first (step 3).',
      },
      {
        title: 'See it on the globe',
        body: 'The incident pulses over the port and the column of delay rises. Shipments heading into it turn amber, and the panel on the right lists them with what each carrier has said so far.',
        route: 'globe',
        enter: () => demoSend('globe-focus', { loc: PORT }),
      },
      {
        title: 'Convene the ops room',
        body: 'Five agents work the incident. The twin prices every move still open; the carrier and customs desks choose among them within the budget and each broker’s, terminal’s and team’s capacity; finance checks the money; client comms drafts the notices. Read the transcript, then approve the plan yourself. Nothing is ordered until you do. Under the plan, “Show the trade-off” runs the best plan at other budgets through the twin, so you can see what more (or less) money would buy and pick another point within the budget.',
        route: 'ops',
        target: 'Autonomy level',
        status: plan ? (plan.decided?.rejected ? `Plan ${plan.ref} was rejected: nothing ordered.` : plan.decided ? `Plan ${plan.ref} approved: ${plan.decided.approved.length} moves ordered.` : `Plan ${plan.ref} is waiting for your approval on the right.`) : incident ? null : 'The radar has not raised the incident yet.',
        action: { label: 'Convene the room', done: !!plan, disabled: !incident, run: () => demoSend('ops-convene', { loc: PORT }) },
      },
      {
        title: 'What it costs the planet',
        body: 'Every shipment and leg carries its CO2e, worked out from tonne-km over the actual sailing route. Here it is by mode, client, lane and carrier; the same estimates appear beside cost in tenders, in each client’s tracking view and in their weekly summary.',
        route: 'analytics',
        enter: () => demoSend('analytics-tab', 'co2'),
      },
      {
        title: 'It rewrites its own code',
        body: 'The Evolution engine has Claude write competing versions of the OS’s own ETA predictor and warning rules, ranks them on held-out history, checks the winner once more on deliveries nothing has learned from, and ships only what is better with 95% confidence. Anything that slips on live deliveries is rolled back.',
        route: 'evolution',
        click: ['Test data'],
        target: 'Training data source',
      },
      {
        title: 'That is the arc',
        body: 'A disruption was sensed without being announced, sized before it bit, and answered with a costed plan a person approved. End the strike to return the simulated world to normal. The other tours in “All tours” go through each part of the OS in turn.',
        route: 'tower',
        status: strike ? null : 'The simulated world is back to normal.',
        action: { label: 'End the simulated strike', done: !strike, disabled: !k.canWrite, run: async () => void (strike && (await k.endWorldEvent(strike.id))) },
      },
    ],
  };

  const day: Tour = {
    id: 'day',
    title: 'Running the day',
    lesson: 'fd-find',
    blurb: 'The control tower and the daily briefing, your queue and the team’s workload, shipments and their documents, exceptions and what worked last time, intake, orders, handling instructions and returns.',
    steps: [
      { title: 'The control tower', body: 'The day at a glance: a river of open shipments flowing to their due dates, with the late ones dropping out of it. Drag across days and the list of deliveries due shows those. Below are the shipments furthest behind plan, where cargo is now and how each client stands. Every number here opens the shipments behind it.', route: 'tower', target: 'Deliveries due', status: needData },
      { title: 'The daily briefing', body: 'On the tower, under the deliveries: what changed since you last read it, what waits on your decision today and what the OS did on its own, for operations, account managers or admins. Each figure opens its screen; Claude can word it, but never with a figure that is not in the list.', route: 'tower', target: 'sel:[data-testid="briefing"]' },
      { title: 'Stock at risk', body: 'Order lines whose stock will run out before their shipment arrives, worst first. It reads the order lines on each shipment against the client’s cover, so a late container of a fast-moving line shows up before the shelf is empty.', route: 'tower', target: 'Stock at risk' },
      { title: 'The SLA budget', body: 'How much lateness each client’s service levels can still absorb this month, and how fast it is being spent. It tells you which client to protect first when everything cannot be on time.', route: 'tower', target: 'SLA budget' },
      { title: 'My work', body: 'Your own queue: what is open with you, what waits for your decision, what the team has not picked up, and what you are watching. Hand over at the end of a shift with a note, and the next person sees it here.', route: 'mywork', target: 'Open with me', try: { label: 'Take an exception from the team queue or write a handover note', done: k.exceptions.some((x) => !!x.assignee) } },
      { title: 'Team workload', body: 'For team leads: open work, pace and the people needed by shift and by person, with a suggested rebalance a lead assigns.', route: 'mywork', click: ['Team workload'], target: 'Workload by shift' },
      { title: 'Shipments', body: 'Every shipment with filters by client, mode, status and risk. Save a set of filters as a view for later. Click a row to open the shipment on the right.', route: 'shipments', target: 'Filter shipments', click: [FIRST_ROW] },
      { title: 'One shipment', body: 'The timeline shows each leg’s steps with planned, estimated and actual times, the promise dates given to the client and the order lines on board. Corrections are new events; nothing is overwritten.', route: 'shipments', click: [FIRST_ROW, 'Timeline'], target: 'Timeline' },
      { title: 'Documents and landed cost', body: 'Attach a bill of lading, invoice or bill of entry and the OS reads it, by Claude or by rules, and lists every difference from the booking for a person to settle. The declared value gives the landed cost: goods, contract freight split at the border, insurance and, for imports into India, estimated duties.', route: 'shipments', click: [FIRST_ROW, 'Documents'], target: 'Documents', try: { label: 'Attach the sample document to a shipment', done: [...k.docs.values()].some((d) => d.length > 0) } },
      { title: 'The event log', body: 'Every fact about the shipment as it arrived, with who or what sent it. The log is chained, so changing an old event would break the chain and show up in the integrity check.', route: 'shipments', click: [FIRST_ROW, 'Event log'], target: 'Event log' },
      { title: 'Exceptions', body: 'Rules raise an exception when a shipment drifts, a step is overdue or customs is slow. Each has a clock to acknowledge it and a clock to resolve it, set per client tier, mode and lane. Filter by what is past its SLA or not yet acknowledged. The Tower lead looks at each one too: in shadow mode it only records what it would do; once an admin lets it propose, what needs your judgement comes first.', route: 'exceptions', target: 'Exceptions', try: { label: 'Acknowledge an exception', done: k.exceptions.some((x) => !!x.ackedBy) } },
      { title: 'What worked last time', body: 'For the selected exception, how similar cases were closed before and whether the shipment then delivered on time, including the verdict of any ops room move made on it. A playbook lists the steps the team agreed for this kind of exception.', route: 'exceptions', click: [FIRST_EXC], target: 'What worked last time' },
      { title: 'Intake', body: 'Bring outside information in: import a carrier’s status file, read a document, or read emails. Unknown references go to a queue for a person; nothing is guessed onto a shipment.', route: 'intake', target: 'Import a file' },
      { title: 'Orders, loads and tenders', body: 'Purchase orders become loads; a load is tendered to carriers and covered. Acceptance and cost by carrier sit beside each other.', route: 'orders', click: ['Loads & tenders'], target: 'Loads & tenders' },
      { title: 'Handling instructions', body: 'Written once per client, site, lane or item and shown at the step they apply to; a person ticks each one, and missed instructions are counted.', route: 'orders', click: ['Handling instructions'], target: 'Handling instructions desk' },
      { title: 'Returns', body: 'Reverse flows with their own steps and SLAs, from request and authorisation to inspection and disposal; cost kept internal and the client’s return charge billed once.', route: 'orders', click: ['Returns'], target: 'Returns desk' },
      { title: 'Search, commands and questions', body: 'Press ⌘K (Ctrl K) anywhere to find a shipment, run a command, or ask a question in plain words. Answers cite the shipments they come from.', route: 'tower', target: 'Find a shipment, run a command, or ask a question' },
    ],
  };

  const disruption: Tour = {
    id: 'disruption',
    title: 'Disruption and recovery',
    blurb: 'The radar and globe, what-ifs, the scenario room, the stress test and the worst case, network change and design, the ops room with its capacity, trade-off and what people approve, and the review after the incident.',
    steps: [
      { title: 'The radar', body: 'It learns what normal looks like for every port, customs point and carrier and raises an incident when one drifts, before anyone announces it. Each incident lists the blast radius: our shipments heading into it and what their carriers have said.', route: 'radar', target: 'Network pulse', status: needData },
      { title: 'What the radar listens to', body: 'The signals behind each warning and how much weight each carries. Nothing here is hand-tuned per port: the normal is learned from the event log.', route: 'radar', target: 'What the radar listens to' },
      { title: 'The globe', body: 'The same picture in space: shipments on their routes, the wider network as lights, delay as columns. Scrub the time control to see where cargo was or is expected to be.', route: 'globe', target: 'Time' },
      { title: 'What if', body: 'Pick an event, a place, when it starts and how long it lasts. The twin runs hundreds of futures of every shipment in flight with and without it, and shows the late deliveries by client with their ranges and the cost of the lateness.', route: 'twin', click: ['What if'], target: 'Event' },
      { title: 'The scenario room', body: 'Describe a disruption in your own words, for example a port closed for ten days from Monday. The room turns it into twin settings you check, then shows the impact with ranges and the recovery moves the ops room would make, and keeps saved runs to compare.', route: 'twin', click: ['Scenario room'], target: 'Describe the scenario' },
      { title: 'Stress test', body: 'The same twin against a list of standard shocks at once, ranked by what each would cost. It shows where the book is fragile before anything happens.', route: 'twin', click: ['Stress test'], target: 'Stress test' },
      { title: 'The worst case', body: 'Instead of picking a shock, search for the one that would hurt most: congestion, customs outages, air capacity and carriers stopping, only at the places and carriers your shipments use, combined up to three at a time through the twin. The worst found run in full beside the library, so you can compare.', route: 'twin', click: ['Stress test'], target: 'Worst-case search' },
      { title: 'Network change', body: 'Move part of a lane’s volume to another route or carrier and compare, from delivered history: transit, late legs, contract cost and emissions for each option, and the month before and after. Cost, lateness and emissions are shown apart and never added together.', route: 'twin', click: ['Network change'], target: 'Share to move' },
      { title: 'Network design', body: 'The layout of gateways and DCs, and the route each flow takes, with the lowest yearly cost within service and carbon limits. Costs are estimates from sample rates, internal only; nothing changes the live network until a person decides.', route: 'twin', click: ['Network design'], target: 'Network design' },
      { title: 'The ops room', body: 'Convene it on an incident. Agents price every move, keep within the money you allow and the capacity of brokers, terminals and site teams, and draft client notices. The autonomy level says what may happen without you: by default, nothing that spends money.', route: 'ops', target: 'Autonomy level' },
      {
        title: 'Capacity and how moves were chosen',
        body: 'Each broker, terminal and site team can take only so many moves at once; change the limits and convene again. The moves are chosen exactly within budget and capacity, and the room shows how much better that is than picking one at a time, and what one more slot or more budget would add.',
        route: 'ops',
        target: anyPlan ? 'Capacity' : 'Convene the room',
        status: anyPlan ? null : k.radar?.incidents.length ? 'Convene the room on an open incident to see the plan.' : 'No open incident yet: the radar raises one when a port, customs point or carrier drifts.',
        action: k.radar?.incidents.length ? { label: 'Convene the room', done: anyPlan, run: () => void findTarget('Convene the room')?.click() } : undefined,
      },
      { title: 'What more money would buy', body: 'The trade-off compares doing nothing, the room’s plan and other budgets, each run through the twin: total cost with its range, and the chance of arriving on time. Move an assumption to see where the answer changes. Pick another path within the budget and it becomes a revised plan you approve like any other.', route: 'ops', target: anyPlan ? 'Trade-off' : 'Convene the room' },
      { title: 'What people approve', body: 'The room learns from your decisions: what share of each kind of move people approve, with ranges and the reasons given for turning moves down. A kind people keep turning down is proposed only where it pays back twice its cost, and the plan says so.', route: 'ops', target: decided ? 'What people approve' : 'Autonomy level' },
      { title: 'Earned autonomy', body: 'At “Act alone”, the room orders a kind of move by itself only once it has earned it: approved unchanged by people and on time afterwards in the reviews, both clear of bars an admin sets at the bottom of their ranges. A late outcome revokes it at once, and the money limits still apply.', route: 'ops', target: 'Earned autonomy' },
      { title: 'Review after the incident', body: 'Once a plan is approved, the room compares the late deliveries it expected with what happened, gives each move a verdict, and records the review when the shipments have delivered. Across plans it shows whether plans are over- or under-promising.', route: 'ops', target: decided ? 'Review after the incident' : 'Autonomy level', try: { label: 'Approve a plan in the ops room', done: decided } },
    ],
  };

  const money: Tour = {
    id: 'money',
    title: 'Money',
    blurb: 'Carrier invoices and rate cards, accruals and exchange rates, demurrage and detention, claims, client billing with lane rates and credit notes, the cost of lateness and the month-end forecast.',
    steps: [
      { title: 'Carrier invoices', body: 'Each carrier invoice is checked line by line against the rate card and the load. Differences are listed for a person; approving an invoice needs admin access.', route: 'audit', click: ['Invoices'], target: 'Invoices', status: needData },
      { title: 'Rate cards and contracts', body: 'Rate cards per carrier and lane, versioned. Paste a contract and the reader proposes the card, with each figure tied to the passage it came from. Tender awards publish cards here too.', route: 'audit', click: ['Rate cards'], target: 'Rate cards' },
      { title: 'Accruals and exchange rates', body: 'Freight that has started moving and has no approved invoice yet, so the month closes on the right number; and the exchange rates every conversion uses.', route: 'audit', click: ['Accruals'], target: 'Accruals' },
      { title: 'Demurrage and detention', body: 'Containers whose free days are running out, with the day charges start and what they will cost. Act on the ones closest to charging first.', route: 'audit', click: ['Demurrage and detention'], target: 'Demurrage and detention' },
      { title: 'Claims', body: 'Damage, loss and delay claims with their deadlines for notice and filing. Settling a claim needs admin access.', route: 'audit', click: ['Claims'], target: 'Claims' },
      { title: 'Client billing', body: 'Rates per client, by mode or for one lane. Invoices are drafted from delivered shipments; a person approves them, and credit notes can be raised against an approved invoice with an amount and a reason. Margin stays internal.', route: 'audit', click: ['Client billing'], target: 'Client billing', try: { label: 'Draft a client invoice', done: k.clientInvoices.length > 0 } },
      { title: 'Payables and cash', body: 'After audit: approved carrier invoices become payable on their terms, disputed ones are held, and a payment run is drafted from what is due and approved by an admin. Ageing shows what is owed each way, and cash by week shows money due out and in. Nothing is paid from the page.', route: 'audit', click: ['Payables & cash'], target: 'Cash by week' },
      { title: 'Trade compliance', body: 'Shipments in flight with something to act on: a party close to a name on the denied-party list (on hold until an admin clears it with a reason), a lower duty rate under a trade agreement when a certificate of origin is attached, and e-way bills or e-invoice references that are missing or expiring. Each shipment’s Documents tab shows the same checks. Beside it, “Customs papers” lists imports still on their way whose papers are missing or disagree, with the time left; in the sandbox, “Bills at arrival” lists arrivals whose bill of lading is not surrendered.', route: 'audit', click: ['Compliance'], target: 'sel:[data-testid="compliance-summary"]' },
      { title: 'The cost of lateness', body: 'What a late delivery costs each client or site: per late shipment, per day with a cap, stock-outs and line stoppages. The ops room, twin and tenders use these; where none is set, a stated fallback is used.', route: 'data', target: 'Client late-delivery penalties' },
      { title: 'Freight spend', body: 'Where approved carrier spend goes, by carrier, lane, mode and charge type; leakage, the charges with no contract basis; and contract rates against a market index a person types in with its source and date. Internal.', route: 'analytics', click: ['Freight spend'], target: 'Freight spend' },
      { title: 'Month end', body: 'Deliveries this month against the plan, and a forecast of where the month will land with its range. The forecasts kept from earlier in the month show how good it has been.', route: 'analytics', click: ['Month end'], target: 'Month end' },
      { title: 'Value delivered', body: 'What the OS has saved or protected this period, each figure tied to its evidence: measured where it can be, estimated with its assumption where not, and never added together.', route: 'analytics', click: ['Value delivered'], target: 'Value delivered' },
    ],
  };

  const carriers: Tour = {
    id: 'carriers',
    title: 'Carriers and procurement',
    blurb: 'Scorecards with ranges, lane tenders ranked on price plus expected lateness, consolidation and opportunities.',
    steps: [
      { title: 'Carrier scorecards', body: 'Each carrier scored on on-time delivery, invoice accuracy, tender acceptance and cost, every rate with its range. Change the weights to suit the lane; the suggested split of volume follows.', route: 'analytics', click: ['Carriers'], target: 'Carriers', status: needData },
      { title: 'Lane tenders', body: 'Open a tender on lanes picked from recent volume and collect bids by hand, from a sheet, or as practice bids. Each bid shows its price per shipment, the lateness it is expected to cost with a range, and its emissions. The suggested split stays within capacity and a cap on any one carrier; an admin approves the award, and the winning bids become the lanes’ rate cards.', route: 'analytics', click: ['Tenders'], target: 'New tender', try: { label: 'Open a tender', done: k.rfqs.size > 0 } },
      { title: 'Opportunities', body: 'Shipments that could travel together, lanes paying more than their peers, and carriers worth a second look, each with what it would be worth and how sure that is.', route: 'analytics', click: ['Opportunities'], target: 'Opportunities' },
    ],
  };

  const commercial: Tour = {
    id: 'commercial',
    title: 'Winning and planning work',
    blurb: 'Quotes and the pipeline; the volume forecast and space held with carriers; 3D loading, container choice and load securing; stock by site, stock and transport cost together; and what each client and lane really earns.',
    steps: [
      { title: 'Quotes', body: 'Price a client’s request for new lanes: the contract freight cost from the lowest rate card on each lane, divided by one minus the target margin. The expected lateness is kept on its own line as an optional surcharge. The client’s copy shows prices only. A person approves each version; a won quote’s prices become the client’s lane rates.', route: 'orders', click: ['Quotes'], target: 'New quote', status: needData, try: { label: 'Draft a quote', done: k.events.some((e) => e.type === 'QUOTE_DRAFTED') } },
      { title: 'Forecast and space', body: 'Each lane’s volume week by week: what shipped or is booked, a forecast for the coming weeks with its range, the space held with each carrier and any minimum you committed to. Finished weeks show penalties incurred; coming weeks show where the forecast outruns the space or cannot cover a minimum, with a suggested split of the volume not yet booked.', route: 'orders', click: ['Forecast & space'], target: 'Weeks on the lane' },
      { title: 'Loading', body: 'A packing plan for each load and each group of orders that could travel together: every container or truck packed in 3D with handling rules, fill by volume, weight and floor, axle loads and balance; the cheapest container that fits; and how to secure the load under the CTU Code, with the dunnage, straps and lashing points needed. Package sizes and axle allowances are sample figures.', route: 'orders', click: ['Loading'], target: 'Loads to pack', empty: 'Nothing to pack yet' },
      { title: 'Stock by site', body: 'What is held at each site: the latest count plus receipts and less dispatches, the rate of use over the last four weeks, and days of cover with its range. Order lines in transit count as inbound with their arrival range once the twin has run. Where cover runs short the OS suggests moving stock another site can spare, then ordering the rest; a person approves, and nothing is ordered or moved from the page.', route: 'orders', click: ['Stock by site'], target: 'Stock by site' },
      { title: 'Stock and transport cost', body: 'Inventory and transport together, per lane and mode: the contract cost of moving the flow, the transit time and its spread, and the safety and in-transit stock that spread needs at a chosen service level, with the cost of holding it. A slower, cheaper mode is weighed against the stock it ties up; assumptions are entered and labelled.', route: 'orders', click: ['Stock and transport cost'], target: 'Stock and transport cost' },
      { title: 'Cost to serve', body: 'What each client, lane, mode and carrier really earns: revenue less contract freight, demurrage and detention, plus claims recovered, with the middle half of shipment margins as the range. Handling time and late penalties are estimates shown apart. Groups below the target margin show the price rise that would reach it. Internal only.', route: 'analytics', click: ['Cost to serve'], target: 'Cost to serve' },
    ],
  };

  const clients: Tour = {
    id: 'clients',
    title: 'Clients',
    blurb: 'What each client sees: tracking with emissions, delay notices a person approves, the weekly summary, the client’s contract and quarterly review, and the report pack.',
    steps: [
      { title: 'The client’s view', body: 'Exactly what a client would see: their shipments, the latest update and estimated CO2e. No costs or margin ever appear here.', route: 'clients', click: ['Tracking'], target: 'Client tracking view', status: needData },
      { title: 'Delay notices', body: 'When a shipment will be late, a notice is drafted. A person reads it and sends it or skips it with a reason; nothing goes to a client on its own.', route: 'clients', click: ['Delay notices'], target: 'Delay notices' },
      { title: 'The weekly summary', body: 'Delivered, in transit, late and on-time rate with its range, the week’s emissions as an estimate, and the notices sent. Drafted by Claude or by rules, approved by a person.', route: 'clients', click: ['Weekly summary'], target: 'Weekly summary' },
      { title: 'The client’s contract', body: 'What was agreed with each client: when a delivery counts as late, the on-time target, the late-delivery penalty, payment terms and the end date. Paste the agreement and each term is read with the passage it came from; an admin saves it. The allowances then apply to that client’s shipments everywhere, penalties are worked out from recorded deliveries, and a credit note is drafted for a person to approve.', route: 'clients', click: ['Contract'], target: 'Client contract' },
      { title: 'The quarterly review', body: 'One client’s quarter against its own contract: on time with its range against the target, late deliveries, exceptions, penalties and what has been credited. No cost or margin. You share it yourself; nothing is sent from here.', route: 'clients', click: ['Quarterly review'], target: 'Quarterly review' },
      { title: 'The report pack', body: 'A client’s quarter on one page: service, exceptions, lanes and emissions, ready to share.', route: 'analytics', click: ['Client report pack'], target: 'Client report pack' },
    ],
  };

  const analytics: Tour = {
    id: 'analytics',
    title: 'Analytics and AI',
    blurb: 'Leadership and analysis: the KPI tree and weekly digests, what changed for real and what explains it, data quality, forecasts, targets and peers, arrival ranges, the SQL workbench, the process map, boards, and how Evolution improves the OS’s own code safely.',
    steps: [
      { title: 'The dashboard', body: 'On-time rate, transit, exceptions and cost for the period, each from one definition in the metrics catalogue and shown with its range. A change is called real only when the data supports it.', route: 'analytics', click: ['Dashboard'], target: 'Dashboard', status: needData },
      { title: 'KPI tree', body: 'One page for leadership: the top measures broken down into modes, carriers, lanes, journey stages and charges, each with its range and whether it changed for real. Every line opens the shipments behind it; the client-safe version carries no cost.', route: 'analytics', click: ['KPI tree'], target: 'KPI tree' },
      { title: 'Digests', body: 'The weekly digest each role gets: the headline figures, what changed for real, targets at risk and how far the data can be trusted. Built by rules, worded by Claude if you ask (a wording with a figure that is not in the digest is refused), and every line opens its screen.', route: 'analytics', click: ['Digests'], target: 'Digests' },
      { title: 'What changed this week', body: 'The OS checks every measure for the whole book and every client, lane, carrier, port and carrier on a lane, and lists only changes too large to be chance after allowing for how many it tested. Each finding gives this week and before with ranges, what it means in shipments or money, and the shipments behind it. A wider change caused by a narrower one is shown as explained by it.', route: 'analytics', click: ['What changed'], target: 'What changed' },
      { title: 'Explain a change', body: 'Pick a measure and the OS breaks its change down by client, mode, lane and carrier to show where it came from.', route: 'analytics', click: ['Explain'], target: 'Explain' },
      { title: 'What explains a measure', body: 'A measure moving is not the same as knowing why. The OS fits one model across delivered shipments on carrier, lane, ports, pick-up weekday, mode, order size and booking lead time at once, so each factor’s effect shows holding the others fixed, with its 95% range. It shows association, not proof of cause.', route: 'analytics', click: ['What explains it'], target: 'What explains it' },
      { title: 'Data quality', body: 'How far the figures can be trusted: every step and status message of the last four weeks checked for steps never reported, messages hours late, times out of order, shipments gone quiet and conflicting times, each counted against the chances it had. Scored per carrier, source and client; a finding that rests mostly on poor data says so.', route: 'analytics', click: ['Data quality'], target: 'Data quality' },
      { title: 'Forecasts', body: 'The next 8 weeks of on time, delay, exceptions, cost per kg, emission intensity and volume, for the book and each client, lane and carrier. The range comes from how wrong the same method was before, and coverage says how often past weeks fell inside their range, so you can tell whether to believe it.', route: 'analytics', click: ['Forecasts'], target: 'Forecasts' },
      { title: 'Targets', body: 'A target on any measure, for the book or a client, lane or carrier, and whether the forecast says it will be met: likely, uncertain or unlikely, from the forecast range over the next 4 weeks. Clients’ on-time targets come from the SLA budget. A target turning unlikely is recorded as at risk for the alert channels.', route: 'analytics', click: ['Targets'], target: 'Targets' },
      { title: 'Peers', body: 'Each lane, carrier and client ranked among like-for-like peers on any measure, as a percentile with a range. A carrier on each lane is ranked against the other carriers there, so one that leads on a lane and trails on another shows both.', route: 'analytics', click: ['Peers'], target: 'Peers' },
      { title: 'Prediction quality and arrival ranges', body: 'First, what the app said against what happened on these shipments: arrivals, late risk, invoice findings, moves and bookings, with a rate only where enough outcomes are known. Below it, arrival error by source, and whether the twin’s ranges held as often as they claimed. Every shipment in transit also gets an 80% arrival range from adaptive conformal prediction on the OS’s own past errors, and its record is shown beside a fixed range built once, so you can see the coverage held.', route: 'analytics', click: ['Prediction quality'], target: 'Arrival ranges' },
      { title: 'Workbench', body: 'Read-only SQL over shipments, legs, exceptions, invoices and the event log. Save and share queries, see results as a table or a chart, and pin them to your board. A viewer has no cost columns at all.', route: 'analytics', click: ['Workbench'], target: 'Workbench' },
      { title: 'The process map', body: 'The paths shipments actually took, step by step, with where the hours go. The unusual paths are where the trouble is.', route: 'analytics', click: ['Process map'], target: 'Process map' },
      { title: 'My board', body: 'Ask for a chart in plain words and pin it. Each chart is built from the same definitions as the rest of the OS.', route: 'analytics', click: ['My board'], target: 'My board' },
      { title: 'Evolution', body: 'Claude writes competing versions of the ETA predictor and warning rules. They run only in a sandbox, are ranked on held-out history, and the winner is checked once on deliveries nothing has learned from. Only a version that passes both can go live, and promoting it needs an admin.', route: 'evolution', click: ['Test data'], target: 'Training data source' },
      { title: 'The improvement strategy', body: 'Between rounds Claude rewrites the strategy it follows, learning from held-out results only; the final check’s results are kept from it so it cannot fit them.', route: 'evolution', click: ['Strategy'], target: 'Improvement strategy v' },
    ],
  };

  // only a signed-in team's admin has feed keys, so nobody else is shown the step
  const feedKeys: GuideStep[] = k.feedKeys && k.isAdmin ? [
    { title: 'Feed keys', body: 'Keys for a BI tool’s scheduled refresh of the analytics feed: make one, see it once, and revoke it. The feed carries the catalogue’s own figures, so the boardroom deck matches the tower.', route: 'data', target: 'Feed keys' },
  ] : [];

  const setup: Tour = {
    id: 'setup',
    title: 'Setup and control',
    blurb: 'Live and sandbox workspaces, the simulator and scale test, SLA values by mode and lane, the cost of lateness, roles, the inputs map, master data and the integrity of history.',
    steps: [
      { title: 'Live and sandbox', body: 'Two workspaces that never mix. Live holds your real shipments with the simulator off; the sandbox holds simulated data for practice and demos. Everything you see in this guide is in the sandbox.', route: 'tower', target: 'Workspace' },
      { title: 'The simulator', body: 'Generate shipments, backfill history, or add up to 10,000 shipments for a scale test. The line beside it shows how long the last projection took.', route: 'data', target: 'Simulator' },
      { title: 'SLA values', body: 'The clocks behind every exception, by mode and client tier, with a lane’s own values where it needs them. Each change is recorded with who made it.', route: 'data', target: 'Lane SLA overrides' },
      { title: 'Roles', body: 'Viewers read; contributors run the day; admins also change agreed values and approve money. The kernel refuses what a role may not do. An admin can see the app as a contributor or viewer to check.', route: 'data', target: 'Roles' },
      { title: 'What feeds the OS', body: 'Every input, what feeds it today and what replaces it in production, and the seam in the code where the real source plugs in. Simulated inputs are marked.', route: 'data', target: 'Data sources: what feeds the OS today, and what replaces it in production' },
      ...feedKeys,
      { title: 'The integrity of history', body: 'Every event is chained to the one before it. Check the chain here: an edited or missing event shows up.', route: 'data', target: 'History integrity' },
      { title: 'Network and master data', body: 'Ports, airports, sites, carriers and clients, with the reference data the OS checks every booking against.', route: 'network', click: ['Master data'], target: 'Master data' },
      { title: 'Carriers and suppliers', body: 'Insurance, licences and certificates with their expiry dates. A document close to expiry is a warning; once one has lapsed the carrier cannot be sent a tender or awarded a lane, by a person or the autopilot, until it is renewed or an admin lifts the block with a reason. Each partner has an onboarding checklist, and suppliers are measured on handing over on time and in full.', route: 'network', click: ['Partners'], target: 'Partners' },
      { title: 'Warehouse twin', body: 'One day at a site simulated minute by minute: trucks unloaded at docks, pallets put away, lines picked, orders packed and loaded by their cut-off. It shows which step runs out first and when, with ranges over 30 runs, and what another shift, more people, fast movers near the dock or a peak day would change. Every figure is simulated.', route: 'network', click: ['Warehouse twin'], target: 'Warehouse twin' },
      { title: 'Slotting', body: 'Where each item should sit: the busiest items nearest the dock and items often ordered together side by side, with heavy items kept on the floor. The walking saved per order is an estimate from the site’s own orders, and the twin shows what it does to a day. A person approves the re-slot; it becomes the current slotting when recorded as done.', route: 'network', click: ['Warehouse twin', 'Slotting'], target: 'Slotting', empty: 'No site has a layout yet' },
      { title: 'Labour plan', body: 'People needed per shift and step for the next two weeks, from the day’s work as the twin counts it and the volume forecast for lanes into the site, with its range, against the people planned. Shifts short at the middle or even the low end are marked, with the cost of overtime or agency staff to close the gap, kept internal.', route: 'network', click: ['Warehouse twin', 'Labour plan'], target: 'Labour plan', empty: 'No site has a layout yet' },
      { title: 'Automated warehouse in 3D', body: 'The same site as an automated goods-to-person layout: a shuttle aisle with lifts, conveyors and pick stations, sized from the site’s own pickers, bays and lines and drawn live in 3D. Orbit it, look from above or walk the floor, and speed it up. Five seeded hours give lines picked, cycle time and how busy each station and lift is, each with its range, and where the flow is held up. Try a peak, more stations or a lift out against the same seeds, or let it find the machine whose outage hurts most. All simulated.', route: 'network', click: ['Warehouse twin', 'Automated (3D)'], target: 'Automated (3D)', empty: 'No site has a layout yet' },
      { title: 'Dock appointments', body: 'A slot on a dock for each delivery into a site, booked against when the truck is expected. When the arrival time moves, the OS proposes the next free slot; a person books and moves, and a move at a client’s own site is approved on its own with a reason. Gate times give waiting and detention as measured.', route: 'network', click: ['Docks'], target: 'Dock appointments' },
      { title: 'Yard twin', body: 'A peak day of trucks at a site’s gate, yard and doors, simulated before it happens: the queue at the gate, waiting per truck, detention hours and door use, each with its range over 30 runs, and what another door, longer receiving hours, a different slot length or tighter arrival windows would change. Arrival spread and time on the door come from the site’s gate times once there are enough. Every figure is simulated.', route: 'network', click: ['Docks', 'Yard twin'], target: 'Dock appointments' },
    ],
  };

  return [story, day, disruption, money, carriers, commercial, clients, analytics, setup];
}
