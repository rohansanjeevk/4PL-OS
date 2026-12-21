// A first look at each new exception (#414): the likely cause with the facts behind it, the suggested next step from
// how exceptions like it were closed before, how sure that is, and, where a client notice is due, a drafted notice
// for a person to approve. The scheduled worker writes it as a TRIAGE_NOTE on the live workspace; a person accepts,
// changes or dismisses it (TRIAGE_DECIDED), and that choice is kept so the triage can learn from overrides.
//
// Rules first (rule 3): the cause comes from the radar's incidents, the carrier's record and the milestone pattern;
// the step from the closest precedents (kernel/precedent.ts). Claude may reword the summary from those facts only, and
// a rewording that brings in a number not in the facts is thrown away (rule 7). Nothing here contacts a client or
// spends money: the notice is a draft; approving it is a person's CLIENT_NOTICE_APPROVED (rule 4).
import type { ExceptionState, ShipmentState } from './types';
import type { Incident } from './radar';
import { precedents, context, type Case } from './precedent';
import { noticesDue, delayNoticeByRules, type NoticeRecord } from './client';
import { onTime } from './analytics';
import { LOC, PARTY, MILESTONE_LABEL } from './ref';
import { RULES } from './rules';
import type { FamilyId } from './eventfamily';

const H = 36e5,
  D = 864e5;

export interface TriageCause {
  text: string;
  facts: string[];
}
export interface TriageNote {
  causes: TriageCause[];
  step: { action: string; basis: string } | null;
  sure: 'low' | 'medium' | 'high';
  /** one or two sentences: the rule wording, or Claude's from the same facts */
  summary: string;
  by: 'rules' | 'claude';
  /** a client notice drafted for a person to approve; nothing is sent */
  notice?: { clientId: string; subject: string; body: string; driftH: number };
}
export type TriageEvent =
  | { type: 'TRIAGE_NOTE'; exceptionId: string; note: TriageNote }
  | { type: 'TRIAGE_DECIDED'; exceptionId: string; decision: 'accepted' | 'changed' | 'dismissed'; step?: string; note?: string };

/** Security-pack family of each TriageEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const TRIAGE_EVENT_FAMILY: Record<TriageEvent['type'], FamilyId> = {
  TRIAGE_NOTE: 'exceptions',
  TRIAGE_DECIDED: 'exceptions',
};

export interface TriageEntry {
  note: TriageNote;
  at: number;
  decision?: { decision: 'accepted' | 'changed' | 'dismissed'; step?: string; note?: string; by: string; at: number };
}

/** The triage notes on record and what people did with them: the latest note per exception, its latest decision. */
export function projectTriage(events: Iterable<{ type: string; recordedAt: number; actor: string }>): Map<string, TriageEntry> {
  const m = new Map<string, TriageEntry>();
  for (const e of events) {
    const x = e as typeof e & Partial<TriageEvent> & Record<string, any>;
    if (typeof x.exceptionId !== 'string') continue;
    if (e.type === 'TRIAGE_NOTE' && x.note && Array.isArray((x.note as TriageNote).causes)) m.set(x.exceptionId, { note: x.note as TriageNote, at: e.recordedAt, decision: m.get(x.exceptionId)?.decision });
    else if (e.type === 'TRIAGE_DECIDED' && ['accepted', 'changed', 'dismissed'].includes(x.decision)) {
      const t = m.get(x.exceptionId);
      if (t) t.decision = { decision: x.decision, step: typeof x.step === 'string' ? x.step.slice(0, 300) : undefined, note: typeof x.note === 'string' ? x.note.slice(0, 500) : undefined, by: e.actor, at: e.recordedAt };
    }
  }
  return m;
}

const hrs = (h: number) => (h >= 48 ? `${(h / 24).toFixed(1)} days` : `${Math.round(h)} h`);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const name = (id: string) => LOC[id]?.name ?? id;

/** The carrier's record on delivered shipments: share on time, when there are enough to say. */
export function carrierRecord(carrier: string, ships: Iterable<ShipmentState>, now: number, days = 90): { n: number; onTime: number } | null {
  let n = 0,
    ok = 0;
  for (const s of ships) {
    if (!s.actualDelivery || now - s.actualDelivery > days * D) continue;
    if (!s.legs.some((l) => l.partyId === carrier)) continue;
    n++;
    if (onTime(s)) ok++;
  }
  return n >= 5 ? { n, onTime: ok / n } : null;
}

/** The milestone pattern on the exception's leg: the last one reported, and the next one if it is overdue. */
function pattern(x: ExceptionState, s: ShipmentState, now: number): TriageCause | null {
  const leg = s.legs.find((l) => l.seq === x.legSeq) ?? s.legs[0];
  if (!leg) return null;
  const done = leg.milestones.filter((m) => m.act != null);
  const last = done[done.length - 1];
  const next = leg.milestones.find((m) => m.act == null);
  const facts: string[] = [];
  if (last) facts.push(`Last reported: ${MILESTONE_LABEL[last.code] ?? last.code} at ${name(last.locationId)}, ${hrs((now - last.act!) / H)} ago`);
  const due = next ? (next.est ?? next.plannedAt) : null;
  if (next && due! < now) facts.push(`${MILESTONE_LABEL[next.code] ?? next.code} at ${name(next.locationId)} was due ${hrs((now - due!) / H)} ago and is not reported`);
  if (!facts.length) return null;
  const silent = next && due! < now;
  return { text: silent ? 'The leg has gone quiet: a step is overdue and not reported.' : 'Where the leg stands now.', facts };
}

/**
 * The rule-based note for one exception. `incidents` are the radar's; `cases` the closed exceptions (casesFrom);
 * `notices` the notices already approved or skipped; `ships` every shipment, for the carrier's record.
 */
export function triageByRules(x: ExceptionState, s: ShipmentState, ctx: { incidents: Incident[]; cases: Case[]; notices: NoticeRecord[]; ships: Iterable<ShipmentState>; now: number }): TriageNote {
  const causes: TriageCause[] = [];
  const rule = RULES.find((r) => r.id === x.rule);
  const inc = ctx.incidents.filter((i) => i.affected.some((a) => a.sid === s.id));
  for (const i of inc.slice(0, 2))
    causes.push({
      text: i.kind === 'carrier' ? `The carrier is running behind its peers: ${i.title}.` : `A disruption in the network: ${i.title}.`,
      facts: [`${i.n} shipments observed running ${i.excessH} h over normal${i.kind === 'carrier' ? ' against peer carriers on the same lanes' : ` at ${i.place}`}`, `First seen ${new Date(i.startedAt).toISOString().slice(0, 10)}`],
    });
  const { carrier } = context(x, s);
  const rec = carrier ? carrierRecord(carrier, ctx.ships, ctx.now) : null;
  if (rec && rec.onTime < 0.8) causes.push({ text: `${PARTY[carrier]?.name ?? carrier} has a weak record lately.`, facts: [`${pct(rec.onTime)} of its last ${rec.n} delivered shipments on time (90 days)`] });
  const p = pattern(x, s, ctx.now);
  if (p) causes.push(p);
  if (!causes.length) causes.push({ text: rule ? `${rule.name}: ${x.title}.` : x.title, facts: [x.detail].filter(Boolean) });

  const pr = precedents(x, s, ctx.cases);
  const top = pr.suggestions[0];
  const step = top
    ? { action: top.action, basis: `${top.n} similar case${top.n === 1 ? '' : 's'} (matched on ${pr.matchedOn.join(', ')})${top.delivered ? `: ${top.saved} of ${top.delivered} delivered on time` : ', none delivered yet'}` }
    : null;
  const sure: TriageNote['sure'] = inc.length && pr.enough && (top?.rate ?? 0) >= 0.6 ? 'high' : inc.length || (pr.enough && top) ? 'medium' : 'low';

  const due = noticesDue([s], s.plan.clientId, ctx.notices)[0];
  const notice = due ? { clientId: s.plan.clientId, ...delayNoticeByRules(s, false), driftH: Math.round(due.driftH) } : undefined;
  const summary = `${causes[0].text}${step ? ` Suggested next step: ${step.action.toLowerCase()}, as in ${step.basis}.` : ' Too few similar cases to suggest a step.'}`;
  return { causes, step, sure, summary, by: 'rules', ...(notice ? { notice } : {}) };
}

/** The facts the note rests on, as plain lines: what Claude may use, and nothing else. */
export const triageFacts = (n: TriageNote) => [...n.causes.flatMap((c) => [c.text, ...c.facts]), ...(n.step ? [`Step: ${n.step.action} (${n.step.basis})`] : [])];

export function triagePrompt(x: ExceptionState, s: ShipmentState, n: TriageNote): string {
  return `You are triaging an exception in a logistics control tower. Write a summary of at most two sentences for the person who will handle it: the likely cause and the next step. Use only the facts below; add no number, date, place, carrier or event that is not in them. If the facts are thin, say so.

Exception: ${x.title}. ${x.detail}
Shipment: ${s.plan.ref}
Facts:
${triageFacts(n).map((f) => `- ${f}`).join('\n')}

Return only JSON: {"summary":"..."}`;
}

/** Claude's summary if it keeps to the facts: every number in it appears in the facts or the exception. */
export function checkedSummary(reply: unknown, x: ExceptionState, n: TriageNote): string | null {
  const text = typeof (reply as { summary?: unknown })?.summary === 'string' ? (reply as { summary: string }).summary.replace(/\s+/g, ' ').trim().slice(0, 400) : '';
  if (text.length < 10) return null;
  const known = [x.title, x.detail, s0(n)].join(' ');
  const nums = text.match(/\d+(?:[.,]\d+)?/g) ?? [];
  return nums.every((d) => known.includes(d)) ? text : null;
}
const s0 = (n: TriageNote) => triageFacts(n).join(' ');

/** Open exceptions on live shipments that have no note yet, oldest first. */
export function untriaged(exceptions: ExceptionState[], notes: Map<string, TriageEntry>): ExceptionState[] {
  return exceptions.filter((x) => (x.state === 'open' || x.state === 'acknowledged') && !notes.has(x.id)).sort((a, b) => a.openedAt - b.openedAt);
}
