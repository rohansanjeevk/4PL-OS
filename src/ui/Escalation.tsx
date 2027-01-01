import { useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { ExceptionState } from '@/kernel/types';
import { connectorsHere, GMAIL_ONLY_IN_CLAUDE, AiError, gmailCreateDraft } from '@/kernel/ai';
import { draftEscalation, ruleEscalation } from '@/kernel/aitasks';
import { PARTY } from '@/kernel/ref';
import { Btn, cx, useDialog } from './bits';

export function Escalation({ x, onClose }: { x: ExceptionState; onClose: () => void }) {
  const dialog = useDialog(onClose); // focus stays inside, Escape closes, focus returns (#347)
  const k = useKernel();
  const s = k.shipments.get(x.shipmentId)!;
  const leg = s.legs.find((l) => l.seq === (x.legSeq || s.currentLeg)) ?? s.legs[0];
  const [tone, setTone] = useState('firm but courteous');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ url?: string; msg: string } | null>(null);
  const ctl = useRef<AbortController | null>(null);

  const gen = async () => {
    setErr(null);
    setDone(null);
    setBusy('Claude is drafting…');
    ctl.current = new AbortController();
    try {
      const r = await draftEscalation(x, s, tone, ctl.current.signal, k.now);
      setSubject(r.subject);
      setBody(r.body);
    } catch (e) {
      // rule 3: Claude unavailable still leaves a labelled rule-written draft to edit, never only an error (#413)
      const r = ruleEscalation(x, s, tone, k.now);
      setSubject(r.subject);
      setBody(r.body);
      setErr(`${e instanceof AiError ? e.message : 'Drafting failed.'} A rule-written draft is below instead; edit it before sending.`);
    } finally {
      setBusy(null);
    }
  };

  const recipients = to
    .split(/[,;\s]+/)
    .map((v) => v.trim())
    .filter(Boolean);
  const validTo = recipients.length > 0 && recipients.every((r) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r));

  const save = async () => {
    setErr(null);
    setBusy('Saving to your Gmail drafts…');
    try {
      const d = await gmailCreateDraft(recipients, subject, body);
      await k.logAiDraft(x.id, x.shipmentId, subject, recipients, d.id ?? 'saved');
      setDone({ url: d.viewUrl, msg: 'Saved to your Gmail drafts. Review and send it from Gmail.' });
    } catch (e) {
      setErr(e instanceof AiError ? e.message : 'Saving the draft failed. It may still have been created; check Gmail before trying again.');
    } finally {
      setBusy(null);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
      await k.logAiDraft(x.id, x.shipmentId, subject, recipients);
      setDone({ msg: 'Copied. The draft is logged on the exception.' });
    } catch {
      setErr('Copy was blocked here. Select the text and copy it manually.');
    }
  };

  const field = 'w-full rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[13px]';
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/30 p-4 pt-[6vh]" onClick={onClose}>
      <div className="w-[min(680px,96vw)] rounded-[6px] border border-line bg-raise shadow-2xl" onClick={(e) => e.stopPropagation()} ref={dialog} tabIndex={-1} aria-modal="true" role="dialog" aria-label="Draft escalation">
        <div className="flex items-start gap-3 border-b border-line px-4 py-3">
          <div className="flex-1">
            <div className="text-[14px] font-semibold">Escalation to {PARTY[leg.partyId]?.name}</div>
            <div className="text-[12.5px] text-muted">
              {x.title} · <span className="mono">{s.plan.ref}</span>
            </div>
          </div>
          <button onClick={onClose} className="px-2 text-muted hover:text-ink" aria-label="Close">
            ✕
          </button>
        </div>
        <div className="space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-[12.5px] text-muted" htmlFor="tone">
              Tone
            </label>
            <select id="tone" value={tone} onChange={(e) => setTone(e.target.value)} className="h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]">
              <option>firm but courteous</option>
              <option>neutral, factual</option>
              <option>urgent, escalating to management</option>
            </select>
            <Btn kind="ai" disabled={!!busy} onClick={gen}>
              {body ? 'Draft again' : 'Draft with Claude'}
            </Btn>
            <Btn kind="line" disabled={!!busy} onClick={() => { const r = ruleEscalation(x, s, tone, k.now); setSubject(r.subject); setBody(r.body); setErr(null); setDone({ msg: 'Rule-written draft, from the shipment facts only. Edit it before sending.' }); }}>
              Write without Claude
            </Btn>
            {busy?.startsWith('Claude') && (
              <Btn kind="line" onClick={() => ctl.current?.abort()}>
                Stop
              </Btn>
            )}
          </div>
          {/* the fields are always there, so the email can be written by hand when Claude is not available (rule 3) */}
          <>
            <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="To: carrier contact email(s)" className={cx(field, 'h-8')} aria-label="To" />
            <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" className={cx(field, 'h-8 font-medium')} aria-label="Subject" />
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={12} className={cx(field, 'py-2 leading-relaxed')} aria-label="Body" placeholder="Draft with Claude, write it from the facts without Claude, or write the email here" />
          </>
          {busy && <div className="text-muted">{busy}</div>}
          {err && <div className="text-red">{err}</div>}
          {done && (
            <div className="text-ok">
              {done.msg}{' '}
              {done.url && (
                <a href={done.url} target="_blank" rel="noreferrer" className="underline">
                  Open draft
                </a>
              )}
            </div>
          )}
          <p className="text-[12px] text-muted">Nothing is sent from here. You review the text, then save it as a Gmail draft (you send it from Gmail) or copy it. Either way, who approved it is logged on the exception.</p>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-line px-4 py-2.5">
          <Btn kind="solid" disabled={!!busy || !body || !validTo || !k.canWrite || !connectorsHere()} onClick={save} title={!connectorsHere() ? GMAIL_ONLY_IN_CLAUDE : !validTo ? 'Add a valid recipient email first' : undefined}>
            Save to Gmail drafts
          </Btn>
          <Btn kind="line" disabled={!!busy || !body} onClick={copy}>
            Copy text
          </Btn>
          <Btn onClick={onClose}>Close</Btn>
        </div>
      </div>
    </div>
  );
}
