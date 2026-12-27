import { useEffect, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { ExceptionState, ResolutionCode } from '@/kernel/types';
import { Btn } from './bits';
import { abs } from './format';
import { Escalation } from './Escalation';
import { NotesPanel, Unsaved } from './Notes';
import { useDraft, useHold } from './drafts';

export const REASONS: { v: ResolutionCode; l: string }[] = [
  { v: 'CARRIER_CONFIRMED_NEW_ETA', l: 'Carrier confirmed new ETA' },
  { v: 'CLIENT_INFORMED', l: 'Client informed, accepted' },
  { v: 'REROUTED', l: 'Re-routed or re-booked' },
  { v: 'DOCS_SUBMITTED', l: 'Documents submitted' },
  { v: 'DATA_CORRECTED', l: 'Data corrected' },
  { v: 'NO_ACTION_NEEDED', l: 'No action needed' },
];

const FIRST: ResolutionCode = 'CARRIER_CONFIRMED_NEW_ETA';

export function ExcActions({ x, compact = false, resolveSignal = 0 }: { x: ExceptionState; compact?: boolean; resolveSignal?: number }) {
  const k = useKernel();
  // what is typed belongs to this exception, not to the panel (#1164)
  const target = { kind: 'exception', id: x.id } as const;
  const resolution = useDraft<{ open: boolean; reason: ResolutionCode; note: string }>(k, target, 'resolve');
  const { open: resolving, reason, note } = resolution.value ?? { open: false, reason: FIRST, note: '' };
  const comment = useDraft<{ open: boolean; text: string }>(k, target, 'comment');
  const { open: commenting, text } = comment.value ?? { open: false, text: '' };
  const [busy, setBusy] = useState(false);
  const [esc, setEsc] = useState(false);
  const done = x.state === 'resolved' || x.state === 'cleared';
  useHold(k, target, 'escalation', esc);
  const setResolving = (open: boolean) => resolution.set(open || note.trim() || reason !== FIRST ? { open, reason, note } : null);
  // opening the form moves the keyboard into it: the reason first, then the note (#1550)
  const reasonBox = useRef<HTMLSelectElement>(null);
  const toForm = useRef(false);
  const ro = !k.canWrite;
  useEffect(() => {
    if (!toForm.current || !reasonBox.current) return;
    toForm.current = false;
    reasonBox.current.focus();
  });
  const openForm = () => {
    toForm.current = true;
    setResolving(true);
  };
  const signalled = useRef(resolveSignal); // a panel that opens later must not answer an earlier press of r
  useEffect(() => {
    if (resolveSignal === signalled.current) return;
    signalled.current = resolveSignal;
    if (!done && !ro) openForm(); // as the button is, off for someone who cannot write
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolveSignal]);
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      {esc && <Escalation x={x} onClose={() => setEsc(false)} />}
      {!done && (
        <div className="flex flex-wrap gap-1.5">
          {x.state === 'open' && (
            <Btn kind="line" disabled={busy || ro} onClick={() => run(() => k.ack(x.id, x.shipmentId))} title="Acknowledge (e)">
              Acknowledge
            </Btn>
          )}
          {x.assignee !== k.me && (
            <Btn kind="line" disabled={busy || ro} onClick={() => run(() => k.assign(x.id, x.shipmentId, k.me))} title="Assign to me (m)">
              Assign to me
            </Btn>
          )}
          <Btn kind="line" disabled={busy || ro} onClick={() => (resolving ? setResolving(false) : openForm())} title="Resolve (r)">
            Resolve…
          </Btn>
          <Btn disabled={busy || ro} onClick={() => comment.set(commenting && !text.trim() ? null : { open: !commenting, text })}>
            Comment
          </Btn>
          <Btn kind="ai" onClick={() => setEsc(true)} title="Claude drafts an email to the carrier; you approve it">
            Draft escalation
          </Btn>
        </div>
      )}
      {resolving && !done && (
        <form
          className="space-y-1.5 rounded-[4px] border border-line bg-raise p-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => resolution.save(() => k.resolve(x.id, x.shipmentId, reason, note.trim() || undefined)));
          }}
        >
          <select ref={reasonBox} value={reason} onChange={(e) => resolution.set({ open: true, reason: e.target.value as ResolutionCode, note })} className="h-7 w-full rounded-[4px] border border-line bg-raise px-1.5 text-[16px] sm:text-[12.5px]" aria-label="Resolution reason">
            {REASONS.map((r) => (
              <option key={r.v} value={r.v}>
                {r.l}
              </option>
            ))}
          </select>
          <input value={note} readOnly={resolution.saving} onChange={(e) => resolution.set({ open: true, reason, note: e.target.value })} placeholder="Note for the audit trail (optional)" aria-label="Note for the audit trail, optional" className="h-7 w-full rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" />
          <Btn kind="solid" type="submit" disabled={busy || resolution.saving}>
            Resolve
          </Btn>
        </form>
      )}
      {done && !resolution.saving && note.trim() && (
        <Unsaved
          target={target}
          what={`This exception ${x.state === 'resolved' ? 'was resolved' : 'cleared'} before your resolution was saved. The note you had typed:`}
          text={note.trim()}
          onDone={() => resolution.set(null)}
        />
      )}
      {commenting && (
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            run(() => comment.save(() => k.comment(x.id, x.shipmentId, text.trim())));
          }}
        >
          <input autoFocus={!text} value={text} readOnly={comment.saving} onChange={(e) => comment.set({ open: true, text: e.target.value })} placeholder="Add a comment" aria-label="Comment" className="h-7 flex-1 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" />
          <Btn kind="solid" type="submit" disabled={busy || comment.saving}>
            Post
          </Btn>
        </form>
      )}
      {!compact && (x.ackedAt || x.assignee || x.comments.length || x.resolvedAt) ? (
        <ul className="space-y-1 text-[12px] text-muted">
          {x.ackedAt && (
            <li>
              Acknowledged by {k.nameOf(x.ackedBy)} · {abs(x.ackedAt)}
            </li>
          )}
          {x.assignee && <li>Assigned to {k.nameOf(x.assignee)}</li>}
          {x.comments.map((c, i) => (
            <li key={i}>
              <span className="text-ink">{k.nameOf(c.by)}:</span> {c.text} <span className="text-faint">· {abs(c.at)}</span>
            </li>
          ))}
          {x.resolvedAt && (
            <li className="text-ok">
              Resolved by {k.nameOf(x.resolvedBy)} · {REASONS.find((r) => r.v === x.reason)?.l} · {abs(x.resolvedAt)}
            </li>
          )}
        </ul>
      ) : null}
      {!compact && <NotesPanel target={target} className="pt-1" />}
    </div>
  );
}
