// Processes hub cards (#728): one card per end-to-end process, contributed by the module that builds
// the process, in that module's own pull request (owner's rule, 22 Dec). The hub screen itself is
// #728; until it lands, cards render on the process map (Analytics → Process map) so a finished
// module is visible as a process, with its stages, live health and Academy track, from the day it
// merges. A card is data, not a screen: `health` is worked out by the module from the events.
export interface ProcessCard {
  id: string;
  /** the module issue that built the process */
  issue: number;
  title: string;
  /** the framework it follows, and why that one, in plain words */
  framework: string;
  what: string;
  stages: string[];
  /** where the process is worked: a top-level route, and the tabs to click there */
  route: string;
  click?: string[];
  /** the Academy track that teaches it */
  academyTrack: string;
  /** live status from the events, e.g. "2 proposals waiting, parties score 82" */
  health: string;
  /** true when something needs a person now (overdue stage, open decision, failing rule) */
  attention: boolean;
}

/** The tab each card's button opens, by its id in `APP_TABS` (kernel/paths.ts); a further label in `click` is a tab inside it.
 *  A card whose screen has one view needs none. */
export const CARD_TAB: Record<string, string | undefined> = {
  'ibp-monthly-cycle': 'ibp',
  'quality-capa': 'capa',
  'master-data-governance': 'master',
  'cost-to-serve-tdabc': 'serve',
  'supply-planning': 'supply',
  'decarbonisation-programme': 'co2',
  'spend-category-management': 'spend',
  'contract-lifecycle': 'contracts',
  'risk-resilience': 'risk',
  'soe-weekly-bridge': 'soe',
  'inventory-optimisation': 'stockpolicy',
  'client-lifecycle': 'lifecycle',
  'warehouse-for-customers': 'storage',
  'duty-financing': 'pay',
  'backhaul-matching': 'orders',
  'when-to-leave': 'orders',
  'street-turn-matching': 'orders',
  'oversize-readiness': 'orders',
  'client-credit-exposure': 'billing',
  'returnable-packaging': 'stock',
};

/** Master data governance (#727). Health is filled in by the caller from
 *  `projectMasterGovernance` + `qualityScores` (kernel/masterdata.ts). */
export function masterDataCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'master-data-governance',
    issue: 727,
    title: 'Master data governance',
    framework: 'Data governance with a named owner per domain and four-eyes approval: the person who proposes a change cannot approve it, because every planning module trusts this data.',
    what: 'Places, parties, items, rates and contracts each have an owner, validation rules and a quality score. Duplicates are detected and merged through an approval, under one canonical id, without rewriting history.',
    stages: ['Own', 'Validate', 'Detect duplicates', 'Propose', 'Approve', 'Merge under the canonical id'],
    route: 'network',
    click: ['Master data', 'Governance'],
    academyTrack: 'admin',
    health,
    attention,
  };
}

/** Cost-to-serve by TDABC (#721). Health is filled in by the caller from `projectTdabc`
 *  (kernel/costserve.ts): whether an admin has set the activity times and rates yet. */
export function costServeCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'cost-to-serve-tdabc',
    issue: 721,
    title: 'Cost-to-serve (TDABC)',
    framework: 'Time-driven activity-based costing: each activity has a time equation and a cost per hour, so small, exception-heavy orders carry the time they really take. Estimated activity cost is never added to measured contribution.',
    what: 'What each client, lane, product, order profile and service level earns: measured revenue, freight and contribution, with handling, storage, picking, exceptions, claims and admin time estimated apart. A whale curve shows which clients carry the profit, and what-ifs test a minimum order, delivery frequency and service level.',
    stages: ['Measure contribution', 'Set activity times and rates', 'Cost per order by profile', 'Read the whale curve', 'Reprice or change the offer'],
    route: 'analytics',
    click: ['Cost to serve'],
    academyTrack: 'admin',
    health,
    attention,
  };
}

/** Supply planning with supplier collaboration (#713, IBP part 2). Health is filled in by the caller from
 *  `projectSupplyPlan` (kernel/supplyplan.ts): sources on record, supplier replies, proposals and options chosen. */
export function supplyPlanCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'supply-planning',
    issue: 713,
    title: 'Supply planning (IBP part 2)',
    framework: 'Integrated business planning: the agreed demand plan is checked against what suppliers, docks and carrier space can do, period by period, and every shortfall goes to a person with costed options. Supplier collaboration replaces the older CPFR exchange: suppliers confirm or propose changes to what is asked of them. Option costs are estimates with their assumptions, never added to measured figures.',
    what: 'What must arrive at and leave each site to meet the demand plan, without limits and within capacity, the gaps with their size, range and cause, options to close each one (spot capacity, another site, building ahead, a later date) and the commitments asked of each supplier with their replies.',
    stages: ['Agree the demand plan', 'Record supply sources', 'Read the constrained plan', 'Choose how to close each gap', 'Ask suppliers and record their replies'],
    route: 'analytics',
    click: ['Supply planning'],
    academyTrack: 'analytics-planning',
    health,
    attention,
  };
}

/** Spend and category management (#725). Health is filled in by the caller from `categoryRows` +
 *  `sourcingCalendar` + `tenderSavings` (kernel/category.ts). */
export function categoryCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'spend-category-management',
    issue: 725,
    title: 'Spend and category management',
    framework: 'Category management with the Kraljic matrix: each category is positioned on spend against supply risk, and the quadrant sets the strategy — partner where both are high, use volume where supply is plentiful, secure supply where a small category can stop a shipment, automate the rest.',
    what: 'Approved freight spend by category, carrier, lane and client; a Kraljic view with derived risk a person can override with a reason; a sourcing calendar of which lanes to tender when; and negotiated savings checked against what invoices actually realised, kept apart from recoveries.',
    stages: ['See the spend', 'Position each category', 'Set the strategy', 'Tender on the calendar', 'Check realised against negotiated'],
    route: 'analytics',
    click: ['Freight spend'],
    academyTrack: 'money',
    health,
    attention,
  };
}

/** Contract lifecycle management (#722). Health is filled in by the caller from
 *  `contractRegister` + `missedValue` (kernel/contractlife.ts). */
export function contractLifeCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'contract-lifecycle',
    issue: 722,
    title: 'Contract lifecycle management',
    framework: 'Contract lifecycle management with one register and a notice calendar: renewals and obligations are tracked before they lapse, and missed value is flagged from the same detectors that feed recovery, counted once.',
    what: 'Client, carrier and warehouse contracts in one register with parties, terms, rates, SLAs, indexation, renewal and notice dates, versions and change history. Obligations on both sides are tracked, and expired rates, missed volume tiers and indexation not passed on are flagged with evidence.',
    stages: ['Register', 'Track obligations', 'Watch notice dates', 'Flag missed value', 'Renew or exit'],
    route: 'analytics',
    click: ['Contracts'],
    academyTrack: 'admin',
    health,
    attention,
  };
}

/** Risk and resilience (#723). Health is filled in by the caller from `projectRisk` +
 *  `registerFlags` (kernel/risk.ts). */
export function riskResilienceCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'risk-resilience',
    issue: 723,
    title: 'Risk and resilience',
    framework: 'ISO 31000-style risk register and ISO 22301-style continuity playbooks, with time-to-recover against time-to-survive stress tests: a node that runs out before it recovers is the one to fix first.',
    what: 'Risks across suppliers, lanes, carriers, sites and IT, each with likelihood, impact, owner, mitigation and review date; a playbook per scenario with trigger and steps; and stress tests (lose a port for two weeks) listing nodes at risk with TTR, TTS and their linked playbooks.',
    stages: ['Register the risk', 'Score and own it', 'Write the playbook', 'Stress-test TTR against TTS', 'Review on schedule'],
    route: 'network',
    click: ['Risk & resilience'],
    academyTrack: 'admin',
    health,
    attention,
  };
}

/** Client lifecycle and governance (#720). Health is filled in by the caller from
 *  `clientLifeViews` (kernel/clientlife.ts): stages, overdue governance, waiting changes. */
export function clientLifeCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'client-lifecycle',
    issue: 720,
    title: 'Client lifecycle and governance',
    framework: 'Client lifecycle management with stage gates and a governance cadence: design, proposal, contract, implementation with a go-live checklist and hypercare, run, quarterly business reviews, renewal or exit — each stage, review, decision and change an event, so health has named drivers.',
    what: 'Every client moves design to run through recorded stages with a design baseline and go-live checklist. Steering, operational and QBR cadences flag overdue reviews, KPI/SLA service is reviewed against the contract, change requests carry impact and approval, improvement commitments are tracked to delivery, and the QBR and exit handover packs are assembled from the contract review, value report, carrier reviews and security pack.',
    stages: ['Solution design', 'Proposal and tender', 'Contract', 'Implementation', 'Hypercare', 'Run', 'QBRs', 'Renewal or exit'],
    route: 'analytics',
    click: ['Client lifecycle'],
    academyTrack: 'admin',
    health,
    attention,
  };
}

/** Backhaul matching (#2306). Health is filled in by the caller from `backhaulMatches`
 *  (kernel/backhaul.ts): suggestions waiting on the Orders screen now. */
export function backhaulCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'backhaul-matching',
    issue: 2306,
    title: 'Backhaul matching',
    framework: 'Return-load matching: a road truck arriving at a place is paired with a waiting order leaving that place, so the truck need not return empty. A match is a suggestion for a person, never a booking or a tender: whether the truck is free after delivery, fits the goods and is willing is not in the log and the carrier has to confirm it. Empty km avoided is an estimate from place distance, never added to measured figures.',
    what: 'On the Orders screen, arriving trucks beside the waiting orders they could take home: carrier, arrival place and time, wait, time in hand at departure (not a delivery promise), loaded km and empty km avoided as estimates. Return-home matches first, one suggestion per order and per arriving leg, pooled orders left out. Nothing is recorded, tendered, booked or contacted.',
    stages: ['See the suggestions', 'Check the wait and time in hand', 'Ask the carrier to confirm', 'Plan the order the usual way'],
    route: 'orders',
    click: ['Orders'],
    academyTrack: 'road',
    health,
    attention,
  };
}

/** When to leave (#2310). Health is filled in by the caller from `departureAdvice`
 *  (kernel/departure.ts): waiting orders advised on the Orders screen now. */
export function departureCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'when-to-leave',
    issue: 2310,
    title: 'When to leave',
    framework: 'Departure-time advice: departure times for a waiting road order are tried against the road-time estimate — driving, rest stops, an optional night rest, and waiting at a city edge for its no-entry hours — so nobody leaves early only to sit and wait. Advice for a person, never a plan or a dispatch: whether a carrier has a truck free, fits the goods and is willing is not in the log and the carrier has to confirm it. Every time is an estimate with its assumptions, never added to measured figures.',
    what: 'On the Orders screen, the latest departure that still arrives by the required date, where leaving later arrives at the same time, and plainly where no departure arrives in time. The six with the least time in hand, of the 50 soonest-required waiting orders advised. Nothing is planned, dispatched, booked, tendered or contacted.',
    stages: ['See the leave-by times', 'Check the assumptions', 'Ask the carrier to confirm', 'Plan the order the usual way'],
    route: 'orders',
    click: ['Orders'],
    academyTrack: 'road',
    health,
    attention,
  };
}

/** Street-turn matching (#2314). Health is filled in by the caller from `streetTurnMatches`
 *  (kernel/streetturn.ts): suggestions waiting on the Orders screen now. */
export function streetTurnCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'street-turn-matching',
    issue: 2314,
    title: 'Street-turn matching',
    framework: 'Container reuse: an import container arriving at a place is paired with a waiting export order starting there, so the empty need not return to a depot and another empty be released. A real street turn happens where the import is unloaded, and the shipping line must approve reusing its container: a match is a suggestion for a person, never a booking, and whether the box is empty, clean, undamaged and cleared is not in the log. Empty moves avoided are counted, not measured.',
    what: 'On the Orders screen, arriving containers beside the waiting exports they could carry: box type, arriving line, place and time, goods ready, box wait, time in hand against the required date (not a promise), and counted empty moves avoided. Shortest wait first, one suggestion per shipment and per order, pooled orders left out. Nothing is recorded, tendered, booked or contacted.',
    stages: ['See the suggestions', 'Check the wait and time in hand', 'Ask the line to approve', 'Plan the export the usual way'],
    route: 'orders',
    click: ['Orders'],
    academyTrack: 'ocean-air',
    health,
    attention,
  };
}

/** Oversize readiness (#2321). Health is filled in by the caller from `oversizeChecks`
 *  (kernel/oversize.ts) over the waiting orders and the product master. */
export function oversizeCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'oversize-readiness',
    issue: 2321,
    title: 'Oversize readiness',
    framework: 'Equipment and permit readiness: a waiting order whose planned mode is road is checked, piece by known piece, against the standard truck the load builder would book, so a package too long, wide, tall or heavy is flagged before it is tendered as an ordinary load. A flag is a suggestion for a person, never a booking: it grants no permit and approves no route, and the carrier and the relevant authorities have to confirm vehicle, route, permits and escort. A guessed package size is listed as not checked and never guessed into a flag.',
    what: 'On the Orders screen, flagged road orders beside the waiting list: the largest known package, its known size, and what breaks the envelope, with a piece allowed to turn on the floor first. Orders with a guessed package size are listed as not checked — collapsed by default when most waiting road orders are unchecked — so no flag beside an unchecked item does not show the order fits. Nothing is recorded, tendered, booked or contacted.',
    stages: ['See the flags', 'Check the known size', 'Confirm vehicle, route and permits', 'Plan the load the usual way'],
    route: 'orders',
    click: ['Orders'],
    academyTrack: 'road',
    health,
    attention,
  };
}

/** Client credit exposure (#2332). Health is filled in by the caller from `creditExposure`
 *  (kernel/creditexposure.ts): clients over, near or not checked on Client billing now. */
export function creditExposureCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'client-credit-exposure',
    issue: 2332,
    title: 'Client credit exposure',
    framework: 'Credit management beside billing: what each client owes on approved invoices, on draft invoices and on delivered work not yet billed, each part named, set against a credit limit an admin set in the client’s contract terms, so a person can see who is over or near their limit before more work is taken on. Internal advice only, never a hold or a block: nothing is held, blocked, billed or contacted, and limits, exposure and headroom never reach a client, the portal or any client export. A limit is never guessed or read from a contract; no limit on record means not checked.',
    what: 'On Client billing, each client’s owed (overdue named apart), draft and delivered-unbilled amounts against the limit on record, with headroom and over, near (four fifths or more used), within or not checked state, needing attention first. Only an admin may set the limit, on the contract form; a client with no limit on record is listed as not checked, so no flag beside them does not show they are within any limit.',
    stages: ['See who is over or near', 'Check the named parts', 'Chase, bill or reset the limit', 'Decide on more work'],
    route: 'audit',
    click: ['Client billing'],
    academyTrack: 'money',
    health,
    attention,
  };
}

/** Recall trace (#2339). Health is filled in by the caller from `recordedLots`
 *  (kernel/recalltrace.ts): recorded SKU lots that can be traced on the Tower now. */
export function recallTraceCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'recall-trace',
    issue: 2339,
    title: 'Recall trace',
    framework: 'Lot traceability beside stock at risk: one recorded SKU lot is searched across orders and shipments so a person can see what a recall would touch before deciding anything. A read-only trace for a person, never a recall: nothing is held, recalled or contacted, and what to hold, return or tell a client is a person’s decision. A lot is never guessed from dates or SKUs; same-SKU lines whose lot was not recorded are listed as cannot rule out, because unknown is not cleared. The export is internal only, never a client document.',
    what: 'On the Tower under Stock at risk, search by SKU and lot — only SKU lots actually on record are offered — and read confirmed lines beside cannot-rule-out lines with equal prominence, split by waiting, in transit, delivered and cancelled, with clients, destinations, other-lot lines and unreadable quantities named apart. Nothing is held, recalled or contacted.',
    stages: ['Search the SKU and lot', 'Read confirmed beside cannot rule out', 'Decide what to hold or tell', 'Keep the export internal'],
    route: 'tower',
    click: ['Stock at risk'],
    academyTrack: 'tower',
    health,
    attention,
  };
}

/** Connection watch (#2343). Health is filled in by the caller from `connectionWatch`
 *  (kernel/connectionwatch.ts): hand-overs still to come on the Shipments screen now. */
export function connectionWatchCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'connection-watch',
    issue: 2343,
    title: 'Connection watch',
    framework: 'Leg-to-leg connection watching beside shipments in flight: every hand-over between two legs still to come, tightest first, so a connection that will be missed is seen before it happens. Advice only for a person: nothing is rebooked, tendered, booked or contacted, and whether to rebook the next leg or expedite the inbound one is a person’s decision. Each time is labelled actual, estimate or plan, planned slack stands beside current slack, and under 12 hours is called tight as a stated assumption, not a carrier’s minimum connect time, which is not in the log.',
    what: 'Above the Shipments list, read the tightest hand-overs first: inbound arrival, outbound departure, slack and planned slack, each opening its shipment. Different-place hand-overs and unreadable times are counted apart and never judged, because the transfer between places is not recorded. Nothing is rebooked or contacted.',
    stages: ['Read the tightest hand-overs', 'Check each time by its label', 'Decide whether to rebook or expedite', 'Leave different-place hand-overs unjudged'],
    route: 'shipments',
    click: ['Connection watch'],
    academyTrack: 'tower',
    health,
    attention,
  };
}

/** Returnable packaging balance (#2347). Health is filled in by the caller from
 *  `packagingBalances` (kernel/packaging.ts): units still out and holders now. */
export function packagingCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'returnable-packaging',
    issue: 2347,
    title: 'Returnable packaging',
    framework: 'Packaging pooling beside stock by site: pallets, crates and totes a person records as sent out and returned are balanced by holder and kind, oldest outstanding first, so who is holding returnable packaging — and for how long — is seen before it is lost. Advice only for a person: nothing is charged, invoiced or contacted, and whether to chase a holder or charge for lost packaging is a person’s decision. A balance rests on recorded movements alone, never inferred from pieces counted, package sizes or shipment weights.',
    what: 'Below the Stock by site list, a collapsed panel records each movement — kind, went out or came back, how many, who holds it, optional shipment reference — and shows balances still out with the age of the oldest lot not yet returned. Returns beyond what went out are counted apart as unmatched, never netted into a negative balance; unreadable movements are counted apart; a holder with no movement recorded is not checked, not zero held.',
    stages: ['Record packaging out', 'Read balances oldest first', 'Record what comes back', 'Decide whether to chase or charge'],
    route: 'orders',
    click: ['Stock by site'],
    academyTrack: 'road',
    health,
    attention,
  };
}
