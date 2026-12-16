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

/** Per-lane overrides of the mode thresholds, keyed `mode|from|to` (#99). Filled by applySla from SLA_SET events. */
export const LANE_SLA: Record<string, Partial<ModeThresholds>> = {};
export const laneSlaKey = (mode: Mode, from: string, to: string) => `${mode}|${from}|${to}`;
/** The thresholds for one leg: its lane's own values where set, its mode's otherwise. */
export function legSla(l: { mode: Mode; from: string; to: string }): ModeThresholds {
  const o = LANE_SLA[laneSlaKey(l.mode, l.from, l.to)];
  return o ? { ...MODE_SLA[l.mode], ...o } : MODE_SLA[l.mode];
}
const mainMode = (modes: Mode[]): Mode => (modes.includes('ocean') ? 'ocean' : modes.includes('air') ? 'air' : modes.includes('road') ? 'road' : 'warehouse');
/** A shipment's main-leg lane override, if the team set one (more specific than any mode-level tuning). */
export function shipLaneOverride(s: { modes: Mode[]; legs: { mode: Mode; from: string; to: string }[] }): Partial<ModeThresholds> | undefined {
  const m = mainMode(s.modes ?? []);
  const l = s.legs?.find((x) => x.mode === m);
  return l ? LANE_SLA[laneSlaKey(l.mode, l.from, l.to)] : undefined;
}
/** The thresholds for a whole shipment: those of its main leg (the first leg of its main mode). */
export function shipSla(s: { modes: Mode[]; legs: { mode: Mode; from: string; to: string }[] }): ModeThresholds {
  const m = mainMode(s.modes ?? []);
  const l = s.legs?.find((x) => x.mode === m);
  return l ? legSla(l) : MODE_SLA[m];
}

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
  | { type: 'SLA_SET'; scope: 'lane'; key: string; values: Partial<ModeThresholds> | null }
  | { type: 'SLA_SET'; scope: 'tier'; key: string; values: Partial<ClientProfile> | null };
export interface SlaChange {
  scope: 'mode' | 'tier' | 'lane';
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
  for (const k of Object.keys(LANE_SLA)) delete LANE_SLA[k];
  const log: SlaChange[] = [];
  for (const e0 of events) {
    if (e0.type !== 'SLA_SET') continue;
    const e = e0 as unknown as SlaEvent & { recordedAt: number; actor: string };
    if (e.scope === 'mode' && DEFAULT_MODE[e.key]) MODE_SLA[e.key] = e.values ? { ...MODE_SLA[e.key], ...cleanMode(e.values) } : clone(DEFAULT_MODE[e.key]);
    else if (e.scope === 'lane' && /^(ocean|air|road|warehouse)\|[^|]+\|[^|]+$/.test(e.key)) {
      const v = e.values ? cleanMode(e.values) : null;
      if (v && Object.keys(v).length) LANE_SLA[e.key] = { ...(LANE_SLA[e.key] ?? {}), ...v };
      else delete LANE_SLA[e.key];
    } else if (e.scope === 'tier' && DEFAULT_PROFILES[e.key]) CLIENT_PROFILES[e.key] = e.values ? { ...CLIENT_PROFILES[e.key], ...cleanProfile(e.values) } : clone(DEFAULT_PROFILES[e.key]);
    else continue;
    log.push({ scope: e.scope, key: e.key, at: e.recordedAt, actor: e.actor, reset: !e.values });
  }
  return log;
}
