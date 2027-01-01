// Risk and resilience (#723): a risk register, continuity playbooks, and time-to-recover /
// time-to-survive stress tests. Bounded slice, honestly: the register and playbooks are recorded by
// people as events; the stress test here is arithmetic on stated assumptions plus counted exposure
// (shipments through a node, stock cover at a site). Beside it, kernel/stress.ts `twinTtrTts` (#751)
// runs the same loss through the twin’s simulated futures for site and carrier nodes, labelled
// simulated with its range; supplier
// risk beyond tier 1 (kernel/suppliers.ts) and the radar keep feeding what they already feed.
//
// Register (ISO 31000 style): each risk names its scope (supplier, lane, carrier, site, IT), subject,
// likelihood and impact on 1–5 scales, an owner, the mitigation in place, and a review date. Score is
// likelihood × impact; the band follows the usual 5×5 matrix.
//
// Playbooks (ISO 22301 style): per scenario, the trigger that starts it, the steps in order, and an
// owner. A playbook links to register entries by id, and to a stress-test node by scope and subject.
//
// Stress test (TTR/TTS, the resilience literature's pair): lose a node for a stated number of days.
//   TTR  time to recover: the shock's duration plus the ramp back to normal flow after it ends
//   TTS  time to survive: how long the node can keep serving without the lost supply — stock cover
//        where stock is counted, an entered assumption where it is not, and labelled as such
// A node where TTR exceeds TTS runs out before it recovers; the shortfall is the gap in days. Every
// TTR/TTS figure here is an assumption or a cover estimate, never a measured fact, and the screen
// says so. Nothing is contacted, ordered or sent from here.
import type { KernelEvent, ShipmentState } from './types';
import type { FamilyId } from './eventfamily';
import type { Position } from './inventory';
import type { RadarState } from './radar';
import type { SupplyMap } from './suppliers';
import type { CarrierScore } from './carrierscore';

const D = 864e5;
export const RISK_SCOPES = ['supplier', 'lane', 'carrier', 'site', 'it'] as const;
export type RiskScope = (typeof RISK_SCOPES)[number];
export const RISK_SCOPE_LABEL: Record<RiskScope, string> = {
  supplier: 'Supplier', lane: 'Lane', carrier: 'Carrier', site: 'Site', it: 'IT',
};

export interface RiskEntry {
  id: string;
  scope: RiskScope;
  /** the supplier, lane, carrier, site or system the risk sits on, in words or by id */
  subject: string;
  title: string;
  likelihood: number; // 1..5
  impact: number; // 1..5
  owner: string;
  mitigation: string;
  reviewAt?: number;
  status: 'open' | 'mitigating' | 'closed';
  simulated?: boolean;
}

export interface Playbook {
  id: string;
  /** the scenario it answers, e.g. "Lose a port for two weeks" */
  scenario: string;
  title: string;
  trigger: string;
  steps: string[];
  owner: string;
  /** register entries this playbook answers */
  riskIds: string[];
  /** stress-test nodes it covers, as `${scope}:${subject}` */
  nodes: string[];
  simulated?: boolean;
}

export type RiskEvent =
  | { type: 'RISK_ENTRY_SET'; entry: RiskEntry | null; entryId?: string }
  | { type: 'RISK_PLAYBOOK_SET'; playbook: Playbook | null; playbookId?: string };

export const RISK_EVENT_FAMILY: Record<RiskEvent['type'], FamilyId> = {
  RISK_ENTRY_SET: 'radar',
  RISK_PLAYBOOK_SET: 'radar',
};

const text = (s: unknown, max: number) => typeof s === 'string' && s.trim().length > 0 && s.trim().length <= max;
const scale = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 5;
export function riskEntryErrors(r: Partial<RiskEntry>): string[] {
  const e: string[] = [];
  if (!text(r.id, 80)) e.push('The risk needs an id.');
  if (!r.scope || !RISK_SCOPES.includes(r.scope)) e.push('Say whether this is a supplier, lane, carrier, site or IT risk.');
  if (!text(r.subject, 120)) e.push('Name what the risk sits on.');
  if (!text(r.title, 200)) e.push('Give the risk a title.');
  if (!scale(r.likelihood)) e.push('Likelihood is 1 to 5.');
  if (!scale(r.impact)) e.push('Impact is 1 to 5.');
  if (!text(r.owner, 120)) e.push('Name an owner.');
  if (!text(r.mitigation, 500)) e.push('Say what mitigation is in place, even if it is "none yet".');
  if (r.reviewAt != null && !(typeof r.reviewAt === 'number' && Number.isFinite(r.reviewAt) && r.reviewAt > 0)) e.push('The review date is not a real date.');
  if (!r.status || !['open', 'mitigating', 'closed'].includes(r.status)) e.push('Say whether the risk is open, being mitigated, or closed.');
  return e;
}
export function playbookErrors(p: Partial<Playbook>): string[] {
  const e: string[] = [];
  if (!text(p.id, 80)) e.push('The playbook needs an id.');
  if (!text(p.scenario, 200)) e.push('Name the scenario it answers.');
  if (!text(p.title, 200)) e.push('Give the playbook a title.');
  if (!text(p.trigger, 500)) e.push('Say what triggers it.');
  if (!Array.isArray(p.steps) || !p.steps.length || p.steps.some((s) => !text(s, 500))) e.push('List the steps in order, one per line.');
  if (!text(p.owner, 120)) e.push('Name an owner.');
  return e;
}

export const riskScore = (r: Pick<RiskEntry, 'likelihood' | 'impact'>) => r.likelihood * r.impact;
export type RiskBand = 'low' | 'medium' | 'high' | 'extreme';
export const riskBand = (score: number): RiskBand => (score >= 15 ? 'extreme' : score >= 10 ? 'high' : score >= 5 ? 'medium' : 'low');

export interface RiskState {
  entries: RiskEntry[];
  playbooks: Playbook[];
}
export function projectRisk(events: KernelEvent[]): RiskState {
  const entries = new Map<string, RiskEntry>();
  const playbooks = new Map<string, Playbook>();
  for (const e of events) {
    if (e.type === 'RISK_ENTRY_SET') {
      const x = e as Extract<KernelEvent, { type: 'RISK_ENTRY_SET' }>;
      if (x.entry && !riskEntryErrors(x.entry).length) entries.set(x.entry.id, x.entry);
      else if (!x.entry && x.entryId) entries.delete(x.entryId);
    } else if (e.type === 'RISK_PLAYBOOK_SET') {
      const x = e as Extract<KernelEvent, { type: 'RISK_PLAYBOOK_SET' }>;
      if (x.playbook && !playbookErrors(x.playbook).length) playbooks.set(x.playbook.id, x.playbook);
      else if (!x.playbook && x.playbookId) playbooks.delete(x.playbookId);
    }
  }
  return {
    entries: [...entries.values()].sort((a, b) => riskScore(b) - riskScore(a) || a.title.localeCompare(b.title)),
    playbooks: [...playbooks.values()].sort((a, b) => a.scenario.localeCompare(b.scenario)),
  };
}

/** The queues the Risk register can be filtered to (#1908). Needs attention is an open
 *  high or extreme risk, or one whose review is overdue; high with no playbook is the
 *  narrower uncovered queue the summary already counts. Closed risks appear only in all.
 *  Filtering changes only what is shown; it never changes a risk, playbook or review. */
export type RiskQueue = 'attention' | 'high' | 'overdue' | 'uncovered' | 'open' | 'all';
export function filterRiskEntries<T extends Pick<RiskEntry, 'id' | 'impact' | 'likelihood' | 'reviewAt' | 'status'>>(
  entries: readonly T[],
  playbooks: readonly Pick<Playbook, 'riskIds'>[],
  queue: RiskQueue,
  now: number,
): T[] {
  if (queue === 'all') return [...entries];
  const covered = new Set(playbooks.flatMap((p) => p.riskIds));
  return entries.filter((r) => {
    if (r.status === 'closed') return false;
    if (queue === 'open') return true;
    const high = riskScore(r) >= 10;
    const overdue = r.reviewAt != null && r.reviewAt < now;
    if (queue === 'attention') return high || overdue;
    if (queue === 'high') return high;
    if (queue === 'overdue') return overdue;
    return high && !covered.has(r.id);
  });
}

export interface RegisterFlags {
  overdueReviews: RiskEntry[];
  /** high or extreme risks with no playbook answering them */
  uncovered: RiskEntry[];
  byBand: Record<RiskBand, number>;
}
export function registerFlags(state: RiskState, now: number): RegisterFlags {
  const open = filterRiskEntries(state.entries, state.playbooks, 'open', now);
  const byBand: Record<RiskBand, number> = { low: 0, medium: 0, high: 0, extreme: 0 };
  for (const r of open) byBand[riskBand(riskScore(r))]++;
  return {
    overdueReviews: filterRiskEntries(state.entries, state.playbooks, 'overdue', now),
    uncovered: filterRiskEntries(state.entries, state.playbooks, 'uncovered', now),
    byBand,
  };
}

// ---- TTR / TTS stress test ----

export interface ResilienceNode {
  /** `${scope}:${subject}` — the same key a playbook's `nodes` uses */
  key: string;
  scope: RiskScope;
  subject: string;
  /** shipments in flight through this node now, counted */
  shipments: number;
  clients: number;
  /** days the node can keep serving without the lost supply; null where nothing is counted */
  coverDays: number | null;
  coverBasis: 'stock cover' | 'assumption';
}

export interface StressAssumptions {
  /** days the node is lost */
  shockDays: number;
  /** days after the shock ends to get back to normal flow */
  recoveryDays: number;
  /** TTS where no stock cover is counted: an entered assumption, in days */
  assumedCoverDays: number;
}

export interface NodeResult {
  node: ResilienceNode;
  ttrDays: number;
  ttsDays: number;
  /** days the node runs out before it recovers; 0 where it survives */
  shortfallDays: number;
  atRisk: boolean;
  playbooks: Playbook[];
  risks: RiskEntry[];
}

/** Lose every listed node for the shock, one at a time, and compare recovery with survival.
 *  Worst shortfall first, then most shipments exposed. */
export function resilienceStress(nodes: ResilienceNode[], state: RiskState, a: StressAssumptions): NodeResult[] {
  const shock = Math.max(0, a.shockDays);
  const ttr = shock + Math.max(0, a.recoveryDays);
  return nodes
    .map((node) => {
      const tts = node.coverDays ?? Math.max(0, a.assumedCoverDays);
      const shortfall = Math.max(0, ttr - tts);
      return {
        node,
        ttrDays: ttr,
        ttsDays: tts,
        shortfallDays: shortfall,
        atRisk: shortfall > 0,
        playbooks: state.playbooks.filter((p) => p.nodes.includes(node.key)),
        risks: state.entries.filter((r) => r.status !== 'closed' && `${r.scope}:${r.subject}` === node.key),
      };
    })
    .sort((x, y) => y.shortfallDays - x.shortfallDays || y.node.shipments - x.node.shipments);
}

/** Nodes worth stress-testing, counted from the shipments in flight and the stock positions:
 *  ports and sites shipments pass through, carriers carrying them, lanes they run on, and sites
 *  holding counted stock (their cover is the lowest counted position's cover, the first to run out). */
export function resilienceNodes(ships: Iterable<ShipmentState>, positions: readonly Position[] = []): ResilienceNode[] {
  const m = new Map<string, { scope: RiskScope; subject: string; ships: Set<string>; clients: Set<string> }>();
  const add = (scope: RiskScope, subject: string, s: ShipmentState) => {
    const key = `${scope}:${subject}`;
    const n = m.get(key) ?? { scope, subject, ships: new Set<string>(), clients: new Set<string>() };
    n.ships.add(s.id); n.clients.add(s.plan.clientId);
    m.set(key, n);
  };
  for (const s of ships) {
    if (s.actualDelivery) continue;
    add('lane', `${s.plan.origin}→${s.plan.destination}`, s);
    for (const l of s.legs) {
      if (l.partyId) add('carrier', l.partyId, s);
      add('site', l.from, s);
      add('site', l.to, s);
    }
  }
  const cover = new Map<string, number>();
  for (const p of positions) {
    if (p.coverD == null) continue;
    const cur = cover.get(p.site);
    if (cur == null || p.coverD < cur) cover.set(p.site, p.coverD);
  }
  for (const [site] of cover) {
    const key = `site:${site}`;
    if (!m.has(key)) m.set(key, { scope: 'site', subject: site, ships: new Set(), clients: new Set() });
  }
  return [...m.entries()]
    .map(([key, n]) => ({
      key, scope: n.scope, subject: n.subject,
      shipments: n.ships.size, clients: n.clients.size,
      coverDays: n.scope === 'site' && cover.has(n.subject) ? cover.get(n.subject)! : null,
      coverBasis: (n.scope === 'site' && cover.has(n.subject) ? 'stock cover' : 'assumption') as ResilienceNode['coverBasis'],
    }))
    .sort((a, b) => b.shipments - a.shipments);
}

/** Practice register + playbook for the sandbox, marked simulated, so the screen shows its shape
 *  before a team writes its own. The port playbook is the issue's example: lose a port for two weeks. */
export function practiceRisk(now: number): RiskEvent[] {
  const entry: RiskEntry = {
    id: 'practice-port-closure', scope: 'site', subject: 'INNSA',
    title: 'Nhava Sheva closed for two weeks (strike, weather or casualty)',
    likelihood: 3, impact: 5, owner: 'Head of ocean freight',
    mitigation: 'Alternate discharge at Mundra agreed in principle; two weeks of buffer stock for the top five SKUs.',
    reviewAt: now + 30 * D, status: 'mitigating', simulated: true,
  };
  const it: RiskEntry = {
    id: 'practice-it-outage', scope: 'it', subject: 'Carrier EDI and tracking feeds',
    title: 'Tracking feeds down for a week; milestones go stale',
    likelihood: 4, impact: 3, owner: 'Platform lead',
    mitigation: 'Manual milestone entry and the plain-text status reader; clients told figures are estimated.',
    reviewAt: now - D, status: 'open', simulated: true,
  };
  const playbook: Playbook = {
    id: 'practice-lose-a-port', scenario: 'Lose a port for two weeks',
    title: 'Divert, buffer, tell clients early',
    trigger: 'Port authority or carrier notice that discharge stops for more than 48 hours.',
    steps: [
      'List every shipment due through the port in the next 21 days and its client promise date.',
      'Divert vessels not yet berthed to the alternate port; confirm berth windows in writing.',
      'Release buffer stock for the top SKUs and pause non-urgent replenishment into the closed port.',
      'Tell affected clients what changes and what does not, before the first missed promise.',
      'Daily stand-up until discharge resumes; log every decision against this playbook.',
    ],
    owner: 'Head of ocean freight',
    riskIds: [entry.id],
    nodes: ['site:INNSA'],
    simulated: true,
  };
  return [
    { type: 'RISK_ENTRY_SET', entry },
    { type: 'RISK_ENTRY_SET', entry: it },
    { type: 'RISK_PLAYBOOK_SET', playbook },
  ];
}

// ---- Suggested register entries (#751) ----
//
// The register is written by people. These are suggestions for a person to look at and, if they agree,
// put on the register themselves: nothing here writes an event. Three sources, each stated in the reason:
//   radar      an incident the disruption radar has raised now (a place or a carrier), with the tracked
//              shipments heading into it
//   supplier   a single source in a client's supplier map: a supplier fed by only one sub-supplier
//   carrier    a carrier whose on-time rate on the scorecard is clearly low: the top of its range is
//              under 80% over at least five shipments
// Likelihood and impact are a starting point on stated rules, for the person to change before adding:
//   radar      likelihood 4 for a high or critical incident (it is happening), else 3; impact from the
//              tracked shipments heading into it (10 or more 4, 3 or more 3, else 2), one more if a
//              premium client is among them
//   supplier   likelihood 2, impact 4 (one supplier stopping stops what depends on it)
//   carrier    likelihood 4 if the top of the on-time range is under 60%, else 3; impact from the
//              shipments that carrier carries in flight now (10 or more 4, 3 or more 3, else 2)
// A subject already on the register, open or being mitigated, is not suggested again.

export type SuggestionSource = 'radar' | 'supplier' | 'carrier';
export const SUGGESTION_SOURCE_LABEL: Record<SuggestionSource, string> = {
  radar: 'Disruption radar', supplier: 'Supplier map', carrier: 'Carrier scorecard',
};
export interface RiskSuggestion {
  /** deterministic: the same evidence suggests the same id */
  id: string;
  source: SuggestionSource;
  scope: RiskScope;
  subject: string;
  title: string;
  likelihood: number;
  impact: number;
  /** why it is suggested, in plain words, with the counts it rests on */
  reason: string;
}
export const ON_TIME_FLOOR = 80;
const MIN_SCORED = 5;
const clamp5 = (n: number) => Math.max(1, Math.min(5, Math.round(n)));
const byCount = (n: number) => (n >= 10 ? 4 : n >= 3 ? 3 : 2);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

export function suggestRisks(inp: {
  state: RiskState;
  radar?: RadarState | null;
  supply?: Pick<SupplyMap, 'nodes' | 'links'>;
  scores?: readonly CarrierScore[];
  nodes?: readonly ResilienceNode[];
  /** names for ids, where the caller has them (sites, carriers) */
  nameOf?: (scope: RiskScope, subject: string) => string;
}): RiskSuggestion[] {
  const name = inp.nameOf ?? ((_: RiskScope, s: string) => s);
  const onRegister = new Set(inp.state.entries.filter((r) => r.status !== 'closed').map((r) => `${r.scope}:${r.subject}`));
  const out = new Map<string, RiskSuggestion>();
  const add = (x: Omit<RiskSuggestion, 'id'>) => {
    const key = `${x.scope}:${x.subject}`;
    if (onRegister.has(key)) return;
    const id = `risk-suggest-${x.source}-${x.scope}-${slug(x.subject)}`;
    const cur = out.get(key);
    if (cur && riskScore(cur) >= riskScore(x)) return;
    out.set(key, { id, ...x });
  };

  for (const inc of inp.radar?.incidents ?? []) {
    const scope: RiskScope | null = inc.kind === 'carrier' ? (inc.party ? 'carrier' : null) : inc.loc ? 'site' : null;
    const subject = inc.kind === 'carrier' ? inc.party : inc.loc;
    if (!scope || !subject) continue;
    const n = inc.affected.length;
    const premium = inc.affected.some((a) => a.premium);
    add({
      source: 'radar', scope, subject,
      title: `${inc.title}, again or for longer`,
      likelihood: inc.severity === 'high' || inc.severity === 'critical' ? 4 : 3,
      impact: clamp5(byCount(n) + (premium ? 1 : 0)),
      reason: `The radar shows ${Math.round(inc.excessH)} hours of delay over normal here, from ${inc.n} report${inc.n === 1 ? '' : 's'}; ${n} tracked shipment${n === 1 ? ' is' : 's are'} heading into it${premium ? ', a premium client among them' : ''}.`,
    });
  }

  if (inp.supply) {
    const feeders = new Map<string, Set<string>>();
    for (const l of inp.supply.links.values()) {
      const f = feeders.get(l.to) ?? new Set<string>();
      f.add(l.from);
      feeders.set(l.to, f);
    }
    const nodeName = (id: string) => (id.includes('|') ? name('site', id.slice(id.indexOf('|') + 1)) : inp.supply!.nodes.get(id)?.name ?? id);
    for (const [to, from] of feeders) {
      if (from.size !== 1) continue;
      const only = [...from][0];
      add({
        source: 'supplier', scope: 'supplier', subject: nodeName(only),
        title: `${nodeName(only)} is the only supplier feeding ${nodeName(to)}`,
        likelihood: 2, impact: 4,
        reason: `The supplier map shows one link into ${nodeName(to)}, from ${nodeName(only)}, and no second source.`,
      });
    }
  }

  const carried = new Map((inp.nodes ?? []).filter((n) => n.scope === 'carrier').map((n) => [n.subject, n.shipments]));
  for (const s of inp.scores ?? []) {
    const p = s.parts.onTime;
    if (p.value == null || p.n < MIN_SCORED || p.hi == null || p.hi >= ON_TIME_FLOOR) continue;
    const n = carried.get(s.partyId) ?? 0;
    add({
      source: 'carrier', scope: 'carrier', subject: s.partyId,
      title: `${name('carrier', s.partyId)} delivers late too often`,
      likelihood: p.hi < 60 ? 4 : 3,
      impact: byCount(n),
      reason: `On time ${Math.round(p.value)}% (range ${Math.round(p.lo ?? 0)} to ${Math.round(p.hi)}%) over ${p.n} legs on the scorecard; ${n} in flight with this carrier now.`,
    });
  }

  return [...out.values()].sort((a, b) => riskScore(b) - riskScore(a) || a.title.localeCompare(b.title));
}
