// One short tour per app (#544). Each step opens the app, may click a tab, rings the control it talks about
// (Spotlight) and says what it is for in plain words; words in [[double brackets]] link to the Academy's glossary.
// A tour ends with the Academy lesson that practises the same ground, where one exists.
//
// `screens` names every screen in screens.tsx (and the two in the first file) that the tour covers;
// tests/logic/apptourstest.ts checks that every screen is covered and that every target and tab named here is in
// that app's code. tests/browser/apptours.spec.ts walks every tour. Static data only: nothing here reads the kernel.
import { shown, type TeamKind } from '@/kernel/teamkind';
import type { Route } from './Shell';
import type { Tour } from './tours';

export interface AppTour extends Tour {
  app: Route;
  /** screens in screens.tsx (or the first file) this tour introduces */
  screens: string[];
}

const FIRST_ROW = 'sel:main tbody tr';
const FIRST_EXC = 'sel:main [role="listbox"] [role="option"] button';
const PALETTE = 'Find a shipment, run a command, or ask a question';

export const APP_TOURS: AppTour[] = [
  {
    id: 'app-tower',
    app: 'tower',
    screens: ['Overview', 'TowerPicture', 'ArrivalsList', 'Ask', 'MeaningSearch', 'Inbox', 'ControlRoom'],
    title: 'Tower',
    blurb: 'The day at a glance, the daily briefing and the search box that also answers questions.',
    lesson: 'fd-find',
    steps: [
      { title: 'Deliveries due', body: 'The river shows open shipments flowing to their due dates, late ones dropping out and running on to their expected arrival. Drag across days, or pick one, and this list shows what is due then. In The Waterline look the same shipments are boxes on the sea, with the chart one press away.', route: 'tower', target: 'Deliveries due' },
      { title: 'The daily briefing', body: 'What changed since you last looked, what waits for your decision and what the OS did on its own. Each line opens its screen.', route: 'tower', target: 'sel:[data-testid="briefing"]' },
      { title: 'Stock at risk', body: 'Order lines whose stock will run out before their shipment arrives, worst first. Below it, Recall trace searches one recorded SKU lot and shows confirmed lines beside same-SKU lines whose lot was not recorded, which cannot be ruled out.', route: 'tower', target: 'Stock at risk' },
      {
        title: 'Search, commands and questions',
        body: 'Press Ctrl K (⌘K on a Mac) anywhere. Type a reference to open a shipment, a command such as “new shipment”, or a question in plain words, such as “which shipments to Rotterdam are late?”. Answers name the shipments they come from. In the standalone app a bell beside it collects alerts.',
        route: 'tower',
        target: PALETTE,
      },
      { title: 'Ask for a screen', body: 'Ask a question, then choose Page for a page of checked parts and figures from the log. Check what was read and left out. Keep it for yourself; find it again from this search box. The page opens the normal screen for a person to decide.', route: 'tower', target: PALETTE, lesson: 'ask-screen' },
      { title: 'The control room', body: 'For a team screen on the wall: the globe, the counts that matter, radar warnings, decisions waiting and a ticker of open exceptions, worst first, full screen and refreshing as events arrive. Esc returns to the app; the command palette opens it too.', route: 'tower', target: 'Open the control room' },
    ],
  },
  {
    id: 'app-mywork',
    app: 'mywork',
    lesson: 'ct-severity',
    screens: ['MyWork'],
    title: 'My work',
    blurb: 'Your own queue, the team’s queue and the hand-over at the end of a shift.',
    steps: [
      { title: 'Open with me', body: 'The [[exceptions|Exception]] and tasks that are yours. Work down this list first.', route: 'mywork', target: 'Open with me' },
      { title: 'Team queue', body: 'Work nobody owns yet. Take one and it moves to your list. “How you decide”, at the top, shows the choices you nearly always make, each with a switch.', route: 'mywork', target: 'Team queue: no owner yet' },
      { title: 'Team workload', body: 'For team leads: open work and people needed by shift and by person, with a suggested rebalance that a lead assigns.', route: 'mywork', click: ['Team workload'], target: 'Workload by shift' },
    ],
  },
  {
    id: 'app-globe',
    app: 'globe',
    lesson: 'ct-weather',
    screens: ['Globe'],
    title: 'Globe',
    blurb: 'Every shipment on its route, the wider network and where delay is building.',
    steps: [
      { title: 'The time control', body: 'Drag it to see where cargo was, or is expected to be, at another time. Click a shipment on the globe to open it.', route: 'globe', target: 'Time' },
      { title: 'Colour lanes by a measure', body: 'Colour every [[lane]] by delay, on-time rate, cost per kg or [[CO2e]]. Dim is best, bright is worst; the legend gives the values at each end.', route: 'globe', target: 'Colour lanes by' },
    ],
  },
  {
    id: 'app-radar',
    app: 'radar',
    lesson: 'ct-weather',
    screens: ['Radar'],
    title: 'Radar',
    blurb: 'Finds ports, customs points and carriers drifting from their normal before anyone announces it.',
    steps: [
      { title: 'Network pulse', body: 'How every port, customs point and [[carrier]] is doing against its own recent normal. When one [[drifts|Drift]], the radar opens an incident and lists our shipments heading into it.', route: 'radar', target: 'Network pulse' },
      { title: 'What it listens to', body: 'Switch between the signals behind each warning. Nothing is tuned by hand: the normal is learned from history.', route: 'radar', target: 'What the radar listens to' },
    ],
  },
  {
    id: 'app-twin',
    app: 'twin',
    lesson: 'ct-twin',
    screens: ['Twin'],
    title: 'Twin',
    blurb: 'Try a disruption before it happens and see which deliveries and clients it would hit.',
    steps: [
      { title: 'What if', body: 'Pick an event, a place, when it starts and how long it lasts. The twin runs hundreds of possible futures and shows the late deliveries by client, each with its range.', route: 'twin', click: ['What if'], target: 'Event' },
      { title: 'Futures fan', body: 'One shipment’s simulated futures as a fan: each line a twentieth of them, the band holding 80%, the median brighter. Slide “Pull a lever” to rerun them with priority customs, priority discharge or an express final leg and watch the fan move. Drag to turn it; the flat view and the table show the same figures.', route: 'twin', click: ['What if'], target: 'Futures fan' },
      { title: 'The scenario room', body: 'Describe a disruption in your own words, for example “the port closed for ten days from Monday”. You check the settings it reads before it runs.', route: 'twin', click: ['Scenario room'], target: 'Describe the scenario' },
      { title: 'Stress test', body: 'A list of standard shocks run at once and ranked by what each would cost, so you see where the book is fragile. Each delay is an assumption, or a [[learned delay]] an admin adopted from history.', route: 'twin', click: ['Stress test'], target: 'Stress test', lesson: 'ct-learned-delays' },
      { title: 'Network design', body: 'Where gateways and warehouses should be, and the route each flow should take, at the lowest yearly cost within service and carbon limits. Estimates only; nothing changes until a person decides.', route: 'twin', click: ['Network design'], target: 'Network design' },
    ],
  },
  {
    id: 'app-ops',
    app: 'ops',
    lesson: 'ct-ops-room',
    screens: ['Ops', 'AgentRuns', 'PracticeYear'],
    title: 'Ops room',
    blurb: 'Agents price the moves for an incident; a person approves the plan.',
    steps: [
      { title: 'Autonomy level', body: 'What may happen without you. By default nothing that spends money or contacts a client happens until a person approves it.', route: 'ops', target: 'Autonomy level' },
      { title: 'Earned autonomy', body: 'A kind of move can act alone only after people have approved it unchanged and it has worked out, both above bars an admin sets. One late result takes it back.', route: 'ops', target: 'Earned autonomy' },
      { title: 'Everyday work', body: 'The same agents also work between incidents: exceptions, invoices, documents, stock. Every job starts in [[shadow mode]], and an admin decides how far each may go. What waits for you is at the top, with any fault the [[Checker]] found.', route: 'ops', click: ['Everyday work'], target: 'The team', lesson: 'ct-agents' },
      { title: 'Stop button', body: 'Anyone who works here can stop one job, one agent or all of them. Only an admin starts them again.', route: 'ops', click: ['Everyday work'], target: 'Stop all agents', lesson: 'ct-agents' },
      { title: 'Teach a routine', body: 'Describe how you handle a kind of exception, build it from a list, or take up a routine offered from a pattern in your own handling. See what a [[taught routine]] would have done on past cases, then start it in shadow mode.', route: 'ops', click: ['Teach a routine'], target: 'How to teach it', lesson: 'ct-teach-routine' },
      { title: 'Practice year', body: 'Run a made-up company for a month or more four ways: agents inside limits, agents that only propose, rules with a person, and nobody. It says first where the agents did worse, then opens any run day by day. Simulated, and it takes minutes.', route: 'ops', click: ['Practice year'], target: 'Run the practice year' },
    ],
  },
  {
    id: 'app-shipments',
    app: 'shipments',
    screens: ['Shipments', 'Detail', 'NewShipment', 'ETradeDocs'],
    title: 'Shipments',
    blurb: 'Find any shipment, read its timeline and documents, and register a new one.',
    lesson: 'fd-timeline',
    steps: [
      { title: 'Filter shipments', body: 'Type a reference, or filter by client, mode, status and risk. Save a set of filters as a view to use again. Above the list, Connection watch shows hand-overs between legs still to come, tightest first; under 12 hours is tight, an assumption, not a carrier minimum. Below the list, Cut-off watch shows recorded carrier cut-offs, soonest first.', route: 'shipments', target: 'Filter shipments' },
      { title: 'New shipment', body: 'Register a shipment that is already booked with a [[carrier]]. Every field is checked against the master data.', route: 'shipments', target: 'New shipment' },
      { title: 'The timeline', body: 'Click a row to open it. The [[timeline]] shows each [[leg]] with its [[milestones|Milestone]]: planned, estimated ([[ETA]]) and actual times.', route: 'shipments', click: [FIRST_ROW, 'Timeline'], target: 'Timeline' },
      { title: 'Documents', body: 'Attach a [[bill of lading]] or invoice and the OS reads it and lists every difference from the booking for a person to settle. For an export, the pack compares the papers, and an unread [[HS code]] list waits for a person. In practice, an ocean shipment also keeps a record of its bill: checks before issue, who holds it and its [[surrender]]. A battery item gets a [[battery passport]] preparation file.', route: 'shipments', click: [FIRST_ROW, 'Documents'], target: 'Documents', lesson: 'oa-exporter' },
    ],
  },
  {
    id: 'app-exceptions',
    app: 'exceptions',
    screens: ['Exceptions'],
    title: 'Exceptions',
    blurb: 'Problems the rules have raised, each with a clock, and how similar ones were solved.',
    lesson: 'fd-exception',
    steps: [
      { title: 'The list', body: 'An [[exception]] is raised when a shipment drifts, a step is overdue or customs is slow. Each has a clock to [[acknowledge]] it and a clock to [[resolve]] it, set by the client’s [[SLA]].', route: 'exceptions', target: 'Exceptions' },
      { title: 'What to work first', body: 'Every open exception as a mark: the further left, the sooner its clock runs out; the higher, the more another day would cost. Drag across several, or press a shared cause, to acknowledge them or take them on together.', route: 'exceptions', target: 'Triage field' },
      { title: 'What worked last time', body: 'For the exception you pick: how similar cases were closed before, and whether the shipment then arrived on time.', route: 'exceptions', click: [FIRST_EXC], target: 'What worked last time' },
    ],
  },
  {
    id: 'app-intake',
    app: 'intake',
    lesson: 'oa-docs',
    screens: ['Intake', 'SheetImport', 'FeedHealth', 'StaleNote'],
    title: 'Intake',
    blurb: 'Bring outside information in: files, sheets, documents and email. A person checks it first.',
    steps: [
      { title: 'Connect your data', body: 'Start here: drop the spreadsheet you already keep. The OS matches its columns, asks about dates and units it cannot tell, shows every row, and puts your shipments on the map.', route: 'intake', target: 'Connect your data' },
      { title: 'Client setup', body: 'Drop the pile of files a new client sent. The OS says what each one is, joins them into one setup with the passage behind every value, and asks when two files disagree. The client’s last 90 days run through it before a person approves. Practice files only, in the sandbox.', route: 'intake', target: 'Client setup' },
      { title: 'The inbox', body: 'Everything that comes in lands here first, and an unknown reference is never guessed onto a shipment. The [[Intake desk]] checks each item against the record: what is sure can be posted, what is in doubt goes to a person, and for what is missing it drafts a question. Orders written inside a message are ignored.', route: 'intake', target: 'Inbox' },
      { title: 'Import a file', body: 'A carrier’s status file, read line by line into the inbox.', route: 'intake', target: 'Import a file' },
      { title: 'Orders, rates and scorecards', body: 'A spreadsheet of orders, rates or scorecards. Every row is checked and nothing is written until you confirm.', route: 'intake', target: 'Orders, rates and scorecards' },
      { title: 'Read a document or email', body: 'Paste or attach a document, or read mail, and the OS picks out the references and times for you to check. In the sandbox, “Practice WhatsApp intake” stages simulated text messages only — no WhatsApp connection or webhook — and every candidate stays unchecked for a person to review; a delivery message is not proof of delivery.', route: 'intake', target: 'Read a document' },
      { title: 'Feed health', body: 'Every [[feed]] with its last data and what is usual for it. It says when one goes quiet or changes its format, and suggests the new match for you to confirm.', route: 'intake', target: 'Feed health', lesson: 'ad-feed-health' },
    ],
  },
  {
    id: 'app-network',
    app: 'network',
    lesson: 'ad-places',
    screens: ['Network', 'LiveMap', 'LaneMap', 'SupplierRisk'],
    title: 'Network',
    blurb: 'Places, carriers and clients; the lanes on a map; partners’ documents; and suppliers beyond the first tier.',
    steps: [
      { title: 'Master data', body: 'Ports, airports, sites, carriers and clients: the reference every booking is checked against. An admin adds to it, or imports it from Excel.', route: 'network', click: ['Master data'], target: 'Master data' },
      { title: 'Map and lanes map', body: 'Map shows where every open shipment is now, and lists what needs attention first. Lanes map shows every [[lane]] with its volume. Origin to destination, beside it, counts shipments between countries: pick a cell for its sites and shipments. Live flows draws shipments as moving trails: replay the last week or play on into expected positions (drawn hollow), with radar incidents pulsing.', route: 'network', target: 'Lanes map', lesson: 'rd-maps' },
      { title: 'Partners', body: 'Insurance, licences and certificates with their expiry dates. A carrier whose document has lapsed cannot be sent a [[tender]] until it is renewed.', route: 'network', click: ['Partners'], target: 'Partners' },
      { title: 'Supplier risk', body: 'Who supplies your clients’ suppliers, and which order lines a strike, fire or flood there would put at risk.', route: 'network', click: ['Supplier risk'], target: 'Supplier risk' },
      { title: 'Customs tariff', body: 'The duty rate for each [[HS code]], imported from the government’s schedule with its date. A code is looked up at eight digits, then six, four and the chapter, and the level used is said.', route: 'network', click: ['Master data', 'Customs tariff'], target: 'How duty is worked out', lesson: 'money-tariff' },
      { title: 'Master data governance', body: 'Under Master data, Governance: each domain has a named owner and a quality score with its failing rules. Likely duplicates merge through an approval the proposer cannot give themselves, under one surviving id, and direct edits elsewhere are listed for review.', route: 'network', click: ['Master data', 'Governance'], target: 'Quality by domain', lesson: 'ad-governance-quality' },
      { title: 'Risk and resilience', body: 'The register of what could stop the network, each entry with its playbook. Stress tests compare how long recovery would take with how long stock cover lasts, assumptions labelled, and the same loss can run through the twin’s simulated futures beside the cover estimate.', route: 'network', click: ['Risk & resilience'], target: 'Risk register' },
      { title: 'Warehouse pace', body: 'On the warehouse twin, each scan of a unit done measures how long a step takes at that site. The [[measured pace]] is shown beside the typical one; an admin adopts it. Warehouse for customers, beside it, receives by scanner, puts away, picks oldest first, dispatches, counts stock with second-person approval over a threshold, bills kitting per task, and drafts each customer’s monthly bill.', route: 'network', click: ['Warehouse twin'], target: 'Warehouse twin', lesson: 'an-pace' },
    ],
  },
  {
    id: 'app-data',
    app: 'data',
    lesson: 'ad-roles',
    screens: ['SimData', 'DataSharing', 'OutsideAgents', 'PracticeReaders', 'SecurityPrivacy'],
    title: 'Sim & data',
    blurb: 'The simulator, roles, what feeds the OS, data sharing, security and privacy, and the integrity of history.',
    steps: [
      { title: 'The simulator', body: 'Make practice shipments and history in the [[sandbox]]. It never runs in the live workspace.', route: 'data', target: 'Simulator' },
      { title: 'Roles', body: 'Viewers read, contributors run the day, admins change what was agreed and approve money. The OS refuses what a role may not do.', route: 'data', target: 'Roles' },
      { title: 'Data sharing', body: 'An admin chooses, use by use, whether the team’s data may help benchmarks or lessons, and sees a preview of exactly what would be shared. Off until chosen. In the sandbox, simulated lane rate and reliability indices show the thresholds, methodology and licence.', route: 'data', target: 'Data sharing' },
      { title: 'Security and privacy', body: 'The [[security pack]] a client’s reviewer asks for, ready to download, and the switch that turns AI off for a client whose data must stay in India.', route: 'data', target: 'Security and privacy', lesson: 'ad-security' },
      { title: 'Connectors', body: 'Read orders and items from a client’s [[ERP]], TMS or WMS through a field mapping. A record that does not fit is refused with its reason. The sandbox has a simulated ERP to practise on.', route: 'data', target: 'Connectors to ERP, TMS and WMS systems', lesson: 'ad-connectors' },
      { title: 'Practice readers', body: 'Offline readers for SAP, NetSuite, Dynamics, Zoho, project44, FourKites, Oracle OTM, SAP TM, Tive, Overhaul, ONDC, container RFID and rail rake, each with a simulated sample; nothing is written. Beside them, Outside agents runs a practice deal under signed mandates; forged messages are refused and an agreement lands as a simulated spot bid.', route: 'data', target: 'Practice readers (simulated)', lesson: 'ad-connectors' },
      { title: 'What feeds the OS', body: 'Every input, what feeds it today and what replaces it in production. Simulated inputs are marked.', route: 'data', target: 'Data sources: what feeds the OS today, and what replaces it in production' },
    ],
  },
  {
    id: 'app-orders',
    app: 'orders',
    lesson: 'rd-orders',
    screens: ['Orders'],
    title: 'Orders',
    blurb: 'Orders into loads, tenders to carriers, quotes for clients, stock by site and handling instructions.',
    steps: [
      { title: 'Loads and tenders', body: 'Orders become loads, offered to carriers as a [[tender]]. A waiting order can match an arriving truck ([[backhaul]]), an import box a waiting export ([[street turn]], line’s approval), and a when-to-leave panel estimates the latest departure in time: suggestions, never bookings. A road order whose largest known package will not fit a standard truck is flagged [[oversize]].', route: 'orders', click: ['Loads & tenders'], target: 'Loads & tenders' },
      { title: 'Carrier desk bookings', body: 'The ops room’s [[Carrier desk]] proposes a carrier for each load without one, with its price, record and what the twin showed when it tried the booking first (a [[rehearsal]]). A person approves, unless an admin has set a [[booking limit]] and its record has earned booking alone. It also makes [[counter-offers|Counter-offer]] inside limits an admin sets. Practice only.', route: 'orders', click: ['Carrier desk'], target: 'Look for carriers', lesson: 'rd-carrier-desk' },
      { title: 'Truck trip times', body: 'Trips are timed stop by stop: driving by road type, rest stops, and the wait for a city’s [[no-entry window]]. An admin sets the speeds and windows, each with its source. “Show on a map” on a trip draws it along the roads, with km by class.', route: 'orders', click: ['Trips'], target: 'Road speeds, rests and city no-entry hours', lesson: 'rd-transit' },
      { title: 'Re-planning', body: 'When a pickup moves, an order is cancelled or a road closes, approved trips are planned again and a better plan is proposed beside the old one. A person approves or turns it down.', route: 'orders', click: ['Re-planning'], target: 'Proposals waiting' },
      { title: 'Quotes', body: 'Price a client’s request for new lanes from the [[rate cards|Rate card]]. A person approves each version before the client sees it.', route: 'orders', click: ['Quotes'], target: 'New quote' },
      { title: 'Stock by site', body: 'What each site holds, how fast it is used and the days of cover left, with suggested moves a person approves. Returnable packaging out with each holder is balanced below from movements a person records.', route: 'orders', click: ['Stock by site'], target: 'Stock by site' },
      { title: 'Handling instructions', body: 'Written once per client, site, lane or item and shown at the step they apply to; a person ticks each one.', route: 'orders', click: ['Handling instructions'], target: 'Handling instructions desk' },
      { title: 'Parcel carriers', body: 'Small shipments by courier. Rate shop compares every published parcel service on price, promised days and its on-time record, and the reason for the choice is recorded; then print 4 × 6 inch labels and the day’s manifest, enter tracking numbers, and check parcel invoices against the published sheet.', route: 'orders', click: ['Parcels'], target: 'Rate shop', lesson: 'rd-parcels' },
    ],
  },
  {
    id: 'app-audit',
    app: 'audit',
    lesson: 'money-audit',
    screens: ['Audit', 'FinanceDesk', 'ProspectAudit', 'Recoveries', 'EuCarbon', 'BillsAtArrival', 'CustomsReady'],
    title: 'Audit',
    blurb: 'Carrier invoices checked against the contract, rate cards, charges for waiting, money recovered from carriers, client billing at home and abroad, and a check of any invoices against agreed rates.',
    steps: [
      { title: 'Carrier invoices', body: 'The [[freight audit]]: each invoice line checked against the [[rate card]] and what actually happened. Differences go to a person; approving needs an admin. “Where the money goes” shows what was questioned and what came of it. “[[Before paying]]” puts every bill in one of three places as it arrives. The [[Finance desk]] tab proposes the next step for each invoice and follows a dispute to its credit note.', route: 'audit', click: ['Invoices'], target: 'Invoices' },
      { title: 'Rate cards', body: 'The agreed prices per carrier and lane, with every version kept. Paste a contract and the OS proposes the card.', route: 'audit', click: ['Rate cards'], target: 'Rate cards' },
      { title: 'Demurrage and detention', body: 'Containers whose [[free time]] is running out, with the day [[demurrage]] or [[detention]] starts and what it will cost. “Customs papers” finds what an import still lacks before it arrives, and writes the message asking for it. In practice, “Bills at arrival” lists containers whose [[bill of lading]] is not yet [[surrendered|Surrender]].', route: 'audit', click: ['Demurrage and detention'], target: 'Demurrage and detention' },
      { title: 'Recoveries', body: 'Money asked back from carriers: each case chased until it is paid or turned down. Under Findings, rules list [[recovery findings|Recovery finding]] such as late deliveries under a guarantee or fuel above the index; a person opens a case for each.', route: 'audit', click: ['Recoveries'], target: 'Recoveries', lesson: 'money-findings' },
      { title: 'EU carbon surcharges', body: 'What ocean carriers bill for the [[EU ETS]] and [[FuelEU Maritime]]. A line above the contract can become a recovery case; one only above the estimate is a question to the carrier; one on a leg that never touches the EU is flagged.', route: 'audit', click: ['EU carbon'], target: 'EU carbon', lesson: 'money-eu-carbon' },
      { title: 'Client billing', body: 'Client invoices drafted from delivered shipments for a person to approve. Margin stays internal. [[Credit exposure]] sets what a client owes and is about to owe against a limit an admin set; no limit on record means not checked, and it never reaches the client. Clients billed from outside India get [[VAT]] or [[sales tax]] in place of GST.', route: 'audit', click: ['Client billing'], target: 'Client billing', lesson: 'money-tax-markets' },
      { title: 'Payables and duty financing', body: 'What is owed to carriers, payment runs a person approves, and cash by week. In the sandbox, early payment and duty financing show a simulated lender’s practice terms; a person requests them and nothing is sent or paid.', route: 'audit', click: ['Payables & cash'], target: 'Payables & cash' },
      { title: 'Check your invoices', body: 'Load carrier invoices and the agreed rates, your own or a prospect’s, and see what was overcharged. It runs in the page and stores nothing.', route: 'audit', click: ['Check your invoices'], target: 'Check your invoices' },
    ],
  },
  {
    id: 'app-clients',
    app: 'clients',
    screens: ['ClientView'],
    title: 'Client updates',
    blurb: 'What a client sees, the delay notices a person approves and the weekly summary.',
    lesson: 'fd-update',
    steps: [
      { title: 'The client’s view', body: 'Exactly what a client sees: their shipments, the latest update and estimated [[CO2e]]. No cost or margin ever appears here.', route: 'clients', click: ['Tracking'], target: 'Client tracking view' },
      { title: 'Delay notices', body: 'When a delivery will be late, a [[delay notice]] is drafted. A person reads it and sends it or skips it; nothing goes to a client on its own.', route: 'clients', click: ['Delay notices'], target: 'Delay notices' },
      { title: 'Weekly summary', body: 'The week for one client, drafted for a person to approve.', route: 'clients', click: ['Weekly summary'], target: 'Weekly summary' },
      { title: 'Quarterly review', body: 'One client’s quarter against its own contract. You share it yourself; nothing is sent from here.', route: 'clients', click: ['Quarterly review'], target: 'Quarterly review' },
    ],
  },
  {
    id: 'app-analytics',
    app: 'analytics',
    lesson: 'an-ranges',
    screens: ['Analytics', 'DemandPlanning', 'SupplyPlanning', 'PlanMoney', 'MlBench', 'YourApps'],
    title: 'Analytics',
    blurb: 'Every measure from one definition, with its range, and only real changes called out.',
    steps: [
      { title: 'Dashboard and KPI tree', body: 'On-time rate, transit time, exceptions and cost for the period, each with its range; the KPI tree breaks them down by mode, carrier, [[lane]] and stage. What changed calls out only moves too large to be chance, the Workbench asks the data in SQL, read only, and the [[ML bench]] trains a prediction, such as a lane’s rate, and checks it against the past. Your apps holds small screens made for your team.', route: 'analytics', click: ['Dashboard'], target: 'Dashboard', lesson: 'an-ml-bench' },
      { title: 'Carrier review pack', body: 'One carrier’s quarter from its own records only, ready to hand over: on-time by [[lane]], claims, rates against the market, and the actions agreed.', route: 'analytics', click: ['Carriers'], target: 'Quarterly review pack for one carrier', lesson: 'money-carrier-review' },
      { title: 'Cost to serve and tenders', body: 'Cost to serve compares client, lane, mode and carrier contributions. Estimated activity time stays separate from measured figures; this screen is internal. On Tenders, draft a [[tender]] or offer a [[spot load]] to a carrier pool. Freight spend groups approved spend by category and client.', route: 'analytics', click: ['Cost to serve'], target: 'sel:[aria-label="Cost to serve"]', empty: 'Cost to serve', lesson: 'rd-spot' },
      { title: 'Decarbonisation programme', body: 'Set a target pathway and compare levers by cost per tonne. Measured and estimated emissions stay apart. The [[CBAM]] pack, on its own tab, gathers goods and plant emissions by importer and quarter.', route: 'analytics', click: ['Emissions'], target: 'Decarbonisation programme', empty: 'No deliveries in this period', lesson: 'money-cbam' },
      { title: 'Planning, the weekly bridge and the plan in money', body: 'Demand planning forecasts with ranges; a client’s comment on its own forecast waits for a planner to accept or decline. Supply planning fits it to capacity, inventory policy sets target stock, and the weekly bridge gives each gap an owned action. The plan in money prices it against the budget; the long horizon looks 24 to 36 months ahead. Internal only.', route: 'analytics', click: ['S&OE weekly'], target: 'Gaps that matter', empty: 'Add a practice week (sandbox)', lesson: 'an-soe-bridge' },
      { title: 'IBP cycle and sign-off', body: 'The [[IBP]] monthly cycle: five stages, each with a named owner. Scenarios sit beside the consensus line, a person records the decision, and only the named approver signs it off. Last cycle’s actuals stay beside the earlier estimate. Between meetings the [[Planning desk]] prepares a decision when demand or stock leaves its range. Sandbox cycles are simulated; the card is on Processes.', route: 'analytics', click: ['IBP monthly cycle'], target: 'sel:[aria-label="IBP monthly cycle"]', lesson: 'ibp-monthly-cycle' },
      { title: 'Quality improvement', body: 'A recurring problem becomes a quality case: its source, a root cause by five whys and a fishbone, actions with owners and due dates, then an effectiveness check on comparable counts with named evidence. Closing an action is not proof it worked. Sandbox practice cases are labelled simulated; the process card and certificate are on Processes.', route: 'analytics', click: ['Quality improvement'], target: 'sel:[aria-label="Quality improvement"]', lesson: 'quality-capa-basics' },
      { title: 'Contracts and client lifecycle', body: 'One register for client, carrier and warehouse contracts, with the renewal calendar, obligations on both sides and missed value flagged once. Client lifecycle, beside it, runs each client from design to renewal or exit, with stage gates and a health score whose drivers are named.', route: 'analytics', click: ['Contracts'], target: 'Renewal calendar', lesson: 'ad-contracts-register' },
    ],
  },
  {
    id: 'app-evolution',
    app: 'evolution',
    screens: ['Evolution'],
    title: 'Evolution',
    blurb: 'The OS improves its own arrival estimates and warning rules, safely.',
    steps: [
      { title: 'Training data', body: 'Claude writes competing versions of the [[ETA]] predictor. They run only in a closed box and are ranked on past deliveries.', route: 'evolution', click: ['Test data'], target: 'Training data source' },
      { title: 'The improvement strategy', body: 'Between rounds Claude rewrites the strategy it follows. Only a version that passes a final check can go live. Before approving one, an admin can see which shipments and warnings it would change.', route: 'evolution', click: ['Strategy'], target: 'Improvement strategy v' },
    ],
  },
  {
    id: 'app-processes',
    app: 'processes',
    screens: ['Processes'],
    title: 'Processes',
    blurb: 'Every end-to-end process as one flow: its framework, its stages with live status, and the track that teaches it.',
    lesson: 'an-demand',
    steps: [
      { title: 'One card per process', body: 'Control tower, order to delivery, freight audit, procure to pay, order to cash, [[IBP]] and more. Each says what it is, the framework it follows and why that one.', route: 'processes', target: 'sel:[data-testid="process-summary"]' },
      { title: 'Stages and where it stands', body: 'The stages as a flow, each with what sits in it now, what is overdue and what waits on a decision. The ringed stage is where it stands. Click a stage to open its screen.', route: 'processes', target: 'sel:[aria-label^="Stages of"]' },
      { title: 'See it flow', body: 'Opens the process as a live flow: each dot is an item the hub counts, piled where it waits; red dots are overdue, amber ones wait on a decision. Click a stage to open it, or show the same facts as a table.', route: 'processes', target: 'See it flow' },
      { title: 'Learn it, then the certificate', body: 'Each live process has an Academy track of lessons on practice cases. Complete them all and take a dated [[process certificate]]; admins see it in team progress.', route: 'processes', target: 'sel:[aria-label^="Learn it ("]' },
      { title: 'Live and coming', body: 'Planned processes, such as [[S&OE]] and the rest of [[IBP]], show as coming with their issue. They gain status and a track when they are built.', route: 'processes', target: 'Show processes' },
    ],
  },
  {
    id: 'app-home',
    app: 'home',
    screens: ['PathHome'],
    title: 'Home',
    blurb: 'Your path: only the apps and tabs your job needs, and what needs you now.',
    lesson: 'fd-path',
    steps: [
      { title: 'Choose a path', body: 'A path shows only the apps one job needs, such as Operations, Finance or Planning; the tabs your job does not use sit behind “More”. Pick one here. Everything shows every app, and the search box still reaches every screen from any path.', route: 'home', target: 'Choose a path' },
      { title: 'What needs you now', body: 'For your path: exceptions past their deadline, approvals waiting, invoices to review and other work in a queue. Each line opens the screen it counts.', route: 'home', target: 'What needs you now' },
      { title: 'Your paths', body: 'Tick every job you do. With more than one, the top bar switches between them in one click. An admin may set a default for each role or person; your own choice wins.', route: 'home', target: 'Choose your paths' },
    ],
  },
  {
    id: 'app-academy',
    app: 'academy',
    screens: ['Academy', 'LessonBar', 'Demo'],
    title: 'Academy',
    blurb: 'Hands-on lessons on practice cases, badges, and the glossary of logistics words.',
    steps: [
      { title: 'Start here', body: 'Say what you do and the tours and tracks are put in the order that suits you. You can change it at any time.', route: 'academy', target: 'Start here' },
      { title: 'Tracks', body: 'Each lesson sets up its own practice case in the [[sandbox]] and ticks a step only when you have really done it. The lesson bar stays above whatever screen you are on.', route: 'academy', target: 'Tracks' },
      { title: 'Glossary', body: 'Logistics words in plain language. Underlined words in tours and lessons link here.', route: 'academy', target: 'Find a term' },
    ],
  },
];

/** Screens in screens.tsx that are not apps and need no tour, with the reason. */
export const NOT_APPS: Record<string, string> = {
  ActingAloneBanner: 'the banner after an admin changes what may go ahead alone',
  ClientPortal: 'what a client user sees after signing in; the team never opens it',
  Future: 'shown only for a route that does not exist yet',
  // lazy panels, not apps (#675 slice 6): they load on demand but have no tour of their own
  Palette: 'the command palette, opened over whichever app is showing',
  Welcome: 'what an empty sandbox opens on, before there is anything to tour',
  LiveSetup: 'the empty-live-workspace setup panel on the Tower',
  Briefing: 'a panel at the top of the Tower',
  StockPanel: 'a panel on the Tower',
  Doors: 'carries out what the welcome and the command bar offer (#1624), over whichever app it opens',
  SlaBudgetPanel: 'a panel on the Tower',
  TimeControl: 'the top-bar control that opens an earlier day (#1379), over whichever app is showing',
  PastBar: 'the bar across the top while looking at an earlier day (#1379)',
  BranchControl: 'the top-bar control that makes and opens branches (#1380), over whichever app is showing',
  BranchBar: 'the bar across the top while working in a branch (#1380)',
};

/** Tours for this kind of team (#494): no tour of a screen it does not have, and no step on a tab it does not have. */
const SHIPPER_TAB_LABELS = /^(Quotes|Client billing|Shared loads|Cost to serve|Value delivered|Client report pack|Plan in money)/;
export function toursFor<T extends { app?: string; steps: { route: string; click?: string[] }[] }>(kind: TeamKind, list: T[]): T[] {
  return list
    .filter((t) => !t.app || shown(kind, t.app))
    .map((t) => (kind === 'shipper' ? { ...t, steps: t.steps.filter((st) => shown(kind, st.route) && !(st.click ?? []).some((c) => SHIPPER_TAB_LABELS.test(c))) } : t))
    .filter((t) => t.steps.length > 0);
}
