// The worker's first look at an exception (#414), at the top of the exception: likely cause with its facts, the
// suggested next step and how sure it is, a drafted client notice to approve or skip, and accept, change or dismiss.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { projectTriage } from '@/kernel/triage';
import type { ExceptionState } from '@/kernel/types';
import { Btn, cx } from './bits';
import { rel } from './format';
import { useDraft } from './drafts';

const SURE: Record<string, string> = { high: 'Fairly sure', medium: 'Somewhat sure', low: 'Not sure' };
const DECIDED: Record<string, string> = { accepted: 'Accepted', changed: 'Changed', dismissed: 'Dismissed' };

export function TriageCard({ x }: { x: ExceptionState }) {
  const k = useKernel();
  const t = useMemo(() => projectTriage(k.events).get(x.id), [k.events, x.id]);
  const draft = useDraft<string>(k, { kind: 'exception', id: x.id }, 'step'); // the changed step, while it is being written
  const [msg, setMsg] = useState<string | null>(null);
  const [showNotice, setShowNotice] = useState(false);
  if (!t) return null;
  const { note } = t;
  const can = k.canWrite && k.can('TRIAGE_DECIDED');
  const decide = async (decision: 'accepted' | 'changed' | 'dismissed', extra: { step?: string } = {}) => {
    try {
      await k.record({ type: 'TRIAGE_DECIDED', exceptionId: x.id, decision, ...extra }, 'triage', `${x.id}:${decision}:${Date.now()}`);
      setMsg(`${DECIDED[decision]}. Recorded, so the triage can learn from it.`);
    } catch (e) {
      setMsg((e as Error)?.message ?? 'Not saved.');
      throw e; // keeps the text
    }
  };
  const n = note.notice;
  return (
    <section className="rounded-[4px] border border-ai/40 bg-aibg/40 p-3" aria-label="First look">
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="text-[13px] font-semibold">First look</h3>
        <span className="text-[11.5px] text-muted">
          by the scheduled worker {rel(t.at, k.now)} · {note.by === 'claude' ? 'worded by Claude from the facts below' : 'by rules'} · {SURE[note.sure]}
        </span>
      </div>
      <p className="mt-1 text-[13px]">{note.summary}</p>
      <ul className="mt-1.5 space-y-1 text-[12.5px]">
        {note.causes.map((c, i) => (
          <li key={i}>
            <span className="font-medium">{c.text}</span>
            {c.facts.length > 0 && <span className="text-muted"> {c.facts.join('; ')}.</span>}
          </li>
        ))}
      </ul>
      <div className="mt-1.5 text-[12.5px]">
        <span className="text-muted">Next step: </span>
        {note.step ? (
          <>
            {note.step.action} <span className="text-muted">({note.step.basis})</span>
          </>
        ) : (
          <span className="text-muted">too few similar cases to suggest one.</span>
        )}
      </div>
      {n && (
        <div className="mt-2 rounded border border-line bg-panel p-2 text-[12.5px]">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              A delay notice to the client is due (about {n.driftH} h late). <b>Drafted, not sent:</b> a person approves it.
            </span>
            <button className="text-ai underline" onClick={() => setShowNotice((v) => !v)}>
              {showNotice ? 'Hide' : 'Read the draft'}
            </button>
          </div>
          {showNotice && (
            <div className="mt-1.5">
              <div className="font-medium">{n.subject}</div>
              <pre className="mt-1 whitespace-pre-wrap font-sans text-[12.5px]">{n.body}</pre>
            </div>
          )}
          {k.canWrite && k.can('CLIENT_NOTICE_APPROVED') && (
            <div className="mt-1.5 flex gap-1.5">
              <Btn kind="line" onClick={async () => (await k.approveNotice(x.shipmentId, { clientId: n.clientId, kind: 'delay', subject: n.subject, body: n.body, driftH: n.driftH, by: 'rules' }), setMsg('Notice approved and recorded. Send it from your mail; nothing is sent from here.'))}>
                Approve the notice
              </Btn>
              <Btn kind="ghost" onClick={async () => (await k.skipNotice(x.shipmentId, n.clientId, n.driftH, 'Skipped from the first look'), setMsg('Notice skipped.'))}>
                Skip
              </Btn>
            </div>
          )}
        </div>
      )}
      {t.decision ? (
        <div className="mt-2 text-[12px] text-muted">
          {DECIDED[t.decision.decision]} by {k.nameOf(t.decision.by)} {rel(t.decision.at, k.now)}
          {t.decision.step ? `: ${t.decision.step}` : ''}.
        </div>
      ) : (
        can && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Btn kind="line" onClick={() => void decide('accepted').catch(() => {})}>
              Accept
            </Btn>
            <Btn kind="line" onClick={() => draft.set(draft.value == null ? (note.step?.action ?? '') : null)}>
              Change the step
            </Btn>
            <Btn kind="ghost" onClick={() => void decide('dismissed').catch(() => {})}>
              Dismiss
            </Btn>
          </div>
        )
      )}
      {draft.value != null && (
        <form
          className="mt-1.5 flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            const step = draft.value!.trim();
            if (step.length >= 3) void draft.save(() => decide('changed', { step: step.slice(0, 300) })).catch(() => {});
          }}
        >
          <input className={cx('min-w-0 flex-1 rounded border border-line bg-panel px-2 py-1 text-[12.5px]')} value={draft.value} readOnly={draft.saving} onChange={(e) => draft.set(e.target.value)} placeholder="What you will do instead" aria-label="Your next step" />
          <Btn kind="line" type="submit">
            Save
          </Btn>
        </form>
      )}
      {msg && (
        <div className="mt-1.5 text-[12px]" role="status">
          {msg}
        </div>
      )}
    </section>
  );
}
