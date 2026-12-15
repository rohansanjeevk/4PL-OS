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
