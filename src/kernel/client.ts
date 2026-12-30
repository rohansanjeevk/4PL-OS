// Client updates: what one client may see of its shipments, delay notices offered when a shipment slips past
// a threshold, and a weekly summary built from the event log. Nothing here sends anything: every notice is
// a draft that a person approves (or skips), and approving it records what was approved. Revenue, cost and
// margin never enter these views (rule 11); only facts recorded on the shipment do (rule 7).
import { fmtKg, partsText, shipmentCo2 } from './carbon';
import { dateFormat } from './intl';
import type { DisruptionKind, Mode, ShipmentState } from './types';
import { CLIENT, LOC, MILESTONE_LABEL, MODE_LABEL } from './ref';
import { MODE_SLA } from './sla';
import { primaryMode } from './analytics';
import type { FamilyId } from './eventfamily';

const H = 3600_000;
const D = 24 * H;

/** Client-visible references only: no internal ids, no carrier bookings that are commercial. */
const CLIENT_REFS = ['PO', 'MBL', 'HBL', 'MAWB', 'HAWB', 'Container', 'E-way bill', 'LR'];

export interface TrackRow {
  id: string;
  ref: string;
  mode: Mode;
  from: string;
  to: string;
  status: string;
  plannedDelivery: number;
  expectedDelivery: number; // predicted, or actual once delivered
  delivered: boolean;
  lateH: number; // expected minus planned, hours; positive = later than planned
  last?: { what: string; where: string; at: number };
  next?: { what: string; where: string; at: number; basis: 'planned' | 'expected' };
  refs: Record<string, string>;
  /** estimated emissions of the shipment, kg CO2e (kernel/carbon.ts: indicative factors, ISO 14083 structure) */
  co2Kg: number;
  /** on a carrier figure or an entered GLEC default; shown beside, never added */
  co2MeasuredKg: number;
}

/** A future step is a plan or estimate, not a reported milestone. */
export function nextStepTimeNote(next: NonNullable<TrackRow['next']>, now: number): string {
  const kind = next.basis === 'expected' ? 'Expected' : 'Planned';
  return next.at < now ? `${kind}; not reported yet` : kind;
}

/** The rows one client may see. Another client's shipment never enters, and no money field exists on a row. */
export function trackingView(ships: Iterable<ShipmentState>, clientId: string): TrackRow[] {
  const out: TrackRow[] = [];
  for (const s of ships) {
    if (s.plan.clientId !== clientId) continue;
    const ms = s.legs.flatMap((l) => l.milestones);
    const done = ms.filter((m) => m.act != null).sort((a, b) => b.act! - a.act!)[0];
    const next = ms.filter((m) => m.act == null).sort((a, b) => (a.est ?? a.plannedAt) - (b.est ?? b.plannedAt))[0];
    const exp = s.actualDelivery ?? s.predictedEta;
    const refs: Record<string, string> = {};
    for (const k of CLIENT_REFS) if (s.plan.refs[k]) refs[k] = s.plan.refs[k];
    const co2 = shipmentCo2(s);
    out.push({
      id: s.id,
      ref: s.plan.ref,
      mode: primaryMode(s),
      from: LOC[s.plan.origin]?.name ?? s.plan.origin,
      to: LOC[s.plan.destination]?.name ?? s.plan.destination,
      status: s.actualDelivery ? 'Delivered' : s.status,
      plannedDelivery: s.plannedEta,
      expectedDelivery: exp,
      delivered: !!s.actualDelivery,
      lateH: (exp - s.plannedEta) / H,
      last: done ? { what: MILESTONE_LABEL[done.code] ?? done.code, where: LOC[done.locationId]?.name ?? done.locationId, at: done.act! } : undefined,
      next: next && !s.actualDelivery ? { what: MILESTONE_LABEL[next.code] ?? next.code, where: LOC[next.locationId]?.name ?? next.locationId, at: next.est ?? next.plannedAt, basis: next.est != null ? 'expected' : 'planned' } : undefined,
      refs,
      co2Kg: co2.estimatedKg,
      co2MeasuredKg: co2.measuredKg,
    });
  }
  return out.sort((a, b) => Number(a.delivered) - Number(b.delivered) || b.lateH - a.lateH || a.expectedDelivery - b.expectedDelivery);
}

// ---------- delay notices ----------
/** A client hears about a delay once it passes twice the internal exception threshold for the mode: an assumption, stated on screen. */
export const noticeAfterH = (m: Mode) => 2 * MODE_SLA[m].etaDriftH;

export type NoticeEvent =
  | { type: 'CLIENT_NOTICE_APPROVED'; clientId: string; kind: 'delay' | 'weekly'; subject: string; body: string; driftH?: number; periodFrom?: number; periodTo?: number; by: 'claude' | 'rules' }
  | { type: 'CLIENT_NOTICE_SKIPPED'; clientId: string; driftH: number; note?: string };

/** Security-pack family of each NoticeEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const NOTICE_EVENT_FAMILY: Record<NoticeEvent['type'], FamilyId> = {
  CLIENT_NOTICE_APPROVED: 'exceptions',
  CLIENT_NOTICE_SKIPPED: 'exceptions',
};

export interface NoticeRecord {
  shipmentId: string;
  clientId: string;
  kind: 'delay' | 'weekly' | 'skipped';
  at: number;
  actor: string;
  driftH?: number;
  subject?: string;
  body?: string;
  periodFrom?: number;
  periodTo?: number;
  note?: string;
}
export function projectNotices(events: { type: string; recordedAt: number; actor: string }[]): NoticeRecord[] {
  const out: NoticeRecord[] = [];
  for (const e0 of events) {
    const e = e0 as typeof e0 & Record<string, any>;
    if (e.type === 'CLIENT_NOTICE_APPROVED') out.push({ shipmentId: e.shipmentId, clientId: e.clientId, kind: e.kind, at: e.recordedAt, actor: e.actor, driftH: e.driftH, subject: e.subject, body: e.body, periodFrom: e.periodFrom, periodTo: e.periodTo });
    else if (e.type === 'CLIENT_NOTICE_SKIPPED') out.push({ shipmentId: e.shipmentId, clientId: e.clientId, kind: 'skipped', at: e.recordedAt, actor: e.actor, driftH: e.driftH, note: e.note });
  }
  return out.sort((a, b) => b.at - a.at);
}
export interface NoticeDue {
  s: ShipmentState;
  driftH: number;
  thresholdH: number;
  previous?: NoticeRecord; // the last notice or skip on this shipment
}
/**
 * Shipments of the client whose expected delivery is past the threshold, not yet delivered, and not already
 * noticed (or skipped) at this level. A shipment is offered again once it slips a further threshold.
 */
export function noticesDue(ships: Iterable<ShipmentState>, clientId: string, notices: NoticeRecord[]): NoticeDue[] {
  const out: NoticeDue[] = [];
  for (const s of ships) {
    if (s.plan.clientId !== clientId || s.actualDelivery) continue;
    const t = noticeAfterH(primaryMode(s));
    if (s.driftH < t) continue;
    const prev = notices.find((n) => n.shipmentId === s.id && n.kind !== 'weekly');
    if (prev && s.driftH < (prev.driftH ?? 0) + t) continue;
    out.push({ s, driftH: s.driftH, thresholdH: t, previous: prev });
  }
  return out.sort((a, b) => b.driftH - a.driftH);
}

const when = (t: number) => dateFormat('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(t) + ' UTC';
const dayOf = (t: number) => dateFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(t);
const span = (h: number) => (h >= 48 ? `${(h / 24).toFixed(1)} days` : `${Math.round(h)} hours`);
/** The reason given to the client: the latest disruption's kind, in plain words, or none. Never an internal note. */
const CAUSE: Partial<Record<DisruptionKind, string>> = { PORT_CONGESTION: 'port congestion', MISSED_CONNECTION: 'a missed connection', CUSTOMS_HOLD: 'a customs hold', BREAKDOWN: 'a vehicle breakdown', WEATHER: 'weather' };
function reasonOf(s: ShipmentState): string | undefined {
  const d = s.disruptions[s.disruptions.length - 1];
  return d ? CAUSE[d.kind] : undefined; // a gap in our own data is not a cause to give the client
}
/** The rule-based delay notice, used as it is or as the starting point Claude rewrites. */
export function delayNoticeByRules(s: ShipmentState, simulated: boolean): { subject: string; body: string } {
  const c = CLIENT[s.plan.clientId];
  const r = trackingView([s], s.plan.clientId)[0];
  const why = reasonOf(s);
  const ref = Object.entries(r.refs).slice(0, 2).map(([k, v]) => `${k} ${v}`).join(', ');
  return {
    subject: `Delay on shipment ${s.plan.ref}${r.refs.PO ? ` (PO ${r.refs.PO})` : ''}: new expected delivery ${dayOf(r.expectedDelivery)}`,
    body: `Dear ${c?.short ?? 'team'} team,

Your ${MODE_LABEL[r.mode].toLowerCase()} shipment ${s.plan.ref}${ref ? ` (${ref})` : ''} from ${r.from} to ${r.to} is running late.

Planned delivery: ${when(r.plannedDelivery)}
Expected delivery now: ${when(r.expectedDelivery)}, about ${span(r.lateH)} later than planned.
${r.last ? `Latest update: ${r.last.what} at ${r.last.where}, ${when(r.last.at)}.\n` : ''}${why ? `Cause reported: ${why}.\n` : ''}
We are following it with the carrier and will tell you if the date moves again. Reply to this message if the new date affects your plans and we will look at faster options with you.

Kind regards,
[Your name]${simulated ? '\n\n(Practice data: this shipment is simulated.)' : ''}`,
  };
}
export function rewritePrompt(start: { subject: string; body: string }, what: 'delay notice' | 'weekly summary') {
  return `Rewrite this ${what} from a 4PL to its client so it reads naturally and stays short (under ${what === 'delay notice' ? 150 : 250} words). Lists may stay as lists.

Keep every fact exactly as given: references, places, dates, times and the size of the delay. Do not add facts, causes, promises or compensation. No money amounts. Keep "[Your name]". Keep any line about practice data. Plain text, no markdown.

Subject: ${start.subject}

${start.body}

Return only JSON: {"subject": "...", "body": "..."}`;
}
/** A rewritten notice must keep every date, reference and figure of the rule-based one; otherwise it is refused. */
export function keepsFacts(start: string, rewrite: string): string[] {
  const facts = new Set<string>();
  for (const m of start.matchAll(/\b\d{2} \w{3}(?: \d{4})?(?:, \d{2}:\d{2})?|\b[A-Z0-9]{2,}-?[A-Z0-9-]{3,}\b|\b\d+(?:\.\d+)? (?:days|hours)\b/g)) facts.add(m[0]);
  return [...facts].filter((f) => !rewrite.includes(f));
}

// ---------- weekly summary ----------
export interface Weekly {
  clientId: string;
  from: number;
  to: number;
  delivered: TrackRow[];
  booked: TrackRow[];
  inTransit: TrackRow[];
  late: TrackRow[]; // in transit and expected later than the notice threshold
  noticesSent: number;
  /** estimated emissions of this week's deliveries, kg CO2e */
  deliveredCo2Kg: number;
  /** and those on a carrier figure or an entered GLEC default, apart */
  deliveredCo2MeasuredKg: number;
  onTime?: { value: number | null; n: number; lo?: number; hi?: number }; // from metrics.ts, passed in
}
export function weekly(ships: ShipmentState[], clientId: string, to: number, notices: NoticeRecord[], onTime?: Weekly['onTime']): Weekly {
  const from = to - 7 * D;
  // one pass for the three lists, and tracking rows only for the shipments they name (#1472):
  // the summary used to build a row (milestones sorted, emissions worked out) for every
  // shipment the client has ever had, though a week names a handful of them. A repeated
  // shipment id keeps the old whole-list rows, where the map let one row answer for both.
  const mine: ShipmentState[] = [];
  const inTransitShips: ShipmentState[] = [];
  const deliveredShips: ShipmentState[] = [];
  const bookedShips: ShipmentState[] = [];
  const seen = new Set<string>();
  let repeated = false;
  for (const s of ships) {
    if (s.plan.clientId !== clientId) continue;
    mine.push(s);
    if (seen.has(s.id)) repeated = true;
    else seen.add(s.id);
    if (!s.actualDelivery && s.createdAt < to) inTransitShips.push(s);
    if (s.actualDelivery && s.actualDelivery >= from && s.actualDelivery < to) deliveredShips.push(s);
    if (s.createdAt >= from && s.createdAt < to) bookedShips.push(s);
  }
  const needed = repeated ? mine : [...new Map([...inTransitShips, ...deliveredShips, ...bookedShips].map((s) => [s.id, s])).values()];
  const rows = new Map(trackingView(needed, clientId).map((r) => [r.id, r]));
  const row = (s: ShipmentState) => rows.get(s.id)!;
  const inTransit = inTransitShips.map(row);
  const delivered = deliveredShips.map(row);
  return {
    clientId,
    from,
    to,
    delivered,
    booked: bookedShips.map(row),
    inTransit,
    late: inTransit.filter((r) => r.lateH >= noticeAfterH(r.mode)),
    noticesSent: notices.filter((n) => n.clientId === clientId && n.kind === 'delay' && n.at >= from && n.at < to).length,
    deliveredCo2Kg: Math.round(delivered.reduce((a, r) => a + r.co2Kg, 0)),
    deliveredCo2MeasuredKg: Math.round(delivered.reduce((a, r) => a + r.co2MeasuredKg, 0)),
    onTime,
  };
}
const pct = (v: number) => `${Math.round(v * 100)}%`;
export function weeklyByRules(w: Weekly, simulated: boolean): { subject: string; body: string } {
  const c = CLIENT[w.clientId];
  const ot = w.onTime && w.onTime.value != null && w.onTime.n > 0 ? `${pct(w.onTime.value)} on time (${w.onTime.n} delivered; likely range ${pct(w.onTime.lo ?? w.onTime.value)} to ${pct(w.onTime.hi ?? w.onTime.value)})` : 'no deliveries to measure';
  const list = (rs: TrackRow[], f: (r: TrackRow) => string) => (rs.length ? rs.slice(0, 8).map((r) => `- ${f(r)}`).join('\n') + (rs.length > 8 ? `\n- and ${rs.length - 8} more` : '') : '- none');
  return {
    subject: `Weekly shipment summary, ${dayOf(w.from)} to ${dayOf(w.to - 1)}`,
    body: `Dear ${c?.short ?? 'team'} team,

Your shipments for the week of ${dayOf(w.from)} to ${dayOf(w.to - 1)}:

Delivered: ${w.delivered.length}, ${ot}
New bookings: ${w.booked.length}
In transit: ${w.inTransit.length}, of which ${w.late.length} expected later than planned
${w.delivered.length ? `${w.deliveredCo2MeasuredKg > 0 ? `Emissions of this week's deliveries: ${partsText({ estimatedKg: w.deliveredCo2Kg, measuredKg: w.deliveredCo2MeasuredKg })} CO2e. Estimated comes from distance, weight and indicative factors per mode; measured from carrier figures or entered GLEC defaults. The two are not added.` : `Estimated emissions of this week's deliveries: ${fmtKg(w.deliveredCo2Kg)} CO2e (an estimate from distance, weight and indicative factors per mode, not carrier-reported figures)`}\n` : ''}
Running late:
${list(w.late, (r) => `${r.ref}${r.refs.PO ? ` (PO ${r.refs.PO})` : ''}, ${r.from} to ${r.to}: expected ${dayOf(r.expectedDelivery)}, ${span(r.lateH)} after plan`)}

Delivered this week:
${list(w.delivered, (r) => `${r.ref}${r.refs.PO ? ` (PO ${r.refs.PO})` : ''}, ${r.to}, ${dayOf(r.expectedDelivery)}${r.lateH > noticeAfterH(r.mode) / 2 ? `, ${span(r.lateH)} after plan` : ''}`)}

${w.noticesSent ? `We sent you ${w.noticesSent} delay notice${w.noticesSent === 1 ? '' : 's'} during the week.\n\n` : ''}Kind regards,
[Your name]${simulated ? '\n\n(Practice data: these shipments are simulated.)' : ''}`,
  };
}
