import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { AiError, getSample } from '@/kernel/ai';
import { askWithClaude } from '@/kernel/aitasks';
import { answerByRules, factLine, parseQuestion, retrieve, type Answer } from '@/kernel/ask';
import { CLIENT, LOC } from '@/kernel/ref';
import { pageByRules } from '@/kernel/pages/rules';
import { projectPages, type KeptPage } from '@/kernel/pages/spec';
import { useUi } from './Shell';
import { Btn, cx, Status, useDialog, Waiting } from './bits';

// a question as a page (#1411): its own file, fetched when the first one is asked for
const AskPage = lazy(() => import('./pages/AskPage').then((m) => ({ default: m.AskPage })));
const KeptPages = lazy(() => import('./pages/AskPage').then((m) => ({ default: m.KeptPages })));

type Tab = 'answer' | 'page';
/** What a question opens on: a page when it asks for more than a list of shipments (a client, money, what to decide), or
 *  when the search has nothing to go on; the answer in words otherwise. The other is one press away. */
const startOn = (q: string, now: number): Tab => {
  const r = pageByRules(q, now);
  return r.kind !== 'page' || r.page.blocks.some((b) => b.kind === 'headline' && b.about !== 'shipments') ? 'page' : 'answer';
};

const EXAMPLES = ['Why is Kestrel unhappy?', 'What should I decide before lunch?', 'Which Kestrel shipments are at risk this week, and why?', 'What is in customs right now?', 'Which ocean shipments are running late?', 'What did Maersk deliver last week?'];

/** Ask the OS: a question answered from the current workspace, in words that cite their shipments or as a page (#1411). */
export function Ask({ initial, initialPageId, onClose }: { initial: string; initialPageId?: string | null; onClose: () => void }) {
  const dialog = useDialog(onClose); // focus stays inside, Escape closes, focus returns (#347)
  const k = useKernel();
  const ui = useUi();
  // Recheck ownership and workspace at the moment the saved page is opened.
  const firstPage = initialPageId ? projectPages(k.events, k.me).find((p) => p.id === initialPageId) : undefined;
  const firstQuestion = initialPageId ? firstPage?.question ?? '' : initial;
  const [q, setQ] = useState(firstQuestion);
  const [asked, setAsked] = useState(firstQuestion);
  const [ans, setAns] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const now = k.now;
  const [tab, setTab] = useState<Tab>(() => firstPage ? 'page' : (firstQuestion.trim() ? startOn(firstQuestion, k.now) : 'answer'));
  const [kept, setKept] = useState<KeptPage | null>(firstPage ?? null);
  const ask = (x: string) => {
    setKept(null);
    setQ(x);
    setAsked(x);
    if (x) setTab(startOn(x, now));
  };
  const parsed = useMemo(() => parseQuestion(asked, now), [asked, now]);
  const matches = useMemo(() => (asked.trim() ? retrieve(k.list, k.exceptions, parsed) : []), [asked, parsed, k.list, k.exceptions, now]);
  const why = useMemo(() => new Map(matches.map((m) => [m.s.id, m.why])), [matches]);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    // Claude is asked for one or the other, never both
    if (!asked.trim() || tab !== 'answer') return;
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
  }, [asked, tab]);
  const cited = (ans?.cites ?? []).map((id) => k.shipments.get(id)).filter((s): s is NonNullable<typeof s> => !!s);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 pt-[8vh]" onClick={onClose}>
      <div className={cx('flex max-h-[84vh] flex-col overflow-hidden rounded-card border border-line bg-raise shadow-float', asked.trim() && tab === 'page' ? 'w-[min(1080px,96vw)]' : 'w-[min(720px,96vw)]')} onClick={(e) => e.stopPropagation()} ref={dialog} tabIndex={-1} aria-modal="true" role="dialog" aria-label="Ask the OS">
        <form
          className="flex items-center gap-2 border-b border-line px-3"
          onSubmit={(e) => {
            e.preventDefault();
            ask(q.trim());
          }}
        >
          <span className="text-[12px] font-medium text-ai">Ask</span>
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onClose()} placeholder="Ask about your shipments, in plain words" className="my-1.5 h-9 min-w-0 flex-1 rounded-control bg-transparent px-2 text-[16px] sm:text-body" aria-label="Question" />
          <Btn kind="solid" type="submit" disabled={!q.trim() || busy}>
            Ask
          </Btn>
        </form>
        {asked.trim() && (
          <div className="flex gap-1 border-b border-line px-3 py-1.5" role="group" aria-label="Show as">
            {(['answer', 'page'] as const).map((t) => (
              <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)} className={cx('rounded-control px-2.5 py-1 text-body', tab === t ? 'bg-sel font-medium' : 'text-muted hover:bg-hover')}>
                {t === 'answer' ? 'Answer' : 'Page'}
              </button>
            ))}
          </div>
        )}
        {asked.trim() && tab === 'page' ? (
          <div className="scroll-y min-h-0 flex-1">
            <Suspense fallback={<Waiting className="px-5 py-4 text-body">Laying out the page…</Waiting>}>
              <AskPage key={kept?.id ?? asked} question={asked} kept={kept} onAsk={ask} onClose={onClose} />
            </Suspense>
          </div>
        ) : (
        <div className="scroll-y min-h-0 flex-1 space-y-3 px-4 py-3 text-[13px]">
          {!asked.trim() ? (
            <div className="space-y-1.5">
              <p className="text-[12.5px] text-muted">Ask in plain words. You get an answer that names its shipments, or a page with the figures and the buttons to act{k.workspace === 'sandbox' ? ', from practice data' : ''}. Try:</p>
              {EXAMPLES.map((x) => (
                <button key={x} className="block text-left text-[12.5px] text-ink underline decoration-line underline-offset-2 hover:decoration-ink" onClick={() => ask(x)}>
                  {x}
                </button>
              ))}
              <Suspense fallback={null}>
                <KeptPages
                  onOpen={(p) => {
                    setQ(p.question);
                    setAsked(p.question);
                    setKept(p);
                    setTab('page');
                  }}
                />
              </Suspense>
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
        )}
      </div>
    </div>
  );
}
