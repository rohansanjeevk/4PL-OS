// The Tower lead on the Exceptions screen (#1182): a line saying what it is doing, and, for an exception it has proposed
// something for, a card with the proposal, its evidence and a person's decision. In shadow mode neither says that it has
// an answer. The mode, the limits and the stop button are in the agents' control room (#1181).
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { modeOf, isStopped, projectAgents, type BookedProposal } from '@/kernel/agents/book';
import { filterBriefMembers, type BriefQueue, type Verdict } from '@/kernel/leadqueue';
import { chaseOf, type OutreachKind } from '@/kernel/outreach';
import { CLIENT } from '@/kernel/ref';
import type { ExceptionState } from '@/kernel/types';
import { useUi } from './Shell';
import { Btn, cx, Sev } from './bits';
import { rel } from './format';

const DUTY = 'lead.exceptions' as const;
/** The latest proposal shown to people for each exception, and what the queue should make of it. */
export function useLead() {
  const k = useKernel();
  const agentEvents = useMemo(() => k.events.filter((e) => e.type.startsWith('AGENT_')), [k.events]);
  return useMemo(() => {
    const book = projectAgents(agentEvents);
    const mode = modeOf(book, DUTY);
    const stopped = isStopped(book, DUTY);
    const byExc = new Map<string, BookedProposal>();
    if (mode === 'propose' || mode === 'alone')
      for (const p of book.proposals.values()) {
        if (p.duty !== DUTY || p.shadow || p.status === 'withdrawn' || p.status === 'replaced') continue;
        // a brief for several is on every one of them (#1218)
        const ids = membersOf(p);
        for (const id of ids.length ? ids.map((m) => m.x) : [p.target.id]) byExc.set(id, p);
      }
    const waiting = [...new Set(byExc.values())].filter((p) => p.status === 'waiting');
    const calls = new Map<string, { verdict: Verdict; brief?: string }>();
    for (const [id, p] of byExc) calls.set(id, { ...(membersOf(p).length ? { brief: p.id } : {}), verdict: p.params?.told ? 'told' : p.action === 'brief' ? 'person' : p.status === 'waiting' ? 'routine' : p.status === 'done' && p.action !== 'clear' ? 'waiting' : 'person' });
    // one with no proposal of its own may be waiting on the one for the same shipment: a step to add, or an answer to a chase
    const heldBy = new Map<string, BookedProposal>();
    const settling = new Map<string, BookedProposal>();
    for (const p of byExc.values()) if (p.target.shipmentId && p.action !== 'brief' && p.action !== 'link' && (p.status === 'waiting' || (p.status === 'done' && p.action === 'chase'))) settling.set(p.target.shipmentId, p);
    if (settling.size)
      for (const x of k.exceptions) {
        const p = settling.get(x.shipmentId);
        if (!p || byExc.has(x.id) || (x.state !== 'open' && x.state !== 'acknowledged')) continue;
        heldBy.set(x.id, p);
        calls.set(x.id, { verdict: 'waiting' });
      }
    return { mode, stopped, byExc, heldBy, calls, briefs: waiting.filter((p) => p.action === 'brief').length, covered: [...byExc.values()].filter((p) => p.status === 'waiting' && p.action === 'brief').length, ready: waiting.filter((p) => p.action !== 'brief').length };
  }, [agentEvents, k.exceptions]);
}
const membersOf = (p: BookedProposal) => (Array.isArray(p.params?.members) ? (p.params.members as unknown as { x: string; sid: string }[]) : []);
export type Lead = ReturnType<typeof useLead>;
export const leadTag = (p: BookedProposal | undefined) => (p?.status !== 'waiting' ? undefined : p.action !== 'brief' ? 'Proposal ready' : `${p.params?.told ? 'Nothing left to do' : 'Needs judgement'}${membersOf(p).length ? `, read with ${membersOf(p).length - 1} other${membersOf(p).length === 2 ? '' : 's'}` : ''}`);

export function LeadLine({ lead, first, onFirst }: { lead: Lead; first: boolean; onFirst: (v: boolean) => void }) {
  const k = useKernel();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (lead.mode === 'off') return null;
  const shown = lead.mode !== 'shadow';
  const look = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await k.runAgents([DUTY]);
      setMsg(!shown ? 'Looked.' : r.proposed || r.alone ? `${r.proposed} new${r.alone ? `, ${r.alone} done alone within the limits` : ''}.` : 'Nothing new.');
    } catch (e) {
      setMsg((e as Error)?.message ?? 'It could not run.');
    } finally {
      setBusy(false);
    }
  };
  const n = (v: number, one: string, many: string) => `${v} ${v === 1 ? one : many}`;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-panel px-5 py-1.5 text-small" data-testid="lead-line">
      <span className="font-medium">Tower lead</span>
      <span className="text-muted">
        {lead.stopped ? 'Stopped. An admin can start it again.' : !shown ? 'In shadow mode: it records what it would do, and shows it only after a person has decided.' : lead.briefs + lead.ready ? `${n(lead.briefs, 'brief needs', 'briefs need')} your judgement${lead.covered > lead.briefs ? ` (${lead.covered} exceptions)` : ''}, ${n(lead.ready, 'proposal', 'proposals')} ready to approve.` : 'Nothing waiting for you.'}
        {shown && k.canSimulate ? ' Simulated data.' : ''}
      </span>
      {msg && <span role="status">{msg}</span>}
      <span className="ml-auto flex items-center gap-3 max-sm:ml-0">
        {shown && (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={first} onChange={(e) => onFirst(e.target.checked)} />
            Judgement first
          </label>
        )}
        {!lead.stopped && (
          <Btn kind="line" busy={busy} disabled={busy || !k.canWrite} onClick={() => void look()}>
            Look now
          </Btn>
        )}
      </span>
    </div>
  );
}

const YES: Record<string, string> = { clear: 'Clear it', chase: 'Draft the message', correct: 'Open Intake', link: 'Link it', brief: 'Take it' };
const NO: Record<string, string> = { clear: 'It is a real problem', chase: 'Do not chase', correct: 'Not this one', link: 'Not part of it', brief: 'No action needed' };
const DONE: Record<string, string> = { clear: 'Cleared as a false alarm', chase: 'Chase drafted. Add the address and approve it in Intake, under Read email', correct: 'Sent to Intake to be posted', link: 'Linked to the incident', brief: 'Taken by a person' };

/** Why an exception has no proposal of its own while another on its shipment has one. */
export function LeadHeld({ p }: { p: BookedProposal | undefined }) {
  if (!p) return null;
  return (
    <p className="text-body text-muted">
      <span className="font-medium text-ink">Tower lead: </span>
      {p.status === 'waiting' ? 'waiting on its proposal for another exception on this shipment, which may settle this one too: ' : 'waiting for the carrier. On another exception on this shipment: '}
      {p.title}.
    </p>
  );
}

export function LeadCard({ x, p }: { x: ExceptionState; p: BookedProposal | undefined }) {
  const k = useKernel();
  const ui = useUi();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [queue, setQueue] = useState<BriefQueue>('all');
  if (!p) return null;
  const { cause, decide, told } = (p.params ?? {}) as { cause?: string | null; decide?: string; told?: boolean };
  const members = membersOf(p);
  const listed = members.flatMap((m) => ({ x: k.exceptions.find((v) => v.id === m.x), s: k.shipments.get(m.sid) })).flatMap((m) => (m.x && m.s ? [{ x: m.x, s: m.s }] : []));
  const inQueue = new Set(filterBriefMembers(listed.map((m) => m.x), queue));
  const shown = listed.filter((m) => inQueue.has(m.x));
  const s = k.shipments.get(x.shipmentId);
  // the list above already names each one, so only the other facts follow it
  const facts = members.length ? p.evidence.filter((e) => e.source !== 'the rule') : p.evidence;
  const waiting = p.status === 'waiting';
  const draft = waiting && p.action === 'chase' && s ? chaseOf(String((p.params?.do as { chaseId?: string })?.chaseId).split('-')[0] as Exclude<OutreachKind, 'detail'>, s, k.now) : undefined;
  const act = async (yes: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      await k.decideAgent(p.id, yes ? 'approved' : 'refused');
      if (yes && p.action === 'brief' && !told)
        for (const v of members.length ? listed.map((m) => m.x) : [x]) if ((v.state === 'open' || v.state === 'acknowledged') && v.assignee !== k.me) await k.assign(v.id, v.shipmentId, k.me);
      if (yes && p.action === 'correct') ui.go('intake');
    } catch (e) {
      setErr((e as Error)?.message ?? 'Not saved.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="rounded-card border border-ai/40 bg-aibg/40 p-3" aria-label="Tower lead’s proposal" data-testid="lead-card">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="text-body font-semibold">{p.title}</h3>
        <span className="text-small text-muted">
          Tower lead, {rel(p.at, k.now)}
          {p.simulated ? ' · simulated' : ''}
        </span>
      </div>
      <p className="mt-1 text-body">{p.words ?? p.reason}</p>
      {cause && (
        <p className="mt-1.5 text-body">
          <span className="text-muted">Likely cause: </span>
          {cause}
        </p>
      )}
      {members.length > 0 && (
        <div className="mb-1.5 mt-2 flex flex-wrap items-center gap-1">
          {(
            [
              ['attention', 'Needs attention', 'Queue: brief exceptions needing a look'],
              ['open', 'Still open', 'Queue: brief exceptions still open'],
              ['settled', 'Settled', 'Queue: brief exceptions settled'],
              ['all', 'All in brief', 'Queue: every exception in the brief'],
            ] as const
          ).map(([v, label, aria]) => (
            <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted">
            {shown.length} of {listed.length} shown
          </span>
        </div>
      )}
      {members.length > 0 && !shown.length && <p className="mb-1.5 text-[12.5px] text-muted">No exceptions in this queue.</p>}
      {members.length > 0 && (
        <ul className="scroll-y mt-2 max-h-64 divide-y divide-line2 border-y border-line2 text-body" aria-label="Exceptions in this brief">
          {shown.map((m) => (
            <li key={m.x.id}>
              <button className={cx('flex w-full flex-wrap items-baseline gap-x-2 px-1 py-1.5 text-left hover:bg-hover', m.x.id === x.id && 'font-medium')} aria-current={m.x.id === x.id || undefined} onClick={() => (ui.setExcSel(m.x.id), ui.go('exceptions'))}>
                <span className="mono">{m.s.plan.ref}</span>
                <span className="text-muted">{CLIENT[m.s.plan.clientId]?.short}</span>
                <span className="min-w-0 flex-1">{m.x.title}</span>
                {m.x.state === 'resolved' || m.x.state === 'cleared' ? <span className="text-small text-muted">{m.x.state}</span> : <Sev s={m.x.severity} />}
              </button>
            </li>
          ))}
        </ul>
      )}
      {facts.length > 0 && <h4 className="mt-2 text-small font-medium text-muted">What it rests on</h4>}
      <ul className="mt-0.5 space-y-1 text-body">
        {facts.map((e, i) => (
          <li key={i}>
            {e.text} <span className="whitespace-nowrap text-small text-muted">({e.source})</span>
          </li>
        ))}
      </ul>
      {decide && (
        <p className="mt-2 text-body">
          <span className="text-muted">To decide: </span>
          {decide}
        </p>
      )}
      {draft && (
        <details className="mt-2 text-body">
          <summary className="cursor-pointer">{draft.subject}</summary>
          <pre className="mt-1 whitespace-pre-wrap font-sans text-small">{draft.body}</pre>
          <p className="mt-1 text-small text-muted">A draft. Nothing is sent until a person approves it.</p>
        </details>
      )}
      {waiting ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <Btn kind="solid" busy={busy} disabled={busy || !k.canWrite} onClick={() => void act(true)}>
            {told ? 'Seen' : members.length ? `Take all ${members.length}` : YES[p.action]}
          </Btn>
          <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => void act(false)}>
            {told ? 'It still needs work' : NO[p.action]}
          </Btn>
        </div>
      ) : (
        <p className="mt-2 text-small text-muted">
          {p.done ? `${told ? 'Seen' : DONE[p.action]}, ${p.done.alone ? 'done alone within the limits' : k.nameOf(p.done.by)} ${rel(p.done.at, k.now)}.` : p.decided ? `Turned down by ${k.nameOf(p.decided.by)} ${rel(p.decided.at, k.now)}.` : ''}
          {p.outcome ? ` ${p.outcome.why}` : ''}
        </p>
      )}
      {err && (
        <p className="mt-1.5 text-small text-red" role="alert">
          {err}
        </p>
      )}
    </section>
  );
}

/** The same card where an exception is shown on its shipment: on a phone, the only place it is. */
export function LeadCardOn({ x }: { x: ExceptionState }) {
  return <LeadCard x={x} p={useLead().byExc.get(x.id)} />;
}
