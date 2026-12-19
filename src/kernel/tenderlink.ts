// Carrier tender links (#381, part of #12): a carrier answers a tender, and later confirms pickup and delivery, from a
// link with no account, as a driver sends proof of delivery (#135). A team member makes a link for one tender sent in
// the live workspace and sends it themselves; the carrier's page (tender.html) calls database functions that check
// the link's token (supabase/migrations/…_tender_links.sql). No Edge Function and no email provider.
//
// The carrier sees what `carrierView` builds here, cut again to the same allowlist by the database: the load, the
// leg, and the tender's own rate and deadline taken from the log. Never margin, the client, other carriers or their
// prices (rule 11). An answer arrives as the usual TENDER_RESPONSE (via 'link'), with the vehicle and the driver's
// phone on an acceptance. Times arrive as milestone candidates in Intake for a person to check (rule 7).
import type { LoadState, TenderState } from './orders';
import { LOC, PARTY } from './ref';

/** What the carrier is shown: the database keeps these keys only, and adds the tender's id, leg, rate, currency and deadline. */
export interface CarrierView {
  ref: string;
  mode: string;
  from: string;
  to: string;
  fromId: string;
  toId: string;
  readyAt: number;
  requiredAt: number;
  pieces?: number;
  weightKg: number;
  volumeCbm: number;
  equipment: string;
  lastLeg: boolean;
  carrier: string;
}
export const CARRIER_VIEW_KEYS = ['ref', 'mode', 'from', 'to', 'fromId', 'toId', 'readyAt', 'requiredAt', 'pieces', 'weightKg', 'volumeCbm', 'equipment', 'lastLeg', 'carrier'] as const;

export function carrierView(load: LoadState, t: TenderState, pieces?: number): CarrierView {
  const leg = load.legs.find((l) => l.seq === t.legSeq);
  if (!leg) throw new Error(`Load ${load.ref} has no leg ${t.legSeq}.`);
  const eq = load.equipment;
  return {
    ref: load.ref,
    mode: leg.mode,
    from: LOC[leg.from]?.name ?? leg.from,
    to: LOC[leg.to]?.name ?? leg.to,
    fromId: leg.from,
    toId: leg.to,
    readyAt: load.startAt,
    requiredAt: load.requiredAt,
    ...(pieces != null && Number.isFinite(pieces) ? { pieces } : {}),
    weightKg: Math.round(load.weightKg),
    volumeCbm: Math.round(load.volumeCbm * 10) / 10,
    equipment: eq ? `${eq.count} × ${eq.type}` : '',
    lastLeg: leg.seq === Math.max(...load.legs.map((l) => l.seq)),
    carrier: PARTY[t.partyId]?.name ?? t.partyId,
  };
}

export const tenderLinkUrl = (origin: string, token: string) => `${origin.replace(/\/+$/, '')}/tender.html#t=${token}`;

/** One link as a team member sees it on the tender. */
export interface TenderLinkRow {
  tenderId: string;
  createdAt: number;
  expiresAt: number;
  answer?: 'accepted' | 'rejected';
  answeredAt?: number;
  timesSent: number;
}
export type LinkState = 'open' | 'accepted' | 'declined' | 'expired';
export function linkState(l: TenderLinkRow, now: number): LinkState {
  if (l.answer === 'rejected') return 'declined';
  if (l.answer === 'accepted') return now > (l.answeredAt ?? 0) + 30 * 864e5 ? 'expired' : 'accepted';
  return now > l.expiresAt ? 'expired' : 'open';
}
export const LINK_STATE_WORDS: Record<LinkState, string> = { open: 'Not answered yet', accepted: 'Accepted from the link', declined: 'Declined from the link', expired: 'Expired' };

/** The same checks as `tender_link_answer` in the database, for the carrier's form. */
export function answerErrors(a: { answer: string; reason?: string; vehicle?: string; driverPhone?: string }): string[] {
  if (a.answer === 'accepted') {
    const out: string[] = [];
    const v = (a.vehicle ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9 -]{2,19}$/.test(v)) out.push('Enter the vehicle number, 3 to 20 letters and digits.');
    if (!/^\+?[0-9][0-9 ()-]{6,19}$/.test((a.driverPhone ?? '').trim())) out.push("Enter the driver's phone number.");
    return out;
  }
  if (a.answer === 'rejected') return (a.reason ?? '').trim() ? [] : ['Say why you decline, so the team can find another carrier.'];
  return ['Accept or decline.'];
}
