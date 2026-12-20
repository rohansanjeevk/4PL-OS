// The pooled data store (#546), as the app sees it. The store itself is in the team database
// (supabase/migrations/20261220134100_pooled_store.sql): consent is read there from the team's own log, every row is
// checked again, and pooled figures come out only above the group sizes below. This file holds the shapes, the
// thresholds, and the sink that puts the store behind `sources.sharing` when the standalone app is signed in.
// Pure: no React, no storage.
import type { SharingSink } from './sources';
import type { SharingBatch, SharingUse } from './datasharing';
import type { Mode } from './types';

/** A pooled benchmark is shown only when at least this many teams and prices stand behind it (#507). */
export const POOL_MIN_TEAMS = 5;
export const POOL_MIN_PRICES = 20;
/** The store takes one batch per team and use an hour. */
export const POOL_RESEND_MINUTES = 60;

export interface PoolStatus {
  use: SharingUse;
  /** when the consent in force began, as the store reads it from the team's log; absent when the use is off */
  consentedFrom?: number;
  rowsHeld: number;
  contributedAt?: number;
  withdrawnAt?: number;
}

export interface PooledBenchmark {
  mode: Mode;
  from: string;
  to: string;
  unit: string;
  week: string;
  teams: number;
  prices: number;
  /** the middle of the teams' prices, ₹, with the quarter points as its range */
  priceInr: number;
  lowInr: number;
  highInr: number;
}

/** What the Supabase provider offers (`Backend['pool']`). */
export interface PoolApi {
  contribute: (batch: SharingBatch) => Promise<number>;
  withdraw: () => Promise<number>;
  status: () => Promise<PoolStatus[]>;
  benchmarks: () => Promise<PooledBenchmark[]>;
}

/** The pooled store as the outgoing seam: `sources.sharing` in the artifact (off), this when signed in to the team database. */
export function poolSink(pool: PoolApi | undefined, fallback: SharingSink): SharingSink {
  if (!pool) return fallback;
  return {
    id: 'pool',
    label: 'The pooled data store in the team database',
    enabled: true,
    send: async (batch) => ({ accepted: batch.rows.length ? await pool.contribute(batch) : 0 }),
  };
}

/** Send each batch; one refused batch does not stop the others. Empty batches are not sent. */
export async function sendAll(sink: SharingSink, batches: readonly SharingBatch[]): Promise<{ use: SharingUse; accepted: number; error?: string }[]> {
  const out: { use: SharingUse; accepted: number; error?: string }[] = [];
  if (!sink.enabled) return out;
  for (const b of batches) {
    if (!b.rows.length) continue;
    try {
      out.push({ use: b.use, ...(await sink.send(b)) });
    } catch (x) {
      out.push({ use: b.use, accepted: 0, error: (x as { message?: string })?.message ?? String(x) });
    }
  }
  return out;
}

/** True when a use that was on is now off: the store should delete what it holds for it. */
export const turnedOff = (before: Record<SharingUse, boolean>, after: Record<SharingUse, boolean>) => (Object.keys(before) as SharingUse[]).some((u) => before[u] && !after[u]);

/** Keep only figures above the thresholds, whatever the store sent (it applies them too). */
export const shownBenchmarks = (rows: readonly PooledBenchmark[]) => rows.filter((r) => r.teams >= POOL_MIN_TEAMS && r.prices >= POOL_MIN_PRICES && r.priceInr > 0);
