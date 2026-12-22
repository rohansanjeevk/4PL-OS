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
