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
