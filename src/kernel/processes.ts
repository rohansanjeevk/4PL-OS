// The Processes hub (#728): every end-to-end process the OS runs, as data. Each entry says in plain words what
// the process is, which framework it follows and why that one, its stages (each linked to the screen where it is
// worked), and the Academy track that teaches it: a list of existing lesson ids, with a dated certificate once a
// learner has completed every one of them in the sandbox.
//
// A new module registers its process here, in its own pull request: add a `ProcessDef` (or turn its `coming`
// entry live), give its live stages a figure in `processstatus.ts`, and list its lessons under `track`. Live
// status is worked out from the events in `processstatus.ts`, apart from this file, so the Academy can read the
// tracks without loading every module's projection.
//
// Certificates are one event, PROCESS_CERTIFIED, written by the learner. `projectCertificates` counts one only when
// every lesson it names was completed by that learner before it was recorded. Pure: no React, no storage.
import type { FamilyId } from './eventfamily';
import type { TourRole } from './tourroles';
import { projectLessons, type LessonProgress } from './academy';

export interface StageDef {
  id: string;
  label: string;
  /** what happens in this stage, one sentence */
  what: string;
  /** where it is worked: a top-level screen and the tabs to click there */
  route: string;
  click?: string[];
  /** the tab id on that screen (`APP_TABS` in paths.ts): opens it even where the path in view keeps it behind "More" */
  tab?: string;
  /** a stage of a planned module: shown, not linked, with its issue */
  coming?: number;
}

export interface ProcessDef {
  id: string;
  title: string;
  /** live: in the app today; coming: planned, with its issue. A live process may still have coming stages. */
  status: 'live' | 'coming';
  /** the issue that built it, or will */
  issue?: number;
  what: string;
  /** the same in one short line, for the hub's list (about 60 characters) */
  short?: string;
  /** the framework it follows */
  framework: string;
  /** why that framework, in plain words */
  why: string;
  stages: StageDef[];
  /** true when the process runs as a cycle (a month, a week): the stage reached this cycle is the first not done */
  cycle?: boolean;
  /** the roles that should learn it first (the "Start here" choice) */
  roles: TourRole[];
  /** the Academy track: existing lesson ids, in order, and the certificate's name */
  track?: { lessons: string[]; certificate: string };
  /** glossary terms for its framework */
  terms?: string[];
}

export const PROCESSES: ProcessDef[] = [
  {
    id: 'control-tower',
    title: 'Control tower',
    short: 'Watch every shipment and act on the few that drift.',
    status: 'live',
    what: 'Watches every shipment in flight, raises an exception when one drifts from plan, and sees each one through to a decision and a client update, worst first.',
    framework: 'Management by exception with SLA clocks',
    why: 'A team cannot look at every shipment every hour. Rules pick out the few that need a person, and a clock on each says how soon, so effort goes where delay and cost are building.',
    stages: [
      { id: 'detect', label: 'Detect', what: 'Rules and the radar raise an exception when a shipment drifts.', route: 'exceptions', click: ['Not acknowledged'] },
      { id: 'act', label: 'Act', what: 'The Tower lead sorts false alarms and routine steps from the rest; someone acknowledges what is left, works it and resolves it with a reason.', route: 'exceptions', click: ['Open'] },
      { id: 'plan', label: 'Decide recovery moves', what: 'The ops room proposes priced moves; a person approves them.', route: 'ops' },
      { id: 'review', label: 'Review', what: 'After an incident, expected against actual for each move.', route: 'ops' },
    ],
    roles: ['operations', 'management'],
    track: { lessons: ['ct-severity', 'ct-escalate', 'ct-ops-room', 'ct-weather'], certificate: 'Control tower practitioner' },
    terms: ['Management by exception', 'Exception', 'SLA'],
  },
  {
    id: 'order-to-delivery',
    title: 'Order to delivery',
    short: 'From a client’s order to proof of delivery.',
    status: 'live',
    what: 'A client’s order becomes a planned load, is tendered to a carrier, booked, moved and delivered with proof.',
    framework: 'Plan, tender, book, execute, prove (the transport management cycle)',
    why: 'Each step hands a firm commitment to the next: a load is not tendered before it is planned, nor invoiced before proof of delivery, so nothing is paid or billed for work that did not happen.',
    stages: [
      { id: 'order', label: 'Order', what: 'Orders arrive by hand, sheet or portal.', route: 'orders', click: ['Orders'] },
      { id: 'plan', label: 'Plan the load', what: 'Orders are grouped into loads and trips.', route: 'orders', click: ['Trips'] },
      { id: 'tender', label: 'Tender', what: 'The load is offered to ranked carriers, or the Carrier desk proposes one, or asks for a better price, and a person approves.', route: 'orders', click: ['Loads & tenders'] },
      { id: 'book', label: 'Book', what: 'A covered load is booked and becomes a shipment.', route: 'orders', click: ['Loads & tenders'] },
      { id: 'move', label: 'Move', what: 'Milestones come in; the tower watches.', route: 'shipments' },
      { id: 'prove', label: 'Prove delivery', what: 'Proof of delivery from the driver or the carrier.', route: 'shipments' },
    ],
    roles: ['operations'],
    track: { lessons: ['rd-orders', 'rd-trips', 'rd-loading', 'rd-docs', 'rd-driver'], certificate: 'Order to delivery practitioner' },
    terms: ['Tender', 'POD', 'Load'],
  },
  {
    id: 'freight-audit',
    title: 'Freight audit and recoveries',
    short: 'Check every carrier bill and get back what was overcharged.',
    status: 'live',
    what: 'Every carrier invoice is checked line by line against the contract and the milestones; what was overbilled is disputed, and money owed back is chased until it is realised.',
    framework: 'Three-way match, then a recovery ledger with gainshare',
    why: 'An invoice is paid only when the contract (what was agreed), the events (what happened) and the bill agree. What slips through is recorded as a case and counted only when the money is really back, so savings are never claimed twice.',
    stages: [
      { id: 'receive', label: 'Receive and match', what: 'Invoices arrive, each line is matched, and each ends as agreed, in doubt or not checkable.', route: 'audit', click: ['Before paying'] },
      { id: 'dispute', label: 'Dispute', what: 'Lines that do not agree are disputed with evidence. The Finance desk drafts each step and follows it to the credit note.', route: 'audit', click: ['Invoices'] },
      { id: 'recover', label: 'Recover', what: 'Cases asked back from carriers are chased, EU carbon surcharges outside the contract among them.', route: 'audit', click: ['Recoveries'] },
      { id: 'realise', label: 'Realise', what: 'Money back by credit note, deduction or refund.', route: 'audit', click: ['Recoveries'] },
    ],
    roles: ['finance'],
    track: { lessons: ['money-audit', 'money-before-paying', 'money-finance-desk', 'money-findings', 'money-eu-carbon', 'cc-claims', 'money-carrier-review'], certificate: 'Freight audit practitioner' },
    terms: ['Three-way match', 'Freight audit', 'Before paying', 'Gainshare', 'EU ETS'],
  },
  {
    id: 'procure-to-pay',
    title: 'Procure to pay',
    short: 'Agree a rate, check the bill, pay it.',
    status: 'live',
    what: 'Buying freight from carriers and paying them: rate cards and tenders, audited invoices, payment runs with tax withheld, and the files for the accounts.',
    framework: 'Procure to pay (P2P)',
    why: 'One chain from the agreed rate to the payment means every rupee paid can be traced back to a price someone approved and a delivery that happened.',
    stages: [
      { id: 'source', label: 'Agree rates', what: 'Rate cards and lane tenders set the price.', route: 'audit', click: ['Rate cards'] },
      { id: 'audit', label: 'Audit the invoice', what: 'Every bill is checked as it arrives, before it is approved.', route: 'audit', click: ['Before paying'] },
      { id: 'run', label: 'Payment run', what: 'Approved invoices go into a run a person approves.', route: 'audit', click: ['Payables & cash'] },
      { id: 'post', label: 'Post to the accounts', what: 'Vouchers and bank files for the accountant.', route: 'audit', click: ['Accounting export'] },
    ],
    roles: ['finance'],
    track: { lessons: ['money-cards', 'money-audit', 'money-before-paying', 'money-tds', 'money-acct'], certificate: 'Procure to pay practitioner' },
    terms: ['Procure to pay', 'Payment run', 'TDS'],
  },
  {
    id: 'order-to-cash',
    title: 'Order to cash',
    short: 'Quote, deliver, bill and collect.',
    status: 'live',
    what: 'From a client’s price request to cash received: quotes, delivery, the client invoice with tax, credit notes and collection.',
    framework: 'Order to cash (O2C)',
    why: 'Billing from the same delivered shipments the team ran, and chasing what is due by its age, shortens the time between doing the work and being paid for it.',
    stages: [
      { id: 'quote', label: 'Quote', what: 'Price requests are answered from the rate cards.', route: 'orders', click: ['Quotes'] },
      { id: 'bill', label: 'Bill', what: 'Delivered work is invoiced, approved by a person.', route: 'audit', click: ['Client billing'] },
      { id: 'collect', label: 'Collect', what: 'What clients owe, by age.', route: 'audit', click: ['Payables & cash'] },
      { id: 'post', label: 'Post to the accounts', what: 'Sales vouchers for the accountant.', route: 'audit', click: ['Accounting export'] },
    ],
    roles: ['finance', 'management'],
    track: { lessons: ['cc-portal', 'money-billing', 'money-tax-markets', 'money-acct'], certificate: 'Order to cash practitioner' },
    terms: ['Order to cash', 'GST', 'Quote'],
  },
  {
    id: 'ibp',
    title: 'Integrated business planning (IBP)',
    short: 'One monthly plan the whole business agrees.',
    status: 'live',
    issue: 711,
    what: 'One monthly plan the whole business agrees: demand, then supply, stock, the decisions and the plan in money. Every stage is in the app: demand, supply, stock targets, the monthly cycle with its sign-off, the plan in money against budget, and the long horizon 24 to 36 months out. Between meetings the Planning desk watches demand, supply and stock and prepares a decision when one leaves its range.',
    framework: 'IBP, the current best practice that extends S&OP',
    why: 'Sales and operations planning (S&OP) balances demand and supply; IBP adds finance and strategy, so the agreed plan is also the budget, and gaps are decided once, by the people who own them.',
    cycle: true,
    stages: [
      { id: 'history', label: 'Sales history', what: 'Sales by SKU, customer and site come in.', route: 'analytics', tab: 'demand', click: ['Demand planning'] },
      { id: 'forecast', label: 'Statistical forecast', what: 'Each series gets a method and a range.', route: 'analytics', tab: 'demand', click: ['Demand planning'] },
      { id: 'consensus', label: 'Consensus', what: 'Sales and marketing change figures, with reasons.', route: 'analytics', tab: 'demand', click: ['Demand planning'] },
      { id: 'final', label: 'Final demand plan', what: 'The plan is finalised and kept as it stood.', route: 'analytics', tab: 'demand', click: ['Demand planning'] },
      { id: 'supply', label: 'Supply plan', what: 'Supplier commitments against the final plan, the gaps and how each is closed.', route: 'analytics', tab: 'supply', click: ['Supply planning'] },
      { id: 'inventory', label: 'Stock targets', what: 'Safety stock, reorder point and target stock by SKU and site; an admin adopts them and the supply plan reads them.', route: 'analytics', tab: 'stockpolicy', click: ['Inventory policy'] },
      { id: 'signoff', label: 'Decide and sign off', what: 'The monthly cycle: owned stages, scenarios, a decision and the named approver\u2019s sign-off.', route: 'analytics', tab: 'ibp', click: ['IBP monthly cycle'] },
      { id: 'money', label: 'Plan in money', what: 'Revenue, cost and margin of the plan against the freight budget, the gap split by volume, mix and rate.', route: 'analytics', tab: 'money', click: ['Plan in money'] },
      { id: 'horizon', label: 'Long horizon', what: '24 to 36 months: volume, weighted new business, renewals at risk, capacity gaps and investments, signed off as a version.', route: 'analytics', tab: 'horizon', click: ['Long horizon'] },
    ],
    roles: ['management'],
    track: { lessons: ['an-ranges', 'an-demand', 'an-supply', 'an-stock-targets', 'an-stock-tiers', 'ibp-monthly-cycle', 'planning-desk', 'an-plan-money', 'an-long-horizon'], certificate: 'IBP practitioner (demand to the long horizon)' },
    terms: ['IBP', 'S&OP', 'Consensus plan', 'Planning desk'],
  },
  {
    id: 'replan',
    title: 'Continuous re-planning',
    short: 'Approved trips, checked again when the facts change.',
    status: 'live',
    what: 'Trips already approved are checked again whenever the facts change (an order moves, weather slows a road), and a better plan is proposed for a person to approve.',
    framework: 'Rolling re-planning with thresholds and human approval',
    why: 'A plan is only as good as the facts it was made from. Re-checking on every change, and proposing only when the gain clears a threshold, catches the improvements without churning the plan.',
    stages: [
      { id: 'plan', label: 'Approved trips', what: 'Trips approved and not yet tendered are watched.', route: 'orders', click: ['Trips'] },
      { id: 'propose', label: 'Proposal', what: 'A better plan is raised when it clears the thresholds.', route: 'orders', click: ['Re-planning'] },
      { id: 'decide', label: 'Approve or turn down', what: 'A person decides; nothing changes alone.', route: 'orders', click: ['Re-planning'] },
    ],
    roles: ['operations'],
    track: { lessons: ['rd-trips', 'rd-replan'], certificate: 'Re-planning practitioner' },
    terms: ['Continuous re-planning', 'Trip'],
  },
  {
    id: 'cost-to-serve',
    title: 'Cost-to-serve',
    short: 'What each client, lane and service level earns.',
    status: 'live',
    issue: 721,
    what: 'What each client, lane, order profile and service level earns: measured contribution, with handling, storage, exceptions and admin time estimated apart.',
    framework: 'Time-driven activity-based costing (TDABC)',
    why: 'Each activity has a time equation and a cost per hour, so small, exception-heavy orders carry the time they really take. Estimated activity cost is never added to measured contribution.',
    stages: [
      { id: 'measure', label: 'Measure contribution', what: 'Revenue less freight, per delivered shipment.', route: 'analytics', click: ['Cost to serve'] },
      { id: 'rates', label: 'Set activity times and rates', what: 'An admin sets the times and rates, with sources.', route: 'analytics', click: ['Cost to serve'] },
      { id: 'whale', label: 'Read the whale curve', what: 'Which clients carry the profit.', route: 'analytics', click: ['Cost to serve'] },
      { id: 'act', label: 'Reprice or change the offer', what: 'What-ifs before anyone talks to a client.', route: 'analytics', click: ['Cost to serve'] },
    ],
    roles: ['finance', 'management'],
    track: { lessons: ['ad-tdabc-rates', 'ad-whale-curve'], certificate: 'Cost-to-serve practitioner' },
    terms: ['TDABC', 'Whale curve'],
  },
  {
    id: 'soe',
    title: 'Sales and operations execution (S&OE)',
    short: 'The week ahead, held against the monthly plan.',
    status: 'live',
    issue: 719,
    what: 'The weekly bridge from the IBP plan to the day: plan against actual by client, lane and site, the gaps that matter, short-term actions with owners, and what goes back into the next monthly cycle.',
    framework: 'S&OE, the weekly companion to IBP',
    why: 'A monthly plan drifts within days. A short weekly review catches the gaps while they can still be closed, and feeds what it learns back into the next plan.',
    stages: [
      { id: 'compare', label: 'Plan against actual', what: 'The week’s share of the IBP plan beside what shipped, by client, lane and site.', route: 'analytics', tab: 'soe', click: ['S&OE weekly'] },
      { id: 'gaps', label: 'Gaps that matter', what: 'Only gaps past the thresholds are flagged; cells planned below five shipments are not judged.', route: 'analytics', tab: 'soe', click: ['S&OE weekly'] },
      { id: 'actions', label: 'Actions with owners', what: 'Each gap gets a short-term action with an owner and a due date.', route: 'analytics', tab: 'soe', click: ['S&OE weekly'] },
      { id: 'carry', label: 'Into the next cycle', what: 'Decisions are logged and carried into the next monthly IBP cycle.', route: 'analytics', tab: 'soe', click: ['S&OE weekly'] },
    ],
    roles: ['operations', 'management'],
    track: { lessons: ['an-soe-bridge', 'an-soe-actions'], certificate: 'S&OE practitioner' },
    terms: ['S&OE'],
  },
  {
    id: 'client-lifecycle',
    title: 'Client lifecycle and governance',
    short: 'A client from proposal to renewal or exit.',
    status: 'live',
    issue: 720,
    what: 'A client from solution design through proposal, contract, implementation and hypercare to running, quarterly reviews, change requests and renewal or exit.',
    framework: 'A 4PL governance model: steering and operational reviews, QBRs and change control',
    why: 'A 4PL is judged on the whole relationship, not one shipment. Fixed review cadences and approved change requests keep the client, the contract and the operation in step.',
    stages: [
      { id: 'design', label: 'Solution design', what: 'Design, proposal and contract, with the design baseline recorded before leaving design.', route: 'analytics', tab: 'lifecycle', click: ['Client lifecycle'] },
      { id: 'implement', label: 'Implement', what: 'Implementation and hypercare, once the go-live checklist is complete.', route: 'analytics', tab: 'lifecycle', click: ['Client lifecycle'] },
      { id: 'run', label: 'Run and review', what: 'Operational, steering and quarterly reviews on their cadence, and change requests decided.', route: 'analytics', tab: 'lifecycle', click: ['Client lifecycle'] },
      { id: 'renew', label: 'Renew or exit', what: 'Renewal from the contract’s notice date, or an exit with a handover pack.', route: 'analytics', tab: 'lifecycle', click: ['Client lifecycle'] },
    ],
    roles: ['management'],
    track: { lessons: ['ad-client-lifecycle', 'ad-client-qbr-health'], certificate: 'Client governance practitioner' },
    terms: ['QBR'],
  },
  {
    id: 'contracts',
    title: 'Contract lifecycle management',
    short: 'Every contract, its dates and what each side owes.',
    status: 'live',
    issue: 722,
    what: 'Client, carrier and warehouse contracts in one register, with renewal and notice dates, obligations on both sides, and missed value flagged.',
    framework: 'Contract lifecycle management (CLM)',
    why: 'Value leaks after signature: rates expire, volume tiers are not applied, indexation is not passed on. A register with dates and obligations catches it before it lapses.',
    stages: [
      { id: 'register', label: 'Register', what: 'Client contracts, rate cards by party and recorded contracts in one register, with versions.', route: 'analytics', tab: 'contracts', click: ['Contracts'] },
      { id: 'obligations', label: 'Track obligations', what: 'What each side owes, with due dates.', route: 'analytics', tab: 'contracts', click: ['Contracts'] },
      { id: 'missed', label: 'Flag missed value', what: 'Volume tiers not applied, indexation not passed on and expired rates, read from the audit detectors.', route: 'analytics', tab: 'contracts', click: ['Contracts'] },
      { id: 'renew', label: 'Renew or exit', what: 'The renewal calendar: notice dates coming, passed or ended.', route: 'analytics', tab: 'contracts', click: ['Contracts'] },
    ],
    roles: ['finance', 'management'],
    track: { lessons: ['ad-contracts-register', 'ad-contracts-missed-value'], certificate: 'Contract lifecycle practitioner' },
    terms: ['Contract lifecycle management'],
  },
  {
    id: 'risk',
    title: 'Risk and resilience',
    short: 'What could go wrong, and the plan for when it does.',
    status: 'live',
    issue: 723,
    what: 'A risk register across suppliers, lanes, carriers, sites and IT, continuity playbooks per scenario, and stress tests of time to recover against time to survive.',
    framework: 'ISO 31000-style risk register and ISO 22301-style continuity, with TTR and TTS stress tests',
    why: 'A node that would run out before it can recover is the one to fix first. Comparing time to recover with time to survive turns a long list of risks into an order of work.',
    stages: [
      { id: 'register', label: 'Register and score', what: 'Each risk with its likelihood, impact, owner and mitigation.', route: 'network', tab: 'risk', click: ['Risk & resilience'] },
      { id: 'playbook', label: 'Write the playbook', what: 'A continuity playbook per scenario, linked to the risks it answers.', route: 'network', tab: 'risk', click: ['Risk & resilience'] },
      { id: 'stress', label: 'Stress-test', what: 'Lose each node in turn and compare time to recover with time to survive.', route: 'network', tab: 'risk', click: ['Risk & resilience'] },
      { id: 'review', label: 'Review', what: 'Each risk reviewed by its date.', route: 'network', tab: 'risk', click: ['Risk & resilience'] },
    ],
    roles: ['management', 'operations'],
    track: { lessons: ['ad-risk-register', 'ad-ttr-tts'], certificate: 'Risk and resilience practitioner' },
    terms: ['Time to recover'],
  },
  {
    id: 'quality',
    title: 'Quality and continuous improvement',
    short: 'Fix the cause, then check it stayed fixed.',
    status: 'live',
    issue: 724,
    what: 'Non-conformances from exceptions, claims, audits and complaints; root cause; corrective and preventive actions with owners; and a later check that the problem did not come back.',
    framework: 'CAPA aligned with ISO 9001, and PDCA for improvement projects',
    why: 'Fixing a problem once is not enough: the effectiveness check asks whether it recurred, so the team learns which fixes work.',
    stages: [
      { id: 'raise', label: 'Raise a non-conformance', what: 'A quality case from an exception, claim, audit or complaint.', route: 'analytics', tab: 'capa', click: ['Quality improvement'] },
      { id: 'cause', label: 'Find the root cause', what: 'Five whys and a fishbone.', route: 'analytics', tab: 'capa', click: ['Quality improvement'] },
      { id: 'act', label: 'Corrective action', what: 'Corrective and preventive actions, each with an owner and a due date.', route: 'analytics', tab: 'capa', click: ['Quality improvement'] },
      { id: 'check', label: 'Check it worked', what: 'Comparable counts before and after, with named evidence.', route: 'analytics', tab: 'capa', click: ['Quality improvement'] },
    ],
    roles: ['operations', 'management'],
    track: { lessons: ['quality-capa-basics'], certificate: 'Quality improvement practitioner' },
    terms: ['CAPA', 'PDCA'],
  },
  {
    id: 'spend',
    title: 'Spend and category management',
    short: 'Where freight money goes, and a strategy for each category.',
    status: 'live',
    issue: 725,
    what: 'Freight spend by category, carrier, lane and client; categories on a Kraljic matrix with a strategy each; a sourcing calendar; and savings negotiated against realised.',
    framework: 'Category management with the Kraljic matrix',
    why: 'Not every category deserves the same effort. Placing each by spend and supply risk says where to tender hard, where to partner and where to simplify.',
    stages: [
      { id: 'spend', label: 'See the spend', what: 'Approved carrier spend grouped into categories.', route: 'analytics', tab: 'spend', click: ['Freight spend'] },
      { id: 'position', label: 'Position categories', what: 'Each category on spend against supply risk, derived or set by a person with a reason.', route: 'analytics', tab: 'spend', click: ['Freight spend'] },
      { id: 'source', label: 'Sourcing calendar', what: 'When each lane should go to tender, from rate-card end dates and lead times.', route: 'analytics', tab: 'spend', click: ['Freight spend'] },
      { id: 'savings', label: 'Negotiated against realised', what: 'The saving agreed at award against the saving the invoices show.', route: 'analytics', tab: 'spend', click: ['Freight spend'] },
    ],
    roles: ['finance'],
    track: { lessons: ['money-kraljic', 'money-savings'], certificate: 'Category management practitioner' },
    terms: ['Kraljic matrix'],
  },
  {
    id: 'decarbonisation',
    title: 'Decarbonisation programme',
    short: 'A carbon target and the steps that reach it.',
    status: 'live',
    issue: 726,
    what: 'Science-based targets with a base year and pathway, levers on a cost curve, and progress against the pathway, measured and estimated kept apart.',
    framework: 'SBTi-style targets and a marginal abatement cost curve',
    why: 'A target is credible only with a pathway and the levers that reach it; ranking levers by cost per tonne says which to pull first.',
    stages: [
      { id: 'target', label: 'Set the target', what: 'A base year, a target year and the cut, for the team or a client.', route: 'analytics', tab: 'co2', click: ['Emissions', 'Decarbonisation programme'] },
      { id: 'levers', label: 'Levers on the cost curve', what: 'Levers ranked by cost per tonne at stated assumptions; the team chooses which to pull.', route: 'analytics', tab: 'co2', click: ['Emissions', 'Decarbonisation programme'] },
      { id: 'progress', label: 'Progress against the pathway', what: 'The trailing year against each series’ own pathway, measured and estimated apart.', route: 'analytics', tab: 'co2', click: ['Emissions', 'Decarbonisation programme'] },
    ],
    roles: ['management'],
    track: { lessons: ['an-decarbon-target', 'an-decarbon-curve'], certificate: 'Decarbonisation practitioner' },
    terms: ['Science-based target', 'Marginal abatement cost curve'],
  },
  {
    id: 'master-data',
    title: 'Master data governance',
    short: 'Owners, approvals and checks for shared records.',
    status: 'live',
    issue: 727,
    what: 'An owner per master domain (places, parties, items, rates, contracts), approvals for changes, duplicate detection and a quality score with its failing rules.',
    framework: 'Data governance with named owners and four-eyes approval',
    why: 'Every planning module trusts this data. A named owner and a second person approving each change keep one wrong record from spreading everywhere.',
    stages: [
      { id: 'own', label: 'Own', what: 'A named owner for each master domain.', route: 'network', tab: 'master', click: ['Master data', 'Governance'] },
      { id: 'validate', label: 'Validate', what: 'Quality scores with their failing rules, and direct master-data writes listed for review.', route: 'network', tab: 'master', click: ['Master data', 'Governance'] },
      { id: 'approve', label: 'Approve changes', what: 'A second person decides each proposed merge or retirement.', route: 'network', tab: 'master', click: ['Master data', 'Governance'] },
      { id: 'merge', label: 'Merge duplicates', what: 'Approved merges fold duplicates under one canonical id, without rewriting history.', route: 'network', tab: 'master', click: ['Master data', 'Governance'] },
    ],
    roles: ['admin'],
    track: { lessons: ['ad-governance-duplicate', 'ad-governance-quality'], certificate: 'Master data steward' },
    terms: ['Four-eyes approval', 'Master data'],
  },
];

export const processById = (id: string) => PROCESSES.find((p) => p.id === id);

/** What is wrong with the process list: for the tests, so a new entry cannot ship broken. */
export function processErrors(defs: ProcessDef[], lessonExists: (id: string) => boolean, termExists: (t: string) => boolean, routes: string[]): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const p of defs) {
    if (ids.has(p.id)) out.push(`${p.id}: id used twice`);
    ids.add(p.id);
    if (!p.what.trim() || !p.framework.trim() || !p.why.trim()) out.push(`${p.id}: says what it is, its framework and why`);
    if (!p.stages.length) out.push(`${p.id}: no stages`);
    if (p.status === 'coming' && !p.issue) out.push(`${p.id}: a coming process names its issue`);
    if (p.status === 'coming' && p.track) out.push(`${p.id}: a coming process has no track yet`);
    if (p.status === 'live' && !p.track?.lessons.length) out.push(`${p.id}: a live process has an Academy track`);
    if (p.status === 'live' && !p.stages.some((s) => !s.coming)) out.push(`${p.id}: a live process has a live stage`);
    const sids = new Set<string>();
    for (const s of p.stages) {
      if (sids.has(s.id)) out.push(`${p.id}, stage ${s.id}: id used twice`);
      sids.add(s.id);
      if (!routes.includes(s.route)) out.push(`${p.id}, stage ${s.id}: no screen ${s.route}`);
      if (p.status === 'coming' && !s.coming) out.push(`${p.id}, stage ${s.id}: a coming process has only coming stages`);
    }
    for (const l of p.track?.lessons ?? []) if (!lessonExists(l)) out.push(`${p.id}: lesson ${l} does not exist`);
    for (const t of p.terms ?? []) if (!termExists(t)) out.push(`${p.id}: term ${t} is not in the glossary`);
  }
  return out;
}

/** The process list in the order that suits a role: its processes first, live before coming. Stable. */
export function orderProcesses(defs: readonly ProcessDef[], role: TourRole | undefined): ProcessDef[] {
  return defs
    .map((p, i) => ({ p, i, r: role && p.roles.includes(role) ? 0 : 1, c: p.status === 'live' ? 0 : 1 }))
    .sort((a, b) => a.c - b.c || a.r - b.r || a.i - b.i)
    .map((x) => x.p);
}

// ---------- certificates ----------

export type ProcessCertEvent = { type: 'PROCESS_CERTIFIED'; processId: string; lessons: string[] };

/** Security-pack family of each ProcessCertEvent event (#487): a new type above does not type-check until it is
 *  mapped here. Feature pull requests edit this map, not `docs/security/pack.md`. */
export const PROCESS_CERT_EVENT_FAMILY: Record<ProcessCertEvent['type'], FamilyId> = {
  PROCESS_CERTIFIED: 'workspace',
};

export interface Certificate {
  processId: string;
  /** when it was earned: the time the event was recorded */
  at: number;
  lessons: string[];
}
/** learner → process → certificate */
export type Certificates = Map<string, Map<string, Certificate>>;

/** A learner's standing on a process track: lessons done, and whether the certificate can be taken. */
export function trackProgress(def: ProcessDef, progress: LessonProgress, learner: string): { done: string[]; of: number; complete: boolean; lastAt?: number } {
  const mine = progress.get(learner);
  const lessons = def.track?.lessons ?? [];
  const done = lessons.filter((l) => mine?.get(l)?.completed);
  const lastAt = done.length ? Math.max(...done.map((l) => mine!.get(l)!.completed!.at)) : undefined;
  return { done, of: lessons.length, complete: lessons.length > 0 && done.length === lessons.length, lastAt };
}

/** The certificate event for `k.record(e, 'lesson', key)`, refused until every lesson of the track is complete. */
export function certify(def: ProcessDef | undefined, progress: LessonProgress, learner: string): { ok: true; e: ProcessCertEvent; key: string } | { ok: false; reason: string } {
  if (!def?.track) return { ok: false, reason: 'This process has no Academy track yet.' };
  const st = trackProgress(def, progress, learner);
  if (!st.complete) return { ok: false, reason: `Complete every lesson of the track first: ${st.done.length} of ${st.of} done.` };
  return { ok: true, e: { type: 'PROCESS_CERTIFIED', processId: def.id, lessons: [...def.track.lessons] }, key: `${learner}:cert:${def.id}` };
}

/**
 * Every learner's certificates, from the log. One counts only when it names at least one lesson, every lesson it
 * names belongs to that process's track, and the learner completed each before the certificate was recorded. The
 * first that counts stands. A certificate names the lessons it covered, so a lesson added to a track later does
 * not take away a certificate already earned.
 */
export function projectCertificates(events: readonly { type: string; recordedAt: number; actor: string }[], defs: readonly ProcessDef[] = PROCESSES, progress?: LessonProgress): Certificates {
  const lessons = progress ?? projectLessons(events);
  const out: Certificates = new Map();
  for (const e0 of events) {
    if (e0.type !== 'PROCESS_CERTIFIED') continue;
    const e = e0 as unknown as ProcessCertEvent & { recordedAt: number; actor: string };
    const def = defs.find((d) => d.id === e.processId);
    if (!def?.track || !Array.isArray(e.lessons) || !e.lessons.length) continue;
    if (!e.lessons.every((l) => def.track!.lessons.includes(l))) continue;
    const mine = lessons.get(e.actor);
    if (!e.lessons.every((l) => (mine?.get(l)?.completed?.at ?? Infinity) <= e.recordedAt)) continue;
    const got = out.get(e.actor) ?? new Map<string, Certificate>();
    out.set(e.actor, got);
    const prev = got.get(def.id);
    if (!prev || e.recordedAt < prev.at) got.set(def.id, { processId: def.id, at: e.recordedAt, lessons: [...e.lessons] });
  }
  return out;
}
