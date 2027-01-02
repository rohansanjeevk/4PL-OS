// Intake → Emails → Chase carriers (#561): the outreach agent's drafts, a person's approval, how each went out, and
// which kinds of message an admin lets go alone (none until an admin says so).
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { readEway } from '@/kernel/eway';
import { PARTY } from '@/kernel/ref';
import { connectorsHere, gmailCreateDraft, GMAIL_ONLY_IN_CLAUDE } from '@/kernel/ai';
import { aloneEvent, chaseCandidates, decideEvent, draftEvent, filterChases, KIND_LABEL, OUTREACH_KINDS, outreachKey, projectOutreach, sendEvent, simulatedReply, type ChaseQueue, type ChaseState, type OutreachKind } from '@/kernel/outreach';
import { OTHER_DEFINITIONS, outreachSummary } from '@/kernel/metrics';
import { Btn, cx } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';

type Rec = { type: string } & Record<string, unknown>;
const stamp = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');

export function Outreach() {
  const k = useKernel();
  const [msg, setMsg] = useState('');
  const [queue, setQueue] = useState<ChaseQueue>('all');
  const sandbox = k.workspace === 'sandbox';
  const st = useMemo(() => projectOutreach(k.events), [k.events]);
  const now = Date.now();
  const fresh = useMemo(() => chaseCandidates(k.shipments.values(), now, new Set(st.chases.keys())), [k.shipments, st.chases]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = [...st.chases.values()].sort((a, b) => b.draftedAt - a.draftedAt).slice(0, 20);
  const queueOptions: readonly QueueOption<ChaseQueue>[] = [
    ['waiting', 'Waiting for a person', 'Queue: chases waiting for a person', filterChases(all, 'waiting').length],
    ['approved', 'Approved, not sent', 'Queue: chases approved, not sent', filterChases(all, 'approved').length],
    ['sent', 'Sent', 'Queue: chases sent', filterChases(all, 'sent').length],
    ['dismissed', 'Dismissed', 'Queue: chases dismissed', filterChases(all, 'dismissed').length],
    ['all', 'All chases', 'Queue: every chase', all.length],
  ];
  const list = queueShown(all, filterChases(all, queue), queueOptions.map((o) => o[3]));
  const admin = k.can('OUTREACH_ALONE_SET');
  const summary = outreachSummary(st.chases.values(), now);
  const hours = (v: number | null) => (v == null ? '—' : v < 1 ? `${Math.max(1, Math.round(v * 60))} min` : `${v < 10 ? v.toFixed(1) : Math.round(v)} h`);
  const rec = (e: Rec, key: string) => k.record(e, 'outreach', key);
  const draft = async () => {
    try {
      for (const c of fresh.slice(0, 10)) await rec(draftEvent(c) as unknown as Rec, outreachKey(c.id, 'drafted'));
      setMsg(`${Math.min(10, fresh.length)} chase${fresh.length === 1 ? '' : 's'} drafted. Check each, add the carrier's address and approve it.`);
    } catch (x) {
      setMsg((x as Error).message);
    }
  };
  return (
    <section className="space-y-3 bg-bg p-5 xl:col-span-2" data-testid="outreach">
      <h2 className="text-section font-semibold">Chase carriers</h2>
      <p className="max-w-[90ch] text-muted">
        The agent drafts a message when a shipment&apos;s status goes quiet or a proof of delivery is late. A person approves each one unless an admin lets that kind go alone, and clients are never contacted from here. Replies come back through intake like any carrier email.
        {sandbox ? ' Practice: carriers and their replies are simulated.' : ' In this workspace a message leaves only when a person sends it: as a Gmail draft in the Claude version, or copied.'}
      </p>
      <p className="text-muted" data-testid="outreach-summary" title={OTHER_DEFINITIONS.outreachSummary.definition}>
        Summary{sandbox ? ' (simulated)' : ''}: {summary.waiting} waiting for a person{summary.oldestWaitingH != null ? ` (oldest ${hours(summary.oldestWaitingH)})` : ''} · {summary.approvedNotSent} approved, not sent · {summary.sent} sent ({summary.sentAlone} alone{summary.medianDraftToSent ? `; median draft to send ${hours(summary.medianDraftToSent.hours)}, range ${hours(summary.medianDraftToSent.lo)} to ${hours(summary.medianDraftToSent.hi)}, over ${summary.medianDraftToSent.n} sent` : ''}) · {summary.dismissed} dismissed.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Btn kind="solid" disabled={!fresh.length || !k.can('OUTREACH_DRAFTED')} onClick={draft}>
          {fresh.length ? `Draft chases (${Math.min(10, fresh.length)} of ${fresh.length})` : 'Nothing to chase now'}
        </Btn>
        <span className="text-muted">May go alone:</span>
        {OUTREACH_KINDS.map((kind) => (
          <label key={kind} className="flex items-center gap-1">
            <input
              type="checkbox"
              disabled={!admin}
              checked={st.alone.has(kind)}
              onChange={(e) => {
                const next = new Set(st.alone);
                if (e.target.checked) next.add(kind);
                else next.delete(kind);
                rec(aloneEvent([...next] as OutreachKind[], admin) as unknown as Rec, `alone:${Date.now()}`).catch((x) => setMsg((x as Error).message));
              }}
              aria-label={`${KIND_LABEL[kind]} may go alone`}
            />
            {KIND_LABEL[kind]}
          </label>
        ))}
        {!st.alone.size && <span className="text-muted">none: every message needs a person</span>}
      </div>
      {msg && <p className="text-muted">{msg}</p>}
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={all.length} shown={list.length} groupLabel="Chase queue" countTestId="chase-queue-count" className="" />
      <div className="space-y-2">
        {list.map((c) => (
          <ChaseCard key={c.id} c={c} alone={st.alone} sandbox={sandbox} />
        ))}
        {!list.length && <p className="text-muted">{all.length ? 'No chases in this queue.' : 'No chases yet.'}</p>}
      </div>
    </section>
  );
}

function ChaseCard({ c, alone, sandbox }: { c: ChaseState; alone: Set<OutreachKind>; sandbox: boolean }) {
  const k = useKernel();
  const party = PARTY[c.partyId];
  const [to, setTo] = useState(c.to ?? (sandbox ? `ops@${party?.code.toLowerCase() ?? 'carrier'}.example` : ''));
  const [msg, setMsg] = useState('');
  const s = k.shipments.get(c.shipmentId);
  const rec = (e: Rec, step: string) => k.record(e, 'outreach', outreachKey(c.id, step));
  const act = async (f: () => Promise<unknown>, done: string) => {
    try {
      await f();
      setMsg(done);
    } catch (x) {
      setMsg((x as Error).message);
    }
  };
  const sendSim = (lone: boolean) =>
    act(async () => {
      await rec(sendEvent(c, 'simulated', alone, lone ? to : undefined) as unknown as Rec, 'sent');
      const reply = s && simulatedReply(c, s, Date.now());
      if (reply) await k.stage({ source: 'email', label: reply.label, candidates: reply.candidates, raw: { snippet: reply.snippet, summary: 'Simulated carrier reply' }, extracted: { sender: { kind: 'carrier', partyId: c.partyId }, eway: readEway(reply.snippet) } });
    }, c.kind === 'detail' ? 'Sent on the simulated network. No reply is made up for a missing detail.' : c.kind === 'eway' ? 'Sent on the simulated network. The reply waits in intake with a new arrival time to post and the bill’s new validity to record.' : 'Sent on the simulated network. The carrier’s reply is waiting in intake for a person to post.');
  return (
    <div className="space-y-1 rounded-[6px] border border-line bg-raise p-3 text-[12.5px]" data-testid="chase">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="font-medium">{KIND_LABEL[c.kind]}</span>
        <span>{party?.name ?? c.partyId}</span>
        <span className="text-muted">{s?.plan.ref ?? c.shipmentId}</span>
        <span className={cx('ml-auto text-[11.5px]', c.status === 'sent' ? 'text-ok' : c.status === 'dismissed' ? 'text-muted' : 'text-amber')}>
          {c.status === 'drafted' ? 'Waiting for a person' : c.status === 'approved' ? `Approved by ${k.nameOf(c.decidedBy ?? '')}` : c.status === 'dismissed' ? 'Dismissed' : `Sent ${stamp(c.sent!.at)}${c.sent!.alone ? ' alone' : ''} (${c.sent!.via === 'gmail-draft' ? 'Gmail draft' : c.sent!.via})`}
        </span>
      </div>
      <p className="text-muted">{c.why}</p>
      <details>
        <summary className="cursor-pointer">{c.subject}</summary>
        <pre className="whitespace-pre-wrap font-sans text-[12px]">{c.body}</pre>
      </details>
      {c.status === 'drafted' && (
        <div className="flex flex-wrap items-center gap-2">
          <input className="h-6 w-[220px] rounded-[4px] border border-line bg-bg px-1.5 text-[16px] sm:text-[12px]" aria-label="Carrier email" placeholder="carrier@example.com" value={to} onChange={(e) => setTo(e.target.value)} />
          <Btn kind="solid" disabled={!k.can('OUTREACH_DECIDED')} onClick={() => act(() => rec(decideEvent(c, 'approved', to) as unknown as Rec, 'decided'), 'Approved.')}>
            Approve
          </Btn>
          <Btn kind="line" disabled={!k.can('OUTREACH_DECIDED')} onClick={() => act(() => rec(decideEvent(c, 'dismissed') as unknown as Rec, 'decided'), 'Dismissed.')}>
            Dismiss
          </Btn>
          {sandbox && alone.has(c.kind) && (
            <Btn kind="line" onClick={() => sendSim(true)}>
              Send alone (simulated)
            </Btn>
          )}
        </div>
      )}
      {c.status === 'approved' && (
        <div className="flex flex-wrap items-center gap-2">
          {sandbox ? (
            <Btn kind="solid" onClick={() => sendSim(false)}>
              Send (simulated)
            </Btn>
          ) : (
            <Btn
              kind="solid"
              disabled={!connectorsHere()}
              title={connectorsHere() ? undefined : GMAIL_ONLY_IN_CLAUDE}
              onClick={() =>
                act(async () => {
                  const d = await gmailCreateDraft([c.to!], c.subject, c.body);
                  await rec(sendEvent(c, 'gmail-draft', alone, undefined, d.id) as unknown as Rec, 'sent');
                }, 'Created as a Gmail draft: send it from Gmail.')
              }
            >
              Create a Gmail draft
            </Btn>
          )}
          {!sandbox && (
            <Btn
              kind="line"
              onClick={() =>
                act(async () => {
                  await navigator.clipboard.writeText(`To: ${c.to}\nSubject: ${c.subject}\n\n${c.body}`);
                  await rec(sendEvent(c, 'copied', alone) as unknown as Rec, 'sent');
                }, 'Copied. Send it from your mail.')
              }
            >
              Copy to send yourself
            </Btn>
          )}
          <span className="text-muted">To {c.to}</span>
        </div>
      )}
      {msg && <p className="text-muted">{msg}</p>}
    </div>
  );
}
