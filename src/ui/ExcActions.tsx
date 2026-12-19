import { useEffect, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { ExceptionState, ResolutionCode } from '@/kernel/types';
import { Btn } from './bits';
import { abs } from './format';
import { Escalation } from './Escalation';
import { NotesPanel } from './Notes';

export const REASONS: { v: ResolutionCode; l: string }[] = [
  { v: 'CARRIER_CONFIRMED_NEW_ETA', l: 'Carrier confirmed new ETA' },
  { v: 'CLIENT_INFORMED', l: 'Client informed, accepted' },
  { v: 'REROUTED', l: 'Re-routed or re-booked' },
  { v: 'DOCS_SUBMITTED', l: 'Documents submitted' },
  { v: 'DATA_CORRECTED', l: 'Data corrected' },
  { v: 'NO_ACTION_NEEDED', l: 'No action needed' },
];

export function ExcActions({ x, compact = false, resolveSignal = 0 }: { x: ExceptionState; compact?: boolean; resolveSignal?: number }) {
  const k = useKernel();
  const [resolving, setResolving] = useState(false);
  const [reason, setReason] = useState<ResolutionCode>('CARRIER_CONFIRMED_NEW_ETA');
  const [note, setNote] = useState('');
  const [commenting, setCommenting] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [esc, setEsc] = useState(false);
  const done = x.state === 'resolved' || x.state === 'cleared';
  useEffect(() => {
    if (resolveSignal) setResolving(true);
  }, [resolveSignal]);
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
    } finally {
      setBusy(false);
    }
  };
  const ro = !k.canWrite;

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
          <Btn kind="line" disabled={busy || ro} onClick={() => setResolving((r) => !r)} title="Resolve (r)">
            Resolve…
          </Btn>
          <Btn disabled={busy || ro} onClick={() => setCommenting((c) => !c)}>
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
            run(async () => {
              await k.resolve(x.id, x.shipmentId, reason, note.trim() || undefined);
              setResolving(false);
            });
          }}
        >
          <select value={reason} onChange={(e) => setReason(e.target.value as ResolutionCode)} className="h-7 w-full rounded-[4px] border border-line bg-raise px-1.5 text-[16px] sm:text-[12.5px]" aria-label="Resolution reason">
            {REASONS.map((r) => (
              <option key={r.v} value={r.v}>
                {r.l}
              </option>
            ))}
          </select>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the audit trail (optional)" className="h-7 w-full rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" />
          <Btn kind="solid" type="submit" disabled={busy}>
            Resolve
          </Btn>
        </form>
      )}
      {commenting && (
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            run(async () => {
              await k.comment(x.id, x.shipmentId, text.trim());
              setText('');
              setCommenting(false);
            });
          }}
        >
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a comment" className="h-7 flex-1 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" />
          <Btn kind="solid" type="submit" disabled={busy}>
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
      {!compact && <NotesPanel target={{ kind: 'exception', id: x.id }} className="pt-1" />}
    </div>
  );
}
