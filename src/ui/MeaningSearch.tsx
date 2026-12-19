import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { casesFrom } from '@/kernel/precedent';
import { corpus, keywordSearch, meaningSearch, textKey, type DocKind, type Hit } from '@/kernel/meaning';
import { loadEmbedder, MODEL_MB, MODEL_NAME, type Embedder } from '@/kernel/meaningload';
import { useUi } from './Shell';
import { Btn, cx, useDialog, Waiting } from './bits';

const KIND: Record<DocKind, string> = { shipment: 'Shipment', exception: 'Exception', case: 'Past case' };
// vectors are kept for the page's life, one per text, so a second search costs only the query
const vectors = new Map<string, Float32Array>();

/** Search by meaning (#315): shipments, exceptions and past cases, found by what the words mean. Keyword search is
 *  shown until the model is loaded, and whenever it cannot be. */
export function MeaningSearch({ initial, onClose }: { initial: string; onClose: () => void }) {
  const dialog = useDialog(onClose); // focus stays inside, Escape closes, focus returns (#347)
  const k = useKernel();
  const ui = useUi();
  const [q, setQ] = useState(initial);
  const [asked, setAsked] = useState(initial.trim());
  const [model, setModel] = useState<Embedder | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [meaning, setMeaning] = useState<Hit[] | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const docs = useMemo(() => corpus(k.list, k.exceptions, casesFrom(k.exceptions, k.shipments)), [k.list, k.exceptions, k.shipments]);
  const kw = useMemo(() => (asked ? keywordSearch(asked, docs) : []), [asked, docs]);

  const load = async () => {
    setErr(null);
    try {
      setModel(await loadEmbedder(setStep));
    } catch (e) {
      setErr(`${e instanceof Error ? e.message : 'The model could not be loaded.'} Keyword search still works.`);
    } finally {
      setStep(null);
    }
  };

  // the documents are read from a ref, so a clock tick or a new event does not start the search again
  const docsRef = useRef(docs);
  docsRef.current = docs;
  useEffect(() => {
    if (!model || !asked) return setMeaning(null);
    let dead = false;
    (async () => {
      try {
        const ds = docsRef.current;
        // one vector per distinct situation: many shipments read the same, and each is worked out once a page
        const todo = [...new Set(ds.map((d) => d.sense))].filter((t) => !vectors.has(textKey(t)));
        if (todo.length) setStep(`Reading ${todo.length} texts into the model…`);
        const vs = await model.embed(todo);
        todo.forEach((t, i) => vectors.set(textKey(t), vs[i]));
        const [qv] = await model.embed([asked]);
        if (dead) return;
        setMeaning(meaningSearch(qv, ds, vectors, asked));
      } catch (e) {
        if (!dead) setErr(`${e instanceof Error ? e.message : 'The model failed.'} Showing keyword matches instead.`);
      } finally {
        if (!dead) setStep(null);
      }
    })();
    return () => {
      dead = true;
    };
  }, [model, asked]);

  const shown = meaning ?? kw;
  const by = meaning ? 'meaning' : 'keywords';
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 pt-[8vh]" onClick={onClose}>
      <div className="flex max-h-[84vh] w-[min(760px,96vw)] flex-col overflow-hidden rounded-[6px] border border-line bg-raise shadow-2xl" onClick={(e) => e.stopPropagation()} ref={dialog} tabIndex={-1} aria-modal="true" role="dialog" aria-label="Search by meaning">
        <form
          className="flex items-center gap-2 border-b border-line px-3"
          onSubmit={(e) => {
            e.preventDefault();
            setAsked(q.trim());
          }}
        >
          <span className="text-[12px] font-medium text-ai">Search</span>
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onClose()} placeholder="Describe what you are looking for, in your own words" className="h-11 min-w-0 flex-1 bg-transparent text-[16px] outline-none sm:text-[14px]" aria-label="Search text" />
          <Btn kind="solid" type="submit" disabled={!q.trim()}>
            Search
          </Btn>
        </form>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2 text-[12px]">
          {model ? (
            <span className="text-muted" data-testid="model-state">
              By meaning: {MODEL_NAME}, running on this page, loaded from the app&apos;s own folder in {(model.ms / 1000).toFixed(1)} s.
            </span>
          ) : (
            <>
              <span className="text-muted">By keywords: items that share a word with the search.</span>
              <Btn className="ml-auto" disabled={!!step} busy={!!step} onClick={() => void load()}>
                {step ? 'Loading…' : `Search by meaning (loads ${MODEL_MB} MB once)`}
              </Btn>
            </>
          )}
        </div>
        <div className="scroll-y min-h-0 flex-1 space-y-2 px-4 py-3 text-[13px]">
          {step && <Waiting tone="ai" className="text-[12.5px]">{step}</Waiting>}
          {err && <p className="text-[12.5px] text-amber">{err}</p>}
          <p className="text-[12px] text-muted">
            {docs.length} items searched: shipments, exceptions and closed exceptions with what was done (past cases){k.workspace === 'sandbox' ? ' · practice data' : ''}.
          </p>
          {asked && (
            <section aria-label={`Results by ${by}`}>
              <h3 className="mb-1 text-[12.5px] font-semibold">{shown.length ? `${shown.length} found by ${by}` : `Nothing found by ${by}`}</h3>
              {!shown.length && !model && <p className="text-[12.5px] text-muted">No item shares a word with “{asked}”. Search by meaning finds items that say the same thing in other words.</p>}
              {!shown.length && model && <p className="text-[12.5px] text-muted">Nothing is close enough in meaning to “{asked}”.</p>}
              <ul className="divide-y divide-line rounded-[4px] border border-line">
                {shown.map((h) => (
                  <li key={h.doc.id}>
                    <button
                      className="flex w-full items-baseline gap-2 px-2.5 py-1.5 text-left hover:bg-hover"
                      onClick={() => {
                        ui.select(h.doc.sid);
                        onClose();
                      }}
                    >
                      <span className={cx('w-[74px] shrink-0 text-[11.5px] text-muted')}>{KIND[h.doc.kind]}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{h.doc.title}</span>
                        <span className="block truncate text-[12px] text-muted">{h.doc.text}</span>
                      </span>
                      <span className="tnum shrink-0 text-[11.5px] text-muted">{h.why}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {meaning && kw.length === 0 && meaning.length > 0 && <p className="text-[12px] text-muted">Keyword search found none of these: they share no word with the search.</p>}
        </div>
      </div>
    </div>
  );
}
