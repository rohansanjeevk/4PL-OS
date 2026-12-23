// The Intake desk in Intake → Inbox (#1184): what it makes of the open item and why, with the words it read, and the
// person's decision. In shadow mode it says so and shows nothing until the person has decided (#1181).
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { projectAgents, isStopped, modeOf, waitingFor, type AgentBook, type BookedProposal } from '@/kernel/agents/book';
import { MODE_LABEL } from '@/kernel/agents/contract';
import { practiceMail } from '@/kernel/intakedesk';
import type { StagingItem } from '@/kernel/intake';
import { Btn, cx, Intro } from './bits';

const DUTY = 'intake.post' as const;
const CHIP: Record<string, [string, string]> = {
  post: ['Ready to post', 'text-ok'],
  ask: ['Ask the carrier', 'text-ai'],
  draft: ['Ask the sender', 'text-ai'],
  brief: ['Needs a person', 'text-amber'],
};
export function useDesk() {
  const k = useKernel();
  return useMemo(() => projectAgents(k.events), [k.events]);
}
const of = (book: AgentBook, itemId: string) => waitingFor(book, DUTY).find((p) => p.target.id === itemId);

export function DeskChip({ book, item }: { book: AgentBook; item: StagingItem }) {
  const p = item.status === 'pending' ? of(book, item.id) : undefined;
  if (!p) return null;
  const [label, tone] = CHIP[p.action] ?? CHIP.brief;
  return <span className={cx('ml-auto shrink-0 text-small font-medium', tone)}>{label}</span>;
}

/** The desk's line at the top of the inbox: its mode, a run now, and in the sandbox the practice messages. */
export function DeskBar({ book }: { book: AgentBook }) {
  const k = useKernel();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const stopped = isStopped(book, DUTY);
  const mode = modeOf(book, DUTY);
  const run = async () => {
    setBusy(true);
    setMsg('');
    try {
      const r = await k.runAgents([DUTY]);
      setMsg(mode === 'shadow' ? 'Checked. It keeps its answers until you have decided.' : r.alone ? `${r.alone} posted alone within the limit.` : r.proposed ? `${r.proposed} new answer${r.proposed === 1 ? '' : 's'}.` : 'Nothing new.');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const practise = async () => {
    setBusy(true);
    setMsg('');
    try {
      const mail = practiceMail(k.list, Date.now());
      for (const m of mail) await k.stage(m);
      setMsg(mail.length ? `${mail.length} practice messages added.` : 'No practice shipment is between two steps right now. Load the demo data first.');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="border-b border-line bg-panel px-5 py-2" aria-label="Intake desk" data-testid="intake-desk">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="font-medium">Intake desk</span>
        <span className="text-small text-muted">{stopped ? 'Stopped' : mode === 'shadow' ? 'Shadow mode' : MODE_LABEL[mode]}</span>
        <Btn kind="line" disabled={busy || stopped || mode === 'off' || !k.canWrite} onClick={run}>
          Check the inbox
        </Btn>
        {k.canSimulate && (
          <Btn kind="ghost" disabled={busy || !k.canWrite || !k.list.length} onClick={practise}>
            Add practice messages
          </Btn>
        )}
        {k.can('AGENT_MODE_SET') && mode === 'shadow' && !stopped && (
          <Btn kind="ghost" disabled={busy} onClick={() => k.setAgentMode(DUTY, 'propose').then(() => setMsg('It now shows its answers. A person still decides each one.')).catch((e) => setMsg((e as Error).message))}>
            Show its answers
          </Btn>
        )}
        {msg && (
          <span role="status" className="text-small text-muted">
            {msg}
          </span>
        )}
      </div>
      <Intro
        className="mt-1 text-small text-muted"
        more="A message is ready to post when every field is sure, its references belong to one shipment, its place and time fit the plan and what is already reported, and it comes from a carrier on that shipment. Anything else goes to a person with the words it was read from. For something missing it drafts a question from the record: to a carrier it waits under Read email → Chase carriers, and to a client it is only text for you to send. Papers that answer a request on Customs papers can be attached when they were asked for and agree with the booking and the papers already there. Orders written inside a message are never followed. It works by rules, with no Claude call."
      >
        {mode === 'shadow' ? 'It judges each item but keeps its answer until you have posted or rejected it, so the comparison is fair.' : 'It says what can be posted, what needs a person and what is missing.'}
      </Intro>
    </section>
  );
}

/** What the desk makes of one item. */
export function DeskNote({ book, item }: { book: AgentBook; item: StagingItem }) {
  const p = item.status === 'pending' ? of(book, item.id) : undefined;
  if (p) return <Answer key={p.id} p={p} />;
  const after = item.status !== 'pending' ? [...book.proposals.values()].find((x) => x.duty === DUTY && x.target.id === item.id && x.shadow && x.compared) : undefined;
  if (!after) return null;
  return (
    <p className="mt-2 text-small text-muted">
      In shadow, the Intake desk said “{(CHIP[after.action] ?? CHIP.brief)[0].toLowerCase()}”. {after.compared!.agreed ? 'You agreed' : 'You differed'}: a person {after.compared!.did}.
    </p>
  );
}

function Answer({ p }: { p: BookedProposal }) {
  const k = useKernel();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [label, tone] = CHIP[p.action] ?? CHIP.brief;
  const decide = async (d: 'approved' | 'refused') => {
    setBusy(true);
    setMsg('');
    try {
      await k.decideAgent(p.id, d);
    } catch (e) {
      setMsg((e as Error).message);
      setBusy(false);
    }
  };
  const chase = p.params?.chase as { subject: string; body: string } | undefined;
  const subject = chase?.subject ?? (p.params?.subject as string | undefined);
  const body = chase?.body ?? (p.params?.body as string | undefined);
  const copy = () =>
    navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`).then(
      () => setMsg('Copied. Send it from your own mail.'),
      () => setMsg('Copying is blocked here. Select the text instead.'),
    );
  return (
    <section className="mt-2 rounded-card border border-line bg-raise p-3" aria-label="What the Intake desk says" data-testid="desk-answer">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-medium">Intake desk</span>
        <span className={cx('font-medium', tone)}>{label}</span>
        {p.simulated && <span className="text-small text-muted">Practice data</span>}
      </div>
      <p className="mt-0.5">{p.reason}</p>
      <details className="mt-1" open={p.action === 'brief'}>
        <summary className="cursor-pointer text-small text-muted">What it rests on</summary>
        <ul className="mt-1 list-disc space-y-0.5 break-words pl-4 text-small">
          {p.evidence.map((e, i) => (
            <li key={i}>{e.text}</li>
          ))}
        </ul>
      </details>
      {body && (
        <details className="mt-1" open={p.action !== 'brief'}>
          <summary className="cursor-pointer text-small text-muted">The question it drafted</summary>
          <p className="mt-1 text-small font-medium">{subject}</p>
          <pre className="whitespace-pre-wrap break-words font-sans text-small">{body}</pre>
        </details>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {p.action === 'post' && (
          <Btn kind="solid" disabled={busy || !k.canWrite} onClick={() => decide('approved')}>
            Post as it says
          </Btn>
        )}
        {p.action === 'ask' && (
          <Btn kind="solid" disabled={busy || !k.canWrite} onClick={() => decide('approved')}>
            Put it in Chase carriers
          </Btn>
        )}
        {body && !chase && (
          <Btn kind="line" onClick={copy}>
            Copy the question
          </Btn>
        )}
        {p.action !== 'brief' && (
          <Btn kind="ghost" disabled={busy || !k.canWrite} onClick={() => decide('refused')}>
            {p.action === 'post' ? 'Not this one' : 'Do not ask'}
          </Btn>
        )}
        <span className="text-small text-muted">{p.action === 'brief' ? 'Check the rows below, then post or reject them.' : p.action === 'ask' ? 'Nothing is sent until you approve it there.' : p.action === 'draft' ? 'Nothing is sent from here.' : ''}</span>
      </div>
      {msg && (
        <p role="status" className="mt-1 text-small text-muted">
          {msg}
        </p>
      )}
    </section>
  );
}
