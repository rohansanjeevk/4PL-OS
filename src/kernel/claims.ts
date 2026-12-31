// Claims desk: damage, shortage and delay claims against carriers.
//
// A claim is opened from an exception, from a delivery whose count came up short, or by hand. Its evidence
// is gathered from the shipment's event log (planned and actual times, revised estimates, disruptions,
// proof of delivery, the count at the site, the exception's notes). Two clocks track notice and filing, normally from delivery of the leg:
// the notice deadline (when the carrier must be told) and the time bar (when the claim is lost). The limits
// are the usual ones under the convention for the mode, stated on screen, and are not legal advice; a
// person can override them from the contract. A recovered amount reduces the shipment's net cost, so it
// shows in gross margin.
import type { Mode, ShipmentState } from './types';
import { CLIENT, LOC, MILESTONE_LABEL, PARTY } from './ref';
import { conv } from './audit';
import { receivedOf, linesOf } from './stock';
import type { Ccy } from './orders';
import { sensorEvidence } from './sensors';
import { photoEvidence } from './damage';
import type { FamilyId } from './eventfamily';

const H = 36e5,
  D = 864e5;
export type ClaimKind = 'damage' | 'shortage' | 'delay';
export const KIND_LABEL: Record<ClaimKind, string> = { damage: 'Damage', shortage: 'Shortage', delay: 'Delay' };
export interface Claim {
  id: string;
  shipmentId: string;
  legSeq: number;
  partyId: string;
  kind: ClaimKind;
  amount: number;
  ccy: Ccy;
  description: string;
  exceptionId?: string;
  from: 'exception' | 'receipt' | 'manual';
  /** limits from the contract, when they differ from the convention's */
  noticeDays?: number;
  barDays?: number;
}
export type ClaimEvent =
  | { type: 'CLAIM_OPENED'; claim: Claim }
  | { type: 'CLAIM_NOTICE_SENT'; claimId: string; ref?: string }
  | { type: 'CLAIM_FILED'; claimId: string; ref?: string; amount?: number }
  | { type: 'CLAIM_SETTLED'; claimId: string; recovered: number; ccy: Ccy; note?: string }
  | { type: 'CLAIM_CLOSED'; claimId: string; outcome: 'rejected' | 'withdrawn'; note?: string };

/** Security-pack family of each ClaimEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const CLAIM_EVENT_FAMILY: Record<ClaimEvent['type'], FamilyId> = {
  CLAIM_OPENED: 'claims',
  CLAIM_NOTICE_SENT: 'claims',
  CLAIM_FILED: 'claims',
  CLAIM_SETTLED: 'claims',
  CLAIM_CLOSED: 'claims',
};

// ---------- limits ----------
export const ROAD_ACT = "https://www.indiacode.nic.in/handle/123456789/2043?locale=en";
export const ROAD_RULES = "https://upload.indiacode.nic.in/showfile?actid=AC_CEN_30_42_000010_200741_1517807327557&filename=crr_rules.pdf&type=rule";
export const LIMITATION_ACT = "https://www.indiacode.nic.in/bitstream/123456789/1565/5/A1963-36.pdf";
export interface Limits {
  noticeDays: number;
  barDays: number;
  source: string;
  indianRoad?: boolean;
  bookingNoticeDays?: number;
  assumed: boolean; // true when no convention applies and the figures are a placeholder for the contract's
}
/** Usual reminders for the mode and kind. Delivery-based unless separately marked booking-based. */
export function limitsFor(mode: Mode, kind: ClaimKind, international: boolean, country?: string): Limits {
  if (mode === 'air') return kind === 'delay' ? { noticeDays: 21, barDays: 730, source: 'Montreal Convention: complaint within 21 days for delay; action within 2 years', assumed: false } : { noticeDays: 14, barDays: 730, source: 'Montreal Convention: complaint within 14 days for damage; action within 2 years', assumed: false };
  if (mode === 'ocean') return { noticeDays: 3, barDays: 365, source: 'Hague-Visby Rules: notice within 3 days where loss or damage is not apparent at delivery; suit within 1 year', assumed: false };
  if (mode === 'road' && international) return kind === 'delay' ? { noticeDays: 21, barDays: 365, source: 'CMR: reservation within 21 days for delay; action within 1 year', assumed: false } : { noticeDays: 7, barDays: 365, source: 'CMR: reservation within 7 days where loss or damage is not apparent; action within 1 year', assumed: false };
  // Carriage by Road Rules 2011 r12(6), Act 2007 s16: separate handover and pre-suit notice.
  // The Limitation Act 1963 sch. arts 10–11 uses loss/injury or when goods ought to be delivered.
  // We cannot establish those legal dates from an actual delivery alone.
  if (mode === 'road' && !international && country === 'IN') {
    const damage = kind !== 'delay';
    return {
      noticeDays: damage ? 0 : 7, barDays: 180, indianRoad: true, bookingNoticeDays: damage ? 180 : undefined, assumed: true,
      source: damage
        ? 'Carriage by Road Rules 2011, rule 12(6): give written notice at handover for apparent loss or damage, or within 6 days of actual handover if hidden. Carriage by Road Act 2007, section 16: pre-suit written notice within 180 days of booking. The clock uses the earlier known date and assumes apparent loss or damage for urgency. The 180-day filing reminder from delivery is an internal assumption, not a statutory time bar'
        : 'Carriage by Road Act 2007, section 10(2): delay liability refers to the agreed period. Section 16 addresses loss or damage; no separate pure-delay notice period confirmed. The 7-day notice and 180-day filing reminders from delivery are internal assumptions',
    };
  }
  return { noticeDays: 7, barDays: 180, source: 'No convention applies: 7 days for notice and 6 months to claim are assumed. Check the contract and enter its limits', assumed: true };
}

// ---------- state ----------
export type ClaimStatus = 'Open' | 'Notice given' | 'Filed' | 'Settled' | 'Rejected' | 'Withdrawn';
export interface ClaimState extends Claim {
  status: ClaimStatus;
  openedAt: number;
  openedBy: string;
  noticeAt?: number;
  noticeRef?: string;
  filedAt?: number;
  filedRef?: string;
  settledAt?: number;
  recovered?: number;
  recoveredCcy?: Ccy;
  recoveredInr: number; // 0 until settled
  amountInr: number;
  closedAt?: number;
  note?: string;
  startsAt: number | null; // when the clocks start: delivery of the leg; null while it is not delivered
  limits: Limits;
  noticeDue: number | null;
  bookingNoticeDue?: number | null;
  barDue: number | null;
  ref: string; // the shipment's reference
  clientId: string;
}
type Ev = { type: string; recordedAt: number; actor: string } & Record<string, unknown>;
export function legDelivered(s: ShipmentState, legSeq: number): number | null {
  const l = s.legs.find((x) => x.seq === legSeq);
  return l?.milestones[l.milestones.length - 1]?.act ?? null;
}
export function limitsForLeg(leg: Pick<import('./types').LegPlan, 'mode' | 'from' | 'to'> | undefined, kind: ClaimKind) {
  const from = leg && LOC[leg.from]?.country;
  const to = leg && LOC[leg.to]?.country;
  return limitsFor(leg?.mode ?? 'road', kind, !!from && !!to && from !== to, from && from === to ? from : undefined);
}

/** The section 16 clock must use actual booking, never a planned date. */
export function bookingNoticeDeadline(leg: ShipmentState['legs'][number] | undefined, limits: Limits): number | null {
  const booked = leg?.milestones.find(m => m.code === 'BOOKED')?.act;
  return limits.bookingNoticeDays != null && booked != null ? booked + limits.bookingNoticeDays * D : null;
}

export function projectClaims(events: { type: string }[], ships: Map<string, ShipmentState>): Map<string, ClaimState> {
  const out = new Map<string, ClaimState>();
  for (const e0 of events) {
    const e = e0 as Ev;
    if (e.type === 'CLAIM_OPENED') {
      const c = e.claim as Claim;
      const s = ships.get(c.shipmentId);
      const leg = s?.legs.find((l) => l.seq === c.legSeq);
      const base = limitsForLeg(leg, c.kind);
      const limits = c.noticeDays != null || c.barDays != null ? {
        ...base,
        noticeDays: c.noticeDays ?? base.noticeDays,
        barDays: c.barDays ?? base.barDays,
        bookingNoticeDays: c.noticeDays != null ? undefined : base.bookingNoticeDays,
        source: c.noticeDays != null && c.barDays != null ? 'Contract reminders entered when the claim was opened. Statutory limits may still apply' : 'Contract overrides the entered limit only. Other limits: ' + base.source,
        assumed: (c.noticeDays == null || c.barDays == null) && base.assumed,
      } : base;
      const startsAt = s ? legDelivered(s, c.legSeq) : null;
      const bookingNoticeDue = bookingNoticeDeadline(leg, base);
      const deliveryNoticeDue = startsAt == null ? null : startsAt + limits.noticeDays * D;
      const noticeDue = limits.bookingNoticeDays == null || bookingNoticeDue == null ? deliveryNoticeDue : deliveryNoticeDue == null ? bookingNoticeDue : Math.min(deliveryNoticeDue, bookingNoticeDue);
      out.set(c.id, {
        ...c,
        status: 'Open',
        openedAt: e.recordedAt,
        openedBy: e.actor,
        recoveredInr: 0,
        amountInr: conv(c.amount, c.ccy, 'INR'),
        startsAt,
        limits,
        noticeDue,
        bookingNoticeDue,
        barDue: startsAt == null ? null : startsAt + limits.barDays * D,
        ref: s?.plan.ref ?? c.shipmentId,
        clientId: s?.plan.clientId ?? '',
      });
      continue;
    }
    const c = out.get(e.claimId as string);
    if (!c) continue;
    if (e.type === 'CLAIM_NOTICE_SENT' && (c.status === 'Open' || c.status === 'Filed') && c.noticeAt == null) {
      if (c.status === 'Open') c.status = 'Notice given';
      c.noticeAt = e.recordedAt;
      c.noticeRef = e.ref as string | undefined;
    } else if (e.type === 'CLAIM_FILED' && (c.status === 'Open' || c.status === 'Notice given')) {
      c.status = 'Filed';
      c.filedAt = e.recordedAt;
      c.filedRef = e.ref as string | undefined;
      if (typeof e.amount === 'number') {
        c.amount = e.amount;
        c.amountInr = conv(e.amount, c.ccy, 'INR');
      }
    } else if (e.type === 'CLAIM_SETTLED' && c.status !== 'Settled' && c.status !== 'Rejected' && c.status !== 'Withdrawn') {
      c.status = 'Settled';
      c.settledAt = e.recordedAt;
      c.recovered = e.recovered as number;
      c.recoveredCcy = e.ccy as Ccy;
      c.recoveredInr = conv(e.recovered as number, e.ccy as Ccy, 'INR');
      c.note = e.note as string | undefined;
    } else if (e.type === 'CLAIM_CLOSED' && c.status !== 'Settled') {
      c.status = (e.outcome as string) === 'rejected' ? 'Rejected' : 'Withdrawn';
      c.closedAt = e.recordedAt;
      c.note = e.note as string | undefined;
    }
  }
  return out;
}
/** Recovered amounts by shipment, INR: settled claims only. */
export function recoveredByShipment(claims: Map<string, ClaimState>): Map<string, number> {
  const m = new Map<string, number>();
  for (const c of claims.values()) if (c.recoveredInr) m.set(c.shipmentId, (m.get(c.shipmentId) ?? 0) + c.recoveredInr);
  return m;
}
export type Clock = { which: 'notice' | 'bar'; due: number; leftH: number; missed: boolean } | null;
/** Keep both deadlines visible until the corresponding step is recorded. */
export function pendingClocks(c: ClaimState, now: number): NonNullable<Clock>[] {
  const clocks: NonNullable<Clock>[] = [];
  if ((c.status === 'Open' || c.status === 'Filed') && c.noticeAt == null && c.noticeDue != null)
    clocks.push({ which: 'notice', due: c.noticeDue, leftH: (c.noticeDue - now) / H, missed: now > c.noticeDue });
  if ((c.status === 'Open' || c.status === 'Notice given') && c.barDue != null)
    clocks.push({ which: 'bar', due: c.barDue, leftH: (c.barDue - now) / H, missed: now > c.barDue });
  return clocks.sort((a, b) => a.due - b.due);
}

export function clockOf(c: ClaimState, now: number): Clock {
  return pendingClocks(c, now)[0] ?? null;
}

export const CLAIM_WARNING_HOURS = 72;

/** One list for the deadline count and the actionable rows. Keep the log projection in its original order. */
export function urgentClaims(claims: readonly ClaimState[], now: number): ClaimState[] {
  return claims
    .flatMap((claim) => {
      const clock = clockOf(claim, now);
      return clock && clock.leftH < CLAIM_WARNING_HOURS ? [{ claim, due: clock.due }] : [];
    })
    .sort((a, b) => a.due - b.due || a.claim.id.localeCompare(b.claim.id))
    .map(({ claim }) => claim);
}

/** The queues the Claims desk list can be filtered to (#1854). “Urgent” is urgentClaims itself, so the
 *  queue and the deadline count never disagree; “finished” is settled, rejected or withdrawn, the same
 *  meaning as the claims summary. A deadline here is the recorded reminder, not legal advice. */
export type ClaimQueue = 'all' | 'open' | 'urgent' | 'finished';
export function filterClaims(claims: readonly ClaimState[], queue: ClaimQueue, now: number): ClaimState[] {
  if (queue === 'all') return [...claims];
  if (queue === 'urgent') return urgentClaims(claims, now);
  if (queue === 'finished') return claims.filter((c) => c.status === 'Settled' || c.status === 'Rejected' || c.status === 'Withdrawn');
  return claims.filter((c) => c.status === 'Open' || c.status === 'Notice given' || c.status === 'Filed');
}

// ---------- evidence ----------
export interface Evidence {
  at: number;
  what: string;
}
/** What the event log holds that bears on a claim about one leg. */
export function evidenceFor(s: ShipmentState, legSeq: number, kind: ClaimKind, comments: { at: number; text: string }[] = [], pieceCounts: { at: 'pickup' | 'delivery'; when: number; expected: number; counted: number; missing: string[] }[] = []): Evidence[] {
  const out: Evidence[] = [];
  const l = s.legs.find((x) => x.seq === legSeq);
  if (!l) return out;
  const carrier = PARTY[l.partyId]?.name ?? l.partyId;
  out.push({ at: Math.min(l.milestones[0].plannedAt, l.milestones[0].act ?? Infinity) - 1, what: `Leg ${l.seq}: ${carrier}, ${LOC[l.from]?.name ?? l.from} → ${LOC[l.to]?.name ?? l.to}` });
  for (const m of l.milestones) {
    if (m.act == null) continue;
    const late = (m.act - m.plannedAt) / H;
    out.push({ at: m.act, what: `${MILESTONE_LABEL[m.code]} at ${LOC[m.locationId]?.name ?? m.locationId}${Math.abs(late) >= 1 ? `, ${Math.round(Math.abs(late))} h ${late > 0 ? 'after' : 'before'} plan` : ', on plan'}` });
  }
  for (const e of s.events) {
    if (e.type === 'MILESTONE' && e.classifier === 'EST' && e.legSeq === legSeq && e.note) out.push({ at: e.recordedAt, what: `Carrier revised ${MILESTONE_LABEL[e.code]}: ${e.note}` });
    else if (e.type === 'DISRUPTION' && e.legSeq === legSeq) out.push({ at: e.recordedAt, what: `Disruption recorded: ${e.note || e.kind}` });
    else if (e.type === 'POD_UPLOADED' && e.legSeq === legSeq) out.push({ at: e.recordedAt, what: 'Proof of delivery received' });
  }
  const last = l.milestones[l.milestones.length - 1];
  if (last.code === 'DELIVERED' && last.act != null && last.pod) out.push({ at: last.act, what: 'Proof of delivery received with the delivery' });
  if (kind !== 'delay') {
    const rec = receivedOf(s);
    if (rec)
      for (const ln of linesOf(s)) {
        const got = rec.get(`${ln.po ?? ''}|${ln.sku}`);
        if (got && got.qty < ln.qty) out.push({ at: got.at, what: `Counted at the site: ${ln.description} ${got.qty} of ${ln.qty} (${ln.qty - got.qty} short)` });
      }
  }
  if (kind !== 'delay') out.push(...sensorEvidence(s, legSeq));
  // the driver's photos on the leg, with what a person decided about damage (#187)
  if (kind !== 'delay') for (const p of photoEvidence(s, legSeq)) out.push({ at: p.at, what: p.what });
  // labelled pieces scanned at each hand-over (#390)
  if (kind !== 'delay') for (const c of pieceCounts) out.push({ at: c.when, what: `Pieces scanned at ${c.at}: ${c.counted} of ${c.expected}${c.missing.length ? ` (${c.missing.length} missing)` : ', none missing'}` });
  for (const c of comments) out.push({ at: c.at, what: `Note on the exception: ${c.text}` });
  if (kind === 'delay' && last.act != null) out.push({ at: last.act, what: `Leg completed ${Math.round((last.act - last.plannedAt) / H)} h after plan` });
  return out.sort((a, b) => a.at - b.at);
}
/** Shortages on a delivered shipment, for opening a claim from the count. */
export function shortages(s: ShipmentState): { description: string; short: number; of: number }[] {
  const rec = receivedOf(s);
  if (!rec) return [];
  return linesOf(s)
    .map((ln) => ({ ln, got: rec.get(`${ln.po ?? ''}|${ln.sku}`) }))
    .filter((x) => x.got && x.got.qty < x.ln.qty)
    .map((x) => ({ description: x.ln.description, short: x.ln.qty - x.got!.qty, of: x.ln.qty }));
}
export const clientName = (id: string) => CLIENT[id]?.short ?? id;
