// Tracking links for a consignee (#382): one shipment, read only, no sign-in. A team contributor, or the client in
// the portal, makes a link for one live shipment and sends it on; the page (track.html) calls one database function
// that checks the link's token and reads the client-safe copy of the log (supabase/migrations/…_tracking_links.sql).
// The copy is already an allowlist with no money in it (rule 11); the link narrows it again: no client, no order
// lines, no PO number and no carrier. Nothing simulated reaches it, since the copy holds live events only (rule 8).
//
// The arrival range is the app's conformal range (kernel/conformal.ts, #245). A consignee cannot read the team's past
// deliveries, so the maker's app stores the calibration bands for the shipment's mode with the link: numbers only.
import type { KernelEvent } from './types';
import { project } from './projector';
import { trackingView, type TrackRow } from './client';
import { BUCKETS, COVERAGE, rangeFor, type ArrivalRange, type Band, type Calibration } from './conformal';

/** The id the database gives a shipment's client on a link's copy (`tracking_safe`). */
export const LINK_CLIENT = 'link';
/** With no end date chosen, a link runs until this many days after delivery. */
export const DAYS_AFTER_DELIVERY = 30;

export const trackingLinkUrl = (origin: string, token: string) => `${origin.replace(/\/+$/, '')}/track.html#t=${token}`;

/** One stored band, keyed by bucket id (`d1`, `d3`, `d7`, `far`, or `*` for the whole mode). */
export type LinkBands = Record<string, { loH: number; hiH: number; n: number }>;

/** The bands of one mode, to keep with a link. */
export function bandsFor(cal: Calibration, mode: string): LinkBands {
  const out: LinkBands = {};
  for (const id of [...BUCKETS.map((b) => b.id), '*']) {
    const b = cal.bands.get(`${mode}|${id}`);
    if (b) out[id] = { loH: b.loH, hiH: b.hiH, n: b.n };
  }
  return out;
}

/** A calibration again, from the bands kept with a link. */
export function calibrationFrom(bands: LinkBands | undefined, mode: string): Calibration {
  const m = new Map<string, Band>();
  for (const [id, b] of Object.entries(bands ?? {})) m.set(`${mode}|${id}`, { loH: b.loH, hiH: b.hiH, n: b.n, from: id === '*' ? 'mode' : 'bucket' });
  return { bands: m, coverage: COVERAGE };
}

export interface TrackPage {
  row: TrackRow;
  range: ArrivalRange | null;
  /** proof of delivery received */
  pod: boolean;
}

/** What the page shows, from the events the link returns. Null when they hold no shipment. */
export function trackPage(events: KernelEvent[], bands: LinkBands | undefined, now: number): TrackPage | null {
  const ships = project(events, now);
  const row = trackingView(ships.values(), LINK_CLIENT)[0];
  if (!row) return null;
  const s = ships.get(row.id)!;
  const range = rangeFor(s, calibrationFrom(bands, row.mode), now);
  const pod = s.legs.some((l) => l.milestones.some((m) => m.code === 'DELIVERED' && m.pod)) || events.some((e) => e.type === 'POD_UPLOADED');
  return { row, range, pod };
}

/** One link as the team or the client sees it on the shipment. */
export interface TrackingLinkRow {
  id: string;
  createdAt: number;
  /** the end date its maker chose; none means 30 days after delivery */
  expiresAt?: number;
  revokedAt?: number;
}
export type TrackLinkState = 'on' | 'off' | 'ended';
export function trackLinkState(l: TrackingLinkRow, now: number, deliveredAt?: number): TrackLinkState {
  if (l.revokedAt != null) return 'off';
  const until = l.expiresAt ?? (deliveredAt != null ? deliveredAt + DAYS_AFTER_DELIVERY * 864e5 : Infinity);
  return now > until ? 'ended' : 'on';
}
export const TRACK_STATE_WORDS: Record<TrackLinkState, string> = { on: 'Working', off: 'Turned off', ended: 'Ended' };
