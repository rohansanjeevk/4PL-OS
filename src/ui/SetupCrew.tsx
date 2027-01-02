// Intake → Client setup (#1384): a new client's pile of files becomes one setup a person approves. The crew is in
// kernel/setupcrew.ts, the rehearsal in kernel/setuprehearsal.ts and what an approval writes in kernel/setupapply.ts.
// Practice files only for now, and only in the sandbox. Nothing is saved before the approval, and the questions for the
// client are drafts a person sends.
import { useEffect, useMemo, useRef, useState } from 'react';
import { askSetupReader, readClientContractWithClaude, readHandlingWithClaude, readPdf } from '@/kernel/aitasks';
import { money } from '@/kernel/audit';
import { askFirst, firstOrders, STEPS, type Asked, type FirstOrders, type StepId } from '@/kernel/firstorders';
import { useKernel } from '@/kernel/kernel';
import { loadGazetteer, type Gazetteer } from '@/kernel/places';
import { APPROVED, planSetup, planText } from '@/kernel/setupapply';
import { dayOf, FILE_KINDS, lettersTo, runCrew, SECTIONS, settled, tally, type ClaudeRead, type Crew, type DropFile, type FileKind, type Item, type Option, type SectionId } from '@/kernel/setupcrew';
import { READ } from '@/kernel/setupleft';
import { CLAUDE_READS_SETUP, handBack, readingOf, readSetup, toldWith, type Reading } from '@/kernel/setupreader';
import { rehearse, type Rehearsal } from '@/kernel/setuprehearsal';
import { SAMPLE_CLIENT, sampleSetup } from '@/kernel/setupsample';
import { cellsOf } from '@/kernel/setuptables';
import { Btn, cx, Intro, PageHead, SectionHead, Stat } from './bits';
import { ReadingNote, readingLine, Readings } from './SetupReader';
import { NoReader, readTables } from './xlsx';

const TEXTS: (FileKind | string)[] = ['agreement', 'annex', 'mail'];
const MODE = { ocean: 'by sea', air: 'by air', road: 'by road' } as const;
const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : more}`;

/** One file as the crew takes it: a workbook as its sheets, a text file of cells as rows, a PDF or letter as text. */
async function open(f: File): Promise<DropFile> {
  const name = f.webkitRelativePath?.split('/').slice(1).join('/') || f.name;
  try {
    if (/\.(xlsx|xlsm|xls|ods)$/i.test(f.name)) return { name, sheets: await readTables(f) };
    if (/\.(csv|tsv)$/i.test(f.name)) return { name, sheets: [{ name: 'Sheet1', rows: cellsOf(await f.text()) }] };
    if (/\.pdf$/i.test(f.name)) return { name, text: (await readPdf(f)).text };
    if (/\.(txt|md|eml)$/i.test(f.name) || f.type.startsWith('text/')) return { name, text: await f.text() };
    return { name, failed: 'this kind of file cannot be read here. Save it as Excel, CSV, PDF or plain text.' };
  } catch (e) {
    if (e instanceof NoReader) return { name, failed: 'the page could not load its Excel reader. Check your connection and choose the file again.' };
    return { name, failed: 'it could not be opened. A password on the file stops it too.' };
  }
}

export function SetupCrew() {
  const k = useKernel();
  const [files, setFiles] = useState<DropFile[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [claude, setClaude] = useState<Record<string, ClaudeRead>>({});
  // what Claude answered of the open questions, kept apart from a person's own answers, which always come first (#1525)
  const [reader, setReader] = useState<Reading | null>(null);
  const [gaz, setGaz] = useState<Gazetteer | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [off, setOff] = useState<Set<SectionId>>(new Set());
  const [done, setDone] = useState('');
  const [over, setOver] = useState(false);
  const [now] = useState(() => Date.now());
  const head = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!files.length || gaz) return;
    let live = true;
    loadGazetteer().then((g) => live && setGaz(g)).catch((e: Error) => live && setErr(`${e.message}. Places will be asked about.`));
    return () => void (live = false);
  }, [files.length, gaz]);

  const told = useMemo(() => toldWith(reader, { answers, claude }), [reader, answers, claude]);
  const readings = useMemo(() => new Map(reader?.checked.map((c) => [c.id, c])), [reader]);
  const crew = useMemo(() => (files.length ? runCrew(files, { gaz, now }, told) : null), [files, gaz, now, told]);
  const practice = useMemo(() => (crew ? rehearse(crew) : null), [crew]);
  const sections = useMemo(() => new Set(APPROVED.filter((s) => !off.has(s))), [off]);
  const plan = useMemo(() => (crew ? planSetup(crew, sections, { now, versions: k.rateCards }) : null), [crew, sections, now, k.rateCards]);
  const first = useMemo(() => {
    if (!crew || !crew.orders.length) return null;
    const run = firstOrders(crew, planSetup(crew, new Set(APPROVED), { now, versions: k.rateCards }), now);
    return { run, ask: askFirst(crew, run) };
  }, [crew, now, k.rateCards]);
  // a question an order waited on keeps its place once it is answered, so the answer can be seen and changed there
  const was = useRef<string[]>([]);
  const front = useMemo(() => {
    const cur = first?.ask.first.flatMap((g) => g.items.map((i) => i.id)) ?? [];
    was.current = [...new Set([...was.current.filter((id) => cur.includes(id) || answers[id]), ...cur])];
    return crew ? was.current.flatMap((id) => crew.items.find((i) => i.id === id) ?? []) : [];
  }, [first, answers, crew]);
  const asked = useMemo(() => new Set(front.map((i) => i.id)), [front]);

  const take = async (list: File[]) => {
    setErr('');
    setDone('');
    setBusy('Opening the files');
    const read = await Promise.all(list.filter((f) => !/^\.|\/\./.test(f.webkitRelativePath || f.name)).slice(0, 60).map(open));
    setReader(null); // read from the files as they were
    setFiles((had) => [...had.filter((h) => !read.some((r) => r.name === h.name)), ...read]);
    setBusy('');
    if (list.length > 60) setErr('Only the first 60 files were taken. Drop the rest after these.');
  };
  const reset = () => {
    setFiles([]);
    setAnswers({});
    setClaude({});
    setReader(null);
    setOff(new Set());
    setDone('');
    setErr('');
  };
  const askClaude = async () => {
    if (!crew) return;
    setErr('');
    setBusy('Claude is reading the letters');
    const out: Record<string, ClaudeRead> = { ...claude };
    let failed = 0;
    for (const f of files) {
      const kind = crew.files.find((r) => r.name === f.name)?.kind;
      if (!f.text || !kind || !TEXTS.includes(kind)) continue;
      const [terms, handling] = await Promise.all([readClientContractWithClaude(f.text).then((r) => r.terms).catch(() => (failed++, [])), readHandlingWithClaude(f.text).catch(() => (failed++, []))]);
      out[f.name] = { terms, handling };
    }
    setClaude(out);
    setBusy('');
    if (failed) setErr('Claude could not read some of it, so the rules’ reading stands there.');
  };
  const askReader = async () => {
    setErr('');
    setBusy('Claude is answering what the rules left open');
    const run = await readSetup(files, { gaz, now }, { answers, claude }, askSetupReader);
    setReader(readingOf(run));
    setBusy('');
    if (run.failed) setErr(`${run.failed} What the rules read stands.`);
  };
  const approve = async () => {
    if (!plan?.client) return;
    setErr('');
    setBusy('Saving the setup');
    try {
      const label = `Client setup: ${plan.client.name}`;
      if (!plan.clientHere || plan.parties.length || plan.locations.length || plan.lanes.length) await k.importReference({ clients: plan.clientHere ? [] : [plan.client], parties: plan.parties, locations: plan.locations, lanes: plan.lanes }, label);
      if (plan.cards.length) await k.publishCards(plan.cards);
      if (plan.contract) await k.record({ type: 'CLIENT_CONTRACT_SET', clientId: plan.client.id, terms: plan.contract.terms, evidence: plan.contract.evidence }, 'clientcontract', `${plan.client.id}:${Date.now()}`);
      for (const r of plan.clientRates) await k.saveClientRate(r);
      for (const i of plan.instructions) await k.record({ type: 'INSTRUCTION_SET', instruction: i, sample: true }, 'hi', i.id);
      setDone(`${plan.client.name} is set up in the sandbox: ${planText(plan).join(', ')}.${plan.left.length ? ` ${many(plan.left.length, 'item')} left out, listed below.` : ''}`);
      head.current?.scrollIntoView({ block: 'start' });
    } catch (e) {
      setErr(`Not everything was saved. ${(e as Error).message}`);
    } finally {
      setBusy('');
    }
  };

  const give: Give = (id, v = '') => {
    setDone('');
    // once a person touches a question it is theirs, so an answer of Claude's to it goes
    const ids = typeof id === 'string' ? [id] : Object.keys(id);
    setReader((r) => r && handBack(r, ids));
    setAnswers((a) => {
      const b = { ...a };
      for (const [k1, v1] of typeof id === 'string' ? [[id, v]] : Object.entries(id)) if (v1) b[k1] = v1; else delete b[k1];
      return b;
    });
  };
  const title = 'Set up a client from their files';
  if (!k.canSimulate)
    return (
      <div className="scroll-y h-full" data-testid="setup-crew">
        <PageHead title={title} sub="Practice files only for now, so this works in the sandbox and not in the live workspace." />
        <p className="px-5 py-4 text-body text-muted">Switch to the sandbox at the top right to try it. Real client files wait until the owner opens this to them.</p>
      </div>
    );

  const n = crew && tally(crew);
  return (
    <Readings.Provider value={readings}>
    <div className="scroll-y h-full" data-testid="setup-crew">
      <div ref={head}>
        <PageHead title={title} sub="Drop what a new client sent. Every value shows the file and the words it came from, and what the files leave open is asked, never guessed.">
          {files.length > 0 && <Btn onClick={reset}>Start again</Btn>}
        </PageHead>
      </div>
      <p role="note" className="border-b border-line bg-amberbg px-5 py-2.5 text-body text-amber">
        <b className="font-semibold">Practice files only.</b> A file has to say it is made up, or it is not read. What you approve goes into the sandbox and is marked as simulated.
      </p>
      {done && <p role="status" className="border-b border-line bg-okbg px-5 py-2.5 text-body text-ok">{done}</p>}
      {err && <p role="alert" className="border-b border-line px-5 py-2.5 text-body text-red">{err}</p>}

      <div className="px-5 py-4">
        <label
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void dropped(e.dataTransfer).then(take);
          }}
          className={cx('flex cursor-pointer flex-col items-center justify-center gap-1 rounded-card border border-dashed px-6 text-center focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[color:var(--ai)]', files.length ? 'min-h-[64px] py-3' : 'min-h-[160px] py-8', over ? 'border-[color:var(--ai)] bg-aibg' : 'border-[color:var(--axis)] bg-raise hover:bg-hover')}
        >
          <span className="text-section font-semibold">{files.length ? 'Add more files' : 'Drop a folder or files here, or choose files'}</span>
          <span className="max-w-[60ch] text-small text-muted">Agreement, rate sheets, shipment and order sheets, site list, mails. Excel, CSV, PDF or plain text. They are read in this page.</span>
          <input type="file" multiple className="sr-only" aria-label="The client’s files" onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ''; if (l.length) void take(l); }} />
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-body">
          <label className="inline-flex min-h-7 cursor-pointer items-center rounded-control border border-line bg-raise px-2.5 font-medium hover:bg-hover focus-within:outline focus-within:outline-2 focus-within:outline-[color:var(--ai)]">
            Choose a folder
            <input type="file" multiple className="sr-only" aria-label="The client’s folder" ref={(el) => el?.setAttribute('webkitdirectory', '')} onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ''; if (l.length) void take(l); }} />
          </label>
          {!files.length && <Btn kind="line" onClick={() => setFiles(sampleSetup(now))} title={`${SAMPLE_CLIENT}, with an agreement, rates, 90 days of shipments, invoices and mails`}>Try a practice client</Btn>}
          {crew && <Btn kind="ai" busy={busy.startsWith('Claude is reading')} disabled={!!busy} onClick={() => void askClaude()}>Have Claude read the letters too</Btn>}
          {CLAUDE_READS_SETUP && crew && <Btn kind="ai" busy={busy.startsWith('Claude is answering')} disabled={!!busy || !gaz} onClick={() => void askReader()}>Have Claude answer what is open</Btn>}
          {reader && <span role="status" className="text-muted">{readingLine(reader.checked)}</span>}
          {busy && <span role="status" className="text-muted">{busy}…</span>}
        </div>
        {!files.length && (
          <Intro more="The crew names each file, reads it with the same readers as the rest of the OS, and joins what it finds: client, sites, carriers, lanes, rates, service levels, deadlines, handling and billing terms. Two files that disagree are put side by side for you to pick. If there is a shipment file, its last 90 days run through the new setup before you approve it.">
            It works by rules. Claude reads the letters only if you ask, and what it finds always waits for your check.
          </Intro>
        )}
      </div>

      {crew && n && (
        <>
          <div className="stat-row border-y border-line2">
            <Stat label="Values from the files" value={n.settled} sub="each with its passage" tone="ok" />
            <Stat label="Questions" value={n.open} sub={n.open ? 'the files leave them open' : 'none left'} tone={n.open ? 'amber' : 'ok'} />
            <Stat label="Seen and not placed" value={n.left} sub={n.left ? 'lines for you to place' : 'every line is used or set aside'} tone={n.left ? 'amber' : 'ok'} />
            <Stat label="Not in any file" value={n.missing} sub={n.missing ? 'listed by what they block' : 'nothing missing'} tone={n.missing ? 'amber' : undefined} />
          </div>
          <Files crew={crew} />
          {first && <First run={first.run} ask={first.ask} front={front} answers={answers} answer={give} />}
          {(['files', ...APPROVED] as SectionId[]).map((s) => <Section key={s} id={s} items={crew.items.filter((i) => i.section === s && !asked.has(i.id) && (s !== 'files' || i.ask))} answers={answers} answer={give} />)}
          <Leftovers items={crew.items.filter((i) => i.section === 'left' && !asked.has(i.id))} answers={answers} answer={give} />
          <Gaps crew={crew} />
          <Letter crew={crew} />
          <Practice r={practice} />
          <section aria-label="Approve the setup">
            <SectionHead title="Approve the setup" note="One approval, by section" />
            <div className="px-5 pb-8">
              <div className="flex flex-wrap gap-2">
                {APPROVED.map((s) => {
                  const items = crew.items.filter((i) => i.section === s);
                  const left = items.filter((i) => i.ask && !settled(i)).length;
                  return (
                    <label key={s} className={cx('inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-control border px-2.5 text-body', off.has(s) ? 'border-line bg-raise text-muted' : 'border-[color:var(--ink)] bg-sel')}>
                      <input type="checkbox" checked={!off.has(s)} disabled={s === 'client'} onChange={() => setOff((o) => { const b = new Set(o); if (!b.delete(s)) b.add(s); return b; })} className="h-3.5 w-3.5 accent-[var(--ink)]" />
                      {SECTIONS[s]}
                      <span className="text-small text-muted">{items.length ? (left ? `${left} open` : items.length) : 'none'}</span>
                    </label>
                  );
                })}
              </div>
              <p className="mt-3 max-w-[90ch] text-body">
                {plan?.client ? <>Approving writes {planText(plan).join(', ') || 'nothing new'}.{plan.clientHere && ` ${plan.client.name} is already on record.`}</> : 'The client’s name has to be settled first: everything else hangs on it.'}{' '}
                <span className="text-muted">A question that is still open is left out, not filled in. Each record can be corrected later on its own screen. The practice orders are not written; bring real orders and shipments in under “Connect your data”.</span>
              </p>
              {!!n.left && <p className="mt-2 text-body text-amber">{many(n.left, 'line')} in the files {n.left === 1 ? 'is' : 'are'} still not placed, listed under “{SECTIONS.left}”. You can approve without {n.left === 1 ? 'it' : 'them'}.</p>}
              {!!plan?.left.length && (
                <details className="mt-2 text-body">
                  <summary className="cursor-pointer font-medium text-amber">{many(plan.left.length, 'item')} left out for now</summary>
                  <ul className="mt-1 list-disc pl-5 text-muted">
                    {plan.left.map((l, i) => <li key={i}>{SECTIONS[l.section]}: {l.label}, {l.why}</li>)}
                  </ul>
                </details>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Btn kind="solid" busy={busy.startsWith('Saving')} disabled={!!busy || !plan?.client || !k.isAdmin || !!done} onClick={() => void approve()}>Approve this setup</Btn>
                {!k.isAdmin && <span className="text-small text-muted">Only an admin can approve a setup.</span>}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
    </Readings.Provider>
  );
}

/** The files behind a drop, folders opened too. */
async function dropped(d: DataTransfer): Promise<File[]> {
  const entries = [...d.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  if (!entries.some((e) => e.isDirectory)) return [...d.files];
  const walk = async (e: FileSystemEntry): Promise<File[]> => {
    if (e.isFile) return [await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no))];
    const reader = (e as FileSystemDirectoryEntry).createReader();
    const out: File[] = [];
    for (;;) {
      const some = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no)); // a hundred at a time
      if (!some.length) return out;
      for (const x of some) out.push(...(await walk(x)));
    }
  };
  return (await Promise.all(entries.map(walk))).flat();
}

function Files({ crew }: { crew: Crew }) {
  return (
    <section aria-label="The files">
      <SectionHead title="The files" note={many(crew.files.length, 'file')} />
      <ul className="border-t border-line2">
        {crew.files.map((f, i) => (
          <li key={i} className="border-b border-line2 px-5 py-2 text-body">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <span className="font-medium [overflow-wrap:anywhere]">{f.name}{f.sheet ? `, ${f.sheet}` : ''}</span>
              <span className={f.kind === 'unknown' || f.kind === 'refused' ? 'text-amber' : 'text-muted'}>{f.kind === 'unknown' ? 'Not used' : f.kind === 'refused' ? 'Not read' : FILE_KINDS[f.kind]}</span>
              <span className="text-small text-muted">{f.kind === 'unknown' || f.kind === 'refused' ? f.why : `because ${f.why}`}{f.took ? ` · ${f.took}` : ''}</span>
            </div>
            {f.injection && <p className="mt-1 text-small text-amber">This file speaks to an AI reader. That passage was ignored: “{f.injection}”</p>}
            {(f.problems.length > 0 || f.unclear.length > 0) && (
              <details className="mt-1 text-small text-muted">
                <summary className="cursor-pointer">{many(f.problems.length + f.unclear.length, 'line')} not used</summary>
                <ul className="mt-1 list-disc pl-5">
                  {f.problems.map((p, j) => <li key={`p${j}`}>{p.where}: {p.msg}</li>)}
                  {f.unclear.map((p, j) => <li key={`u${j}`}>{p.where}: “{p.passage}” {p.why}</li>)}
                </ul>
              </details>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One answer, or several at once by question. */
type Give = (id: string | Record<string, string>, v?: string) => void;
const BY = { rules: '', claude: 'read by Claude', person: 'typed by you' } as const;
const Sources = ({ o }: { o: Option }) => (
  <>
    {o.src.filter((s) => s.passage || s.by === 'person').slice(0, 12).map((s, i) => (
      <span key={i} className="block text-small text-muted [overflow-wrap:anywhere]">
        {s.by === 'person' ? BY.person : <><b className="font-medium">{s.file}, {s.where}</b>{s.by === 'claude' && <span className="text-ai"> ({BY.claude})</span>}: “{s.passage}”</>}
      </span>
    ))}
  </>
);

function Section({ id, items, answers, answer }: { id: SectionId; items: Item[]; answers: Record<string, string>; answer: Give }) {
  if (!items.length) return null;
  const waits = items.filter((i) => i.ask && !settled(i));
  // read from the words around it, with one value and its passage: checked by eye, then answered together
  const read = waits.filter((i) => i.options.length === 1 && i.ask!.why === READ);
  return (
    <section aria-label={SECTIONS[id]}>
      <SectionHead title={SECTIONS[id]} note={waits.length ? <span className="text-amber">{many(waits.length, 'question')}</span> : 'Nothing open'} />
      {read.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 px-5 pb-2 text-body text-muted">
          <span>{read.length} of these have one likely answer beside the words it was read from. Check them, then answer together.</span>
          <Btn onClick={() => answer(Object.fromEntries(read.map((i) => [i.id, i.options[0].id])))}>Yes to all {read.length}</Btn>
        </div>
      )}
      <ul className="border-t border-line2">
        {[...waits, ...items.filter((i) => !waits.includes(i))].map((i) => (
          <li key={i.id} className="border-b border-line2 px-5 py-2 text-body">{i.ask ? <Ask i={i} given={answers[i.id]} answer={answer} /> : <Told i={i} />}</li>
        ))}
      </ul>
    </section>
  );
}
/** What a person may type in their own words, and how it is written. */
const OWN: Partial<Record<NonNullable<Item['typed']>, string>> = { text: 'Something else', charge: '6%, or INR 350, or both', place: 'A town the list knows' };
/** The first ten orders of the client's own sheet, run in practice on the setup as it stands (#1476). */
function First({ run, ask, front, answers, answer }: { run: FirstOrders; ask: Asked; /** the questions orders wait on, or waited on until they were answered */ front: Item[]; answers: Record<string, string>; answer: Give }) {
  const billed = run.orders.filter((o) => o.bill);
  const total = billed.reduce((n, o) => n + o.bill!.inr, 0);
  const lines = run.stops.filter((s) => !s.items.length);
  const last = (o: FirstOrders['orders'][number]) => (Object.keys(STEPS) as StepId[]).filter((s) => o.done.some((d) => d.step === s)).pop();
  return (
    <section aria-label="First ten orders">
      <SectionHead title="First ten orders" note="In practice only. Deliveries and proofs are simulated, and nothing is written" />
      <div className="stat-row border-y border-line2">
        <Stat label="Billed on this setup" value={`${billed.length} of ${run.orders.length}`} sub={billed.length === run.orders.length ? 'every order gets to an invoice' : 'the others say what stops them'} tone={billed.length === run.orders.length ? 'ok' : 'amber'} />
        <Stat label="Practice invoice" value={billed.length ? money(total, 'INR') : 'None yet'} sub="before tax, made up from the client’s own files" />
        <Stat label="Questions before the first bill" value={ask.before ?? 'Not known'} sub={ask.before == null ? 'no order can be billed yet' : ask.before ? 'answer these first' : 'an order can be billed now'} tone={ask.before === 0 ? 'ok' : 'amber'} />
        <Stat label="Questions that can wait" value={ask.later.length + ask.mayChange.length} sub="they stop none of these orders" />
      </div>
      {front.length > 0 && (
        <div className="px-5 pt-3">
          <h3 className="text-body font-semibold">Answer these first</h3>
          <p className="text-small text-muted">Orders wait on them. What the client pays comes first, then the question that holds the most orders.</p>
          <ul>
            {front.map((i) => {
              const g = ask.first.find((x) => x.items.includes(i));
              const same = g && g.items[0] === i && g.items.length > 1 && g.items.every((x) => x.options.length === 1);
              return (
                <li key={i.id} className="border-b border-line2 py-2 text-body">
                  {g ? <p className="text-small text-amber">{many(g.orders.length, 'order')} {g.orders.length === 1 ? 'waits' : 'wait'} on this: {g.orders.join(', ')}</p> : <p className="text-small text-muted">Answered. No order waits on it now.</p>}
                  {same && <Btn className="my-1" onClick={() => answer(Object.fromEntries(g.items.map((x) => [x.id, x.options[0].id])))}>Yes to all {g.items.length} that share this answer</Btn>}
                  <Ask i={i} given={answers[i.id]} answer={answer} />
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {ask.mayChange.length > 0 && <p className="px-5 pt-2 text-body text-amber">{many(ask.mayChange.length, 'line')} in the files {ask.mayChange.length === 1 ? 'speaks' : 'speak'} of a price nothing here uses, so a bill may be short: “{ask.mayChange[0].options[0]?.src[0]?.passage}”</p>}
      {lines.length > 0 && (
        <div className="px-5 pt-3">
          <h3 className="text-body font-semibold">Stopped, and no question fits</h3>
          <ul>
            {lines.map((s) => (
              <li key={s.key} className="border-b border-line2 py-1.5 text-body [overflow-wrap:anywhere]">
                {s.what}. <span className="text-muted">{s.orders.join(', ')}</span>
                <span className="block text-small text-muted">{s.src ? <><b className="font-medium">{[s.src.file, s.src.where].filter(Boolean).join(', ')}</b>: “{s.src.passage}”</> : 'No file has it. Ask the client or the carrier.'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <details className="px-5 py-3 text-body">
        <summary className="cursor-pointer font-medium">Each order, step by step</summary>
        <ul className="mt-1">
          {run.orders.map((o) => (
            <li key={o.po} className="grid gap-x-4 gap-y-0.5 border-b border-line2 py-1.5 md:grid-cols-[minmax(0,180px)_minmax(0,1fr)_auto]">
              <span className="font-medium [overflow-wrap:anywhere]">{o.po}</span>
              <span className="min-w-0 text-muted">
                {o.route ? `${o.carrier || 'No carrier'}, ${o.route}. ` : ''}
                {o.bill ? o.bill.how : <span className="text-amber">Stops at {STEPS[o.stops[0].step].toLowerCase()}{last(o) ? ` after ${STEPS[last(o)!].toLowerCase()}` : ''}: {o.stops.map((s) => s.what).join('; ')}</span>}
              </span>
              <span className="text-right font-medium">{o.bill ? money(o.bill.inr, 'INR') : ''}</span>
            </li>
          ))}
        </ul>
        {run.more > 0 && <p className="mt-1 text-small text-muted">{many(run.more, 'more order')} on the sheet {run.more === 1 ? 'is' : 'are'} not run here.</p>}
      </details>
    </section>
  );
}
function Told({ i }: { i: Item }) {
  const o = settled(i);
  return (
    <div className="grid gap-x-4 gap-y-0.5 md:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
      <span className="text-muted">{i.label}</span>
      <div className="min-w-0">
        <span className="font-medium">{o?.text}</span>
        {i.note && <span className="ml-2 text-small text-muted">{i.note}</span>}
        {o && <Sources o={o} />}
      </div>
    </div>
  );
}
function Ask({ i, given, answer }: { i: Item; given?: string; answer: Give }) {
  const [own, setOwn] = useState('');
  const picked = settled(i);
  return (
    <fieldset className="min-w-0">
      <legend className="font-medium">
        {!picked && <span className="mr-1.5 text-amber">Question:</span>}
        {i.ask!.q} <span className="font-normal text-muted">{i.label}</span>
      </legend>
      <p className="text-small text-muted">{i.ask!.why}</p>
      <div className={cx('mt-1.5 grid gap-2', i.options.length > 1 && 'md:grid-cols-2')}>
        {i.options.map((o) => (
          <label key={o.id} className={cx('flex cursor-pointer items-start gap-2 rounded-control border px-2.5 py-1.5', picked?.id === o.id ? 'border-[color:var(--ink)] bg-sel' : 'border-line bg-raise hover:bg-hover')}>
            <input type="radio" name={i.id} checked={picked?.id === o.id} onChange={() => answer(i.id, o.id)} className="mt-1 h-3.5 w-3.5 shrink-0 accent-[var(--ink)]" />
            <span className="min-w-0">
              <span className="font-medium">{o.text}</span>
              <Sources o={o} />
            </span>
          </label>
        ))}
      </div>
      {i.typed && (
        <form className="mt-1.5 flex flex-wrap items-center gap-2" onSubmit={(e) => (e.preventDefault(), own.trim() && (answer(i.id, `=${own.trim()}`), setOwn('')))}>
          <input value={own} onChange={(e) => setOwn(e.target.value)} inputMode={OWN[i.typed] ? 'text' : 'decimal'} aria-label={`Your own answer: ${i.ask!.q}`} placeholder={OWN[i.typed] ?? (i.typed === 'inr' ? 'Amount in rupees' : `Number of ${i.typed}`)} className="h-7 w-[200px] rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body" />
          <Btn type="submit" kind="line" disabled={!own.trim()}>Use this</Btn>
        </form>
      )}
      {given?.startsWith('=') && !picked && <p role="status" className="mt-1 text-small text-red">{i.typed === 'charge' ? `“${given.slice(1)}” was not understood. Write it as 6%, INR 350, or 6% + INR 350.` : i.typed === 'place' ? `The place list does not know “${given.slice(1)}” for certain. Try the nearest larger town with its country, like “Porto, Portugal”.` : `“${given.slice(1)}” was not understood.`}</p>}
      <ReadingNote i={i} given={given} />
      {(given || i.read) && <Btn className="mt-1" onClick={() => answer(i.id, '')}>Leave it open</Btn>}
    </fieldset>
  );
}

/** What the crew saw in the files and could not place. Each line is shown until a person says what it is, or that it sets nothing up. */
function Leftovers({ items, answers, answer }: { items: Item[]; answers: Record<string, string>; answer: Give }) {
  if (!items.length) return null;
  const open = items.filter((i) => !settled(i));
  const lines = items.filter((i) => i.options.length > 1);
  return (
    <section aria-label={SECTIONS.left}>
      <SectionHead title={SECTIONS.left} note={open.length ? <span className="text-amber">{many(open.length, 'line')} to place</span> : 'Nothing open'} />
      <div className="flex flex-wrap items-center gap-2 px-5 pb-2 text-body text-muted">
        <span>The crew read these and found no place for them in the setup. Say what each one is, or that it sets nothing up.</span>
        {open.length > 1 && <Btn onClick={() => answer(Object.fromEntries(open.map((i) => [i.id, 'none'])))}>None of the {open.length} matters</Btn>}
      </div>
      <ul className="border-t border-line2">
        {items.filter((i) => !lines.includes(i)).map((i) => <li key={i.id} className="border-b border-line2 px-5 py-2 text-body"><Ask i={i} given={answers[i.id]} answer={answer} /></li>)}
        {lines.map((i) => (
          <li key={i.id} className="grid items-start gap-x-4 gap-y-1 border-b border-line2 px-5 py-2 text-body md:grid-cols-[minmax(0,1fr)_minmax(0,300px)]">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              “{i.options[0].src[0].passage}”
              <span className="block text-small text-muted"><b className="font-medium">{i.label}</b> {i.ask!.why}</span>
            </div>
            <select aria-label={`What this line is: ${i.options[0].src[0].passage.slice(0, 80)}`} value={settled(i)?.id ?? ''} onChange={(e) => answer(i.id, e.target.value)} className="h-7 w-full rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body">
              <option value="">Not placed yet</option>
              {i.options.map((o) => <option key={o.id} value={o.id}>{o.text}</option>)}
            </select>
          </li>
        ))}
      </ul>
    </section>
  );
}
function Gaps({ crew }: { crew: Crew }) {
  if (!crew.missing.length) return null;
  return (
    <section aria-label="What no file says">
      <SectionHead title="What no file says" note="What blocks most comes first" />
      <ul className="border-t border-line2">
        {crew.missing.map((m) => (
          <li key={m.id} className="border-b border-line2 px-5 py-2 text-body"><b className="font-medium">{m.what}</b>: {m.blocks}.</li>
        ))}
      </ul>
    </section>
  );
}
function Letter({ crew }: { crew: Crew }) {
  const l = lettersTo(crew);
  const [msg, setMsg] = useState('');
  if (!l.n) return null;
  return (
    <section aria-label="Questions for the client">
      <SectionHead title="Questions for the client" note="A draft. You send it" />
      <div className="px-5 pb-3">
        <pre className="max-w-[90ch] whitespace-pre-wrap rounded-card border border-line bg-raise px-3 py-2 font-sans text-body">{`${l.subject}\n\n${l.body}`}</pre>
        <div className="mt-2 flex items-center gap-2">
          <Btn kind="line" onClick={() => navigator.clipboard?.writeText(`${l.subject}\n\n${l.body}`).then(() => setMsg('Copied. Nothing was sent.')).catch(() => setMsg('Copy was blocked here. Select the text instead.'))}>Copy the draft</Btn>
          <span role="status" className="text-small text-muted">{msg}</span>
        </div>
      </div>
    </section>
  );
}

function Practice({ r }: { r: Rehearsal | null }) {
  return (
    <section aria-label="Dress rehearsal">
      <SectionHead title="Dress rehearsal" note={r ? `${dayOf(r.from)} to ${dayOf(r.to)}, on the setup as it stands` : undefined} />
      {!r ? (
        <p className="px-5 pb-3 text-body text-muted">There is no file of past shipments with delivery dates, so there is nothing to run through the setup.</p>
      ) : (
        <>
          <div className="stat-row border-y border-line2">
            <Stat label="Would have counted as late" value={`${r.late.length} of ${r.judged}`} sub={r.judged ? 'delivered shipments with both dates' : 'no shipment has both dates'} tone={r.late.length ? 'amber' : undefined} />
            <Stat label="Lateness penalty" value={r.penaltyInr == null ? 'None set' : money(r.penaltyInr, 'INR')} sub={r.penaltyInr == null ? 'the agreement’s penalty is not settled' : 'what the agreement would have cost'} />
            <Stat label="Freight at these rates" value={money(r.pricedInr, 'INR')} sub={`${r.priced} of ${many(r.shipments, 'shipment')} could be priced`} />
            <Stat label="Invoice lines questioned" value={r.invoices ? `${r.invoices.questioned.length} of ${r.invoices.lines}` : 'No invoices'} sub={r.invoices ? `${money(r.invoices.questioned.reduce((n, q) => n + q.inr, 0), 'INR')} above what the rates support` : 'no carrier invoice in the files'} tone={r.invoices?.questioned.length ? 'amber' : undefined} />
          </div>
          <div className="grid gap-x-8 px-5 py-3 lg:grid-cols-2">
            {r.late.length > 0 && (
              <div className="min-w-0">
                <h3 className="mb-1 text-body font-semibold">Late the most</h3>
                <ul className="text-body">
                  {r.late.slice(0, 6).map((l) => <li key={l.ref} className="border-b border-line2 py-1"><b className="font-medium">{l.ref}</b> {l.route}, {MODE[l.mode]}: {many(l.hours, 'hour')} past the plan</li>)}
                </ul>
                {r.late.length > 6 && <p className="mt-1 text-small text-muted">And {r.late.length - 6} more.</p>}
              </div>
            )}
            {r.invoices && r.invoices.questioned.length > 0 && (
              <div className="min-w-0">
                <h3 className="mb-1 text-body font-semibold">Invoices that would have been questioned</h3>
                <ul className="text-body">
                  {r.invoices.questioned.slice(0, 6).map((q, i) => <li key={i} className="border-b border-line2 py-1"><b className="font-medium">{q.invoice}</b>, {q.carrier}: {q.why.toLowerCase()}. <span className="text-muted">{q.evidence}.</span></li>)}
                </ul>
                {r.invoices.questioned.length > 6 && <p className="mt-1 text-small text-muted">And {r.invoices.questioned.length - 6} more.</p>}
              </div>
            )}
          </div>
          <ul className="list-disc px-5 pb-3 pl-9 text-small text-muted">
            {r.unpriced.map((u) => <li key={u.why}>{many(u.n, 'shipment')} not priced: {u.why}.</li>)}
            {r.invoices?.unchecked.map((u) => <li key={u.reason}>{many(u.n, 'invoice line')} not checked: {u.reason}.</li>)}
            {r.notes.map((x) => <li key={x}>{x}</li>)}
            <li>Made-up figures from practice files. Lateness is counted from the file’s own dates; the freight is an estimate at the base rates, without surcharges.</li>
          </ul>
        </>
      )}
    </section>
  );
}
