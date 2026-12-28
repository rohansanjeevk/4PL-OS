// The Intake desk's everyday work (#1184) on the common contract: `judgeIntake` in ../intakedesk.ts decides, this file
// puts its answers in the contract's shape. Text in a message reaches a proposal only as the facts it states and as
// quoted evidence; mode, limits and recipients come from the contract and the record.
import type { KernelEvent } from '../types';
import { paperRows, type StagingItem } from '../intake';
import { projectDocs } from '../docs';
import { projectAsked } from '../customsasked';
import { PARTY } from '../ref';
import { draftEvent, outreachKey, projectOutreach, type Chase } from '../outreach';
import { judgeIntake, VERDICT_LABEL, type IntakeJudgement } from '../intakedesk';
import { settledStaging } from './intakesettled';
import { effectId, type AgentFacts, type ChangedTargets, type Draft, type DutyModule, type Json, type Proposal } from './contract';
import { shipmentEvents } from './book';

type Row = { shipmentId: string; legSeq: number; code: string; at: number; locationId: string; classifier: 'ACT' | 'EST'; pod?: boolean; note?: string };
const HOUR = 3600_000;
/** The contract holds a proposal's parameters to 6,000 characters: about 30 rows of a file. */
const MAX_PARAMS = 5800;
const rowsOf = (p: Pick<Draft, 'params'>) => (Array.isArray(p.params?.rows) ? p.params.rows : []) as unknown as Row[];

function draftOf(j: IntakeJudgement, item: StagingItem, facts: AgentFacts): Draft {
  const chase = j.verdict === 'question' ? j.question?.chase : undefined;
  const action = j.verdict === 'post' ? 'post' : j.verdict === 'question' ? (chase ? 'ask' : 'draft') : 'brief';
  const sid = j.shipmentIds.length === 1 ? j.shipmentIds[0] : undefined;
  const quote = (t?: string) => (t ? `: “${t}”` : '');
  const params: Record<string, Json> =
    action === 'post' && item.papers
      ? { papers: item.papers.docs.map((d) => d.doc.id), shipmentId: item.papers.shipmentId }
    : action === 'post'
      ? { source: item.source, rows: j.rows.map((c) => ({ shipmentId: c.shipmentId!, legSeq: c.legSeq!, code: c.code!, at: c.at!, locationId: c.location ?? '', classifier: c.classifier, ...(c.pod ? { pod: true } : {}), ...(c.evidence ? { note: `From ${item.source}: “${c.evidence.slice(0, 120)}”` } : {}) })) as unknown as Json }
      : chase
        ? { chase: chase as unknown as Json }
        : j.question
          ? { subject: j.question.subject, body: j.question.body, to: j.question.to.kind }
          : {};
  if (JSON.stringify(params).length > MAX_PARAMS) {
    const { rows: _rows, ...rest } = params;
    return { ...draftOf({ ...j, verdict: 'person', rows: [], reason: `${j.reason} It is too long to post in one go, so a person posts it from the inbox.` }, item, facts), key: `${j.id}-long`, params: rest };
  }
  return {
    action,
    target: { kind: 'intake', id: item.id, ref: (sid && facts.shipments.get(sid)?.plan.ref) || item.label.trim().slice(0, 80) || j.kind, ...(sid ? { shipmentId: sid } : {}) },
    key: j.id,
    title: `${j.kind}: ${VERDICT_LABEL[j.verdict].toLowerCase()}`,
    reason: j.reason.slice(0, 600),
    evidence: [
      ...j.doubts.map((d) => ({ text: `${d.field}: ${d.why}${d.value ? `. It says ${d.value}` : ''}${d.record ? `; on record ${d.record}` : ''}${quote(d.place)}`, source: item.id })),
      ...j.evidence.map((e) => ({ text: `${e.field}: ${e.value}${quote(e.place)}`, source: item.id })),
      ...(chase ? [{ text: `Asked of ${PARTY[chase.partyId]?.name ?? chase.partyId}, the carrier on record`, source: chase.shipmentId }] : []),
      { text: `${j.kind} received ${new Date(item.createdAt).toISOString().slice(0, 16).replace('T', ' ')} UTC, waiting in Intake`, source: item.id },
    ]
      .slice(0, 10)
      .map((e) => ({ ...e, text: e.text.slice(0, 400) })),
    moneyInr: 0,
    contacts: action === 'draft' ? 'client' : 'none',
    params,
  };
}

const itemOf = (p: Proposal, facts: AgentFacts) => facts.staging.find((s) => s.id === p.target.id);

export const INTAKE_POST: DutyModule = {
  id: 'intake.post',
  propose(facts, now) {
    const staging = settledStaging([...facts.staging], facts.events);
    const byId = new Map(staging.map((s) => [s.id, s]));
    const asked = facts.once('outreach', () => projectOutreach(facts.events)).chases;
    const rank = { post: 0, question: 1, person: 2, nothing: 3 };
    const papers = staging.some((s) => s.papers && s.status === 'pending') ? { ...facts.once('intake:docs', () => projectDocs([...facts.events])), asked: facts.once('customs:asked', () => projectAsked(facts.events)) } : undefined;
    return judgeIntake(staging, new Map(facts.shipments), now, facts.archived, papers)
      .filter((j) => !(j.question?.chase && j.verdict === 'question' && asked.has(j.question.chase.id)))
      .sort((a, b) => rank[a.verdict] - rank[b.verdict])
      .map((j) => draftOf(j, byId.get(j.itemId)!, facts));
  },
  // Only the items whose shipments' events changed, at the same moment and
  // with the same staging (the gate checks): an item is judged against its
  // own candidates. A chase drafted or papers changing is asked in full.
  proposeChanged(facts, now, _policy, changed: ChangedTargets) {
    if ([...changed.types].some((t) => /OUTREACH|DOC_|CUSTOMS_ASKED/.test(t))) return null; // judging an item does not read the moment
    const staging = settledStaging([...facts.staging], facts.events);
    const scope = new Set(staging.filter((s) => changed.ids.has(s.id) || s.candidates.some((c) => c.shipmentId && changed.shipmentIds.has(c.shipmentId))).map((s) => s.id));
    const byId = new Map(staging.map((s) => [s.id, s]));
    const asked = facts.once('outreach', () => projectOutreach(facts.events)).chases;
    const rank = { post: 0, question: 1, person: 2, nothing: 3 };
    const papers = staging.some((s) => s.papers && s.status === 'pending') ? { ...facts.once('intake:docs', () => projectDocs([...facts.events])), asked: facts.once('customs:asked', () => projectAsked(facts.events)) } : undefined;
    const fresh = judgeIntake(staging.filter((s) => scope.has(s.id)), new Map(facts.shipments), now, facts.archived, papers)
      .filter((j) => !(j.question?.chase && j.verdict === 'question' && asked.has(j.question.chase.id)))
      .map((j) => draftOf(j, byId.get(j.itemId)!, facts));
    const kept = changed.last.filter((d) => !scope.has(d.target.id));
    const at = (d: Draft) => byId.get(d.target.id)?.createdAt ?? 0;
    const ix = (d: Draft) => staging.findIndex((s) => s.id === d.target.id);
    const rankOf = (d: Draft) => (d.action === 'post' ? rank.post : d.action === 'ask' || d.action === 'draft' ? rank.question : d.title.endsWith(VERDICT_LABEL.nothing.toLowerCase()) ? rank.nothing : rank.person);
    return [...kept, ...fresh].sort((a, b) => rankOf(a) - rankOf(b) || at(a) - at(b) || ix(a) - ix(b));
  },
  draftStands(p, appended) {
    const mine = new Set([p.target.id, p.target.shipmentId ?? '', ...rowsOf(p).map((r) => r.shipmentId)]);
    return appended.every((e) => !/OUTREACH|DOC_|CUSTOMS_ASKED/.test(e.type) && !mine.has(e.shipmentId) && !mine.has(e.aggregateId));
  },
  effects(p, facts, by) {
    const base = { occurredAt: by.at, recordedAt: by.at, actor: by.actor };
    if (p.action === 'ask' && p.params?.chase) {
      const chase = p.params.chase as unknown as Chase;
      return [{ ...base, id: effectId(p), aggregateId: `_outreach:${outreachKey(chase.id, 'drafted')}`, shipmentId: '_outreach', source: 'system', ...draftEvent(chase) } as unknown as KernelEvent];
    }
    if (p.action !== 'post') return [];
    const item = itemOf(p, facts);
    if (item?.papers) return paperRows(item, by, (i) => effectId(p, i));
    return rowsOf(p).map((r, i) => ({ ...base, id: effectId(p, i), aggregateId: r.shipmentId, shipmentId: r.shipmentId, type: 'MILESTONE', classifier: r.classifier, code: r.code, legSeq: r.legSeq, at: r.at, locationId: r.locationId, ...(r.pod ? { pod: true } : {}), ...(r.note ? { note: r.note } : {}), occurredAt: r.at, source: p.params!.source }) as unknown as KernelEvent);
  },
  /** In shadow mode: what the person did with the item once they posted or rejected it. */
  compare(p, facts) {
    const item = itemOf(p, facts);
    if (!item || item.status === 'pending') return null;
    if (item.status === 'rejected') return { agreed: p.action !== 'post', did: 'rejected it' };
    if (item.papers) return { agreed: p.action === 'post', did: 'attached the papers' };
    const ids = new Set(item.postedEventIds ?? []);
    // an invoice has no event to post: a person sent it on to the freight audit (#1403), as the desk said to
    if (facts.events.some((e) => ids.has(e.id) && e.type === 'INVOICE_RECEIVED')) return { agreed: !['post', 'ask', 'draft'].includes(p.action), did: 'entered the invoice in the freight audit' };
    const posted = facts.events.filter((e) => ids.has(e.id) && e.type === 'MILESTONE') as unknown as Row[];
    const sig = (r: Row) => [r.shipmentId, r.legSeq, r.code, r.classifier, Math.round(r.at / 60_000)].join('|');
    const did = `posted ${posted.length} event${posted.length === 1 ? '' : 's'}`;
    if (p.action === 'post') {
      const want = new Set(rowsOf(p).map(sig));
      const same = posted.length === want.size && posted.every((r) => want.has(sig(r)));
      return { agreed: same, did: same ? `${did}, the same as it would have` : `${did}, not the same as it would have` };
    }
    if (p.action === 'ask' || p.action === 'draft') return { agreed: false, did: `${did} without asking` };
    // it said a person must look: right if the person changed or left out something the reader had ticked
    const read = item.candidates.filter((c) => c.include).length;
    const changed = item.candidates.some((c) => c.manualMatch) || posted.length !== read;
    return { agreed: changed, did: changed ? `${did} after changing something` : `${did} as read` };
  },
  /** Posted well when the next step is then reported in order; badly when someone corrects its time by more than six hours. */
  outcome(p, facts, doneAt) {
    const rows = p.action === 'post' ? rowsOf(p).filter((r) => r.classifier === 'ACT') : [];
    if (!rows.length) return null;
    const own = new Set(rowsOf(p).map((_, i) => effectId(p, i)));
    const later = [...new Set(rows.map((r) => r.shipmentId))].flatMap((sid) => shipmentEvents(facts.events as KernelEvent[], sid, facts.workspace)).filter((e) => e.type === 'MILESTONE' && e.classifier === 'ACT' && e.recordedAt > doneAt && !own.has(e.id)) as unknown as Row[];
    let followed = 0;
    for (const r of rows) {
      const fix = later.find((e) => e.shipmentId === r.shipmentId && e.legSeq === r.legSeq && e.code === r.code && Math.abs(e.at - r.at) > 6 * HOUR);
      if (fix) return { good: false, why: `Its time was corrected by ${Math.round(Math.abs(fix.at - r.at) / HOUR)} hours.` };
      if (later.some((e) => e.shipmentId === r.shipmentId && (e.legSeq > r.legSeq || (e.legSeq === r.legSeq && e.code !== r.code)) && e.at >= r.at)) followed++;
    }
    return followed === rows.length ? { good: true, why: 'The next step was then reported in order, and nobody corrected it.' } : null;
  },
};
