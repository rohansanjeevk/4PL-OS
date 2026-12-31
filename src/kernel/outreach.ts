// Carrier outreach (#561): the agent finds what is worth chasing a carrier for, drafts the message by rule (rule 3:
// it needs no AI), and a person approves it unless an admin has let that kind of message go alone.
//
//   what        a live shipment whose status has gone quiet (no event for longer than the mode allows), and a
//               delivery with no proof of delivery after the hours allowed. One chase per quiet spell or delivery:
//               the chase id is built from the shipment, the leg and the time of the last news, so the same silence
//               is never chased twice, and new news makes a new chase possible
//               Two more (#1218): a step the carrier skipped while reporting a later one, and an e-way bill that runs out
//               before the truck is due. A shipment gets one message at a time, the most pressing first
//   who         carriers only. A client is never contacted from here (rule 4); a chase to anything but a carrier
//               on record is refused
//   approval    OUTREACH_DECIDED by a person (approve, with the address, or dismiss). An admin may let a kind of
//               message go alone (OUTREACH_ALONE_SET, admin-only), and that setting starts at none: nothing goes
//               alone until an admin says so, and each change is an event
//   sending     OUTREACH_SENT records how it went: a Gmail draft for the person to send (the Claude artifact), the
//               text copied, or the simulated network in the sandbox. Sending mail from the server is not built,
//               so in the live workspace nothing leaves without a person pressing send
//   replies     come back through intake like any carrier email: a person posts what they say as milestones. In
//               the sandbox the simulated carrier answers with a reply staged in intake, marked simulated (rule 8)
import type { Mode, ShipmentState } from './types';
import { CLIENT, LOC, PARTY, MILESTONE_LABEL } from './ref';
import { podHours } from './sla';
import { RULES } from './rules';
import { hash } from './ids';
import type { Candidate } from './intake';
import type { FamilyId } from './eventfamily';
import { dateFormat } from './intl';

const H = 3600_000;
export type OutreachKind = 'status' | 'pod' | 'detail' | 'step' | 'eway';
export const OUTREACH_KINDS: OutreachKind[] = ['status', 'pod', 'detail', 'step', 'eway'];
/** `detail`: something missing from a message or document the carrier sent, asked by the Intake desk (#1184, intakedesk.ts). */
export const KIND_LABEL: Record<OutreachKind, string> = { status: 'Missing status', pod: 'Proof of delivery', detail: 'Missing detail', step: 'Skipped step', eway: 'E-way bill running out' };
/** Hours without any news before a moving shipment's status counts as quiet, by the mode of its current leg. */
export const QUIET_H: Record<Mode, number> = { ocean: 48, air: 12, road: 12, warehouse: 24 };

export interface Chase {
  id: string;
  kind: OutreachKind;
  shipmentId: string;
  legSeq: number;
  partyId: string;
  subject: string;
  body: string;
  why: string;
}
export type OutreachEvent =
  | { type: 'OUTREACH_DRAFTED'; chase: Chase }
  | { type: 'OUTREACH_DECIDED'; chaseId: string; decision: 'approved' | 'dismissed'; to?: string }
  | { type: 'OUTREACH_SENT'; chaseId: string; via: 'gmail-draft' | 'copied' | 'simulated'; alone: boolean; to?: string; ref?: string }
  | { type: 'OUTREACH_ALONE_SET'; kinds: OutreachKind[] };

// ---------- what is worth chasing ----------
const fmt = (t: number, tz: string) => dateFormat('en-GB', { timeZone: tz, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t);
const currentLeg = (s: ShipmentState) => s.legs.find((l) => l.milestones.some((m) => m.act == null)) ?? s.legs[s.legs.length - 1];
const refsOf = (s: ShipmentState, l: ShipmentState['legs'][number]) =>
  [s.plan.ref, s.plan.refs?.MBL && `B/L ${s.plan.refs.MBL}`, s.plan.refs?.MAWB && `AWB ${s.plan.refs.MAWB}`, l.details?.container && `container ${l.details.container}`, s.plan.refs?.LR && `LR ${s.plan.refs.LR}`].filter(Boolean).join(', ');

export function chaseId(kind: OutreachKind, s: ShipmentState, legSeq: number, since: number) {
  return `${kind}-${s.id}-${legSeq}-${hash(`${kind}:${s.id}:${legSeq}:${since}`).slice(0, 6)}`.replace(/[^A-Za-z0-9_-]/g, '');
}
type Weighed = Chase & { overH: number };
/** The least time left on an e-way bill for a message to be worth sending; with less, a person calls. */
export const EWAY_ASK_H = 6;
const fires = (rule: string, s: ShipmentState, now: number) => RULES.find((r) => r.id === rule)!.evaluate(s, now)[0];

function statusChase(s: ShipmentState, now: number): Weighed | null {
  if (s.actualDelivery != null) return null;
  const l = currentLeg(s);
  const started = s.legs.some((x) => x.milestones.some((m) => m.act != null));
  if (!started || !PARTY[l.partyId]) return null;
  const quietH = (now - s.lastEventAt) / H;
  if (quietH <= QUIET_H[l.mode]) return null;
  const next = l.milestones.find((m) => m.act == null);
  const tz = LOC[next?.locationId ?? l.to]?.tz ?? 'Asia/Kolkata';
  return {
    id: chaseId('status', s, l.seq, s.lastEventAt),
    kind: 'status',
    shipmentId: s.id,
    legSeq: l.seq,
    partyId: l.partyId,
    overH: quietH - QUIET_H[l.mode],
    why: `No news for ${Math.round(quietH)} hours (more than ${QUIET_H[l.mode]} hours by ${l.mode}).`,
    subject: `Status request: ${refsOf(s, l)}`,
    body: `Dear ${PARTY[l.partyId].name} team,\n\nWe have had no update on the shipment below for ${Math.round(quietH)} hours. Please send its current status${next ? `, and the expected time of ${MILESTONE_LABEL[next.code]?.toLowerCase() ?? next.code} at ${LOC[next.locationId]?.name ?? next.locationId} (planned ${fmt(next.plannedAt, tz)} local time)` : ''}.\n\nReferences: ${refsOf(s, l)}\nFrom ${LOC[l.from]?.name ?? l.from} to ${LOC[l.to]?.name ?? l.to}\n\nThank you.`,
  };
}
function podChase(s: ShipmentState, now: number): Weighed | null {
  if (s.actualDelivery == null || s.podUploaded) return null;
  const l = s.legs[s.legs.length - 1];
  if (!PARTY[l.partyId]) return null;
  const limitH = podHours(s.plan.clientId, CLIENT[s.plan.clientId]?.sla ?? 'standard');
  const sinceH = (now - s.actualDelivery) / H;
  if (sinceH <= limitH / 2) return null;
  const tz = LOC[l.to]?.tz ?? 'Asia/Kolkata';
  return {
    id: chaseId('pod', s, l.seq, s.actualDelivery),
    kind: 'pod',
    shipmentId: s.id,
    legSeq: l.seq,
    partyId: l.partyId,
    overH: sinceH - limitH / 2,
    why: `Delivered ${Math.round(sinceH)} hours ago with no proof of delivery; the contract allows ${limitH} hours.`,
    subject: `Proof of delivery needed: ${refsOf(s, l)}`,
    body: `Dear ${PARTY[l.partyId].name} team,\n\nThe shipment below was delivered at ${LOC[l.to]?.name ?? l.to} on ${fmt(s.actualDelivery, tz)} local time. We have not received its proof of delivery. Please send the signed POD, with the receiver's name and stamp.\n\nReferences: ${refsOf(s, l)}\n\nThank you.`,
  };
}
/** The bill lapses before the truck is due. Only while there is time for an answer: one that has lapsed needs a call. */
function ewayChase(s: ShipmentState, now: number): Weighed | null {
  const hit = fires('EWAY_EXPIRY', s, now);
  const l = hit && s.legs.find((x) => x.seq === hit.legSeq);
  const until = Number(l?.details.ewayExpiresAt);
  if (!l || !PARTY[l.partyId] || !(until - now >= EWAY_ASK_H * H)) return null;
  const tz = LOC[l.to]?.tz ?? 'Asia/Kolkata';
  const left = l.milestones.some((m) => m.act != null);
  return {
    id: chaseId('eway', s, l.seq, until),
    kind: 'eway',
    shipmentId: s.id,
    legSeq: l.seq,
    partyId: l.partyId,
    overH: (now - hit!.openedAt) / H,
    why: `Its e-way bill lapses on ${fmt(until, tz)} local time, before the truck is due at ${LOC[l.to]?.name ?? l.to}.`,
    subject: `E-way bill running out: ${refsOf(s, l)}`,
    body: `Dear ${PARTY[l.partyId].name} team,\n\nThe e-way bill${l.details.ewayBill ? ` ${l.details.ewayBill}` : ''} for the shipment below is valid until ${fmt(until, tz)} local time. On our latest dates the truck ${left ? 'will not arrive' : 'will not have finished the journey'} by then. Please make sure a valid bill covers the whole journey, and send us the new validity and your expected arrival.\n\nReferences: ${refsOf(s, l)}\nFrom ${LOC[l.from]?.name ?? l.from} to ${LOC[l.to]?.name ?? l.to}\n\nThank you.`,
  };
}
/** The carrier reported a later step and skipped earlier ones: all that the same carrier skipped, in one message. */
function stepChase(s: ShipmentState, now: number): Weighed | null {
  const hit = fires('MISSING_MILESTONE', s, now);
  if (!hit) return null;
  const all = s.legs.flatMap((l) => l.milestones.map((m) => ({ l, m })));
  const last = all.map((v) => v.m.act != null).lastIndexOf(true);
  const skipped = all.slice(0, last).filter((v) => v.m.act == null);
  const { l, m } = skipped[0];
  if (!PARTY[l.partyId]) return null;
  const mine = skipped.filter((v) => v.l.partyId === l.partyId);
  const name = (v: (typeof mine)[number]) => `${MILESTONE_LABEL[v.m.code] ?? v.m.code} at ${LOC[v.m.locationId]?.name ?? v.m.locationId}`;
  return {
    id: chaseId('step', s, l.seq, m.plannedAt),
    kind: 'step',
    shipmentId: s.id,
    legSeq: l.seq,
    partyId: l.partyId,
    overH: (now - hit.openedAt) / H,
    why: `A later step was reported, but not ${mine.map((v) => name(v).toLowerCase().replace(/ at .*/, '')).join(', ')} at ${LOC[m.locationId]?.name ?? m.locationId}.`,
    subject: `Missing update: ${refsOf(s, l)}`,
    body: `Dear ${PARTY[l.partyId].name} team,\n\nWe have your later updates for the shipment below, but not the following. Please send the date and time each one happened:\n\n${mine.map((v) => `- ${name(v)} (planned ${fmt(v.m.plannedAt, LOC[v.m.locationId]?.tz ?? 'Asia/Kolkata')} local time)`).join('\n')}\n\nReferences: ${refsOf(s, l)}\nFrom ${LOC[l.from]?.name ?? l.from} to ${LOC[l.to]?.name ?? l.to}\n\nThank you.`,
  };
}
const FIND = { status: statusChase, pod: podChase, eway: ewayChase, step: stepChase };
/** The chase of one kind that a shipment calls for now, whether or not it has been drafted. */
export function chaseOf(kind: keyof typeof FIND, s: ShipmentState, now: number): Chase | null {
  const c = FIND[kind](s, now);
  if (!c) return null;
  const { overH: _o, ...chase } = c;
  return chase;
}
/** The chases worth drafting now, in rupee-free order: the longest overdue first. One for a shipment, the most pressing
 *  kind; while that one is drafted or sent, nothing less pressing is added. `known` holds chase ids already drafted. */
export function chaseCandidates(ships: Iterable<ShipmentState>, now: number, known: ReadonlySet<string>): Chase[] {
  const out: Weighed[] = [];
  for (const s of ships) {
    const c = statusChase(s, now) ?? podChase(s, now) ?? ewayChase(s, now) ?? stepChase(s, now);
    if (c && !known.has(c.id)) out.push(c);
  }
  return out.sort((a, b) => b.overH - a.overH).map(({ overH: _o, ...c }) => c);
}

// ---------- the state of each chase ----------
export interface ChaseState extends Chase {
  status: 'drafted' | 'approved' | 'dismissed' | 'sent';
  draftedAt: number;
  decidedBy?: string;
  to?: string;
  sent?: { via: string; alone: boolean; at: number; ref?: string };
}
/** The queues the Chase carriers list filters by: waiting for a person, approved but not sent, sent, dismissed, or all. */
export type ChaseQueue = 'waiting' | 'approved' | 'sent' | 'dismissed' | 'all';
export function filterChases<T extends { status: ChaseState['status'] }>(rows: readonly T[], queue: ChaseQueue): T[] {
  if (queue === 'all') return [...rows];
  return rows.filter((c) => c.status === (queue === 'waiting' ? 'drafted' : queue));
}
type Ev = { type: string; recordedAt: number; actor: string };
export function projectOutreach(events: readonly Ev[]): { chases: Map<string, ChaseState>; alone: Set<OutreachKind>; aloneBy?: string; aloneAt?: number } {
  const chases = new Map<string, ChaseState>();
  let alone = new Set<OutreachKind>();
  let aloneBy: string | undefined, aloneAt: number | undefined;
  for (const e0 of events) {
    const e = e0 as Ev & Partial<{ chase: Chase; chaseId: string; decision: string; to: string; via: string; alone: boolean; ref: string; kinds: OutreachKind[] }>;
    if (e.type === 'OUTREACH_DRAFTED' && e.chase?.id && !chases.has(e.chase.id) && PARTY[e.chase.partyId]) chases.set(e.chase.id, { ...e.chase, status: 'drafted', draftedAt: e.recordedAt });
    else if (e.type === 'OUTREACH_DECIDED' && e.chaseId) {
      const c = chases.get(e.chaseId);
      if (c && c.status === 'drafted') Object.assign(c, { status: e.decision === 'approved' ? 'approved' : 'dismissed', decidedBy: e.actor, to: e.to });
    } else if (e.type === 'OUTREACH_SENT' && e.chaseId) {
      const c = chases.get(e.chaseId);
      // sent only once approved, or alone when that kind was allowed alone at the time
      if (c && (c.status === 'approved' || (c.status === 'drafted' && e.alone && alone.has(c.kind)))) Object.assign(c, { status: 'sent', to: e.to ?? c.to, sent: { via: e.via ?? '', alone: !!e.alone, at: e.recordedAt, ref: e.ref } });
    } else if (e.type === 'OUTREACH_ALONE_SET' && Array.isArray(e.kinds)) {
      alone = new Set(e.kinds.filter((k) => OUTREACH_KINDS.includes(k)));
      aloneBy = e.actor;
      aloneAt = e.recordedAt;
    }
  }
  return { chases, alone, aloneBy, aloneAt };
}

// ---------- the guards ----------
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function draftEvent(c: Chase): Extract<OutreachEvent, { type: 'OUTREACH_DRAFTED' }> {
  if (!PARTY[c.partyId]) throw new Error('A chase goes to a carrier on record only.');
  return { type: 'OUTREACH_DRAFTED', chase: { ...c, subject: c.subject.slice(0, 200), body: c.body.slice(0, 4000) } };
}
export function decideEvent(c: ChaseState | undefined, decision: 'approved' | 'dismissed', to?: string): Extract<OutreachEvent, { type: 'OUTREACH_DECIDED' }> {
  if (!c || c.status !== 'drafted') throw new Error('This chase is not waiting for a decision.');
  if (decision === 'approved' && (!to || !EMAIL_RE.test(to.trim()))) throw new Error("Give the carrier's email address.");
  return { type: 'OUTREACH_DECIDED', chaseId: c.id, decision, ...(decision === 'approved' ? { to: to!.trim().slice(0, 120) } : {}) };
}
/** A send: after a person's approval, or alone only for a kind an admin allowed alone and only where the OS can send itself (the sandbox's simulated network). */
export function sendEvent(c: ChaseState | undefined, via: 'gmail-draft' | 'copied' | 'simulated', alone: ReadonlySet<OutreachKind>, to?: string, ref?: string): Extract<OutreachEvent, { type: 'OUTREACH_SENT' }> {
  if (!c) throw new Error('No such chase.');
  if (c.status === 'approved') return { type: 'OUTREACH_SENT', chaseId: c.id, via, alone: false, to: c.to, ...(ref ? { ref } : {}) };
  if (c.status !== 'drafted') throw new Error('This chase was dismissed or already sent.');
  if (!alone.has(c.kind)) throw new Error('A person must approve this message first: this kind of message is not allowed to go alone.');
  if (via !== 'simulated') throw new Error('Nothing is sent alone from the live workspace: sending mail from the server is not built yet.');
  return { type: 'OUTREACH_SENT', chaseId: c.id, via, alone: true, ...(to ? { to } : {}), ...(ref ? { ref } : {}) };
}
export function aloneEvent(kinds: OutreachKind[], isAdmin: boolean): Extract<OutreachEvent, { type: 'OUTREACH_ALONE_SET' }> {
  if (!isAdmin) throw new Error('Only an admin decides which messages may go alone.');
  return { type: 'OUTREACH_ALONE_SET', kinds: [...new Set(kinds.filter((k) => OUTREACH_KINDS.includes(k)))] };
}
export const outreachKey = (chaseId: string, step: string) => `${chaseId}:${step}`;

// ---------- the simulated carrier's answer (sandbox only) ----------
/** What the simulated carrier replies, as an intake item for a person to post: the next step's new time, or the POD. */
export function simulatedReply(c: Chase, s: ShipmentState, now: number): { label: string; snippet: string; candidates: Candidate[] } | null {
  const l = s.legs.find((x) => x.seq === c.legSeq);
  if (!l) return null;
  // what a message left out is not known here, so nobody makes it up
  if (c.kind === 'detail') return null;
  const party = PARTY[c.partyId]?.name ?? c.partyId;
  const utc = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  if (c.kind === 'step') {
    // the steps this carrier skipped, spread evenly between the reported ones around them
    const all = s.legs.flatMap((x) => x.milestones.map((m) => ({ l: x, m })));
    const last = all.map((v) => v.m.act != null).lastIndexOf(true);
    const candidates = all.slice(0, Math.max(0, last)).flatMap((v, i): Candidate[] => {
      if (v.m.act != null || v.l.partyId !== c.partyId) return [];
      const lo = all.slice(0, i).map((x) => x.m.act != null).lastIndexOf(true);
      const hi = i + 1 + all.slice(i + 1).findIndex((x) => x.m.act != null);
      const end = all[hi].m.act!;
      const start = lo < 0 ? Math.min(end, v.m.plannedAt) - 6 * H : all[lo].m.act!;
      const at = Math.min(now, Math.round((start + ((end - start) * (i - lo)) / (hi - lo)) / 60_000) * 60_000);
      return [{ row: 0, code: v.m.code, classifier: 'ACT', at, location: v.m.locationId, shipmentId: s.id, legSeq: v.l.seq, include: true, errors: [], warnings: [], evidence: `${MILESTONE_LABEL[v.m.code] ?? v.m.code} at ${LOC[v.m.locationId]?.name ?? v.m.locationId} on ${utc(at)}` }];
    }).map((x, i) => ({ ...x, row: i + 1 }));
    return candidates.length ? { label: `Reply from ${party} (simulated): the skipped step`, snippet: `${s.plan.ref}: ${candidates.map((x) => x.evidence).join('; ')}.`, candidates } : null;
  }
  if (c.kind === 'eway') {
    // the arrival can be posted; the bill's new validity is read from the words and recorded by a person (#1220)
    const end = l.milestones[l.milestones.length - 1];
    if (end.act != null) return null;
    const at = Math.max(now + 6 * H, end.plannedAt + Math.max(0, s.driftH) * H);
    return {
      label: `Reply from ${party} (simulated): e-way bill`,
      snippet: `${s.plan.ref}: e-way bill${l.details.ewayBill ? ` ${l.details.ewayBill}` : ''} has been extended to ${utc(at + 24 * H)}. ${MILESTONE_LABEL[end.code] ?? end.code} at ${LOC[end.locationId]?.name ?? end.locationId} now expected ${utc(at)}.`,
      candidates: [{ row: 1, code: end.code, classifier: 'EST', at, location: end.locationId, shipmentId: s.id, legSeq: l.seq, include: true, errors: [], warnings: [], evidence: 'now expected' }],
    };
  }
  if (c.kind === 'pod') {
    const at = s.actualDelivery ?? now;
    return {
      label: `Reply from ${party} (simulated): proof of delivery`,
      snippet: `Please find attached the signed POD for ${s.plan.ref}, delivered ${new Date(at).toISOString().slice(0, 16).replace('T', ' ')} UTC.`,
      candidates: [{ row: 1, code: 'DELIVERED', classifier: 'ACT', at, location: l.to, pod: true, shipmentId: s.id, legSeq: l.seq, include: true, errors: [], warnings: [], evidence: 'signed POD attached' }],
    };
  }
  const next = l.milestones.find((m) => m.act == null);
  if (!next) return null;
  const at = Math.max(now + 6 * H, next.plannedAt + Math.max(0, s.driftH) * H);
  return {
    label: `Reply from ${party} (simulated): status`,
    snippet: `${s.plan.ref}: ${MILESTONE_LABEL[next.code] ?? next.code} at ${LOC[next.locationId]?.name ?? next.locationId} now expected ${new Date(at).toISOString().slice(0, 16).replace('T', ' ')} UTC.`,
    candidates: [{ row: 1, code: next.code, classifier: 'EST', at, location: next.locationId, shipmentId: s.id, legSeq: l.seq, include: true, errors: [], warnings: [], evidence: 'now expected' }],
  };
}

/** Security-pack family of each OutreachEvent (#487, per-module maps). */
export const OUTREACH_EVENT_FAMILY: Record<OutreachEvent['type'], FamilyId> = {
  OUTREACH_DRAFTED: 'exceptions',
  OUTREACH_DECIDED: 'exceptions',
  OUTREACH_SENT: 'exceptions',
  OUTREACH_ALONE_SET: 'automation',
};
