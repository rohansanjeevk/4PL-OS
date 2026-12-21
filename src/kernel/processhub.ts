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

/** Master data governance (#727), the first card. Health is filled in by the caller from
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
