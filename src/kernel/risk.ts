// Risk and resilience (#723): a risk register, continuity playbooks, and time-to-recover /
// time-to-survive stress tests. Bounded slice, honestly: the register and playbooks are recorded by
// people as events; the stress test is arithmetic on stated assumptions plus counted exposure
// (shipments through a node, stock cover at a site), not a twin simulation — the twin's own stress
// test (kernel/stress.ts, Twin → Stress test) remains the place for simulated futures, and supplier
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

export interface RegisterFlags {
  overdueReviews: RiskEntry[];
  /** high or extreme risks with no playbook answering them */
  uncovered: RiskEntry[];
  byBand: Record<RiskBand, number>;
}
export function registerFlags(state: RiskState, now: number): RegisterFlags {
  const open = state.entries.filter((r) => r.status !== 'closed');
  const covered = new Set(state.playbooks.flatMap((p) => p.riskIds));
  const byBand: Record<RiskBand, number> = { low: 0, medium: 0, high: 0, extreme: 0 };
  for (const r of open) byBand[riskBand(riskScore(r))]++;
  return {
    overdueReviews: open.filter((r) => r.reviewAt != null && r.reviewAt < now),
    uncovered: open.filter((r) => riskScore(r) >= 10 && !covered.has(r.id)),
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
