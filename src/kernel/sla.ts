import { applySensorLimits } from './sensors';
import { contractsInForce, mergedIds } from './mergedids';
import type { Mode, Severity } from './types';
import type { FamilyId } from './eventfamily';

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

/**
 * A revised time counts as a further delay when it is later than the shipment was already running by more
 * than the mode's standard delay limit (`MODE_SLA[mode].etaDriftH`). The standard limit is used, not the
 * alert threshold the system may tune for itself, so the map does not move when alerting is tuned.
 */
export const delayLimitH = (mode: Mode) => MODE_SLA[mode].etaDriftH;

/** Per-lane overrides of the mode thresholds, keyed `mode|from|to` (#99). Filled by applySla from SLA_SET events. */
export const LANE_SLA: Record<string, Partial<ModeThresholds>> = {};
export const laneSlaKey = (mode: Mode, from: string, to: string) => `${mode}|${from}|${to}`;

/** The lane-override queues (#2010): by which of the three shown values an override sets; every value is all three. */
export type LaneOverrideQueue = 'customs' | 'drift' | 'grace' | 'every' | 'all';
export function filterLaneOverrides<T extends Partial<ModeThresholds>>(rows: readonly (readonly [string, T])[], queue: LaneOverrideQueue): (readonly [string, T])[] {
  if (queue === 'customs') return rows.filter(([, o]) => o.customsH != null);
  if (queue === 'drift') return rows.filter(([, o]) => o.etaDriftH != null);
  if (queue === 'grace') return rows.filter(([, o]) => o.milestoneGraceH != null);
  if (queue === 'every') return rows.filter(([, o]) => o.etaDriftH != null && o.milestoneGraceH != null && o.customsH != null);
  return [...rows];
}
/** The thresholds for one leg: its lane's own values where set, its mode's otherwise. */
export function legSla(l: { mode: Mode; from: string; to: string }): ModeThresholds {
  const o = LANE_SLA[laneSlaKey(l.mode, l.from, l.to)];
  return o ? { ...MODE_SLA[l.mode], ...o } : MODE_SLA[l.mode];
}
/** Whether a finished leg was on time: its last step came within the leg's own grace of plan. Null while it is under way. */
export function legOnTime(l: { mode: Mode; from: string; to: string; milestones: { act?: number; plannedAt: number }[] }): boolean | null {
  const end = l.milestones[l.milestones.length - 1];
  return end?.act == null ? null : (end.act - end.plannedAt) / 3600_000 <= legSla(l).etaDriftH;
}
const mainMode = (modes: Mode[]): Mode => (modes.includes('ocean') ? 'ocean' : modes.includes('air') ? 'air' : modes.includes('road') ? 'road' : 'warehouse');
/** A shipment's main-leg lane override, if the team set one (more specific than any mode-level tuning). */
export function shipLaneOverride(s: { modes: Mode[]; legs: { mode: Mode; from: string; to: string }[] }): Partial<ModeThresholds> | undefined {
  const m = mainMode(s.modes ?? []);
  const l = s.legs?.find((x) => x.mode === m);
  return l ? LANE_SLA[laneSlaKey(l.mode, l.from, l.to)] : undefined;
}
/**
 * What a client's own contract sets (#126), keyed by client id and filled by applySla from CLIENT_CONTRACT_SET
 * events: the hours past plan before a delivery counts as late, per main mode, and the hours allowed for proof
 * of delivery, plus exception deadlines by severity. More specific than the lane, the mode or the tier.
 */
export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;
export type ClockTerms = Partial<Record<'ackH' | 'resolveH', Partial<Record<Severity, number>>>>;
type ClientSla = ClockTerms & { late?: Partial<Record<Mode, number>>; podH?: number };
export const CLIENT_SLA: Record<string, ClientSla> = {};

export function cleanClocks(terms?: ClockTerms | null): ClockTerms {
  const out: ClockTerms = {};
  for (const key of ['ackH', 'resolveH'] as const) {
    for (const severity of SEVERITIES) {
      const h = terms?.[key]?.[severity];
      if (typeof h === 'number' && h >= 0.01 && okH(h)) (out[key] ??= {})[severity] = h;
    }
  }
  return out;
}

export function exceptionHours(clientId: string, tier: string, severity: Severity) {
  const profile = CLIENT_PROFILES[tier] ?? CLIENT_PROFILES.standard;
  const ack = CLIENT_SLA[clientId]?.ackH?.[severity];
  const resolve = CLIENT_SLA[clientId]?.resolveH?.[severity];
  return {
    ackH: ack ?? profile.ackH[severity],
    resolveH: resolve ?? profile.resolveH[severity],
    clockSource: { ack: ack != null ? 'contract' : 'tier', resolve: resolve != null ? 'contract' : 'tier' } as const,
  };
}
type OfClient = { plan?: { clientId: string } };
/** The client's own late allowance for this shipment's main mode, if its contract sets one. */
export function clientLateH(s: { modes: Mode[] } & OfClient): number | undefined {
  const c = s.plan && CLIENT_SLA[s.plan.clientId];
  return c?.late?.[mainMode(s.modes ?? [])];
}
/** The thresholds for a whole shipment: those of its main leg (the first leg of its main mode), with the client's own late allowance where its contract sets one. */
export function shipSla(s: { modes: Mode[]; legs: { mode: Mode; from: string; to: string }[] } & OfClient): ModeThresholds {
  const m = mainMode(s.modes ?? []);
  const l = s.legs?.find((x) => x.mode === m);
  const base = l ? legSla(l) : MODE_SLA[m];
  const own = clientLateH(s);
  return own != null ? { ...base, etaDriftH: own } : base;
}

/** Late against its own SLA drift threshold — the one definition screens share (#675 slice 6; it lived
 *  in ui/Overview, which pulled the whole Overview into every lazy screen that asked). */
export const isLate = (s: { driftH: number; modes: Mode[]; legs: { mode: Mode; from: string; to: string }[] } & OfClient) => s.driftH > shipSla(s).etaDriftH;
/** The hours allowed for proof of delivery: the client's contract where it says, the tier's otherwise. */
export const podHours = (clientId: string, tier: string) => CLIENT_SLA[clientId]?.podH ?? (CLIENT_PROFILES[tier] ?? CLIENT_PROFILES.standard).podH;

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

/** Security-pack family of each SlaEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const SLA_EVENT_FAMILY: Record<SlaEvent['type'], FamilyId> = {
  SLA_SET: 'terms',
};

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
  for (const k of Object.keys(CLIENT_SLA)) delete CLIENT_SLA[k];
  applySensorLimits(events); // a client's cargo sensor limits are held the same way (#186)
  const log: SlaChange[] = [];
  // each client's own allowances from its contract, or from the one it was merged into (#744); the rest of the contract
  // is projected in clientcontract.ts
  for (const c of contractsInForce<ClientSla>(events, mergedIds(events))) {
    const late: Partial<Record<Mode, number>> = {};
    for (const m of Object.keys(DEFAULT_MODE) as Mode[]) if (okH(c.terms.late?.[m])) late[m] = c.terms.late![m];
    const podH = okH(c.terms.podH) ? c.terms.podH : undefined;
    const clocks = cleanClocks(c.terms);
    if (Object.keys(clocks).length || Object.keys(late).length || podH != null)
      for (const id of c.covers) CLIENT_SLA[id] = { ...clocks, ...(Object.keys(late).length ? { late } : {}), ...(podH != null ? { podH } : {}) };
  }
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
