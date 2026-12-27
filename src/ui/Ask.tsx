import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { AiError, getSample } from '@/kernel/ai';
import { askWithClaude } from '@/kernel/aitasks';
import { answerByRules, factLine, parseQuestion, retrieve, type Answer } from '@/kernel/ask';
import { CLIENT, LOC } from '@/kernel/ref';
import { useUi } from './Shell';
import { Btn, cx, Status, useDialog, Waiting } from './bits';

const EXAMPLES = ['Which Kestrel shipments are at risk this week, and why?', 'What is in customs right now?', 'Which ocean shipments are running late?', 'What did Maersk deliver last week?'];

/** Ask the OS: a question answered from the current workspace, citing the shipments it rests on. */
export function Ask({ initial, onClose }: { initial: string; onClose: () => void }) {
  const dialog = useDialog(onClose); // focus stays inside, Escape closes, focus returns (#347)
  const k = useKernel();
  const ui = useUi();
  const [q, setQ] = useState(initial);
  const [asked, setAsked] = useState(initial);
  const [ans, setAns] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const now = k.now;
  const parsed = useMemo(() => parseQuestion(asked, now), [asked, now]);
  const matches = useMemo(() => (asked.trim() ? retrieve(k.list, k.exceptions, parsed) : []), [asked, parsed, k.list, k.exceptions, now]);
  const why = useMemo(() => new Map(matches.map((m) => [m.s.id, m.why])), [matches]);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    if (!asked.trim()) return;
    const ctl = new AbortController();
    setAns(null);
    setNote(null);
    (async () => {
      const rules = answerByRules(parsed, matches, k.list.length);
      if (!matches.length) return setAns(rules);
      setBusy(true);
      try {
        if (!(await getSample())) throw new AiError('unavailable', '');
        const facts = matches.map((m) => factLine(m.s, k.exceptions));
        const a = await askWithClaude(asked, facts, parsed, k.list.length, k.workspace === 'sandbox', matches, ctl.signal);
        if (!ctl.signal.aborted) setAns(a);
      } catch (e) {
        if (ctl.signal.aborted) return;
        setNote(e instanceof AiError && e.code === 'unavailable' ? 'No AI in this environment, so this is a search: the shipments that match and why.' : 'Claude could not answer just now, so this is a search: the shipments that match and why.');
        setAns(rules);
      } finally {
        if (!ctl.signal.aborted) setBusy(false);
      }
    })();
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);
  const cited = (ans?.cites ?? []).map((id) => k.shipments.get(id)).filter((s): s is NonNullable<typeof s> => !!s);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 pt-[8vh]" onClick={onClose}>
      <div className="flex max-h-[84vh] w-[min(720px,96vw)] flex-col overflow-hidden rounded-[6px] border border-line bg-raise shadow-2xl" onClick={(e) => e.stopPropagation()} ref={dialog} tabIndex={-1} aria-modal="true" role="dialog" aria-label="Ask the OS">
        <form
          className="flex items-center gap-2 border-b border-line px-3"
          onSubmit={(e) => {
            e.preventDefault();
            setAsked(q.trim());
          }}
        >
          <span className="text-[12px] font-medium text-ai">Ask</span>
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onClose()} placeholder="Ask about your shipments, in plain words" className="h-11 min-w-0 flex-1 bg-transparent text-[16px] outline-none sm:text-[14px]" aria-label="Question" />
          <Btn kind="solid" type="submit" disabled={!q.trim() || busy}>
            Ask
          </Btn>
        </form>
        <div className="scroll-y min-h-0 flex-1 space-y-3 px-4 py-3 text-[13px]">
          {!asked.trim() ? (
            <div className="space-y-1.5">
              <p className="text-[12.5px] text-muted">Answers come from the shipments in this workspace{k.workspace === 'sandbox' ? ' (practice data)' : ''} and name the shipments they rest on. Try:</p>
              {EXAMPLES.map((x) => (
                <button key={x} className="block text-left text-[12.5px] text-ink underline decoration-line underline-offset-2 hover:decoration-ink" onClick={() => (setQ(x), setAsked(x))}>
                  {x}
                </button>
              ))}
            </div>
          ) : (
            <>
              <p className="text-[12px] text-muted">
                Read as: {parsed.words.length ? parsed.words.join(' · ') : 'no filter recognised, so the open shipments most behind plan'} · {matches.length} of {k.list.length} shipments looked at
                {k.workspace === 'sandbox' && ' · practice data'}
              </p>
              {busy && <Waiting tone="ai" className="text-[12.5px]">Claude is reading the {matches.length} matching shipments…</Waiting>}
              {ans && (
                <section aria-label="Answer">
                  <p className="whitespace-pre-wrap leading-relaxed">{ans.text}</p>
                  <p className="mt-1 text-[11.5px] text-muted">{ans.by === 'claude' ? 'Answered by Claude from the facts of the shipments listed below. Every shipment it named was checked against them.' : note ?? 'Search result.'}</p>
                  {ans.struck.length > 0 && <p className="mt-1 text-[12px] text-amber">Claude named {ans.struck.join(', ')}, which {ans.struck.length === 1 ? 'was' : 'were'} not among the shipments it was given. Treat that part of the answer with care.</p>}
                </section>
              )}
              {cited.length > 0 && (
                <section aria-label="Shipments cited">
                  <div className="mb-1 flex items-center gap-2">
                    <h3 className="text-[12.5px] font-semibold">{ans?.by === 'claude' ? 'Shipments the answer rests on' : 'Matching shipments'}</h3>
                    <Btn
                      className="ml-auto"
                      onClick={() => {
                        ui.setShipFilter({ ids: cited.map((s) => s.id).join(','), idsLabel: `Asked: ${asked.slice(0, 40)}` });
                        ui.go('shipments');
                        onClose();
                      }}
                    >
                      Open these in Shipments
                    </Btn>
                  </div>
                  <ul className="divide-y divide-line rounded-[4px] border border-line">
                    {cited.slice(0, 20).map((s) => (
                      <li key={s.id}>
                        <button
                          className="flex w-full items-baseline gap-2 px-2.5 py-1.5 text-left hover:bg-hover"
                          onClick={() => {
                            ui.select(s.id);
                            onClose();
                          }}
                        >
                          <span className="mono shrink-0">{s.plan.ref}</span>
                          <span className="truncate text-[12px] text-muted">
                            {CLIENT[s.plan.clientId]?.short} · {LOC[s.plan.origin]?.name} → {LOC[s.plan.destination]?.name}
                            {why.get(s.id)?.length ? ` · ${why.get(s.id)!.join('; ')}` : ''}
                          </span>
                          <span className={cx('ml-auto shrink-0 text-[12px]')}>
                            <Status s={s.status} />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {cited.length > 20 && <p className="mt-1 text-[12px] text-muted">and {cited.length - 20} more: open them in Shipments.</p>}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
