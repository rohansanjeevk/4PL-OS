// Learned settings. The OS improves these, never its own code.
// Every value lives inside hard bounds; every change is a versioned event.
import type { MilestoneCode, Mode } from './types';
import { MODE_SLA } from './sla';

export type LoopKind = 'eta' | 'rules' | 'aliases' | 'weights';

export interface EtaParams {
  laneDelayH: Record<string, number>; // lane profile -> typical delay at delivery, hours
}
export interface RuleParams {
  etaDriftH: Record<Mode, number>; // alert threshold (the definition of "late" stays fixed)
}
export interface AliasParams {
  status: Record<string, MilestoneCode>;
  location: Record<string, string>;
}
export interface WeightParams {
  cost: number;
  onTime: number;
  accept: number;
}
export interface LearnedConfig {
  eta: EtaParams & { version: number };
  rules: RuleParams & { version: number };
  aliases: AliasParams & { version: number };
  weights: WeightParams & { version: number };
}

export const DEFAULT_CONFIG: LearnedConfig = {
  eta: { version: 0, laneDelayH: {} },
  rules: { version: 0, etaDriftH: { ocean: MODE_SLA.ocean.etaDriftH, air: MODE_SLA.air.etaDriftH, road: MODE_SLA.road.etaDriftH, warehouse: MODE_SLA.warehouse.etaDriftH } },
  aliases: { version: 0, status: {}, location: {} },
  weights: { version: 0, cost: 0.5, onTime: 0.3, accept: 0.2 },
};

// Hard bounds: no proposal, human or machine, can leave these.
export const BOUNDS = {
  etaDelayMaxH: 7 * 24,
  ruleMultMin: 0.5,
  ruleMultMax: 3,
  weightMin: 0.1,
};

export function clampRules(p: RuleParams): RuleParams {
  const out = { ...p.etaDriftH };
  for (const m of Object.keys(out) as Mode[]) {
    const base = MODE_SLA[m].etaDriftH;
    out[m] = Math.min(base * BOUNDS.ruleMultMax, Math.max(base * BOUNDS.ruleMultMin, out[m]));
  }
  return { etaDriftH: out };
}
export function clampEta(p: EtaParams): EtaParams {
  return { laneDelayH: Object.fromEntries(Object.entries(p.laneDelayH).map(([k, v]) => [k, Math.min(BOUNDS.etaDelayMaxH, Math.max(0, v))])) };
}
export function clampWeights(w: WeightParams): WeightParams {
  const c = Math.max(BOUNDS.weightMin, w.cost),
    o = Math.max(BOUNDS.weightMin, w.onTime),
    a = Math.max(BOUNDS.weightMin, w.accept);
  const t = c + o + a;
  return { cost: +(c / t).toFixed(2), onTime: +(o / t).toFixed(2), accept: +(a / t).toFixed(2) };
}

// The active config, set by the kernel from events (like FX). Pure functions read it,
// and backtests swap it temporarily with withConfig().
let ACTIVE: LearnedConfig = structuredClone(DEFAULT_CONFIG);
export const active = () => ACTIVE;
export function setActive(c: LearnedConfig) {
  ACTIVE = c;
}
export function withConfig<T>(c: LearnedConfig, fn: () => T): T {
  const prev = ACTIVE;
  ACTIVE = c;
  try {
    return fn();
  } finally {
    ACTIVE = prev;
  }
}
