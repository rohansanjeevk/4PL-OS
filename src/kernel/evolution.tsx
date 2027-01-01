// Evolution controller: the loop that writes, tests, ships, watches and rolls back the OS's own code,
// and rewrites its own improvement strategy. Runs in whichever browser has the OS open.
import * as clock from './clock';
import { useRegisterEvolution } from './evolutioncontext';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onTime, primaryMode } from './analytics';
import { useKernel } from './kernel';
import type { KernelEvent } from './types';
import { evtId } from './ids';
import { sampleJson, AiError } from './ai';
import {
  buildBench,
  pairedConfidence,
  f1Confidence,
  TEST_CAP,
  MIN_FINAL as MIN_FINAL_N,
  BASE_MARGIN,
  evolvePrompt,
  lift,
  mapperPrompt,
  moduleId,
  scoreEta,
  scoreRule,
  split,
  strategyPrompt,
  benchKey,
  chooseFinal,
  finalKey,
  lastFinalUntil,
  openFinal,
  nextFinal,
  partition,
  passes,
  rewriterAttempts,
  type FinalSet,
  validateCode,
  viewPrompt,
  SEED,
  HARNESS,
  type Dataset,
  type EvolveEvent,
  type Metrics,
  type ModuleDef,
  type ModuleKind,
  type ModuleState,
  goesBackTo,
  provenReal,
  gated,
  GATED,
  type GatedKind,
  scoreCustoms,
  type CustomsItem,
} from './evolve';
import { runModule } from './sandbox';
import { CUSTOMS_FN } from './evocustoms';
import { searchCustoms, searchEta, searchRule } from './evosearch';
import { aimText, AIM_WORDS_MAX, customsSpots, etaSpots, inSpot, ruleSpots, type Aim, type Spot } from './evoweak';
import { features, HistCache, NetIndex } from './features';
import { etaImpact, warnImpact, etaGroups, warnGroups, type EtaImpact, type WarnImpact, type Group } from './evoimpact';
import { progress as progressOf, PROGRESS_MIN, warned, type Progress } from './evooverview';
import { driftItems, driftVerdict, shadowing, shadowKey, nextBatch, type ShadowRow } from './evoshadow';
import { mappedCandidate } from './intake';
import { PARTY, CLIENT, LOC } from './ref';
import { toInr } from './orders';
import { creationEvent, makePlan, script } from './sim';
import { project } from './projector';
import { World, DEFAULT_WORLD, type WorldOpts, type Shock } from './world';
import { D } from './ids';
import type { ShipmentState } from './types';

export interface WorldCfg {
  days: number;
  perDay: number;
  opts: WorldOpts;
}
export interface WorldInfo {
  cfg: WorldCfg;
  shipments: number;
  events: number;
  latePct: number;
  genMs: number;
  weekly: { x: string; y: number }[]; // late share by delivery week, %
  shocks: Shock[];
}
const WORLD_KEY = 'fourpl-evolve-world';
const SRC_KEY = 'fourpl-evolve-source';
/** Room for a code-writing reply: at high effort Claude's thinking and code ran to 12,000-16,000 tokens, and the default 16,000 cut one off (#6). */
export const EVOLVE_MAX_TOKENS = 32_000;
export const DEFAULT_CFG: WorldCfg = { days: 365, perDay: 25, opts: DEFAULT_WORLD };

export interface ViewSpec {
  kind: 'stat' | 'bar' | 'line' | 'table';
  title: string;
  value?: string;
  note?: string;
  unit?: string;
  bars?: { label: string; value: number }[];
  points?: { x: string; y: number }[];
  columns?: string[];
  rows?: (string | number)[][];
}

interface Job {
  label: string;
  steps: string[];
}

export interface Impact {
  eta?: EtaImpact;
  warn?: WarnImpact;
  /** absent when no test data has been built yet */
  groups?: Group[];
  bench?: { label: string; simulated: boolean; n: number };
}

export interface EvolutionApi {
  dataset: Dataset | null; // the bench evolution trains and tests on
  liveBench: Dataset | null;
  worldBench: Dataset | null;
  worldInfo: WorldInfo | null;
  source: 'live' | 'world';
  setSource: (s: 'live' | 'world') => void;
  worldCfg: WorldCfg;
  setWorldCfg: (c: WorldCfg) => void;
  generateWorld: (c?: WorldCfg) => Promise<Dataset | null>;
  progress: string | null;
  building: boolean;
  buildDataset: () => Promise<Dataset | null>;
  candidates: number;
  setCandidates: (n: number) => void;
  cadenceMin: number;
  setCadenceMin: (n: number) => void;
  deliveredN: number;
  incumbent: Partial<Record<GatedKind, { id: string; metrics: Metrics }>>;
  job: Job | null;
  error: string | null;
  autonomous: boolean;
  setAutonomous: (v: boolean) => void;
  cyclesLeft: number;
  addCycles: (n: number) => void;
  nextCycleAt: number | null;
  /** one round. `by` 'search' uses the built-in search and no AI; a Claude round falls back to it when Claude cannot be reached (#842) */
  improve: (kind: GatedKind, auto?: boolean, by?: 'claude' | 'search', aim?: Aim) => Promise<void>;
  /** the live version against the one the OS came with, on real deliveries where there are enough, else the simulated world (#839) */
  standing: () => Promise<{ eta: Progress | null; rule: ReturnType<typeof warned> | null; bench: { label: string; source: 'live' | 'world' } } | null>;
  /** where the live version loses most, on the learning share only (#841) */
  weakSpots: (kind: GatedKind) => Promise<Spot[]>;
  evaluate: (m: ModuleState) => Promise<void>;
  /** the one check of a held-out winner on the untouched final set (#88) */
  checkFinal: (m: ModuleState) => Promise<void>;
  /** Live only (#908): test a version on the team's own deliveries, held-out then final, so that it may run in Live */
  testReal: (m: ModuleState) => Promise<void>;
  /** what this version would change on freight in flight, and which groups of held-out deliveries gain or lose (#840). Writes nothing. */
  impact: (m: ModuleState) => Promise<Impact>;
  /** the open final set for a kind on the current bench */
  finalSet: (kind: GatedKind) => FinalSet | undefined;
  promote: (m: ModuleState, auto?: boolean) => Promise<void>;
  reject: (m: ModuleState, reason: string) => Promise<void>;
  rollback: (m: ModuleState, reason: string, auto?: boolean) => Promise<void>;
  evolveStrategy: (auto?: boolean) => Promise<void>;
  adoptStrategy: (version: number, reason: string) => Promise<void>;
  // views & importers
  viewData: () => unknown;
  draftView: (question: string) => Promise<{ module: ModuleDef; spec: ViewSpec }>;
  runView: (code: string) => Promise<ViewSpec>;
  pinView: (module: ModuleDef) => Promise<void>;
  /** keep a written view's code in the log without pinning it for the team (personal boards) */
  proposeView: (module: ModuleDef) => Promise<void>;
  unpinView: (m: ModuleState) => Promise<void>;
  teachFormat: (headers: string[], rows: Record<string, string>[]) => Promise<{ module: ModuleDef; metrics: Metrics }>;
  adoptMapper: (module: ModuleDef, metrics: Metrics) => Promise<void>;
  minDelivered: number;
}


const AUTO_KEY = 'fourpl-evolve-auto';
const SESSION_CYCLES = 12;
const MIN_DELIVERED = 20;
const WATCH_MIN = 6;

const lsGet = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const lsSet = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
};

export function validateSpec(v: unknown): ViewSpec {
  if (!v || typeof v !== 'object') throw new Error('The view returned nothing');
  const s = v as Record<string, unknown>;
  const str = (x: unknown, n = 120) => String(x ?? '').slice(0, n);
  const kind = s.kind as ViewSpec['kind'];
  const out: ViewSpec = { kind, title: str(s.title, 90) || 'Generated view', note: s.note ? str(s.note, 240) : undefined, unit: s.unit ? str(s.unit, 16) : undefined };
  if (kind === 'stat') out.value = str(s.value, 40);
  else if (kind === 'bar') {
    if (!Array.isArray(s.bars)) throw new Error('A bar view needs bars');
    out.bars = s.bars.slice(0, 20).map((b: any) => ({ label: str(b?.label, 40), value: Number(b?.value) || 0 }));
  } else if (kind === 'line') {
    if (!Array.isArray(s.points)) throw new Error('A line view needs points');
    out.points = s.points.slice(0, 60).map((p: any) => ({ x: str(p?.x, 24), y: Number(p?.y) || 0 }));
  } else if (kind === 'table') {
    if (!Array.isArray(s.columns) || !Array.isArray(s.rows)) throw new Error('A table view needs columns and rows');
    out.columns = s.columns.slice(0, 10).map((c) => str(c, 40));
    out.rows = s.rows.slice(0, 50).map((r: any) => (Array.isArray(r) ? r.slice(0, 10).map((c: any) => (typeof c === 'number' ? c : str(c, 80))) : []));
  } else throw new Error(`Unknown view kind “${str(kind, 20)}”`);
  return out;
}

/** arrivals and clearances are both scored on hours, by the frozen test's own scorers (#844) */
const scoreHours = (kind: GatedKind, code: string, items: Dataset['eta']) => (kind === 'customs' ? scoreCustoms(code, items as CustomsItem[]) : scoreEta(code, items));
const JOB: Record<GatedKind, string> = { eta: 'Rewriting the ETA predictor', rule: 'Rewriting the early-warning rule', customs: 'Rewriting the customs clearance predictor' };

/** The controller itself, mounted by EvolutionHost after the first paint (#2123); it registers its API
 *  with the light context instead of wrapping the shell, so the shell never remounts when it arrives. */
export function EvolutionController() {
  const k = useKernel();
  const evo = k.evo;
  const [benchOfAny, setLiveBench] = useState<Dataset | null>(null);
  // after a switch of workspace the other one's deliveries are not this one's history (#908)
  const liveBench = benchOfAny?.workspace === k.workspace ? benchOfAny : null;
  const [worldBench, setWorldBench] = useState<Dataset | null>(null);
  const [worldInfo, setWorldInfo] = useState<WorldInfo | null>(null);
  const [source, setSourceState] = useState<'live' | 'world'>(() => (lsGet(SRC_KEY) === 'live' ? 'live' : 'world'));
  const [worldCfg, setWorldCfgState] = useState<WorldCfg>(() => {
    try {
      const v = JSON.parse(lsGet(WORLD_KEY) ?? 'null');
      if (v && v.days && v.perDay && v.opts) return { ...DEFAULT_CFG, ...v, opts: { ...DEFAULT_WORLD, ...v.opts } };
    } catch {
      /* ignore */
    }
    return DEFAULT_CFG;
  });
  const [progress, setProgress] = useState<string | null>(null);
  const [candidates, setCandidatesState] = useState(() => Number(lsGet('fourpl-evolve-k')) || 3);
  const [cadenceMin, setCadenceState] = useState(() => Number(lsGet('fourpl-evolve-cadence')) || 3);
  const dataset = source === 'world' ? worldBench : liveBench;
  const datasetRef = useRef(dataset);
  datasetRef.current = dataset;
  const [building, setBuilding] = useState(false);
  const [incumbent, setIncumbent] = useState<EvolutionApi['incumbent']>({});
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autonomous, setAutoState] = useState(() => lsGet(AUTO_KEY) === '1');
  const [cyclesLeft, setCyclesLeft] = useState(SESSION_CYCLES);
  const [nextCycleAt, setNextCycleAt] = useState<number | null>(null);
  const busy = useRef(false);
  const kRef = useRef(k);
  kRef.current = k;

  const setSource = (v: 'live' | 'world') => {
    setSourceState(v);
    lsSet(SRC_KEY, v);
  };
  const setWorldCfg = (c: WorldCfg) => {
    setWorldCfgState(c);
    lsSet(WORLD_KEY, JSON.stringify(c));
  };
  const setCandidates = (n: number) => {
    setCandidatesState(n);
    lsSet('fourpl-evolve-k', String(n));
  };
  const setCadenceMin = (n: number) => {
    setCadenceState(n);
    lsSet('fourpl-evolve-cadence', String(n));
  };
  const setAutonomous = (v: boolean) => {
    setAutoState(v);
    lsSet(AUTO_KEY, v ? '1' : '0');
  };

  const step = (s: string) => setJob((j) => (j ? { ...j, steps: [...j.steps, s] } : j));

  const lastWrite = useRef(0);
  const write = useCallback(async (e: EvolveEvent, key: string) => {
    // never the same moment twice: a promotion counts only after the check that allows it, and events are read in time order (#908)
    const t = (lastWrite.current = Math.max(clock.now(), lastWrite.current + 1));
    const kk = kRef.current;
    await kk.writeRaw({ ...e, id: evtId('evolve', key), aggregateId: 'evolve', shipmentId: '_evolve', occurredAt: t, recordedAt: t, source: 'manual', actor: kk.me } as KernelEvent);
  }, []);

  /** A result is stamped with the workspace open when it is written, so one from the other workspace's deliveries is
   *  dropped: practice shipments must never read as real history (#908). Call it right before the write. */
  const sameWorkspace = (ds: Dataset) => {
    if (ds.source === 'live' && ds.workspace !== kRef.current.workspace) throw new Error('The workspace changed during the test, so its result was not kept.');
  };

  // ---------- benches (the frozen replay harness input) ----------
  const build = useCallback(async () => {
    setBuilding(true);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const kk = kRef.current;
      const workspace = kk.workspace;
      const all = new Map([...kk.archived, ...kk.shipments]);
      const evBy = new Map<string, KernelEvent[]>();
      for (const e of kk.events) {
        if (!all.has(e.shipmentId)) continue;
        let a = evBy.get(e.shipmentId);
        if (!a) evBy.set(e.shipmentId, (a = []));
        a.push(e);
      }
      const ds: Dataset = { ...(await buildBench(evBy, all, clock.now(), { source: 'live', label: 'Live history', max: 2000 })), workspace };
      if (kRef.current.workspace === workspace) setLiveBench(ds);
      return ds;
    } finally {
      setBuilding(false);
    }
  }, []);

  /** Generate a simulated world: thousands of shipments living through the same hidden physics as the live sim,
   *  kept in memory only (never written to the shared database), then replayed into a bench. */
  const generateWorld = useCallback(async (cfgIn?: WorldCfg) => {
    const cfg = cfgIn ?? worldCfg;
    setBuilding(true);
    const t0 = performance.now();
    try {
      const W = new World(cfg.opts);
      const now = Math.floor(clock.now() / D) * D;
      const n = Math.round(cfg.days * cfg.perDay);
      const all = new Map<string, ShipmentState>();
      const evBy = new Map<string, KernelEvent[]>();
      let events = 0;
      for (let i = 0; i < n; i++) {
        if (i % 250 === 0) {
          setProgress(`Simulating shipment ${i.toLocaleString('en-IN')} of ${n.toLocaleString('en-IN')}`);
          await new Promise((r) => setTimeout(r, 0));
        }
        const { id, plan, createdAt } = makePlan(i, cfg.opts.seed * 31 + 7, now, cfg.days);
        plan.ref = `W${String(i).padStart(5, '0')}`;
        const evs = [creationEvent(id, plan, createdAt), ...script(id, plan, [], W)].sort((a, b) => a.recordedAt - b.recordedAt);
        const st = project(evs, now).get(id);
        if (!st) continue;
        all.set(id, st);
        evBy.set(id, evs);
        events += evs.length;
      }
      // what the world looked like: weekly late share
      const weeks = new Map<number, { n: number; late: number }>();
      let lateN = 0,
        delN = 0;
      for (const s of all.values()) {
        if (!s.actualDelivery) continue;
        delN++;
        // the measures' own on-time rule, not a second set of thresholds (rule 9, #364)
        const late = !onTime(s);
        if (late) lateN++;
        const w = Math.floor(s.actualDelivery / (7 * D));
        const b = weeks.get(w) ?? { n: 0, late: 0 };
        b.n++;
        if (late) b.late++;
        weeks.set(w, b);
      }
      const counts = [...weeks.values()].map((b) => b.n).sort((a, b) => a - b);
      const medN = counts[Math.floor(counts.length / 2)] ?? 0;
      const weekly = [...weeks.entries()]
        .sort((a, b) => a[0] - b[0])
        .filter(([, b]) => b.n >= Math.max(5, medN * 0.5))
        .map(([w, b]) => ({ x: new Date(w * 7 * D).toISOString().slice(0, 10), y: Math.round((b.late / b.n) * 100) }));
      const genMs = Math.round(performance.now() - t0);
      setProgress('Replaying the world into the test bench');
      const ds = await buildBench(evBy, all, now, {
        source: 'world',
        label: `Simulated world · seed ${cfg.opts.seed} · ${cfg.days} days`,
        max: 20000,
        maxSnaps: n > 4000 ? 6 : 10,
        onProgress: (d, t) => setProgress(`Replaying ${d.toLocaleString('en-IN')} of ${t.toLocaleString('en-IN')} journeys as they were known at the time`),
      });
      setWorldInfo({ cfg, shipments: all.size, events, latePct: delN ? Math.round((lateN / delN) * 100) : 0, genMs, weekly, shocks: W.shocks(now - cfg.days * D, now) });
      setWorldBench(ds);
      return ds;
    } finally {
      setBuilding(false);
      setProgress(null);
    }
  }, [worldCfg]);

  const deliveredN = useMemo(() => [...k.shipments.values(), ...k.archived.values()].filter((s) => s.actualDelivery).length, [k.shipments, k.archived]);
  useEffect(() => {
    if (k.status !== 'ready' || deliveredN < MIN_DELIVERED) return;
    if (liveBench && deliveredN - liveBench.deliveredN < 5) return;
    const t = setTimeout(() => build(), 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k.status, deliveredN, k.workspace]);
  const ensureBench = async () => datasetRef.current ?? (source === 'world' ? await generateWorld() : await build());

  // incumbent scores on the held-out half
  // the final set (#88) is cut out first; train and held-out come from what is left
  const evoRef = useRef(evo);
  evoRef.current = evo;
  const parts = (kind: GatedKind, ds: Dataset, fs?: FinalSet | null) => {
    const items = ds[kind] as { deliveredAt: number }[];
    const { pool, final } = partition(items, fs === undefined ? nextFinal(evoRef.current, kind, benchKey(ds), items) : fs);
    return { final, ...split(pool, TEST_CAP[kind]) };
  };
  /** the open final set for this bench, or a new one from deliveries newer than any earlier final set */
  const ensureFinal = async (kind: GatedKind, ds: Dataset): Promise<FinalSet | null> => {
    const bench = benchKey(ds);
    const open = openFinal(evoRef.current, kind, bench);
    if (open) return open;
    const c = chooseFinal(ds[kind] as { deliveredAt: number }[], kind, lastFinalUntil(evoRef.current, kind, bench));
    if (!c) return null;
    const key = finalKey(kind, bench, c.after);
    sameWorkspace(ds);
    await write({ type: 'FINAL_SET_CHOSEN', key, kind, bench, ...c, harness: HARNESS }, `final:${key}`);
    return { key, kind, bench, ...c, harness: HARNESS, chosenAt: clock.now(), checks: [], retired: null };
  };
  const scoreKind = async (kind: GatedKind, code: string, items: Dataset) => {
    const { test } = parts(kind, items);
    if (kind !== 'rule') return (await scoreHours(kind, code, test as Dataset['eta'])).metrics;
    return (await scoreRule(code, test as Dataset['rule'])).metrics;
  };
  useEffect(() => {
    if (!dataset) return;
    let dead = false;
    (async () => {
      const next: EvolutionApi['incumbent'] = {};
      for (const kind of GATED) {
        const m = evo.active[kind];
        if (!m) continue;
        const metrics = await scoreKind(kind, m.code, dataset);
        if (metrics) next[kind] = { id: m.id, metrics };
      }
      if (!dead) setIncumbent(next);
    })();
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataset, evo.active.eta?.id, evo.active.rule?.id, evo.active.customs?.id, evo.finalSets.size]);

  // ---------- evaluate / promote / reject / rollback ----------
  const marginFor = (n: number) => +((n >= 800 ? 0.01 : BASE_MARGIN) / evo.trust).toFixed(3);
  const evaluateOn = async (m: ModuleDef, ds: Dataset, fs?: FinalSet | null) => {
    const kind = m.kind as GatedKind;
    const inc = evo.active[kind] ?? (SEED[kind] as ModuleState);
    let metrics: Metrics | null, baseline: Metrics | null, conf: number;
    const held = parts(kind, ds, fs).test;
    if (kind !== 'rule') {
      const test = held as Dataset['eta'];
      const a = await scoreHours(kind, m.code, test);
      const b = await scoreHours(kind, inc.code, test);
      metrics = a.metrics;
      baseline = b.metrics;
      conf = a.metrics && b.metrics ? pairedConfidence(b.errs, a.errs, true) : 0;
    } else {
      const test = held as Dataset['rule'];
      const a = await scoreRule(m.code, test);
      const b = await scoreRule(inc.code, test);
      metrics = a.metrics;
      baseline = b.metrics;
      conf = a.metrics && b.metrics ? f1Confidence(b.fired, a.fired, test.map((t) => t.late)) : 0;
    }
    sameWorkspace(ds);
    if (!metrics || !baseline) {
      await write({ type: 'MODULE_EVALUATED', moduleId: m.id, metrics: metrics ?? { score: 0, higherIsBetter: kind === 'rule', label: 'crashed', n: 0, errors: 1, ms: 0, detail: {} }, baseline: baseline ?? undefined, passed: false, margin: 0, harness: HARNESS, bench: ds.source }, `${m.id}:eval:${ds.builtAt}:${ds.source}:t${HARNESS}`);
      return { passed: false, lift: null as number | null, metrics: null as Metrics | null, conf: 0, margin: 0 };
    }
    const margin = marginFor(metrics.n);
    const l = lift(metrics, baseline);
    metrics.detail = { ...metrics.detail, 'Confidence it is better': `${Math.round(conf * 100)}%`, Bench: ds.label };
    const passed = passes(l, margin, conf, metrics);
    await write({ type: 'MODULE_EVALUATED', moduleId: m.id, metrics, baseline, passed, margin, harness: HARNESS, bench: ds.source }, `${m.id}:eval:${ds.builtAt}:${ds.source}:t${HARNESS}`);
    return { passed, lift: l, metrics, conf, margin };
  };
  const evaluate = async (m: ModuleState) => {
    const ds = await ensureBench();
    if (!ds) return;
    try {
      const fs = gated(m.kind) ? await ensureFinal(m.kind, ds) : null;
      await evaluateOn(m, ds, fs);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  /** score a held-out winner and the live version once on the final set; the result is never shown to the rewriter */
  const finalCheckOn = async (m: ModuleDef, ds: Dataset, fs: FinalSet) => {
    const kind = m.kind as GatedKind;
    const inc = evoRef.current.active[kind] ?? (SEED[kind] as ModuleState);
    const { final } = parts(kind, ds, fs);
    let metrics: Metrics | null, baseline: Metrics | null, conf: number;
    if (kind !== 'rule') {
      const a = await scoreHours(kind, m.code, final as Dataset['eta']);
      const b = await scoreHours(kind, inc.code, final as Dataset['eta']);
      metrics = a.metrics;
      baseline = b.metrics;
      conf = a.metrics && b.metrics ? pairedConfidence(b.errs, a.errs, true) : 0;
    } else {
      const items = final as Dataset['rule'];
      const a = await scoreRule(m.code, items);
      const b = await scoreRule(inc.code, items);
      metrics = a.metrics;
      baseline = b.metrics;
      conf = a.metrics && b.metrics ? f1Confidence(b.fired, a.fired, items.map((t) => t.late)) : 0;
    }
    if (!metrics || !baseline) return null;
    const margin = marginFor(metrics.n);
    const l = lift(metrics, baseline);
    const passed = passes(l, margin, conf, metrics);
    sameWorkspace(ds);
    await write({ type: 'FINAL_CHECKED', key: fs.key, moduleId: m.id, metrics, baseline, conf, margin, passed, harness: HARNESS }, `${m.id}:final:${fs.key}`);
    return { passed, lift: l, conf, margin, metrics, baseline };
  };
  const checkFinal = async (m: ModuleState) => {
    if (!gated(m.kind)) return;
    const ds = await ensureBench();
    if (!ds) return;
    try {
      const fs = await ensureFinal(m.kind, ds);
      if (!fs) throw new Error(`No untouched final set on this bench: it needs at least ${MIN_FINAL_N} deliveries newer than the last final set.`);
      await finalCheckOn(m, ds, fs);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const testReal = async (m: ModuleState) => {
    if (!gated(m.kind) || kRef.current.workspace !== 'live') return;
    setError(null);
    try {
      if (m.final?.passed === false) throw new Error('It already failed a final check, so it cannot go live.');
      const ds = liveBench ?? (await build());
      const fs = await ensureFinal(m.kind, ds);
      if (!fs) throw new Error(`Too few real deliveries to test it: ${ds[m.kind].length} so far. It needs about ${2 * MIN_FINAL_N}, all newer than the last final set.`);
      const r = await evaluateOn(m, ds, fs);
      if (r.passed && m.real?.final?.key !== fs.key) await finalCheckOn(m, ds, fs);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const standing = async () => {
    const enough = (d: Dataset | null): d is Dataset => !!d && parts('eta', d).test.length >= PROGRESS_MIN;
    const ds = [liveBench, worldBench].find(enough);
    if (!ds) return null;
    const live = evoRef.current.active;
    const eta = parts('eta', ds).test as Dataset['eta'];
    const mod = live.eta ?? SEED.eta;
    const rules = parts('rule', ds).test as Dataset['rule'];
    const [a, b, r] = await Promise.all([scoreEta(mod.code, eta), scoreEta(SEED.eta.code, eta), scoreRule((live.rule ?? SEED.rule).code, rules)]);
    return { eta: a.metrics && b.metrics ? progressOf(mod.id, a.errs, b.errs) : null, rule: r.metrics ? warned(rules.map((i) => i.late), r.fired) : null, bench: { label: ds.label, source: ds.source } };
  };
  const weakSpots = async (kind: GatedKind): Promise<Spot[]> => {
    const ds = datasetRef.current;
    if (!ds) return [];
    const code = (evoRef.current.active[kind] ?? SEED[kind]).code;
    const { train } = parts(kind, ds); // never held-out or final: an aim goes into the prompt
    if (kind !== 'rule') {
      const items = train.slice(-4000) as Dataset['eta'];
      const s = await scoreHours(kind, code, items);
      if (!s.metrics) return [];
      return kind === 'customs' ? customsSpots(items as CustomsItem[], s.errs) : etaSpots(items, s.errs);
    }
    const items = train.slice(-2000) as Dataset['rule'];
    const s = await scoreRule(code, items);
    return s.metrics ? ruleSpots(items, s.fired) : [];
  };
  // ---------- what a version would change (#840): read-only, for the person who approves ----------
  const impact = async (m: ModuleState): Promise<Impact> => {
    if (!gated(m.kind)) return {};
    const kk = kRef.current;
    const live = evoRef.current.active[m.kind] ?? (SEED[m.kind] as ModuleState);
    const all = [...kk.shipments.values(), ...kk.archived.values()];
    const t = clock.now();
    const ctx = { hc: new HistCache(all.filter((s) => s.actualDelivery)), net: new NetIndex(all) };
    // the facts the live version is given: the built-in arrival, not one another version has already moved
    const ships = all
      .filter((s) => !s.actualDelivery && s.legs.length)
      .map((s) => ({ id: s.id, f: features(s.builtinEta == null ? s : { ...s, predictedEta: s.builtinEta }, t, ctx) }));
    const fs = ships.map((s) => s.f);
    const run = async (code: string, fn: string) => {
      const r = await runModule<unknown>(code, fn, fs, 5000);
      if (!r.ok || !r.out) throw new Error(r.error ?? 'The version did not run');
      return r.out.map((o) => (o.ok ? o.v : null));
    };
    const out: Impact = {};
    const ds = datasetRef.current;
    if (m.kind === 'eta') {
      const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-240, Math.min(720, v)) : null);
      const [a, b] = await Promise.all([run(live.code, 'predictDelayH'), run(m.code, 'predictDelayH')]);
      // where a version gives no number, the built-in arrival stands, as it does live
      out.eta = etaImpact(ships, a.map((v, i) => num(v) ?? fs[i].carriedDelayH), b.map((v, i) => num(v) ?? fs[i].carriedDelayH));
    } else if (m.kind === 'rule') {
      const title = (v: unknown) => (v && typeof v === 'object' ? String((v as { title?: unknown }).title ?? 'Early warning').slice(0, 90) : null);
      const [a, b] = await Promise.all([run(live.code, 'warn'), run(m.code, 'warn')]);
      out.warn = warnImpact(ships, a.map(title), b.map(title));
    }
    if (ds) {
      const held = parts(m.kind, ds).test; // held-out only: the final set stays untouched
      if (m.kind !== 'rule') {
        const items = held as Dataset['eta'];
        const [a, b] = await Promise.all([scoreHours(m.kind, live.code, items), scoreHours(m.kind, m.code, items)]);
        if (a.metrics && b.metrics) out.groups = etaGroups(items, a.errs, b.errs);
      } else {
        const items = held as Dataset['rule'];
        const [a, b] = await Promise.all([scoreRule(live.code, items), scoreRule(m.code, items)]);
        if (a.metrics && b.metrics) out.groups = warnGroups(items, a.fired, b.fired);
      }
      out.bench = { label: ds.label, simulated: ds.source === 'world' || kk.workspace === 'sandbox', n: held.length };
    }
    return out;
  };
  const finalSet = (kind: GatedKind) => (dataset ? openFinal(evo, kind, benchKey(dataset)) : undefined);
  const promote = async (m: ModuleState | ModuleDef, auto = false) => {
    const st = evo.modules.get(m.id);
    if (gated(m.kind) && !(st?.passed && st.harness === HARNESS && st.final?.passed && st.final.harness === HARNESS && !evo.finalSets.get(st.final.key)?.retired)) throw new Error('Only a version that passed the untouched final set can go live.');
    const inLive = kRef.current.workspace === 'live' && gated(m.kind);
    if (inLive && !(st && provenReal(st, evo.finalSets))) throw new Error('Only a version that also passed on real deliveries can run in Live.');
    const expectedLift = inLive ? +st!.real!.held!.lift.toFixed(4) : st?.metrics && st?.baseline ? +lift(st.metrics, st.baseline).toFixed(4) : 0;
    await write({ type: 'MODULE_PROMOTED', moduleId: m.id, kind: m.kind, expectedLift, auto }, `${m.id}:promote:${clock.now()}`);
  };
  const reject = async (m: ModuleState, reason: string) => write({ type: 'MODULE_REJECTED', moduleId: m.id, reason: reason.slice(0, 200) }, `${m.id}:reject`);
  const rollback = async (m: ModuleState, reason: string, auto = false) => write({ type: 'MODULE_ROLLED_BACK', moduleId: m.id, kind: m.kind, reason: reason.slice(0, 200), auto }, `${m.id}:rollback:${clock.now()}`);

  // ---------- the improvement step ----------
  const lineage = (kind: ModuleKind) =>
    [...evo.modules.values()]
      .filter((m) => m.kind === kind && m.author === 'claude')
      .sort((a, b) => b.proposedAt - a.proposedAt)
      .slice(0, 6)
      .map((m) => ({ title: m.title, score: m.outdated ? 'scored only by an earlier, faulty test' : m.metrics ? m.metrics.score : 'not scored', outcome: m.status === 'active' ? 'promoted, live' : m.status === 'rolled_back' ? `rolled back: ${m.rolledBackReason}` : m.passed ? 'passed, awaiting approval' : m.passed === false ? 'failed the test' : m.status }));

  const improve = async (kind: GatedKind, auto = false, by: 'claude' | 'search' = 'claude', aim?: Aim) => {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    setJob({ label: JOB[kind], steps: [] });
    try {
      if (!datasetRef.current) step(source === 'world' ? 'No bench yet: simulating a world first' : 'Replaying live history first');
      const ds = await ensureBench();
      if (!ds || ds.eta.length < 12) throw new Error(source === 'live' ? `Needs at least ${MIN_DELIVERED} delivered shipments. Backfill history in Sim & data, or switch to a simulated world.` : 'The simulated world produced too few deliveries.');
      const inc = evo.active[kind] ?? (SEED[kind] as ModuleState);
      const items = ds[kind];
      if (items.length < 12) throw new Error(`Too few past customs clearances to learn from: ${items.length} so far.`);
      // the final set is reserved before anything is scored, so no attempt or rewrite ever learns from it
      const fs = await ensureFinal(kind, ds);
      const sp = parts(kind, ds, fs);
      step(`${ds.label}: ${items.length.toLocaleString('en-IN')} delivered journeys replayed; ${sp.train.length.toLocaleString('en-IN')} to learn from, ${sp.test.length.toLocaleString('en-IN')} held out to rank attempts, ${fs ? `newest ${sp.final.length.toLocaleString('en-IN')} kept untouched for the final check` : 'no untouched final set available yet'}`);
      let examples: unknown[] = [];
      let incMetrics: Metrics | null = null;
      if (kind !== 'rule') {
        const train = sp.train as Dataset['eta'];
        const test = sp.test as Dataset['eta'];
        // aimed at a weak spot, the examples come from there; still from the learning share only
        const aimed = aim?.spot ? train.filter((i) => inSpot(i.f, aim.spot!)) : train;
        const tsample = (aimed.length ? aimed : train).slice(-2000);
        const tr = await scoreHours(kind, inc.code, tsample);
        incMetrics = (await scoreHours(kind, inc.code, test)).metrics;
        examples = tsample
          .map((it, i) => ({ it, p: tr.preds[i] ?? 0 }))
          .sort((a, b) => Math.abs(b.p - b.it.target) - Math.abs(a.p - a.it.target))
          .slice(0, 10)
          .map(({ it, p }) => ({ predicted: +p.toFixed(1), [kind === 'customs' ? 'actualHoursToClear' : 'actualDelayH']: it.target, f: { ...it.f, ref: undefined } }));
      } else {
        const train = sp.train as Dataset['rule'];
        const test = sp.test as Dataset['rule'];
        const aimed = aim?.spot ? train.filter((i) => inSpot(i.snaps[0].f, aim.spot!)) : train;
        const rtrain = (aimed.length ? aimed : train).slice(-1200);
        const tr = await scoreRule(inc.code, rtrain);
        incMetrics = (await scoreRule(inc.code, test)).metrics;
        const missed = rtrain.filter((it, i) => it.late && tr.fired[i] == null).slice(0, 5);
        const falseAlarms = rtrain.filter((it, i) => !it.late && tr.fired[i] != null).slice(0, 4);
        examples = [
          ...missed.map((it) => ({ outcome: 'LATE but never warned', snapshots: it.snaps.filter((_, j) => j % 3 === 0).slice(0, 2).map((s) => ({ ...s.f, ref: undefined })) })),
          ...falseAlarms.map((it) => ({ outcome: 'ON TIME but warned (false alarm)', snapshots: it.snaps.filter((_, j) => j % 3 === 0).slice(0, 2).map((s) => ({ ...s.f, ref: undefined })) })),
        ];
      }
      if (!incMetrics) throw new Error('The current module failed its own test. Roll it back first.');
      const K = candidates;
      if (by === 'claude') step(`Live version scores ${incMetrics.label} ${incMetrics.score}. Asking Claude for ${K === 1 ? 'a better version' : `${K} competing versions`} (strategy v${evo.strategy.version})`);
      const benchNote = ds.source === 'world' ? 'The data comes from a simulated world with realistic hidden structure (port congestion that builds and clears, monsoon/festival/Chinese New Year/peak seasons, strikes and outages, customs load, carriers that differ in reliability and in how honestly they report ETAs, and drift over time). The same physics drive live operations, so structure you exploit here pays off live. The network fields expose much of it.' : '';
      const prompt = evolvePrompt(kind, evo.strategy, inc, incMetrics, examples, lineage(kind), K, benchNote, aimText(aim, kind));
      const fn = kind === 'customs' ? CUSTOMS_FN : kind === 'eta' ? 'predictDelayH' : 'warn';
      const goal = [aim?.spot && (aim.spot.name ?? `${aim.spot.by} ${aim.spot.key}`), aim?.words?.trim().slice(0, AIM_WORDS_MAX)].filter(Boolean).join(': ');
      if (goal && by === 'claude') step(`Aimed at ${goal}`);
      const seen = new Set<string>();
      const pickValid = (r: any) => {
        const list: any[] = Array.isArray(r?.candidates) ? r.candidates : r?.code ? [r] : [];
        return list.filter((c) => {
          if (validateCode(c?.code, [fn])) return false;
          const id = moduleId(kind, String(c.code));
          if (evo.modules.has(id) || seen.has(id)) return false;
          seen.add(id);
          return true;
        });
      };
      let cands: any[] = [];
      let author: 'claude' | 'search' = by;
      if (by === 'claude') {
        try {
          cands = pickValid(await sampleJson(prompt, { modelTier: 'complex', cache: false, maxTokens: EVOLVE_MAX_TOKENS }));
        } catch (e) {
          if (!(e instanceof AiError)) throw e;
          step(`${e.message} Using the built-in search instead.`);
          author = 'search';
        }
      }
      if (author === 'search') {
        step(`Built-in search: tuning a few plain signals on the learning share only${goal ? '. It cannot be aimed, so it looks at every shipment' : ''}`);
        const f = kind === 'customs' ? await searchCustoms(sp.train as CustomsItem[], inc.id) : kind === 'eta' ? await searchEta(sp.train as Dataset['eta'], inc.id) : await searchRule(sp.train as Dataset['rule'], inc.id);
        if (!f) return step('Nothing it tried held up from one period to the next, so nothing was sent to the test. More deliveries help: it does best with about a year of them.');
        // the search starts from the built-in version, so a better live version is compared on the learning share first
        const learn = sp.train.slice(-2000);
        const [mine, live] = kind !== 'rule' ? await Promise.all([scoreHours(kind, f.code, learn as Dataset['eta']), scoreHours(kind, inc.code, learn as Dataset['eta'])]) : await Promise.all([scoreRule(f.code, learn as Dataset['rule']), scoreRule(inc.code, learn as Dataset['rule'])]);
        if (!mine.metrics || !live.metrics || lift(mine.metrics, live.metrics) <= 0) return step('The best it found is no better than the live version on the learning share, so nothing was sent to the test.');
        cands = pickValid({ candidates: [f] });
        if (!cands.length) return step('It found the same version as before. It has nothing new until the live version or the deliveries change.');
        step(`${f.tried.toLocaleString('en-IN')} mixes tried. Sending the one finalist to the test`);
      } else if (!cands.length) {
        step('Nothing usable or new came back. Asking again for different ideas');
        cands = pickValid(await sampleJson(`${prompt}\n\nYour previous answer was rejected: the code was invalid or repeated earlier attempts. Try genuinely different ideas.`, { modelTier: 'complex', cache: false, maxTokens: EVOLVE_MAX_TOKENS }));
        if (!cands.length) throw new Error('Claude’s code was unusable or repeated earlier attempts.');
      }
      let best: { id: string; lift: number; passed: boolean } | null = null;
      for (const c of cands.slice(0, 6)) {
        const code = String(c.code);
        const id = moduleId(kind, code);
        const mod: ModuleDef = { id, kind, version: (inc.version ?? 0) + 1, title: String(c.title ?? 'Untitled idea').slice(0, 80), code, parentId: inc.id, author, strategyVersion: evo.strategy.version, rationale: String(c.rationale ?? '').slice(0, 500), ...(goal && author === 'claude' ? { goal } : {}) };
        await write({ type: 'MODULE_PROPOSED', module: mod }, `${id}:proposed`);
        const res = await evaluateOn(mod, ds, fs);
        if (!res.metrics) step(`“${mod.title}”: crashed or timed out in the sandbox. Discarded.`);
        else {
          step(`“${mod.title}”: ${res.metrics.score} vs ${incMetrics.score} (${Math.abs((res.lift ?? 0) * 100).toFixed(1)}% ${(res.lift ?? 0) >= 0 ? 'better' : 'worse'}, ${Math.round(res.conf * 100)}% confident; needs ${(res.margin * 100).toFixed(1)}% at 95%): ${res.passed ? 'PASSED' : 'not good enough'}`);
          if (res.passed && (!best || (res.lift ?? 0) > best.lift)) best = { id, lift: res.lift ?? 0, passed: true };
        }
      }
      // only the held-out winner is checked, once, on the untouched final set
      let finalPassed = false;
      if (best && !fs) step(`The winner waits: there is no untouched final set yet (needs ${MIN_FINAL_N} deliveries newer than the last one). Check it on the final set once more deliveries arrive.`);
      else if (best && fs) {
        const winner = cands.map((c) => String(c.code)).find((code) => moduleId(kind, code) === best!.id)!;
        const mod: ModuleDef = { id: best.id, kind, version: (inc.version ?? 0) + 1, title: '', code: winner, author, strategyVersion: evo.strategy.version, rationale: '' };
        const fr = await finalCheckOn(mod, ds, fs);
        finalPassed = !!fr?.passed;
        step(fr ? `Final check on ${fr.metrics.n.toLocaleString('en-IN')} untouched deliveries: ${fr.metrics.score} vs ${fr.baseline.score} (${Math.abs(fr.lift * 100).toFixed(1)}% ${fr.lift >= 0 ? 'better' : 'worse'}, ${Math.round(fr.conf * 100)}% confident): ${fr.passed ? 'PASSED' : 'not confirmed, so it does not go live'}` : 'Final check crashed. The winner does not go live.');
      }
      const realNeeded = kRef.current.workspace === 'live' && ds.source !== 'live';
      if (best && finalPassed && realNeeded) step('A winner passed both checks on simulated deliveries. It cannot run in Live until it also passes on your real ones: open it and test it there.');
      else if (best && finalPassed && auto && k.can('MODULE_PROMOTED')) {
        await write({ type: 'MODULE_PROMOTED', moduleId: best.id, kind, expectedLift: +best.lift.toFixed(4), auto: true }, `${best.id}:promote:auto`);
        step(`Autonomous mode: shipped the winner (${(best.lift * 100).toFixed(1)}% better on held-out). The final set it used is now retired. It is watched on live deliveries and rolled back if it underperforms.`);
      } else if (best && finalPassed) step(k.can('MODULE_PROMOTED') ? 'A winner passed both checks and is waiting for your approval below.' : 'A winner passed both checks and is waiting for an admin to approve it below.');
      // recursive step: every 8 attempts under a strategy, the strategy itself is rewritten
      const under = [...evo.modules.values()].filter((m) => m.author === 'claude' && m.strategyVersion === evo.strategy.version && gated(m.kind)).length + cands.length;
      if (author === 'claude' && under >= 8) {
        // a contributor cannot adopt a strategy: draft one for an admin and stop drafting while it waits (#6)
        const waiting = [...evo.strategies.keys()].some((v) => v > evo.strategy.version && !evo.strategyHistory.some((h) => h.version === v));
        if (k.can('STRATEGY_ADOPTED')) {
          step(`${under} attempts under strategy v${evo.strategy.version}. Rewriting the strategy itself`);
          await evolveStrategyInner(true);
        } else if (!waiting) {
          step(`${under} attempts under strategy v${evo.strategy.version}. Drafting a new strategy for an admin to adopt`);
          await evolveStrategyInner(false);
        } else step(`${under} attempts under strategy v${evo.strategy.version}. A drafted strategy is waiting for an admin to adopt it, so no new one is drafted.`);
      }
    } catch (e) {
      setError(e instanceof AiError ? e.message : (e as Error).message);
    } finally {
      busy.current = false;
      setJob((j) => (j ? { ...j, label: `${j.label}: done` } : null));
    }
  };

  // ---------- the meta-loop ----------
  const yieldOf = (v: number) => {
    const ms = [...evo.modules.values()].filter((m) => m.author === 'claude' && m.strategyVersion === v && m.passed != null);
    return { n: ms.length, rate: ms.length ? ms.filter((m) => m.passed).length / ms.length : 0 };
  };
  const evolveStrategyInner = async (auto: boolean) => {
    const cur = evo.strategy;
    const y = yieldOf(cur.version);
    // if the current strategy did worse than its parent, revert instead of building on it
    if (cur.parentVersion && y.n >= 8) {
      const py = yieldOf(cur.parentVersion);
      if (py.n >= 3 && y.rate < py.rate) {
        await write({ type: 'STRATEGY_ADOPTED', version: cur.parentVersion, reason: `Reverted: v${cur.version} passed ${Math.round(y.rate * 100)}% of attempts vs ${Math.round(py.rate * 100)}% under v${cur.parentVersion}` }, `strategy:revert:${cur.version}:${clock.now()}`);
        step(`Strategy v${cur.version} underperformed its parent. Reverted to v${cur.parentVersion}.`);
        return;
      }
    }
    // held-out results only: the final set's results never reach the rewriter (#88)
    const attempts = rewriterAttempts(evo);
    if (attempts.length < 2) throw new Error('Needs at least two scored attempts before the strategy can learn from them.');
    const r = await sampleJson(strategyPrompt(cur, attempts), { modelTier: 'complex', cache: false });
    const text = String(r?.text ?? '').trim();
    if (text.length < 40) throw new Error('Claude returned an empty strategy.');
    const version = Math.max(...evo.strategies.keys()) + 1;
    await write({ type: 'STRATEGY_PROPOSED', strategy: { version, text: text.slice(0, 2000), rationale: String(r?.rationale ?? '').slice(0, 300), parentVersion: cur.version } }, `strategy:${version}`);
    if (auto) {
      await write({ type: 'STRATEGY_ADOPTED', version, reason: `Self-rewritten after ${attempts.length} attempts (${Math.round(y.rate * 100)}% pass rate under v${cur.version})` }, `strategy:adopt:${version}`);
      step(`Adopted strategy v${version}: ${String(r?.rationale ?? '').slice(0, 140)}`);
    } else step(`Drafted strategy v${version}; adopt it on the Evolution page.`);
  };
  const evolveStrategy = async (auto = false) => {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    setJob({ label: 'Rewriting the improvement strategy', steps: [] });
    try {
      await evolveStrategyInner(auto);
    } catch (e) {
      setError(e instanceof AiError ? e.message : (e as Error).message);
    } finally {
      busy.current = false;
      setJob((j) => (j ? { ...j, label: `${j.label}: done` } : null));
    }
  };
  const adoptStrategy = (version: number, reason: string) => write({ type: 'STRATEGY_ADOPTED', version, reason }, `strategy:adopt:${version}:${clock.now()}`);

  // ---------- supervisor: watch promoted modules on deliveries after promotion ----------
  useEffect(() => {
    if (!liveBench || !k.canWrite) return;
    (async () => {
      for (const kind of GATED) {
        const m = evo.active[kind];
        if (!m || !m.promotedAt || m.watch || m.author === 'system') continue;
        const parent = goesBackTo(evo.modules, m) ?? (SEED[kind] as ModuleState); // what would run instead
        if (kind !== 'rule') {
          const items = (liveBench[kind] as Dataset['eta']).filter((i) => i.deliveredAt > m.promotedAt!);
          if (items.length < WATCH_MIN) continue;
          const a = (await scoreHours(kind, m.code, items)).metrics;
          const b = (await scoreHours(kind, parent.code, items)).metrics;
          if (!a || !b) continue;
          await closeWatch(m, lift(a, b), items.length);
        } else {
          const items = liveBench.rule.filter((i) => i.deliveredAt > m.promotedAt!);
          if (items.length < WATCH_MIN) continue;
          const a = (await scoreRule(m.code, items)).metrics;
          const b = (await scoreRule(parent.code, items)).metrics;
          if (!a || !b) continue;
          await closeWatch(m, lift(a, b), items.length);
        }
      }
    })().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveBench, evo.active.eta?.id, evo.active.rule?.id, evo.active.customs?.id]);
  // after the first live check the looks go on, on the latest deliveries, for as long as the version is live (#843)
  useEffect(() => {
    if (!liveBench || !k.canWrite) return;
    (async () => {
      for (const kind of GATED) {
        const m = evo.active[kind];
        if (!m?.promotedAt || !m.watch || m.author === 'system') continue;
        const parent = goesBackTo(evo.modules, m) ?? (SEED[kind] as ModuleState); // what would run instead
        const last = m.checks?.at(-1)?.until;
        let l: number, confWorse: number, items: { deliveredAt: number }[];
        if (kind !== 'rule') {
          const it = driftItems(liveBench[kind] as Dataset['eta'], m.promotedAt, last);
          if (!it) continue;
          items = it;
          const [a, b] = await Promise.all([scoreHours(kind, m.code, it), scoreHours(kind, parent.code, it)]);
          if (!a.metrics || !b.metrics) continue;
          l = lift(a.metrics, b.metrics);
          confWorse = pairedConfidence(a.errs, b.errs, true); // how sure that the parent is the better one
        } else {
          const it = driftItems(liveBench.rule, m.promotedAt, last);
          if (!it) continue;
          items = it;
          const [a, b] = await Promise.all([scoreRule(m.code, it), scoreRule(parent.code, it)]);
          if (!a.metrics || !b.metrics) continue;
          l = lift(a.metrics, b.metrics);
          confWorse = f1Confidence(a.fired, b.fired, it.map((t) => t.late));
        }
        const verdict = driftVerdict(l, confWorse);
        const until = items[items.length - 1].deliveredAt;
        const key = `${m.id}:live:${m.promotedAt}:${until}`;
        sameWorkspace(liveBench);
        await write({ type: 'LIVE_CHECKED', moduleId: m.id, lift: +l.toFixed(4), confWorse: +confWorse.toFixed(4), n: items.length, until, verdict, harness: HARNESS }, key);
        // a decline on practice shipments is shown, and only Live takes it out
        sameWorkspace(liveBench);
        if (verdict === 'worse' && k.workspace === 'live') await write({ type: 'MODULE_ROLLED_BACK', moduleId: m.id, kind, reason: `Live check: ${(-l * 100).toFixed(1)}% worse than the version before it on the latest ${items.length} deliveries, ${(Math.floor(confWorse * 1000) / 10).toFixed(1)}% sure`, auto: true, realizedLift: l }, `${key}:rollback`);
      }
    })().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveBench, evo.active.eta?.id, evo.active.rule?.id, evo.active.customs?.id, evo.active.eta?.watch, evo.active.rule?.watch, evo.active.customs?.watch]);

  // ---------- shadow running: waiting versions predict shipments in flight, unused, before the outcome (#843) ----------
  const shadowIds = shadowing(evo.modules.values()).map((m) => m.id).join('|');
  const shadowBusy = useRef(false);
  useEffect(() => {
    if (!shadowIds || !k.canWrite || k.status !== 'ready' || shadowBusy.current) return;
    shadowBusy.current = true;
    (async () => {
      const kk = kRef.current;
      const st = evoRef.current;
      const live = st.active.eta ?? (SEED.eta as ModuleState);
      const t = clock.now();
      let ctx: { hc: HistCache; net: NetIndex } | undefined;
      for (const m of shadowing(st.modules.values())) {
        const ships = nextBatch(kk.shipments.values(), st.shadow.get(shadowKey(m.id, live.id)), t);
        if (!ships.length) continue;
        if (!ctx) {
          const all = [...kk.shipments.values(), ...kk.archived.values()];
          ctx = { hc: new HistCache(all.filter((s) => s.actualDelivery)), net: new NetIndex(all) };
        }
        // both are given the same facts: the built-in arrival, not one another version has already moved
        const fs = ships.map((s) => features(s.builtinEta == null ? s : { ...s, predictedEta: s.builtinEta }, t, ctx!));
        const [a, b] = await Promise.all([runModule<unknown>(m.code, 'predictDelayH', fs, 5000), runModule<unknown>(live.code, 'predictDelayH', fs, 5000)]);
        if (!a.ok || !a.out || !b.ok || !b.out) continue;
        // where a version gives no number, the built-in arrival stands, as it does live
        const num = (o: { ok: boolean; v?: unknown }, i: number) => +(o.ok && typeof o.v === 'number' && Number.isFinite(o.v) ? Math.max(-240, Math.min(720, o.v)) : fs[i].carriedDelayH).toFixed(1);
        const rows = ships.map((s, i): ShadowRow => [s.id, s.plannedEta, num(a.out![i], i), num(b.out![i], i)]);
        await write({ type: 'SHADOW_PREDICTED', moduleId: m.id, liveId: live.id, rows }, `shadow:${m.id}:${live.id}:${rows[0][0]}:${rows.length}`);
      }
    })()
      .catch(() => {})
      .finally(() => (shadowBusy.current = false));
    // every five minutes, and when a version starts to wait or another goes live
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shadowIds, evo.active.eta?.id, k.canWrite, k.status, Math.floor(k.now / 300_000)]);
  const closeWatch = async (m: ModuleState, realized: number, n: number) => {
    sameWorkspace(liveBench!);
    // these events are shared and stored once per id, so Live's own check must not carry the sandbox's id (#908)
    const here = k.workspace === 'live' ? ':live' : '';
    const verdict = realized < -0.02 ? 'rolled_back' : 'held';
    await write({ type: 'WATCH_CLOSED', moduleId: m.id, expectedLift: m.expectedLift ?? 0, realizedLift: +realized.toFixed(4), n, verdict, harness: HARNESS }, `${m.id}:watch:t${HARNESS}${here}`);
    if (verdict !== 'rolled_back') return;
    sameWorkspace(liveBench!); // again: the workspace may have changed during the write above
    await write({ type: 'MODULE_ROLLED_BACK', moduleId: m.id, kind: m.kind, reason: `Live check: ${(-realized * 100).toFixed(1)}% worse than the version before it on ${n} new deliveries`, auto: true, realizedLift: realized }, `${m.id}:rollback:watch${here}`);
  };

  // ---------- autonomous mode ----------
  const turn = useRef(0);
  const improveRef = useRef(improve);
  improveRef.current = improve;
  useEffect(() => {
    if (!autonomous || !k.canWrite || k.status !== 'ready' || cyclesLeft <= 0) {
      setNextCycleAt(null);
      return;
    }
    const run = async () => {
      if (busy.current) return;
      // a hidden or offline tab (a laptop asleep overnight) only loses its calls half way: wait for the next turn (#6)
      if (document.hidden || navigator.onLine === false) {
        setNextCycleAt(clock.now() + cadenceMin * 60_000);
        return;
      }
      const kind = GATED[turn.current++ % GATED.length];
      setCyclesLeft((c) => c - 1);
      await improveRef.current(kind, true);
      setNextCycleAt(clock.now() + cadenceMin * 60_000);
    };
    setNextCycleAt(clock.now() + 8000);
    const first = setTimeout(run, 8000);
    const iv = setInterval(run, cadenceMin * 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(iv);
    };
  }, [autonomous, k.canWrite, k.status, cyclesLeft > 0, cadenceMin, source]);

  // ---------- generated views ----------
  const viewData = useCallback(() => {
    const kk = kRef.current;
    return {
      now: clock.now(),
      shipments: [...kk.shipments.values(), ...kk.archived.values()].slice(0, 600).map((s) => ({
        ref: s.plan.ref,
        client: CLIENT[s.plan.clientId]?.short ?? s.plan.clientId,
        lane: s.plan.sim?.profile ?? 'Manual',
        modes: s.modes,
        status: s.status,
        carriers: [...new Set(s.legs.map((l) => PARTY[l.partyId]?.name ?? l.partyId))],
        plannedEta: s.plannedEta,
        predictedEta: s.predictedEta,
        deliveredAt: s.actualDelivery ?? null,
        // the measures' own on-time rule, so a generated view counts late the way every screen does (rule 9, #6)
        onTime: s.actualDelivery ? onTime(s) : null,
        delayH: s.actualDelivery ? Math.round(((s.actualDelivery - s.plannedEta) / 36e5) * 10) / 10 : null,
        mainMode: primaryMode(s),
        mainCarrier: PARTY[(s.legs.find((l) => l.mode === primaryMode(s)) ?? s.legs[0])?.partyId ?? '']?.name ?? null,
        driftH: Math.round(s.driftH * 10) / 10,
        weightKg: s.plan.weightKg ?? null,
        origin: LOC[s.plan.origin]?.name ?? s.plan.origin,
        destination: LOC[s.plan.destination]?.name ?? s.plan.destination,
      })),
      exceptions: kk.exceptions.slice(0, 600).map((x) => ({ ref: kk.shipments.get(x.shipmentId)?.plan.ref ?? x.shipmentId, client: CLIENT[kk.shipments.get(x.shipmentId)?.plan.clientId ?? '']?.short ?? '', rule: x.rule, severity: x.severity, state: x.state, openedAt: x.openedAt })),
      invoices: kk.invoices.slice(0, 400).map((i) => ({ carrier: PARTY[i.partyId]?.name ?? i.partyId, ccy: i.ccy, total: i.total, totalInr: Math.round(toInr(i.total, i.ccy)), overbilledInr: Math.round(i.overbilledInr), status: i.status, receivedAt: i.receivedAt })),
    };
  }, []);
  const runView = async (code: string) => {
    const r = await runModule<unknown>(code, 'view', [viewData()], 4000);
    if (!r.ok || !r.out?.[0]) throw new Error(r.error ?? 'The view did not run');
    const o = r.out[0];
    if (!o.ok) throw new Error(`The view crashed: ${o.e}`);
    return validateSpec(o.v);
  };
  const draftView = async (question: string) => {
    const d = viewData() as { shipments: unknown[]; exceptions: unknown[]; invoices: unknown[] };
    const r = await sampleJson(viewPrompt(question, { shipments: d.shipments.slice(0, 3), exceptions: d.exceptions.slice(0, 2), invoices: d.invoices.slice(0, 2) }), { modelTier: 'complex', cache: false });
    const bad = validateCode(r?.code, ['view']);
    if (bad) throw new Error(`Claude’s code was unusable: ${bad}`);
    const code = String(r.code);
    const spec = await runView(code);
    return { module: { id: moduleId('view', code), kind: 'view' as const, version: 1, title: String(r.title ?? spec.title).slice(0, 80), code, author: 'claude' as const, strategyVersion: evo.strategy.version, rationale: String(r.rationale ?? '').slice(0, 400), goal: question.slice(0, 300) }, spec };
  };
  const pinView = async (module: ModuleDef) => {
    if (!evo.modules.has(module.id)) await write({ type: 'MODULE_PROPOSED', module }, `${module.id}:proposed`);
    await write({ type: 'MODULE_PROMOTED', moduleId: module.id, kind: 'view', expectedLift: 0, auto: false }, `${module.id}:promote:${clock.now()}`);
  };
  const unpinView = (m: ModuleState) => rollback(m, 'Unpinned');
  const proposeView = async (module: ModuleDef) => {
    if (!evo.modules.has(module.id)) await write({ type: 'MODULE_PROPOSED', module }, `${module.id}:proposed`);
  };

  // ---------- learned importers ----------
  const teachFormat = async (headers: string[], rows: Record<string, string>[]) => {
    const r = await sampleJson(mapperPrompt(headers, rows), { modelTier: 'complex', cache: false });
    const bad = validateCode(r?.code, ['detect', 'mapRow']);
    if (bad) throw new Error(`Claude’s code was unusable: ${bad}`);
    const code = String(r.code);
    const sample = rows.slice(0, 200);
    const det = await runModule<boolean>(code, 'detect', [headers], 3000);
    const mapped = await runModule<unknown>(code, 'mapRow', sample, 5000);
    if (!mapped.ok || !mapped.out) throw new Error(mapped.error ?? 'The importer did not run');
    let good = 0,
      errs = 0;
    mapped.out.forEach((o, i) => {
      if (!o.ok) return errs++;
      const c = mappedCandidate(o.v, i + 1);
      if (c.ref && c.code && c.at) good++;
    });
    const metrics: Metrics = { score: +(good / Math.max(1, sample.length)).toFixed(3), higherIsBetter: true, label: 'Rows read cleanly', n: sample.length, errors: errs, ms: Math.round(mapped.ms), detail: { 'Recognises this file': det.ok && det.out?.[0]?.ok && det.out[0].v === true ? 'yes' : 'no' } };
    return { module: { id: moduleId('mapper', code), kind: 'mapper' as const, version: 1, title: String(r.title ?? 'Learned format').slice(0, 60), code, author: 'claude' as const, strategyVersion: evo.strategy.version, rationale: String(r.rationale ?? '').slice(0, 300), goal: headers.join(', ').slice(0, 300) }, metrics };
  };
  const adoptMapper = async (module: ModuleDef, metrics: Metrics) => {
    if (!evo.modules.has(module.id)) await write({ type: 'MODULE_PROPOSED', module }, `${module.id}:proposed`);
    await write({ type: 'MODULE_EVALUATED', moduleId: module.id, metrics, passed: metrics.score >= 0.7, margin: 0 }, `${module.id}:eval`);
    await write({ type: 'MODULE_PROMOTED', moduleId: module.id, kind: 'mapper', expectedLift: 0, auto: false }, `${module.id}:promote`);
  };

  const api: EvolutionApi = {
    dataset,
    liveBench,
    worldBench,
    worldInfo,
    source,
    setSource,
    worldCfg,
    setWorldCfg,
    generateWorld,
    progress,
    building,
    buildDataset: build,
    candidates,
    setCandidates,
    cadenceMin,
    setCadenceMin,
    deliveredN,
    incumbent,
    job,
    error,
    autonomous,
    setAutonomous,
    cyclesLeft,
    addCycles: (n) => setCyclesLeft((c) => c + n),
    nextCycleAt,
    improve,
    evaluate,
    checkFinal,
    testReal,
    impact,
    standing,
    weakSpots,
    finalSet,
    promote,
    reject,
    rollback,
    evolveStrategy,
    adoptStrategy,
    viewData,
    draftView,
    runView,
    pinView,
    proposeView,
    unpinView,
    teachFormat,
    adoptMapper,
    minDelivered: MIN_DELIVERED,
  };
  useRegisterEvolution(api);
  return null;
}
