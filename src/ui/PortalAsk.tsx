// Ask in the client portal (#417): a question about your own shipments, answered on the server from your copy only.
// Says whether Claude or the rules answered, lists the shipments behind it, and offers to pass a question the data
// cannot answer to the account manager.
import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { portalAskRequest } from '@/kernel/providers/supabase';
import { QUESTION_MAX, type PortalAnswer } from '@/kernel/portalask';
import { Btn } from './bits';

export function PortalAsk({ sb, teamId, clientId }: { sb: SupabaseClient; teamId: string; clientId: string }) {
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState('');
  const [busy, setBusy] = useState(false);
  const [a, setA] = useState<(PortalAnswer & { refused?: boolean }) | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [passed, setPassed] = useState<string | null>(null);
  const ask = async () => {
    const question = q.trim();
    if (!question) return;
    setBusy(true);
    setErr(null);
    setPassed(null);
    try {
      const r = await portalAskRequest(sb, teamId, clientId, question);
      setA(r.answer as PortalAnswer);
      setAsked(question);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };
  const pass = async () => {
    setBusy(true);
    try {
      await portalAskRequest(sb, teamId, clientId, asked, 'note');
      setPassed('Sent to your account manager. They will reply by your usual channel.');
    } catch (e) {
      setPassed(e instanceof Error ? e.message : 'Not sent.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="mx-4 mb-3 rounded-[4px] border border-line bg-raise p-3 text-[12.5px]" aria-label="Ask about your shipments">
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
      >
        <input className="min-w-0 flex-1 rounded border border-line bg-panel px-2 py-1" value={q} maxLength={QUESTION_MAX} onChange={(e) => setQ(e.target.value)} placeholder="Ask about your shipments, for example: which are running late?" aria-label="Your question" />
        <Btn kind="ai" type="submit" disabled={busy || !q.trim()}>
          {busy ? 'Looking…' : 'Ask'}
        </Btn>
      </form>
      {err && (
        <p className="mt-1.5 text-red" role="alert">
          {err}
        </p>
      )}
      {a && (
        <div className="mt-2 space-y-1" role="status">
          <p className="whitespace-pre-wrap">{a.text}</p>
          {a.refs.length > 0 && <p className="text-muted">Shipments: {a.refs.map((r) => r.ref).join(', ')}</p>}
          <p className="text-[11.5px] text-muted">
            {a.refused ? 'Not answered here.' : a.by === 'claude' ? 'Answered by Claude from your shipment records only; expected times are forecasts.' : 'Answered by matching your question to your shipment records.'}
            {a.held ? ` ${a.held}` : ''}
          </p>
          {(a.offerNote || a.refused) && !passed && (
            <Btn kind="line" disabled={busy} onClick={() => void pass()}>
              Pass the question to my account manager
            </Btn>
          )}
          {passed && <p>{passed}</p>}
        </div>
      )}
    </section>
  );
}
