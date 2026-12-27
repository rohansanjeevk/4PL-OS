// Self-evolution. The OS writes new versions of its own modules (ETA predictor, early-warning
// rules, file importers, views), tests them in a sandbox against a FROZEN harness that replays
// the event log, promotes winners, watches them live, rolls back losers, and rewrites the
// strategy it uses to improve itself. The harness, sandbox and approval gates are not evolvable.
import type { Workspace } from './work';
import { askedAt, ClearIndex, CUSTOMS_DOC, CUSTOMS_FN, customsFeatures, customsStep, type CustomsFeatures } from './evocustoms';
import type { KernelEvent, ShipmentState } from './types';
import { project } from './projector';
import { features, HistCache, NetIndex, FEATURE_DOC, type Features } from './features';
import { runModule } from './sandbox';
import { H, hash, rng } from './ids';
import type { FamilyId } from './eventfamily';
import { shadowKey, type ShadowEntry, type ShadowRow } from './evoshadow';

export type ModuleKind = 'eta' | 'rule' | 'customs' | 'mapper' | 'view';
/** the kinds that pass through the frozen test before they may run */
export type GatedKind = 'eta' | 'rule' | 'customs';
export const GATED: GatedKind[] = ['eta', 'rule', 'customs'];
export const gated = (k: ModuleKind): k is GatedKind => (GATED as ModuleKind[]).includes(k);
export interface ModuleDef {
  id: string;
  kind: ModuleKind;
  version: number;
  title: string;
  code: string;
  parentId?: string;
  author: 'system' | 'claude' | 'human' | 'search'; // search: the built-in search (evosearch.ts), no AI
  strategyVersion: number;
  rationale: string;
  goal?: string; // what was asked for: a view, a file, or the aim of a round (#841)
}
export interface Metrics {
  score: number; // the harness's single number
  higherIsBetter: boolean;
  label: string; // e.g. 'MAE (hours)' or 'F1'
  n: number;
  errors: number; // runtime errors
  ms: number;
  detail: Record<string, number | string>;
}
export interface Strategy {
  version: number;
  text: string;
  rationale: string;
  parentVersion?: number;
}

/** The version of the frozen test. It changes when the way versions are scored changes, so a score from an earlier
 *  test never counts as one from this test: it cannot allow a promotion, hold a final set open or teach the strategy
 *  rewriter. Events written before it existed carry none and are version 1.
 *  2 (#838): snapshots are timed from the plan. Version 1 timed them from the actual delivery, which gave the answer away. */
export const HARNESS = 2;

export type EvolveEvent =
  | { type: 'MODULE_PROPOSED'; module: ModuleDef }
  | { type: 'MODULE_EVALUATED'; moduleId: string; metrics: Metrics; baseline?: Metrics; passed: boolean; margin: number; harness?: number; bench?: 'live' | 'world' }
  | { type: 'MODULE_PROMOTED'; moduleId: string; kind: ModuleKind; expectedLift: number; auto: boolean }
  | { type: 'MODULE_REJECTED'; moduleId: string; reason: string }
  | { type: 'MODULE_ROLLED_BACK'; moduleId: string; kind: ModuleKind; reason: string; auto: boolean; realizedLift?: number }
  | { type: 'WATCH_CLOSED'; moduleId: string; expectedLift: number; realizedLift: number; n: number; verdict: 'held' | 'rolled_back'; harness?: number }
  | { type: 'STRATEGY_PROPOSED'; strategy: Strategy }
  | { type: 'STRATEGY_ADOPTED'; version: number; reason: string }
  /** a final test set reserved for promotion: deliveries in [after, until] on one bench, never scored for anything else */
  | { type: 'FINAL_SET_CHOSEN'; key: string; kind: GatedKind; bench: string; after: number; until: number; n: number; harness?: number }
  /** the one check of a held-out winner on the final set */
  | { type: 'FINAL_CHECKED'; key: string; moduleId: string; metrics: Metrics; baseline: Metrics; conf: number; margin: number; passed: boolean; harness?: number }
  /** arrivals a waiting version and the live one predicted for shipments in flight, before the outcome (#843) */
  | { type: 'SHADOW_PREDICTED'; moduleId: string; liveId: string; rows: ShadowRow[] }
  /** one look at the live version after its first live check: the looks do not end (#843) */
  | { type: 'LIVE_CHECKED'; moduleId: string; lift: number; confWorse: number; n: number; until: number; verdict: 'holding' | 'worse'; harness?: number };

/** Security-pack family of each EvolveEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const EVOLVE_EVENT_FAMILY: Record<EvolveEvent['type'], FamilyId> = {
  MODULE_PROPOSED: 'automation',
  MODULE_EVALUATED: 'automation',
  MODULE_PROMOTED: 'automation',
  MODULE_REJECTED: 'automation',
  MODULE_ROLLED_BACK: 'automation',
  WATCH_CLOSED: 'automation',
  STRATEGY_PROPOSED: 'automation',
  STRATEGY_ADOPTED: 'automation',
  FINAL_SET_CHOSEN: 'automation',
  FINAL_CHECKED: 'automation',
  SHADOW_PREDICTED: 'automation',
  LIVE_CHECKED: 'automation',
};

type Ev<T extends EvolveEvent['type']> = Extract<KernelEvent, { type: T }>;

// ---------- the seed modules: today's built-in logic, written as modules ----------
export const SEED: Record<GatedKind, ModuleDef> = {
  eta: {
    id: 'mod_eta_seed',
    kind: 'eta',
    version: 0,
    title: 'Built-in carried-delay predictor',
    author: 'system',
    strategyVersion: 0,
    rationale: 'The logic the OS shipped with: carry the latest observed or estimated delay forward.',
    code: `// Predict the delay at delivery, in hours (positive = late).
function predictDelayH(f) {
  return f.carriedDelayH;
}`,
  },
  rule: {
    id: 'mod_rule_seed',
    kind: 'rule',
    version: 0,
    title: 'Built-in ETA drift warning',
    author: 'system',
    strategyVersion: 0,
    rationale: 'The logic the OS shipped with: warn when predicted delay passes the late threshold.',
    code: `// Return null, or a warning that this shipment will deliver late.
function warn(f) {
  if (f.carriedDelayH > f.lateThresholdH) {
    return { severity: 'medium', title: 'Delivery predicted late', detail: 'Predicted ' + Math.round(f.carriedDelayH) + ' h late' };
  }
  return null;
}`,
  },
  customs: {
    id: 'mod_customs_seed',
    kind: 'customs',
    version: 0,
    title: 'Planned clearance time',
    author: 'system',
    strategyVersion: 0,
    rationale: 'What the OS shipped with: the hours the plan allows between arrival and clearance.',
    code: `// Predict the hours from arrival to customs clearance.
function predictClearanceH(f) {
  return f.customs.plannedH;
}`,
  },
};

export const SEED_STRATEGY: Strategy = {
  version: 1,
  rationale: 'Seed strategy written by hand.',
  text: `- Start from the incumbent code. Make one or two focused changes aimed at the largest cluster of errors shown, not a rewrite for its own sake.
- Prefer robust signals: the carrier's own estimate when present, overdue milestones, lane history (median, p75, late share), carrier history, disruptions reported.
- Blend signals rather than switching hard between them; shrink lane history toward zero when laneStats.n is small.
- Never key on a specific shipment ref or carrier id string to fit the examples; the code is tested on shipments it has not seen.
- Keep the code short, readable and commented so a person can review it.`,
};

// ---------- projection of the evolution log ----------
export interface ModuleState extends ModuleDef {
  proposedAt: number;
  proposedBy: string;
  metrics?: Metrics;
  baseline?: Metrics;
  passed?: boolean;
  margin?: number;
  status: 'proposed' | 'active' | 'retired' | 'rejected' | 'rolled_back';
  promotedAt?: number;
  promotedAuto?: boolean;
  /** what was running in this workspace when it went live (#908) */
  replaced?: string;
  expectedLift?: number;
  rolledBackReason?: string;
  watch?: { realizedLift: number; n: number; verdict: string };
  /** looks at it since it last went live, oldest first (#843) */
  checks?: { lift: number; n: number; until: number; verdict: 'holding' | 'worse'; at: number }[];
  /** result on the untouched final set (never shown to the strategy rewriter) */
  final?: FinalResult;
  /** what it showed on the team's real deliveries (#908), kept apart: a later test on simulated data replaces `metrics` */
  real?: { held?: { passed: boolean; harness: number; lift: number }; final?: FinalResult };
  /** which version of the test gave `metrics` */
  harness?: number;
  /** scored only by an earlier version of the test: the score is history, and `passed` is not set */
  outdated?: boolean;
}
export interface FinalResult {
  key: string;
  metrics: Metrics;
  baseline: Metrics;
  conf: number;
  margin: number;
  passed: boolean;
  at: number;
  harness: number;
}
export interface FinalSet {
  key: string;
  kind: GatedKind;
  bench: string;
  after: number;
  until: number;
  n: number;
  chosenAt: number;
  harness: number;
  checks: { moduleId: string; passed: boolean; at: number }[];
  /** retired after a promotion it decided, or after MAX_FINAL_CHECKS checks */
  retired: null | { at: number; reason: string };
}
export interface EvolveState {
  /** the workspace this was worked out for: Live runs only what passed on real history (#908) */
  workspace: Workspace;
  modules: Map<string, ModuleState>;
  active: Record<ModuleKind, ModuleState | undefined>; // eta/rule: one active; mapper/view: latest promoted (lists below)
  activeMappers: ModuleState[];
  pinnedViews: ModuleState[];
  strategies: Map<number, Strategy & { at: number }>;
  strategy: Strategy;
  strategyHistory: { version: number; reason: string; at: number }[];
  watches: { moduleId: string; expectedLift: number; realizedLift: number; n: number; verdict: string; at: number; harness: number; live: boolean }[];
  trust: number; // how far backtests can be believed: median realized/expected lift
  finalSets: Map<string, FinalSet>;
  /** shadow predictions by `shadowKey`, then by shipment; the first one stands */
  shadow: Map<string, Map<string, ShadowEntry>>;
  log: KernelEvent[];
}

// ---------- the two limits on Live (#908) ----------
// Versions are shared by both workspaces, so an approval or a rollback made on practice shipments reaches Live too.
// The limits are applied here, where the state is worked out, so no screen, autonomous round or older event gets past them.

/** Version 1 of the test gave the answer away (#838), so passing it proved nothing. */
const FIRST_SOUND_HARNESS = 2;

/** Proven on real history: its latest held-out test and its final check, both on the team's own deliveries in Live,
 *  passed under one sound version of the test, and that final set has not been used up. */
export function provenReal(m: Pick<ModuleState, 'real'>, finalSets: EvolveState['finalSets']): boolean {
  const h = m.real?.held;
  const f = m.real?.final;
  const set = f && finalSets.get(f.key);
  return !!(h?.passed && f?.passed && h.harness >= FIRST_SOUND_HARNESS && h.harness === f.harness && set && !set.retired);
}

/** The version that runs again when this one is taken out, and that its live check compares it with: the one it replaced
 *  in this workspace, or the nearest one before that which was not itself taken out. What it was built on can differ, as
 *  the two workspaces can run different versions. One still `proposed` never ran here. Undefined means the built-in one. */
export function goesBackTo(modules: Map<string, ModuleState>, m: Pick<ModuleState, 'id' | 'parentId' | 'replaced'>): ModuleState | undefined {
  const seen = new Set([m.id]); // two versions can have replaced each other in turn
  let p: ModuleState | undefined;
  for (let id = m.replaced ?? m.parentId; id && !seen.has(id); id = p?.replaced ?? p?.parentId) {
    seen.add(id);
    p = modules.get(id);
    if (p && p.status !== 'rolled_back' && p.status !== 'rejected' && p.status !== 'proposed') return p;
  }
  return undefined;
}

export function projectEvolve(events: KernelEvent[], workspace: Workspace = 'sandbox'): EvolveState {
  const inLive = workspace === 'live';
  const lastWatch = new Map<string, number>(); // the harness of the check each `watch` came from
  const modules = new Map<string, ModuleState>();
  const strategies = new Map<number, Strategy & { at: number }>([[1, { ...SEED_STRATEGY, at: 0 }]]);
  const strategyHistory: EvolveState['strategyHistory'] = [];
  let strategyVersion = 1;
  const watches: EvolveState['watches'] = [];
  const log: KernelEvent[] = [];
  const finalSets = new Map<string, FinalSet>();
  const shadow: EvolveState['shadow'] = new Map();
  for (const k of GATED) modules.set(SEED[k].id, { ...SEED[k], proposedAt: 0, proposedBy: 'system', status: 'active' });
  for (const e of events) {
    switch (e.type) {
      case 'MODULE_PROPOSED': {
        const m = (e as Ev<'MODULE_PROPOSED'>).module;
        modules.set(m.id, { ...m, proposedAt: e.recordedAt, proposedBy: e.actor, status: 'proposed' });
        log.push(e);
        break;
      }
      case 'MODULE_EVALUATED': {
        const x = e as Ev<'MODULE_EVALUATED'>;
        const m = modules.get(x.moduleId);
        if (m) Object.assign(m, { metrics: x.metrics, baseline: x.baseline, passed: x.passed, margin: x.margin, harness: x.harness ?? 1 });
        // events from before #908 carry no bench, but their scores name it
        if (m && e.ws === 'live' && (x.bench ?? (x.metrics.detail?.Bench === 'Live history' ? 'live' : 'world')) === 'live')
          m.real = { ...m.real, held: { passed: x.passed, harness: x.harness ?? 1, lift: x.baseline ? lift(x.metrics, x.baseline) : 0 } };
        break;
      }
      case 'MODULE_PROMOTED': {
        const x = e as Ev<'MODULE_PROMOTED'>;
        const m = modules.get(x.moduleId);
        if (!m) break;
        // proven only on simulated or practice deliveries: it does not run in Live, and the version there stays (#908)
        if (inLive && gated(m.kind) && !provenReal(m, finalSets)) break;
        if (gated(x.kind))
          for (const o of modules.values())
            if (o.kind === x.kind && o.status === 'active') {
              if (o !== m) m.replaced = o.id;
              o.status = 'retired';
            }
        Object.assign(m, { status: 'active', promotedAt: e.recordedAt, promotedAuto: x.auto, expectedLift: x.expectedLift, checks: [] });
        // the final set that decided this promotion has now been used: retire it
        for (const f of [m.final, m.real?.final]) {
          const fs = f?.passed ? finalSets.get(f.key) : undefined;
          if (fs && !fs.retired) fs.retired = { at: e.recordedAt, reason: `Used to promote “${m.title}”` };
        }
        log.push(e);
        break;
      }
      case 'MODULE_REJECTED': {
        const m = modules.get((e as Ev<'MODULE_REJECTED'>).moduleId);
        if (m && m.status === 'proposed') m.status = 'rejected';
        log.push(e);
        break;
      }
      case 'MODULE_ROLLED_BACK': {
        const x = e as Ev<'MODULE_ROLLED_BACK'>;
        const m = modules.get(x.moduleId);
        if (!m || m.status !== 'active') break;
        // an automatic rollback judged on practice shipments does not touch Live (#908); a person's still does
        if (inLive && x.auto && e.ws !== 'live' && gated(m.kind)) break;
        m.status = 'rolled_back';
        m.rolledBackReason = x.reason;
        // the parent (or the seed) becomes active again
        const back = goesBackTo(modules, m) ?? (gated(x.kind) ? modules.get(SEED[x.kind].id) : undefined);
        if (back && gated(x.kind)) back.status = 'active';
        log.push(e);
        break;
      }
      case 'WATCH_CLOSED': {
        const x = e as Ev<'WATCH_CLOSED'>;
        watches.push({ moduleId: x.moduleId, expectedLift: x.expectedLift, realizedLift: x.realizedLift, n: x.n, verdict: x.verdict, at: e.recordedAt, harness: x.harness ?? 1, live: e.ws === 'live' });
        const m = modules.get(x.moduleId);
        // a check on practice shipments still counts towards trust, but it is not a check of what runs in Live (#908)
        if (inLive && e.ws !== 'live') break;
        if (m) m.watch = { realizedLift: x.realizedLift, n: x.n, verdict: x.verdict };
        lastWatch.set(x.moduleId, x.harness ?? 1);
        log.push(e);
        break;
      }
      case 'LIVE_CHECKED': {
        const x = e as Ev<'LIVE_CHECKED'>;
        const m = modules.get(x.moduleId);
        if (m && x.harness === HARNESS) m.checks = [...(m.checks ?? []), { lift: x.lift, n: x.n, until: x.until, verdict: x.verdict, at: e.recordedAt }];
        log.push(e);
        break;
      }
      case 'SHADOW_PREDICTED': {
        const x = e as Ev<'SHADOW_PREDICTED'>;
        const key = shadowKey(x.moduleId, x.liveId);
        const book = shadow.get(key) ?? new Map<string, ShadowEntry>();
        for (const [sid, planned, mine, live] of x.rows) if (!book.has(sid)) book.set(sid, { sid, planned, mine, live, at: e.recordedAt });
        shadow.set(key, book);
        break;
      }
      case 'FINAL_SET_CHOSEN': {
        const x = e as Ev<'FINAL_SET_CHOSEN'>;
        if (!finalSets.has(x.key)) finalSets.set(x.key, { key: x.key, kind: x.kind, bench: x.bench, after: x.after, until: x.until, n: x.n, chosenAt: e.recordedAt, harness: x.harness ?? 1, checks: [], retired: null });
        log.push(e);
        break;
      }
      case 'FINAL_CHECKED': {
        const x = e as Ev<'FINAL_CHECKED'>;
        const fs = finalSets.get(x.key);
        const m = modules.get(x.moduleId);
        if (!fs || fs.retired || !m) break; // a check on a retired set counts for nothing
        fs.checks.push({ moduleId: x.moduleId, passed: x.passed, at: e.recordedAt });
        m.final = { key: x.key, metrics: x.metrics, baseline: x.baseline, conf: x.conf, margin: x.margin, passed: x.passed, at: e.recordedAt, harness: x.harness ?? 1 };
        if (e.ws === 'live' && fs.bench === 'live') m.real = { ...m.real, final: m.final };
        if (fs.checks.filter((c) => !c.passed).length >= MAX_FINAL_CHECKS) fs.retired = { at: e.recordedAt, reason: `${MAX_FINAL_CHECKS} winners failed on it` };
        log.push(e);
        break;
      }
      case 'STRATEGY_PROPOSED': {
        const s = (e as Ev<'STRATEGY_PROPOSED'>).strategy;
        strategies.set(s.version, { ...s, at: e.recordedAt });
        log.push(e);
        break;
      }
      case 'STRATEGY_ADOPTED': {
        const x = e as Ev<'STRATEGY_ADOPTED'>;
        if (strategies.has(x.version)) {
          strategyVersion = x.version;
          strategyHistory.push({ version: x.version, reason: x.reason, at: e.recordedAt });
        }
        log.push(e);
        break;
      }
    }
  }
  const all = [...modules.values()];
  // what an earlier test said stays in the history, but decides nothing from here on (#838)
  for (const fs of finalSets.values()) if (fs.harness !== HARNESS && !fs.retired) fs.retired = { at: fs.chosenAt, reason: 'Chosen for an earlier version of the test' };
  for (const m of all) {
    if (!gated(m.kind) || m.author === 'system') continue;
    if (m.metrics && m.harness !== HARNESS) Object.assign(m, { outdated: true, passed: undefined });
    if (m.final && m.final.harness !== HARNESS && m.status === 'proposed') m.final = undefined; // it can be checked again
    if (m.status === 'active' && m.watch && lastWatch.get(m.id) !== HARNESS) m.watch = undefined; // the live check is taken again
  }
  const trustOf = (ws: EvolveState['watches']) => {
    // a version checked in both workspaces counts once, by its worse result, so a second check never lowers the bar (#908)
    const worst = new Map<string, number>();
    for (const w of ws) if (w.expectedLift > 0) worst.set(`${w.moduleId}|${w.harness}`, Math.min(worst.get(`${w.moduleId}|${w.harness}`) ?? Infinity, w.realizedLift / w.expectedLift));
    const ratios = [...worst.values()].sort((a, b) => a - b);
    return ratios.length ? Math.min(1.5, Math.max(0.25, ratios[Math.floor(ratios.length / 2)])) : 1;
  };
  // an earlier test's live checks may still raise the bar, never lower it; a promise made by an earlier test is not
  // held against this one when its live check is taken again
  const fair = watches.filter((w) => w.harness !== HARNESS || modules.get(w.moduleId)?.harness === HARNESS);
  const trust = Math.min(trustOf(fair), trustOf(fair.filter((w) => w.harness === HARNESS)));
  return {
    workspace,
    modules,
    active: {
      eta: all.find((m) => m.kind === 'eta' && m.status === 'active'),
      rule: all.find((m) => m.kind === 'rule' && m.status === 'active'),
      customs: all.find((m) => m.kind === 'customs' && m.status === 'active'),
      mapper: undefined,
      view: undefined,
    },
    activeMappers: all.filter((m) => m.kind === 'mapper' && m.status === 'active'),
    pinnedViews: all.filter((m) => m.kind === 'view' && m.status === 'active'),
    strategies,
    strategy: strategies.get(strategyVersion) ?? SEED_STRATEGY,
    strategyHistory,
    watches,
    trust,
    finalSets,
    shadow,
    log,
  };
}

/** Required relative improvement before a candidate may replace the incumbent. Rises when backtests have overpromised. */
export const BASE_MARGIN = 0.03;
export const requiredMargin = (trust: number) => +(BASE_MARGIN / trust).toFixed(3);

// ---------- the frozen harness ----------

// ---------- the final test set (#88) ----------
// Attempts are ranked on the held-out set, and the strategy rewriter learns from those results. Over many rounds that
// feedback can fit the held-out set itself, so promotion also needs one pass on a final set nobody has learned from.
// The final set is a time window of deliveries, recorded by event so every session uses the same one. It is checked
// only for a held-out winner, its results never reach the rewriter, and it is retired once it has decided a promotion
// (or after MAX_FINAL_CHECKS failures, so repeated looks cannot leak it). The next one is taken from newer deliveries.
export const FINAL_SHARE = 0.2;
export const MIN_FINAL = 30;
export const FINAL_CAP = { eta: 1500, rule: 800, customs: 1500 };
export const MAX_FINAL_CHECKS = 5;

/** which bench a final set belongs to: live history, or one particular simulated world */
export const benchKey = (ds: Pick<Dataset, 'source' | 'label'>) => (ds.source === 'live' ? 'live' : `world:${ds.label}`);
export const finalKey = (kind: GatedKind, bench: string, after: number) => `${kind}|${bench}|${after}`;

/** the open final set for a kind on a bench, if any */
export function openFinal(st: Pick<EvolveState, 'finalSets'>, kind: GatedKind, bench: string): FinalSet | undefined {
  return [...st.finalSets.values()].filter((f) => f.kind === kind && f.bench === bench && !f.retired).sort((a, b) => b.chosenAt - a.chosenAt)[0];
}
/** the latest end of any final set on this bench: a new set must start after it */
export function lastFinalUntil(st: Pick<EvolveState, 'finalSets'>, kind: GatedKind, bench: string): number {
  return Math.max(-Infinity, ...[...st.finalSets.values()].filter((f) => f.kind === kind && f.bench === bench).map((f) => f.until));
}

/** pick a new final set: the newest share of deliveries, all newer than any earlier final set. Null if too few. */
export function chooseFinal<T extends { deliveredAt: number }>(items: T[], kind: GatedKind, after = -Infinity): { after: number; until: number; n: number } | null {
  const sorted = [...items].sort((a, b) => a.deliveredAt - b.deliveredAt);
  const fresh = sorted.filter((i) => i.deliveredAt > after);
  const n = Math.min(FINAL_CAP[kind], Math.max(MIN_FINAL, Math.floor(sorted.length * FINAL_SHARE)));
  // never take more than half the fresh deliveries, so the held-out set keeps recent data too
  const take = Math.min(n, Math.floor(fresh.length / 2) || 0, fresh.length);
  if (take < MIN_FINAL) return null;
  const pick = fresh.slice(-take);
  return { after: pick[0].deliveredAt, until: pick[pick.length - 1].deliveredAt, n: pick.length };
}

/** the final window a round on this bench uses: the open set, or the one the next round will reserve. Whatever looks at a
 *  bench before that round must cut it the same way, or it sees deliveries that are held out later (#841). */
export function nextFinal<T extends { deliveredAt: number }>(st: Pick<EvolveState, 'finalSets'>, kind: GatedKind, bench: string, items: T[]): Pick<FinalSet, 'after' | 'until' | 'n'> | null {
  return openFinal(st, kind, bench) ?? chooseFinal(items, kind, lastFinalUntil(st, kind, bench));
}

/** split a bench into the final set (if one is open) and everything else, which goes on to train / held-out */
export function partition<T extends { deliveredAt: number }>(items: T[], fs?: Pick<FinalSet, 'after' | 'until'> | null): { pool: T[]; final: T[] } {
  if (!fs) return { pool: items, final: [] };
  const final: T[] = [];
  const pool: T[] = [];
  for (const i of items) (i.deliveredAt >= fs.after && i.deliveredAt <= fs.until ? final : pool).push(i);
  return { pool, final };
}

/** the pass rule, shared by the held-out check and the final check */
export const passes = (l: number, margin: number, conf: number, m: Metrics) => l >= margin && conf >= 0.95 && m.errors <= Math.max(1, m.n * 0.02);

/** what the strategy rewriter is told: held-out results only. Final-set results are left out on purpose. */
export function rewriterAttempts(st: Pick<EvolveState, 'modules'>, max = 10) {
  return [...st.modules.values()]
    .filter((m) => m.author === 'claude' && gated(m.kind) && m.metrics && !m.outdated)
    .sort((a, b) => b.proposedAt - a.proposedAt)
    .slice(0, max)
    .map((m) => ({ kind: m.kind, title: m.title, rationale: m.rationale, lift: m.metrics && m.baseline ? lift(m.metrics, m.baseline) : null, passed: !!m.passed }));
}
export interface EtaItem {
  sid: string;
  ref: string;
  deliveredAt: number;
  f: Features;
  target: number; // actual delay at delivery, hours
}
export interface RuleItem {
  sid: string;
  ref: string;
  deliveredAt: number;
  late: boolean;
  snaps: { t: number; f: Features }[];
}
/** one customs clearance: `deliveredAt` is when it cleared, `target` the hours it took from arrival */
export interface CustomsItem extends Omit<EtaItem, 'f'> {
  f: CustomsFeatures;
}
export interface Dataset {
  eta: EtaItem[];
  rule: RuleItem[];
  customs: CustomsItem[];
  builtAt: number;
  deliveredN: number;
  source: 'live' | 'world';
  label: string;
  events: number;
  ms: number;
  /** whose deliveries a `live` bench holds: practice shipments in the sandbox, the team's own in Live (#908) */
  workspace?: Workspace;
}

export interface BenchOpts {
  source: 'live' | 'world';
  label: string;
  max?: number; // most recent delivered shipments to replay
  maxSnaps?: number; // rule snapshots per journey
  onProgress?: (done: number, total: number) => void;
}

/** When a journey's arrival prediction is tested: one moment between 10% and 95% of its PLANNED duration, fixed by its id.
 *  Never a share of the actual duration: the features include the planned hours left, so a moment that depends on when
 *  the shipment really arrived gives the answer away (#838, and #484 for the learned model). */
export function etaSnapshotAt(sid: string, start: number, plannedEta: number): number {
  const u = rng(parseInt(hash(`snapshot|${sid}`).slice(-6), 36))();
  return start + (0.1 + 0.85 * u) * (plannedEta - start);
}
/** When a warning rule is asked: evenly through the planned journey, always before planned delivery, so every warning
 *  counted is an early one. */
export function ruleSnapshotsAt(start: number, plannedEta: number, max: number): number[] {
  const steps = Math.min(max, Math.max(2, Math.floor((plannedEta - start) / (12 * H))));
  return Array.from({ length: steps }, (_, k) => start + ((plannedEta - start) * (k + 0.5)) / steps);
}

/** Replays history: features exactly as they were known at the time, labels from what happened later.
 *  Async and chunked so tens of thousands of shipments can be replayed without freezing the page. */
export async function buildBench(evBy: Map<string, KernelEvent[]>, all: Map<string, ShipmentState>, now: number, o: BenchOpts): Promise<Dataset> {
  const t0 = performance.now();
  const delivered = [...all.values()].filter((s) => s.actualDelivery).sort((a, b) => a.actualDelivery! - b.actualDelivery!);
  const recent = delivered.slice(-(o.max ?? 160));
  const ctx = { hc: new HistCache(delivered), net: new NetIndex(all.values()) };
  const maxSnaps = o.maxSnaps ?? 12;
  const eta: EtaItem[] = [];
  const rule: RuleItem[] = [];
  const customs: CustomsItem[] = [];
  const cleared = new ClearIndex(all.values());
  let events = 0;
  for (let i = 0; i < recent.length; i++) {
    if (i % 60 === 0) {
      o.onProgress?.(i, recent.length);
      await new Promise((r) => setTimeout(r, 0));
    }
    const s = recent[i];
    const evs = evBy.get(s.id)?.length ? evBy.get(s.id)! : s.events;
    events += evs.length;
    const start = s.legs[0].milestones[0].plannedAt;
    const end = s.actualDelivery!;
    if (end <= start || s.plannedEta <= start) continue;
    // one clearance per shipment, the last, so that results stay independent
    const step = customsStep(s).filter((x) => x.clear.act != null).at(-1);
    const asked = step ? askedAt(evs, step) : null;
    if (step && asked != null) {
      const then = project(evs, now, asked).get(s.id);
      const known = then && customsStep(then).find((x) => x.leg.seq === step.leg.seq && x.clear.act == null);
      if (known) customs.push({ sid: s.id, ref: s.plan.ref, deliveredAt: step.clear.act!, f: customsFeatures(then, known, asked, ctx, cleared), target: +((step.clear.act! - step.from.act!) / H).toFixed(2) });
    }
    // a shipment already delivered by then is left out, as it would be live: nobody predicts a delivery that has happened
    const at = etaSnapshotAt(s.id, start, s.plannedEta);
    const sm = at < end ? project(evs, now, at).get(s.id) : undefined;
    if (sm && !sm.actualDelivery) eta.push({ sid: s.id, ref: s.plan.ref, deliveredAt: end, f: features(sm, at, ctx), target: +((end - s.plannedEta) / H).toFixed(2) });
    const snaps: RuleItem['snaps'] = [];
    for (const t of ruleSnapshotsAt(start, s.plannedEta, maxSnaps)) {
      if (t >= end) break;
      const sk = project(evs, now, t).get(s.id);
      if (sk && !sk.actualDelivery) snaps.push({ t, f: features(sk, t, ctx) });
    }
    if (!snaps.length) continue;
    const late = (end - s.plannedEta) / H > snaps[0].f.lateThresholdH;
    rule.push({ sid: s.id, ref: s.plan.ref, deliveredAt: end, late, snaps });
  }
  o.onProgress?.(recent.length, recent.length);
  customs.sort((a, b) => a.deliveredAt - b.deliveredAt);
  return { eta, rule, customs, builtAt: now, deliveredN: delivered.length, source: o.source, label: o.label, events, ms: Math.round(performance.now() - t0) };
}

export const TEST_CAP = { eta: 3000, rule: 1500, customs: 3000 };
/** time-ordered split: the newest 40% (capped) is the hidden test set; older data is for learning */
export const split = <T extends { deliveredAt: number }>(items: T[], cap = 3000) => {
  const cut = Math.max(Math.floor(items.length * 0.6), items.length - cap);
  return { train: items.slice(0, cut), test: items.slice(cut) };
};

/** probability that the candidate is genuinely better (one-sided), from paired per-item results */
export function pairedConfidence(base: number[], cand: number[], lowerIsBetter: boolean): number {
  const n = Math.min(base.length, cand.length);
  if (n < 3) return 0.5;
  let sum = 0,
    sq = 0;
  for (let i = 0; i < n; i++) {
    const d = lowerIsBetter ? base[i] - cand[i] : cand[i] - base[i];
    sum += d;
    sq += d * d;
  }
  const mean = sum / n;
  const sd = Math.sqrt(Math.max(1e-12, sq / n - mean * mean));
  const z = mean / (sd / Math.sqrt(n));
  return 0.5 * (1 + erf(z / Math.SQRT2));
}
function erf(x: number) {
  const s = Math.sign(x);
  x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return s * y;
}
/** bootstrap: share of resamples in which the candidate's F1 beats the baseline's */
export function f1Confidence(base: (number | null)[], cand: (number | null)[], late: boolean[], resamples = 300): number {
  const n = late.length;
  if (n < 10) return 0.5;
  const r = rngLocal(n * 7919);
  let wins = 0;
  for (let b = 0; b < resamples; b++) {
    let tp1 = 0, fp1 = 0, fn1 = 0, tp2 = 0, fp2 = 0, fn2 = 0;
    for (let k = 0; k < n; k++) {
      const i = Math.floor(r() * n);
      const L = late[i];
      if (base[i] != null) L ? tp1++ : fp1++;
      else if (L) fn1++;
      if (cand[i] != null) L ? tp2++ : fp2++;
      else if (L) fn2++;
    }
    const f = (tp: number, fp: number, fn: number) => (2 * tp) / Math.max(1, 2 * tp + fp + fn);
    if (f(tp2, fp2, fn2) > f(tp1, fp1, fn1)) wins++;
  }
  return wins / resamples;
}
function rngLocal(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** hours predicted against hours that happened. A crash or a non-number counts as an error and falls back to `plain`,
 *  what the OS uses without the module. */
async function scoreHours<T extends EtaItem>(code: string, fn: string, items: T[], plain: (i: T) => number, lo: number) {
  const r = await runModule<number>(code, fn, items.map((i) => i.f), Math.max(6000, items.length * 1.5));
  if (!r.ok || !r.out) return { metrics: null as Metrics | null, error: r.error ?? 'failed', preds: [] as number[], errs: [] as number[] };
  let err = 0,
    sum = 0,
    within = 0;
  const preds: number[] = [];
  const errs: number[] = [];
  r.out.forEach((o, i) => {
    const v = o.ok && typeof o.v === 'number' && Number.isFinite(o.v) ? Math.max(lo, Math.min(24 * 30, o.v)) : null;
    if (v == null) err++;
    const p = v ?? plain(items[i]);
    preds.push(p);
    const e = Math.abs(p - items[i].target);
    errs.push(e);
    sum += e;
    if (e <= 12) within++;
  });
  const n = items.length || 1;
  return {
    metrics: { score: +(sum / n).toFixed(2), higherIsBetter: false, label: 'Mean error (hours)', n: items.length, errors: err, ms: Math.round(r.ms), detail: { 'Within 12 h': `${Math.round((within / n) * 100)}%` } } as Metrics,
    error: null,
    preds,
    errs,
  };
}

export const scoreEta = (code: string, items: EtaItem[]) => scoreHours(code, 'predictDelayH', items, (i) => i.f.carriedDelayH, -240);
export const scoreCustoms = (code: string, items: CustomsItem[]) => scoreHours(code, CUSTOMS_FN, items, (i) => i.f.customs.plannedH, 0);

export async function scoreRule(code: string, items: RuleItem[]) {
  const flat = items.flatMap((it) => it.snaps.map((s) => s.f));
  const r = await runModule<{ severity?: string; title?: string } | null>(code, 'warn', flat, Math.max(8000, flat.length * 1.5));
  if (!r.ok || !r.out) return { metrics: null as Metrics | null, error: r.error ?? 'failed', fired: [] as (number | null)[] };
  let i = 0,
    tp = 0,
    fp = 0,
    fn = 0,
    err = 0;
  const leads: number[] = [];
  const fired: (number | null)[] = [];
  for (const it of items) {
    let first: number | null = null;
    for (const s of it.snaps) {
      const o = r.out[i++];
      if (!o.ok) err++;
      else if (o.v && typeof o.v === 'object' && first == null) first = s.t;
    }
    fired.push(first);
    if (first != null && it.late) {
      tp++;
      leads.push((it.deliveredAt - first) / H);
    } else if (first != null) fp++;
    else if (it.late) fn++;
  }
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  leads.sort((a, b) => a - b);
  return {
    metrics: {
      score: +f1.toFixed(3),
      higherIsBetter: true,
      label: 'F1 (catching late deliveries)',
      n: items.length,
      errors: err,
      ms: Math.round(r.ms),
      detail: { Precision: `${Math.round(precision * 100)}%`, Recall: `${Math.round(recall * 100)}%`, 'Median warning lead': leads.length ? `${Math.round(leads[Math.floor(leads.length / 2)])} h` : '—', 'False alarms': fp },
    } as Metrics,
    error: null,
    fired,
  };
}

export const lift = (cand: Metrics, base: Metrics) => (base.higherIsBetter ? (cand.score - base.score) / Math.max(1e-6, Math.abs(base.score)) : (base.score - cand.score) / Math.max(1e-6, Math.abs(base.score)));

// ---------- prompts (the strategy part is evolvable; the frame is not) ----------
const IFACE = {
  eta: `function predictDelayH(f) -> number: predicted delay at delivery in hours (positive = late). Scored by mean absolute error against what actually happened, asked once per shipment, at a moment fixed by the plan, anywhere from early in the journey to just before planned delivery.`,
  rule: `function warn(f) -> null | { severity: 'low'|'medium'|'high'|'critical', title: string, detail: string }: an early warning that this shipment will deliver LATE (later than f.lateThresholdH past plan). Called at several points during each journey, all before planned delivery. Scored by F1: precision (warnings that came true) and recall (late shipments warned about at least once). Earlier warnings are better.`,
  customs: `function predictClearanceH(f) -> number: hours from arrival to customs clearance (0 or more). Scored by mean absolute error against what actually happened, asked once per shipment, when its arrival is reported. ${CUSTOMS_DOC}`,
};

export function evolvePrompt(kind: GatedKind, strategy: Strategy, incumbent: ModuleDef, metrics: Metrics, examples: unknown[], lineage: { title: string; score: number | string; outcome: string }[], k = 1, benchNote = '', aim = '') {
  return `You are the self-improvement engine of a 4PL logistics operating system. You are rewriting one of its own modules. Your code will run in a sandbox (no network, no DOM, no Date.now, no imports) and be tested by a frozen harness that replays real shipment history. You cannot change the harness.

MODULE INTERFACE
${IFACE[kind]}

${FEATURE_DOC}

CURRENT VERSION ("${incumbent.title}")
\`\`\`js
${incumbent.code}
\`\`\`
${benchNote}
Current score on the held-out test set: ${metrics.label} = ${metrics.score} (${Object.entries(metrics.detail).map(([k, v]) => `${k} ${v}`).join(', ')}).
${aim}
WHERE IT GOES WRONG (from the training half only; the test half is hidden)
${JSON.stringify(examples).slice(0, 14000)}

RECENT ATTEMPTS (do not repeat what failed)
${lineage.length ? lineage.map((l) => `- ${l.title}: ${l.score} (${l.outcome})`).join('\n') : '- none yet'}

STRATEGY (how to approach this; written and refined by the system itself)
${strategy.text}

Write ${k === 1 ? 'a complete replacement module' : `${k} complete replacement modules, each built on a genuinely DIFFERENT idea (they are tested against each other; the best one wins)`}: plain ES2020 JavaScript defining the function above (helpers allowed), deterministic, under 120 lines, under 2 ms per call, handling nulls. Return only JSON:
{"candidates": [{"title": "short name of the idea, under 8 words", "rationale": "what you changed and why, under 60 words", "code": "the full module source"}${k > 1 ? ', ...' : ''}]}`;
}

export function strategyPrompt(current: Strategy, attempts: { kind: string; title: string; rationale: string; lift: number | null; passed: boolean }[]) {
  return `You maintain the improvement strategy of a self-improving logistics operating system. The strategy is a short list of instructions that guides how the system rewrites its own ETA predictor, early-warning rules and customs clearance predictor. Each attempt is scored by a frozen harness; an attempt "passed" if it beat the incumbent by the required margin on held-out data.

CURRENT STRATEGY (version ${current.version})
${current.text}

ATTEMPTS MADE UNDER RECENT STRATEGIES
${attempts.map((a) => `- [${a.kind}] ${a.title}: ${a.passed ? 'PASSED' : 'failed'}, lift ${a.lift == null ? 'n/a' : `${(a.lift * 100).toFixed(1)}%`}. ${a.rationale}`).join('\n')}

Rewrite the strategy so future attempts pass more often. Keep what produced wins, drop or reverse what produced failures, and add specific guidance learned from the pattern. Do not tell the engine to game the test or to key on specific shipments. 5-8 bullet points, under 160 words.

Return only JSON: {"text": "the new strategy as '- ' bullets separated by newlines", "rationale": "what you changed and why, under 40 words"}`;
}

export const VIEW_DOC = `data = {
  now: number (epoch ms),
  shipments: [{ ref, client, lane, modes: string[], mainMode, status, carriers: string[], mainCarrier, plannedEta, predictedEta, deliveredAt|null, onTime: boolean|null, delayH: number|null, driftH, weightKg, origin, destination }],
  exceptions: [{ ref, client, rule, severity, state, openedAt }],
  invoices: [{ carrier, ccy, total, totalInr, overbilledInr, status, receivedAt }]
}
onTime is the OS's one on-time rule (delivered within the mode's allowance of plan); null until delivered. Use it for "late" or "on time", never your own comparison of times. delayH is delivered minus planned, in hours.
mainMode and mainCarrier are the shipment's main leg (ocean before air before road); carriers lists every leg's carrier, so a question about ocean carriers should group by mainCarrier.
Return one of:
{ kind: 'stat', title, value: string, note?: string }
{ kind: 'bar', title, bars: [{ label, value: number }], unit?: string, note?: string }   (max 20 bars)
{ kind: 'line', title, points: [{ x: string, y: number }], unit?: string, note?: string } (max 60 points)
{ kind: 'table', title, columns: string[], rows: (string|number)[][], note?: string }     (max 50 rows)`;

export function viewPrompt(question: string, sample: unknown) {
  return `Write a view module for a 4PL operating system's analytics. It answers this question from the user: "${question.slice(0, 400)}"

The module is plain ES2020 JavaScript defining function view(data) that returns a view spec. It runs in a sandbox with no network or DOM. Timestamps are epoch milliseconds; format dates yourself (e.g. new Date(t).toISOString().slice(0,10)).

${VIEW_DOC}

A small sample of the real data shape:
${JSON.stringify(sample).slice(0, 4000)}

Return only JSON: {"title": "under 8 words", "rationale": "how it answers the question, under 40 words", "code": "the full module source"}`;
}

export function mapperPrompt(headers: string[], rows: Record<string, string>[]) {
  return `Write an importer module for a logistics operating system. It must read a carrier status file in this format:

HEADERS: ${JSON.stringify(headers)}
SAMPLE ROWS: ${JSON.stringify(rows.slice(0, 8)).slice(0, 5000)}

Define two plain ES2020 functions (sandboxed, no network):
function detect(headers) -> boolean: true if a file with these headers is this format.
function mapRow(row) -> { refType: 'container'|'mbl'|'hbl'|'mawb'|'hawb'|'lr'|'eway'|'po'|'shipment', ref: string, status: string, date: string, time?: string, location?: string, classifier?: 'ACT'|'EST' } | null
status: the raw status words or code from the row (the OS maps words like "Departed", "Gate out", "Delivered", DCSA/IATA codes to milestones).
date: as written (ISO or day-first like 13-12-2026); time separately if it is in its own column. location: port/airport code or place name as written.

Return only JSON: {"title": "format name, under 6 words", "rationale": "under 30 words", "code": "both functions"}`;
}

export const moduleId = (kind: ModuleKind, code: string) => `mod_${kind}_${hash(code).slice(0, 10)}`;

export function validateCode(code: unknown, fns: string[]): string | null {
  if (typeof code !== 'string' || !code.trim()) return 'No code returned';
  if (code.length > 14000) return 'Code too long';
  for (const f of fns) if (!new RegExp(`function\\s+${f}\\s*\\(`).test(code) && !new RegExp(`(const|let|var)\\s+${f}\\s*=`).test(code)) return `Code does not define ${f}()`;
  return null;
}
