import type { Mode, Severity } from './types';

// SLA profiles. Benchmarked/assumed defaults (not contract values) — replace per client.
// All durations in hours.
export interface ModeThresholds {
  etaDriftH: number; // predicted vs planned delivery before it counts as a delay exception
  milestoneGraceH: number; // a planned milestone can be this late before "overdue"
  silenceH?: number; // active leg with no event for this long (road)
  customsH?: number; // arrival/discharge to customs cleared
}

export const MODE_SLA: Record<Mode, ModeThresholds> = {
  ocean: { etaDriftH: 24, milestoneGraceH: 12, customsH: 48 },
  air: { etaDriftH: 6, milestoneGraceH: 3, customsH: 24 },
  road: { etaDriftH: 4, milestoneGraceH: 2, silenceH: 6 },
  warehouse: { etaDriftH: 24, milestoneGraceH: 24 },
};

export interface ClientProfile {
  ackH: Record<Severity, number>;
  resolveH: Record<Severity, number>;
  podH: number;
}

export const CLIENT_PROFILES: Record<string, ClientProfile> = {
  standard: {
    ackH: { critical: 1, high: 2, medium: 4, low: 8 },
    resolveH: { critical: 12, high: 24, medium: 48, low: 72 },
    podH: 24,
  },
  premium: {
    ackH: { critical: 0.5, high: 1, medium: 2, low: 4 },
    resolveH: { critical: 6, high: 12, medium: 24, low: 48 },
    podH: 12,
  },
};

// ---------- team changes to the thresholds ----------
// The tables above are the defaults. A team changes them with SLA_SET events; applySla() puts the defaults
// back and replays the changes in order, in place, so every screen and rule reading MODE_SLA or
// CLIENT_PROFILES sees the team's values. A change with `values: null` returns that row to its default.
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const DEFAULT_MODE = clone(MODE_SLA);
const DEFAULT_PROFILES = clone(CLIENT_PROFILES);
export const defaultModeSla = (m: Mode) => DEFAULT_MODE[m];
export const defaultProfile = (tier: string) => DEFAULT_PROFILES[tier];

export type SlaEvent =
  | { type: 'SLA_SET'; scope: 'mode'; key: Mode; values: Partial<ModeThresholds> | null }
  | { type: 'SLA_SET'; scope: 'tier'; key: string; values: Partial<ClientProfile> | null };
export interface SlaChange {
  scope: 'mode' | 'tier';
  key: string;
  at: number;
  actor: string;
  reset: boolean;
}
const MAX_H = 24 * 90;
const okH = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= MAX_H;
/** Only positive hours up to 90 days are accepted; anything else in a change is ignored. */
export function cleanMode(v: Partial<ModeThresholds>): Partial<ModeThresholds> {
  const out: Partial<ModeThresholds> = {};
  for (const k of ['etaDriftH', 'milestoneGraceH', 'silenceH', 'customsH'] as const) if (okH(v[k])) out[k] = v[k];
  return out;
}
export function cleanProfile(v: Partial<ClientProfile>): Partial<ClientProfile> {
  const out: Partial<ClientProfile> = {};
  for (const k of ['ackH', 'resolveH'] as const) {
    const r = v[k];
    if (r && (['critical', 'high', 'medium', 'low'] as Severity[]).every((s) => okH(r[s]))) out[k] = { ...r };
  }
  if (okH(v.podH)) out.podH = v.podH;
  return out;
}
export function applySla(events: { type: string; recordedAt: number; actor: string }[]): SlaChange[] {
  for (const m of Object.keys(DEFAULT_MODE) as Mode[]) MODE_SLA[m] = clone(DEFAULT_MODE[m]);
  for (const k of Object.keys(CLIENT_PROFILES)) if (!DEFAULT_PROFILES[k]) delete CLIENT_PROFILES[k];
  for (const k of Object.keys(DEFAULT_PROFILES)) CLIENT_PROFILES[k] = clone(DEFAULT_PROFILES[k]);
  const log: SlaChange[] = [];
  for (const e0 of events) {
    if (e0.type !== 'SLA_SET') continue;
    const e = e0 as unknown as SlaEvent & { recordedAt: number; actor: string };
    if (e.scope === 'mode' && DEFAULT_MODE[e.key]) MODE_SLA[e.key] = e.values ? { ...MODE_SLA[e.key], ...cleanMode(e.values) } : clone(DEFAULT_MODE[e.key]);
    else if (e.scope === 'tier' && DEFAULT_PROFILES[e.key]) CLIENT_PROFILES[e.key] = e.values ? { ...CLIENT_PROFILES[e.key], ...cleanProfile(e.values) } : clone(DEFAULT_PROFILES[e.key]);
    else continue;
    log.push({ scope: e.scope, key: e.key, at: e.recordedAt, actor: e.actor, reset: !e.values });
  }
  return log;
}
