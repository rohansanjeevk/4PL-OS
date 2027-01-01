// Intake → Read a document (#314). The file is read in the browser: a PDF's text layer through PDF.js, scans and
// photos through OCR (Tesseract), both from the page's own folder. Rules turn the text into fields with how sure
// each one is; Claude, where available, can check them. A person confirms before anything is kept: the fields go
// to the inbox, where milestones are posted, and an invoice waits in Freight audit → From documents.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { readEway } from '@/kernel/eway';
import { Btn, cx, Intro, PageHead } from './bits';
import { aiMessage, AiError, getSample, haikuDocument, imagesAvailable } from '@/kernel/ai';
import { privateRead, projectReaderChoice, READER_LABEL, readWithReader } from '@/kernel/readers';
import { checkReadingWithClaude, extractImages, extractText, readPdf, ruleExtraction } from '@/kernel/aitasks';
import { OcrUnavailable, scanFile, sampleImage, type ScanResult } from '@/kernel/docscan';
import { givesInstructions, storedReading } from '@/kernel/intakedesk';
import { candidatesOf, filterReadFields, invoiceOf, pdfFromLines, READ_KIND_LABEL, READ_LABEL, readDocument, referencesOf, sampleDocs, summaryOf, SURE, type ReadFieldQueue, type ReadKey, type ReadKind, type Reading, type SampleDoc } from '@/kernel/docread';
import { MILESTONE_LABEL } from '@/kernel/ref';
import { abs } from './format';

interface Open {
  name: string;
  file: Blob;
  scan: ScanResult;
  reading: Reading;
  sample: boolean;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const HOW: Record<Reading['via'], string> = { 'pdf-text': 'from the PDF’s text', ocr: 'by OCR', text: 'from the text' };

export function DocImport({ onStaged }: { onStaged: (id: string) => void }) {
  const k = useKernel();
  const [step, setStep] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [doc, setDoc] = useState<Open | null>(null);
  const [ai, setAi] = useState<boolean | null>(null);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => {
    getSample().then((s) => setAi(!!s));
  }, []);
  // sample documents are made from practice shipments, in the sandbox only (rule 7)
  const samples = useMemo(() => (k.canSimulate ? sampleDocs(k.list, k.now) : []), [k.canSimulate, k.list, k.now]);

  const read = async (name: string, file: Blob, sample = false) => {
    setErr(null);
    setDoc(null);
    try {
      const scan = await scanFile(file, name, setStep);
      if (!scan.text.trim()) throw new Error('No text could be read from this file.');
      setDoc({ name, file, scan, sample, reading: privateRead({ text: scan.text, via: scan.via, words: scan.words, ocrConfidence: scan.ocrConfidence }) });
    } catch (e) {
      setErr((e as Error)?.message || 'That document couldn’t be read.');
      // no OCR in this browser (#355): open the document with nothing read, so every field can be typed in by hand
      if (e instanceof OcrUnavailable) setDoc({ name, file, scan: { text: '', via: 'text' }, sample, reading: readDocument('', { via: 'text' }) });
    } finally {
      setStep(null);
    }
  };
  const readSample = async (s: SampleDoc) => {
    setStep('Making the sample…');
    const blob = s.as === 'pdf' ? new Blob([pdfFromLines(s.lines) as BlobPart], { type: 'application/pdf' }) : await sampleImage(s.lines, s.as);
    await read(s.name, blob, true);
  };

  return (
    <div className="scroll-y h-full">
      <PageHead
        title="Read a shipping document"
        sub={
          <Intro className="" more="A PDF’s text is read directly, and a scan or a photo by OCR. Rules pick out the fields, each with how sure they are and the line it came from.">
            Bills of lading, carrier invoices, customs entries and proofs of delivery. The file is read in your browser, and nothing is kept until you confirm.
          </Intro>
        }
      />
      <div className="max-w-[960px] space-y-3 p-5">
        <label className={cx('flex cursor-pointer flex-col gap-1 rounded-[6px] border border-dashed border-faint bg-panel px-5 py-6 hover:bg-hover', step && 'pointer-events-none opacity-60')}>
          <span className="text-[14px] font-semibold">{step ?? 'Choose a PDF, photo or text file'}</span>
          <span className="text-muted">PDF (up to 8 pages), JPEG, PNG, WebP or .txt. The file itself isn’t stored.</span>
          <input type="file" accept=".pdf,image/jpeg,image/png,image/webp,.txt" className="sr-only" aria-label="Choose a document" disabled={!!step || !k.canWrite} onChange={(e) => e.target.files?.[0] && read(e.target.files[0].name, e.target.files[0])} />
        </label>
        {k.canSimulate ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[12px] text-muted">Samples (sandbox only):</span>
            {samples.map((s) => (
              <Btn key={s.kind} kind="line" disabled={!!step || !k.canWrite} onClick={() => readSample(s)}>
                Sample {READ_KIND_LABEL[s.kind].toLowerCase()} ({s.as === 'pdf' ? 'PDF' : s.as === 'scan' ? 'scan' : 'photo'})
              </Btn>
            ))}
          </div>
        ) : (
          <p className="text-[12px] text-muted">Sample documents are made only in the sandbox, so no made-up reference or date reaches a live shipment.</p>
        )}
        {err && <div className="text-red">{err}</div>}
        {doc && <Fields key={doc.name + doc.reading.kind} doc={doc} setDoc={setDoc} ai={!!ai} onStaged={onStaged} />}
        {ai && <ClaudeRead onStaged={onStaged} ctl={ctl} busy={!!step} />}
      </div>
    </div>
  );
}

function Fields({ doc, setDoc, ai, onStaged }: { doc: Open; setDoc: (d: Open | null) => void; ai: boolean; onStaged: (id: string) => void }) {
  const k = useKernel();
  const r = doc.reading;
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const set = (key: ReadKey, value: string) => setDoc({ ...doc, reading: { ...r, fields: r.fields.map((f) => (f.key === key ? { ...f, value, edited: true } : f)) } });
  // a value the rules did not find, typed in by the person from the document itself
  const add = (key: ReadKey, value: string) =>
    value.trim() && setDoc({ ...doc, reading: { ...r, fields: [...r.fields, { key, value, confidence: 1, evidence: 'entered by you', edited: true }], missing: r.missing.filter((m) => m !== key) } });
  const setKind = (kind: ReadKind) => setDoc({ ...doc, reading: readDocument(doc.scan.text, { via: doc.scan.via, words: doc.scan.words, ocrConfidence: doc.scan.ocrConfidence, kind }) });
  const cand = candidatesOf(r)[0];
  const inv = invoiceOf(r);
  const choice = projectReaderChoice(k.events);
  const [asked, setAsked] = useState(false);
  const [queue, setQueue] = useState<ReadFieldQueue>('all');
  const shown = filterReadFields(r.fields, queue);
  const readClaude = async () => {
    if (!asked) return setAsked(true);
    setBusy('Claude Haiku is reading…');
    setNote(null);
    try {
      const out = await readWithReader(choice, { text: doc.scan.text, via: doc.scan.via, words: doc.scan.words, ocrConfidence: doc.scan.ocrConfidence, kind: r.kind }, { consent: true, askHaiku: haikuDocument });
      setDoc({ ...doc, reading: out.reading });
      setNote([out.note, ...out.refused].filter(Boolean).join(' ') || 'Rows Claude produced are labelled With Claude; check each one before confirming.');
    } finally {
      setBusy(null);
    }
  };

  const check = async () => {
    setBusy('Claude is checking the fields…');
    setNote(null);
    ctl.current = new AbortController();
    try {
      setDoc({ ...doc, reading: await checkReadingWithClaude(r, doc.scan.text, ctl.current.signal) });
    } catch (e) {
      setNote(e instanceof AiError ? `${e.message} The rule reading stands on its own.` : 'Claude couldn’t check this time. The rule reading stands on its own.');
    } finally {
      setBusy(null);
    }
  };
  const confirm = async () => {
    setBusy('Sending to the inbox…');
    try {
      const id = await k.stage({
        source: 'document',
        label: `${READ_KIND_LABEL[r.kind]} · ${doc.name}`.slice(0, 120),
        candidates: candidatesOf(r),
        raw: { filename: doc.name, summary: summaryOf(r) + (doc.sample ? ' Sample document (sandbox).' : ''), docKind: r.kind },
        extracted: {
          references: referencesOf(r),
          invoice: inv,
          injectionDetected: givesInstructions(doc.scan.text),
          reading: storedReading(r),
          eway: readEway(doc.scan.text),
        },
      });
      onStaged(id);
    } catch {
      setNote('Saving failed. Nothing was kept; try again.');
      setBusy(null);
    }
  };

  return (
    <section aria-label="Fields read" className="rounded-[6px] border border-line bg-panel">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
        <h3 className="text-[14px] font-semibold">{doc.name}</h3>
        {doc.sample && <span className="rounded-[3px] bg-amberbg px-1.5 text-[11.5px] text-amber">sample, sandbox only</span>}
        <label className="ml-auto flex items-center gap-1 text-[12.5px] text-muted">
          Kind
          <select value={r.kind} onChange={(e) => setKind(e.target.value as ReadKind)} aria-label="Kind of document" className="h-7 rounded-[4px] border border-line bg-raise px-1 text-[12.5px] text-ink">
            {(Object.keys(READ_KIND_LABEL) as ReadKind[]).map((x) => (
              <option key={x} value={x}>
                {READ_KIND_LABEL[x]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {doc.scan.text.trim() ? (
        <p className="px-4 pt-2 text-[12.5px] text-muted">
          Read {HOW[r.via]}
          {r.via === 'ocr' && r.ocrConfidence != null ? `, mean word confidence ${pct(r.ocrConfidence)}` : ''}, by rules. {r.fields.length} field{r.fields.length === 1 ? '' : 's'} read
          {r.missing.length ? `; not found: ${r.missing.map((x) => READ_LABEL[x].toLowerCase()).join(', ')}` : ''}.
        </p>
      ) : (
        <p className="px-4 pt-2 text-[12.5px] text-muted">Nothing was read from this file. Choose the kind, then type each value from the document.</p>
      )}
      <p className="px-4 pt-1 text-[12px] text-faint">How sure is the reader’s estimate: how each value was found, its checks (check digits, dates, totals) and the OCR’s own confidence. It is not a measured accuracy. Below {pct(SURE)} a value is marked unsure.</p>
      {r.fields.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-4 pt-2">
          {(
            [
              ['attention', 'Needs attention', 'Queue: fields needing a look'],
              ['unsure', 'Unsure', 'Queue: fields the reader is unsure of'],
              ['disagree', 'Claude disagrees', 'Queue: fields Claude reads differently'],
              ['sure', 'Sure', 'Queue: fields that look sure'],
              ['all', 'All fields', 'Queue: every field read'],
            ] as [ReadFieldQueue, string, string][]
          ).map(([q, label, aria]) => (
            <button key={q} aria-label={aria} aria-pressed={queue === q} onClick={() => setQueue(q)} className={cx('min-h-[44px] rounded-[4px] border px-2.5 py-1 text-[12px] sm:min-h-0', queue === q ? 'border-ink bg-ink text-bg' : 'border-line bg-raise text-muted hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="text-[12px] text-muted">
            {shown.length} of {r.fields.length} shown
          </span>
        </div>
      )}
      <div className="scroll-x px-2 pt-2">
        <table className="w-full min-w-[760px] border-collapse text-[12.5px]">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              {['Field', 'Value', 'How sure', 'From the document', ...(r.fields.some((f) => f.check) ? ['Claude'] : [])].map((h) => (
                <th key={h} className="border-b border-line px-2 py-1.5 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((f) => (
              <tr key={f.key} className="border-b border-line2 align-top">
                <td className="whitespace-nowrap px-2 py-1.5">{READ_LABEL[f.key]}</td>
                <td className="px-2 py-1">
                  <input value={f.value} onChange={(e) => set(f.key, e.target.value)} aria-label={`Value of ${READ_LABEL[f.key]}`} disabled={!k.canWrite} className="h-7 w-full min-w-[160px] rounded-[4px] border border-line bg-raise px-1.5 text-[16px] sm:text-[12.5px]" />
                  {f.edited && <div className="text-[11px] text-faint">changed by you</div>}
                  <div className="text-[11px] text-faint">{READER_LABEL[f.reader ?? 'private']}</div>
                </td>
                <td className="whitespace-nowrap px-2 py-1.5">
                  <span className={cx('tnum', f.confidence >= 0.8 ? 'text-ok' : f.confidence >= SURE ? 'text-ink' : 'text-amber')}>{pct(f.confidence)}</span>
                  {f.confidence < SURE && <span className="ml-1 text-[11.5px] text-amber">unsure</span>}
                  {f.why && <div className="max-w-[200px] whitespace-normal text-[11.5px] text-muted">{f.why}</div>}
                </td>
                <td className="px-2 py-1.5 text-[11.5px] italic text-muted">“{f.evidence}”</td>
                {r.fields.some((x) => x.check) && (
                  <td className="px-2 py-1.5 text-[12px]">
                    {f.check?.verdict === 'agree' && <span className="text-ok">Agrees</span>}
                    {f.check?.verdict === 'unsure' && <span className="text-muted">Not sure</span>}
                    {f.check?.verdict === 'disagree' && (
                      <div>
                        <span className="text-amber">Reads “{f.check.value ?? '—'}”</span>
                        {f.check.value && k.canWrite && (
                          <button className="ml-1 text-ai underline" onClick={() => set(f.key, f.check!.value!)}>
                            Use this
                          </button>
                        )}
                        {f.check.quote && <div className="italic text-muted">“{f.check.quote}”</div>}
                      </div>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!r.fields.length && doc.scan.text.trim() && <p className="px-2 py-4 text-muted">No fields were found. Check the kind, or try a clearer copy.</p>}
        {r.fields.length > 0 && !shown.length && <p className="px-2 py-4 text-muted">No fields in this queue.</p>}
        {r.missing.length > 0 && k.canWrite && (
          <div className="px-2 py-2">
            <p className="text-[12px] text-muted">Not found by the rules. Type a value only if you can read it on the document:</p>
            <div className="mt-1 flex flex-wrap gap-2">
              {r.missing.map((m) => (
                <label key={m} className="flex items-center gap-1 text-[12px]">
                  {READ_LABEL[m]}
                  <input onBlur={(e) => add(m, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add(m, e.currentTarget.value)} aria-label={`Enter ${READ_LABEL[m]}`} className="h-7 w-[150px] rounded-[4px] border border-line bg-raise px-1.5 text-[16px] sm:text-[12.5px]" />
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
      {inv && r.lines.length > 0 && (
        <div className="px-4 pt-3">
          <h4 className="text-[12.5px] font-semibold">Charge lines</h4>
          <ul className="mt-1 space-y-0.5 text-[12.5px]">
            {r.lines.map((l, i) => (
              <li key={i} className="flex gap-3">
                <span className="min-w-[200px]">{l.description}</span>
                <span className="tnum">{l.amount.toFixed(2)}</span>
                <span className={cx('tnum text-[11.5px]', l.confidence >= SURE ? 'text-muted' : 'text-amber')}>{pct(l.confidence)} sure</span>
            <span className="text-[11px] text-faint">{READER_LABEL[l.reader ?? 'private']}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="space-y-1 px-4 pt-3 text-[12.5px]">
        {cand && (
          <p>
            Goes to the inbox as: <b>{MILESTONE_LABEL[cand.code!]}</b>
            {cand.at != null ? ` at ${abs(cand.at)}` : ''}
            {cand.at == null && <span className="text-amber"> with no time, since none could be read; it won’t be posted until you enter the time from the document above</span>}
            {cand.at != null && !cand.include && <span className="text-amber"> (left unticked: the time is unsure)</span>}. You post it from the inbox once it matches a shipment.
          </p>
        )}
        {inv && <p>The invoice waits in Freight audit → From documents, where you check it against the contract and enter it.</p>}
        {!cand && !inv && <p className="text-muted">This kind of document reports no milestone or invoice; its fields are kept with the inbox item.</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <Btn kind="solid" disabled={!!busy || !k.canWrite || !r.fields.length} onClick={confirm}>
          Confirm and send to the inbox
        </Btn>
        {ai && (
          <Btn kind="ai" disabled={!!busy || !r.fields.length} onClick={check}>
            Ask Claude to check
          </Btn>
        )}
        {choice === 'claude' && ai && (
          <Btn kind="ai" disabled={!!busy || !doc.scan.text.trim()} onClick={readClaude}>
            {asked ? 'Send the page words to Claude Haiku' : 'Read with Claude'}
          </Btn>
        )}
        {choice === 'claude' && asked && <span className="text-[12px] text-muted">This sends the words read from this page and the Private rows to Claude Haiku, through the team’s Claude proxy. Nothing is kept until you confirm.</span>}
        <Btn disabled={!!busy} onClick={() => setDoc(null)}>
          Discard
        </Btn>
        {busy && <span className="text-[12px] text-ai">{busy}</span>}
        {!ai && <span className="text-[12px] text-muted">Claude isn’t available here; the rules read the document on their own.</span>}
        {note && <span className="text-[12px] text-amber">{note}</span>}
      </div>
    </section>
  );
}

/** The earlier way, kept for documents the rules don't cover (arrival notices, delivery orders): Claude reads
 *  the whole document into milestones with a quote for each. Shown only where Claude is available. */
function ClaudeRead({ onStaged, ctl, busy }: { onStaged: (id: string) => void; ctl: React.MutableRefObject<AbortController | null>; busy: boolean }) {
  const k = useKernel();
  const [step, setStep] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [imgs, setImgs] = useState<boolean | null>(null);
  useEffect(() => {
    imagesAvailable().then(setImgs);
  }, []);
  const run = async (f: File) => {
    setErr(null);
    ctl.current = new AbortController();
    try {
      let ex;
      let words = ''; // the text itself, when there is one: rules read an e-way bill's validity from it
      const orRules = async (get: () => Promise<ReturnType<typeof ruleExtraction>>, text: () => Promise<string>) => {
        try {
          return await get();
        } catch (e) {
          if (ctl.current?.signal.aborted) throw e;
          words = await text();
          if (!words.trim()) throw e;
          return ruleExtraction('document', words);
        }
      };
      if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
        const { text, images } = await readPdf(f, setStep);
        setStep('Claude is reading the document…');
        words = text;
        if (text) ex = await orRules(() => extractText('document', text, ctl.current!.signal), async () => text);
        else if (images.length) {
          if (!imgs) throw new AiError('images_unavailable', aiMessage('images_unavailable'));
          ex = await orRules(() => extractImages(images, ctl.current!.signal), async () => (await scanFile(f, f.name, setStep)).text);
        } else throw new Error('The PDF has no readable pages.');
      } else if (/^image\//.test(f.type)) {
        if (!imgs) throw new AiError('images_unavailable', aiMessage('images_unavailable'));
        setStep('Claude is reading the image…');
        ex = await orRules(() => extractImages([f], ctl.current!.signal), async () => (await scanFile(f, f.name, setStep)).text);
      } else {
        setStep('Claude is reading the text…');
        words = await f.text();
        ex = await orRules(() => extractText('document', words, ctl.current!.signal), async () => words);
      }
      setStep('Saving to the inbox…');
      const id = await k.stage({
        source: 'document',
        label: `${ex.docKind.replace('_', ' ')} · ${f.name}`.slice(0, 120),
        candidates: ex.candidates,
        raw: { filename: f.name, summary: ex.summary, docKind: ex.docKind },
        extracted: { references: ex.references, invoice: ex.invoice, injectionDetected: ex.injectionDetected, eway: readEway(words) },
      });
      onStaged(id);
    } catch (e) {
      setErr(e instanceof AiError ? e.message : (e as Error)?.message || 'That document couldn’t be read.');
    } finally {
      setStep(null);
    }
  };
  return (
    <details className="rounded-[6px] border border-line bg-panel px-4 py-2.5">
      <summary className="cursor-pointer text-[12.5px] font-medium">Other documents: have Claude read the whole document</summary>
      <p className="mt-1.5 text-[12.5px] text-muted">For arrival notices, delivery orders and status updates the rules don’t cover. Claude pulls out references and milestones with a short quote for each; you confirm them in the inbox. Each read uses your own Claude usage.</p>
      <label className={cx('mt-2 inline-flex cursor-pointer items-center rounded-[4px] border border-line px-2.5 py-1 text-[12.5px] hover:bg-hover', (step || busy) && 'pointer-events-none opacity-60')}>
        {step ?? 'Choose a file for Claude'}
        <input type="file" accept=".pdf,image/jpeg,image/png,image/webp,.txt,.eml" className="sr-only" disabled={!!step || busy || !k.canWrite} onChange={(e) => e.target.files?.[0] && run(e.target.files[0])} />
      </label>
      {step && (
        <Btn kind="line" onClick={() => ctl.current?.abort()}>
          Stop
        </Btn>
      )}
      {err && <div className="mt-1 text-red">{err}</div>}
    </details>
  );
}
