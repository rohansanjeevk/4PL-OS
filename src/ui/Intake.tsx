import { Fragment, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { COPY_NOTE } from '@/kernel/keptwhere';
import { useKernel } from '@/kernel/kernel';
import { readEway } from '@/kernel/eway';
import { EwayFromItem } from './EwayForm';
import { useUi } from './Shell';
import { Btn, cx, Empty, Intro, PageHead, Waiting } from './bits';
import { TabRow, usePathTabs } from './paths';
import { FeedHealth, Loading } from './screens';
import { readError, readFileRows } from './xlsx';
import { SheetImport } from './SheetImport';
import { useEvolution } from '@/kernel/evolutioncontext';
import { runModule } from '@/kernel/sandbox';
import { buildIndex, locationChoices, mappedCandidate, genericCandidate, parseCsv, postable, resolve, sampleEmail, sampleFile, TEMPLATES, type Candidate, type GenericMapping, type RefType, type StagingItem } from '@/kernel/intake';
import { fileCandidates } from '@/kernel/intakefile';
import type { DateStyle } from '@/kernel/sheetclean';
import { senderOf, stageText } from '@/kernel/intakedesk';
import { connectorsHere, gmailSearch, gmailThreadText, type MailThread } from '@/kernel/ai';
import { extractText, ruleExtraction } from '@/kernel/aitasks';
import { isDesk } from '@/kernel/agents/contract';
import { DeskBar, DeskChip, DeskNote, useDesk } from './IntakeDesk';
import { DocImport } from './DocRead';
import { Outreach } from './Outreach';
import { PracticeWhatsapp } from './PracticeWhatsapp';
import { PracticeEdi } from './PracticeEdi';
import { FIELD_LABEL, mismatches, type FieldKey } from '@/kernel/docs';
import { LOC, MILESTONE_LABEL } from '@/kernel/ref';
import { abs, absAt, rel } from './format';
import type { MilestoneCode, Source } from '@/kernel/types';

// everything a team brings in, from one place (#1204); its file loads when the tab is opened
const ConnectData = lazy(() => import('./ConnectData').then((m) => ({ default: m.ConnectData })));

// a new client's pile of files, read into one setup (#1384)
const SetupCrew = lazy(() => import('./SetupCrew').then((m) => ({ default: m.SetupCrew })));

type Tab = 'connect' | 'setup' | 'inbox' | 'file' | 'sheet' | 'document' | 'email' | 'feeds';

const SRC_LABEL: Record<Source, string> = { csv: 'File', email: 'Email', document: 'Document', manual: 'Manual', sim: 'Simulator', system: 'System', edi: 'EDI file', driver: 'Driver', sensor: 'Sensor', portal: 'Client portal', link: 'Carrier link' };

export function Intake() {
  const k = useKernel();
  const [tab, setTab] = useState<Tab>('inbox');
  const [open, setOpen] = useState<string | null>(null);
  const pending = k.staging.filter((s) => s.status === 'pending').length;
  const go = (id: string) => {
    setOpen(id);
    setTab('inbox');
  };
  const tabs: [Tab, string][] = [
    ['connect', 'Connect your data'],
    ['setup', 'Client setup'],
    ['inbox', `Inbox${pending ? ` (${pending})` : ''}`],
    ['file', 'Import a file'],
    ['sheet', 'Orders, rates and scorecards'],
    ['document', 'Read a document'],
    ['email', 'Read email'],
    ['feeds', 'Feed health'],
  ];
  usePathTabs('intake', tabs.map(([t]) => t), tab, setTab); // takes a tab another screen asked for
  return (
    <div className="flex h-full flex-col">
      <TabRow name="Intake views" tabs={tabs} open={tab} onTab={setTab} />
      <div className="min-h-0 flex-1">
        {tab === 'connect' && <Loading><ConnectData /></Loading>}
        {tab === 'setup' && <Loading><SetupCrew /></Loading>}
        {tab === 'inbox' && <Inbox open={open} setOpen={setOpen} />}
        {tab === 'file' && <FileImport onStaged={go} />}
        {tab === 'sheet' && (
          <SheetImport
            head={<PageHead title="Bring in orders, rates and scorecards" sub="From a spreadsheet, columns matched by name. Every row is checked first, and nothing is written until you confirm." />}
          />
        )}
        {tab === 'document' && <DocImport onStaged={go} />}
        {tab === 'email' && <EmailImport onStaged={go} />}
        {tab === 'feeds' && (
          <div className="scroll-y h-full">
            <Loading>
              <FeedHealth />
            </Loading>
          </div>
        )}
      </div>
      {k.mode === 'local' && k.workspace === 'live' && !k.branch && <div className="border-t border-line bg-amberbg px-3 py-1.5 text-body text-amber" data-testid="kept-here">{COPY_NOTE}</div>}
      {!k.canWrite && <div className="border-t border-line bg-amberbg px-3 py-1.5 text-[12.5px] text-amber">You have view-only access, so you can look but not import or post.</div>}
    </div>
  );
}

// ---------------- inbox + review ----------------
function Inbox({ open, setOpen }: { open: string | null; setOpen: (id: string | null) => void }) {
  const k = useKernel();
  const [show, setShow] = useState<'pending' | 'done'>('pending');
  const list = k.staging.filter((s) => (show === 'pending' ? s.status === 'pending' : s.status !== 'pending'));
  const sel = k.staging.find((s) => s.id === open) ?? null;
  useEffect(() => {
    if (!open && list.length) setOpen(list[0].id);
  }, [open, list, setOpen]);

  const waiting = k.staging.filter((s) => s.status === 'pending').length;
  const book = useDesk();
  return (
    <div className="h-full min-h-0 max-lg:overflow-y-auto lg:grid lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)]">
      <div className="lg:col-span-2">
        <PageHead title={waiting ? `${waiting} item${waiting === 1 ? '' : 's'} waiting for review` : 'Nothing waiting for review'} sub="Everything that comes in lands here first. Nothing reaches the event log until someone posts it, or the Intake desk does within the limit an admin has set." />
        <DeskBar book={book} />
      </div>
      <div className="flex min-h-0 flex-col border-line lg:border-r">
        <div className="flex gap-1 border-b border-line px-4 py-1.5">
          {(['pending', 'done'] as const).map((v) => (
            <button key={v} onClick={() => setShow(v)} className={cx('h-6 rounded-[3px] px-2 text-[12px]', show === v ? 'bg-sel font-medium' : 'text-muted hover:bg-hover')}>
              {v === 'pending' ? 'To review' : 'Posted & rejected'}
            </button>
          ))}
        </div>
        <ul className="scroll-y min-h-0 flex-1 max-lg:max-h-[40dvh]">
          {list.map((s) => {
            const n = s.candidates.length;
            return (
              <li key={s.id}>
                <button onClick={() => setOpen(s.id)} className={cx('w-full border-b border-line2 px-5 py-2 text-left', open === s.id ? 'bg-sel' : 'hover:bg-hover')}>
                  <div className="flex items-center gap-2">
                    <span className="rounded-[3px] bg-raise px-1.5 text-[11px] text-muted ring-1 ring-line">{SRC_LABEL[s.source]}</span>
                    <span className="truncate font-medium">{s.label}</span>
                    <DeskChip book={book} item={s} />
                  </div>
                  <div className="mt-0.5 text-[12px] text-muted">
                    {s.papers ? (s.papers.docs.length ? `${s.papers.docs.length} paper${s.papers.docs.length === 1 ? '' : 's'}` : 'papers to follow') : `${n} event${n === 1 ? '' : 's'}`} · {k.nameOf(s.createdBy)} · {rel(s.createdAt, k.now)}
                    {s.status === 'posted' && <span className="text-ok"> · {s.postedEventIds?.length ?? 0} posted</span>}
                    {s.status === 'rejected' && <span className="text-red"> · rejected</span>}
                  </div>
                </button>
              </li>
            );
          })}
          {!list.length && <li className="px-5 py-6 text-muted">{show === 'pending' ? 'Nothing waiting. Import a file, read a document or pull carrier emails to start.' : 'Nothing posted yet.'}</li>}
        </ul>
      </div>
      <div className="min-h-0 max-lg:border-t max-lg:border-line">{sel ? <Review key={sel.id + sel.status} item={sel} note={<DeskNote book={book} item={sel} />} /> : <Empty title="Pick an item to review" />}</div>
    </div>
  );
}

function Review({ item, note }: { item: StagingItem; note: React.ReactNode }) {
  const k = useKernel();
  const ui = useUi();
  const idx = useMemo(() => buildIndex(k.list), [k.list]);
  const [cands, setCands] = useState<Candidate[]>(item.candidates);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const resolved = useMemo(() => cands.map((c) => resolve(c, idx, k.shipments)), [cands, idx, k.shipments]);
  const papers = item.papers;
  const ok = resolved.filter(postable).length;
  const unmatched = resolved.filter((c) => c.include && !c.shipmentId).length;
  const done = item.status !== 'pending';
  const refOpts = useMemo(() => k.list.map((s) => ({ id: s.id, label: `${s.plan.ref} · ${Object.values(s.plan.refs).slice(0, 2).join(' · ')}` })), [k.list]);
  const patch = (row: number, p: Partial<Candidate>) => setCands((cs) => cs.map((c) => (c.row === row ? { ...c, ...p } : c)));

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line bg-panel px-5 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-section font-semibold">{item.label}</h2>
          {item.template && <span className="text-[12px] text-muted">· {TEMPLATES.find((t) => t.id === item.template)?.name ?? 'Custom mapping'}</span>}
        </div>
        {item.raw?.summary && <p className="mt-1 text-muted">{item.raw.summary}</p>}
        {item.extracted?.injectionDetected === true && (
          <p className="mt-1.5 rounded-[3px] bg-amberbg px-2 py-1 text-[12.5px] text-amber">This content contained instructions aimed at the AI. They were ignored; only facts were extracted. Check the rows before posting.</p>
        )}
        {item.raw?.viewUrl && (
          <a href={item.raw.viewUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-[12.5px] text-ai underline">
            Open the original in Gmail
          </a>
        )}
        {!!item.extracted?.invoice && <p className="mt-1 text-[12.5px] text-muted">{done ? 'The invoice went on to the freight audit.' : 'The invoice waits in Freight audit → Before paying, where it is checked against the contract.'}</p>}
        {!papers && (
        <div className="mt-2 flex flex-wrap gap-x-4 text-[12.5px]">
          <span>
            <b className="tnum">{ok}</b> ready to post
          </span>
          {unmatched > 0 && <span className="text-amber">{unmatched} need a shipment match</span>}
          <span className="text-muted">{resolved.filter((c) => c.include && c.errors.length).length} with problems</span>
        </div>
        )}
        <EwayFromItem item={item} shipmentIds={[...new Set(resolved.map((c) => c.shipmentId).filter((x): x is string => !!x))]} />
        {note}
      </div>
      {papers ? <Papers item={item} /> : <div className="scroll-y scroll-x min-h-0 flex-1">
        <table className="w-full min-w-[800px] border-collapse text-[12.5px]">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              {['', '#', 'Reference', 'Milestone', 'Time', 'Location', 'Shipment', 'Check'].map((h) => (
                <th key={h} className="sticky top-0 border-b border-line bg-panel px-2 py-1.5 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {resolved.map((c) => {
              const s = c.shipmentId ? k.shipments.get(c.shipmentId) : undefined;
              return (
                <tr key={c.row} className={cx('border-b border-line2 align-top', !c.include && 'opacity-50')}>
                  <td className="px-2 py-1.5">
                    <input type="checkbox" disabled={done} checked={c.include} onChange={(e) => patch(c.row, { include: e.target.checked })} aria-label={`Include row ${c.row}`} className="h-4 w-4 accent-[var(--ink)]" />
                  </td>
                  <td className="tnum px-2 py-1.5 text-muted">{c.row}</td>
                  <td className="px-2 py-1.5">
                    <span className="text-[11px] text-faint">{c.refType}</span> <span className="mono">{c.ref || '—'}</span>
                  </td>
                  <td className="px-2 py-1.5">
                    {c.code ? MILESTONE_LABEL[c.code as MilestoneCode] : <span className="text-red">{c.rawCode || '—'}</span>}
                    {c.classifier === 'EST' && <span className="ml-1 rounded-[3px] bg-amberbg px-1 text-[10.5px] text-amber">estimate</span>}
                    {c.rawCode && c.code && c.rawCode.toUpperCase() !== c.code && <div className="mono text-[11px] text-faint">{c.rawCode}</div>}
                  </td>
                  <td className="tnum whitespace-nowrap px-2 py-1.5" title={c.at ? absAt(c.at, c.location) : undefined}>
                    {c.at ? abs(c.at) : <span className="text-red">{c.rawAt || '—'}</span>}
                  </td>
                  <td className="px-2 py-1.5">{c.location ? LOC[c.location]?.name : <span className="text-muted">{c.rawLocation || '—'}</span>}
                    {!done && !c.location && c.rawLocation && locationChoices(c.rawLocation).length > 0 && <select value="" onChange={e => e.target.value && patch(c.row, { location: e.target.value })} aria-label={`Choose a place for row ${c.row}`} className="mt-0.5 block h-6 max-w-[220px] rounded-[3px] border border-line bg-raise text-[12px]">
                      <option value="">Choose a place…</option>{locationChoices(c.rawLocation).map(id => <option key={id} value={id}>{LOC[id]?.name ?? id} ({LOC[id]?.code ?? id})</option>)}
                    </select>}
                  </td>
                  <td className="px-2 py-1.5">
                    {s ? (
                      <button className="mono text-left hover:underline" onClick={() => ui.select(s.id)}>
                        {s.plan.ref}
                        {c.legSeq ? <span className="font-sans text-muted"> · leg {c.legSeq}</span> : null}
                      </button>
                    ) : null}
                    {!done && (!s || c.manualMatch) && (
                      <select
                        value={c.manualMatch ? c.shipmentId : ''}
                        onChange={(e) => patch(c.row, e.target.value ? { shipmentId: e.target.value, manualMatch: true } : { shipmentId: undefined, manualMatch: false })}
                        className="mt-0.5 block h-6 max-w-[220px] rounded-[3px] border border-line bg-raise text-[12px]"
                        aria-label={`Match row ${c.row} to a shipment`}
                      >
                        <option value="">Match to shipment…</option>
                        {refOpts.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td className="px-2 py-1.5">
                    {c.errors.map((e) => (
                      <div key={e} className="text-red">
                        {e}
                      </div>
                    ))}
                    {c.warnings.map((w) => (
                      <div key={w} className="text-amber">
                        {w}
                      </div>
                    ))}
                    {c.evidence && <div className="text-[11.5px] italic text-muted">“{c.evidence}”</div>}
                    {!c.errors.length && !c.warnings.length && !c.evidence && <span className="text-ok">OK</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!resolved.length && <div className="px-5 py-8 text-muted">No events were found in this item.</div>}
      </div>}
      <div className="flex flex-wrap items-center gap-2 border-t border-line bg-panel px-5 py-2">
        {done ? (
          <span className="text-muted">
            {papers ? (item.status === 'posted' ? 'Attached' : papers.docs.length ? 'Rejected' : 'Noted') : item.status === 'posted' ? `Posted ${item.postedEventIds?.length ?? 0} event${item.postedEventIds?.length === 1 ? '' : 's'}` : 'Rejected'} by {isDesk(item.postedBy) ? 'the Intake desk, alone' : k.nameOf(item.postedBy)} · {item.postedAt ? abs(item.postedAt) : ''}
          </span>
        ) : papers ? (
          <>
            {papers.docs.length > 0 && (
              <Btn kind="solid" busy={busy} disabled={busy || !k.canWrite} onClick={() => { setBusy(true); setMsg(null); k.postStaging(item, []).catch(() => setMsg('Attaching failed. Nothing changed; try again.')).finally(() => setBusy(false)); }}>
                Attach to the shipment
              </Btn>
            )}
            <Btn kind={papers.docs.length ? undefined : 'solid'} disabled={busy || !k.canWrite} onClick={() => k.rejectStaging(item)}>
              {papers.docs.length ? 'Reject' : 'Noted'}
            </Btn>
          </>
        ) : (
          <>
            <Btn
              kind="solid"
              disabled={busy || !ok || !k.canWrite}
              onClick={async () => {
                setBusy(true);
                setMsg(null);
                try {
                  const n = await k.postStaging(item, resolved);
                  setMsg(`${n} events posted to the log.`);
                } catch {
                  setMsg('Posting failed. Nothing was marked posted; try again.');
                } finally {
                  setBusy(false);
                }
              }}
            >
              Post {ok} event{ok === 1 ? '' : 's'}
            </Btn>
            <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => k.saveStaging({ ...item, candidates: cands }).then(() => setMsg('Saved. Teammates see your matches.'))}>
              Save matches
            </Btn>
            <Btn disabled={busy || !k.canWrite} onClick={() => k.rejectStaging(item)}>
              Reject item
            </Btn>
            <span className="text-[12px] text-muted">Rows with problems are skipped. Unticked rows are kept but not posted.</span>
          </>
        )}
        {msg && <span className="text-[12.5px]">{msg}</span>}
      </div>
    </div>
  );
}

// ---------------- file import ----------------
/** Papers that answer a request on Audit → Customs papers (#1238): what each says, and the paper it corrects. */
function Papers({ item }: { item: StagingItem }) {
  const k = useKernel();
  const ui = useUi();
  const p = item.papers!;
  const s = k.shipments.get(p.shipmentId);
  const known = [...(k.docs.get(p.shipmentId) ?? []), ...(k.replacedDocs.get(p.shipmentId) ?? []).map((r) => r.doc)];
  return (
    <div className="scroll-y min-h-0 flex-1 space-y-3 px-5 py-3 text-body" data-testid="intake-papers">
      <p>
        {item.raw?.snippet}{' '}
        {s && (
          <button className="font-medium text-ai hover:underline" onClick={() => ui.select(s.id)}>
            Open {s.plan.ref}
          </button>
        )}
      </p>
      {p.docs.map(({ doc, replaces }) => (
        <section key={doc.id} className="rounded-card border border-line bg-raise p-3">
          <h3 className="font-semibold">{doc.name}</h3>
          {replaces && <p className="text-small text-muted">Takes the place of {known.find((d) => d.id === replaces)?.name ?? 'a paper no longer here'}, which stays on record.</p>}
          <dl className="mt-1 grid grid-cols-[minmax(110px,max-content)_1fr] gap-x-3 gap-y-0.5">
            {Object.entries(doc.fields).map(([key, f]) => (
              <Fragment key={key}>
                <dt className="text-muted">{FIELD_LABEL[key as FieldKey]}</dt>
                <dd className="break-words">{key === 'grossWeightKg' ? `${Number(f!.value).toLocaleString('en-IN')} kg` : f!.value}</dd>
              </Fragment>
            ))}
          </dl>
          {s &&
            mismatches(s, [doc], new Map()).map((m) => (
              <p key={m.field} className="mt-1 text-amber">
                {FIELD_LABEL[m.field]}: {m.document} here, {m.booking} on the booking.
              </p>
            ))}
        </section>
      ))}
    </div>
  );
}

function FileImport({ onStaged }: { onStaged: (id: string) => void }) {
  const k = useKernel();
  const [table, setTable] = useState<{ name: string; headers: string[]; rows: Record<string, string>[] } | null>(null);
  const [tpl, setTpl] = useState<string>('');
  const [dateOrder, setDateOrder] = useState<DateStyle | ''>('');
  const [map, setMap] = useState<GenericMapping>({ ref: '', refType: 'container', code: '', at: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);

  const ev = useEvolution();
  const learned = k.evo.activeMappers;
  const [modCands, setModCands] = useState<{ tpl: string; cands: Candidate[] } | null>(null);
  const [teach, setTeach] = useState<{ busy: boolean; err?: string; result?: Awaited<ReturnType<typeof ev.teachFormat>> }>({ busy: false });
  const load = (name: string, rows: string[][]) => {
    setTeach({ busy: false });
    setDateOrder('');
    if (rows.length < 2) return setErr('The file has no data rows.');
    const headers = rows[0];
    const objs = rows.slice(1, 2001).map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])));
    setTable({ name, headers, rows: objs });
    const t = TEMPLATES.find((x) => x.detect(headers));
    setTpl(t?.id ?? 'generic');
    const g = (re: RegExp) => headers.find((h) => re.test(h)) ?? '';
    setMap({ ref: g(/container|awb|lr|ref|b\/?l|docket/i), refType: 'container', code: g(/status|event|milestone/i), at: g(/date|time/i), location: g(/loc|port|station|city|place/i) || undefined });
    setErr(null);
    // importers the OS wrote for itself get a say when no built-in format matches
    if (!t && learned.length)
      (async () => {
        for (const m of learned) {
          const r = await runModule<boolean>(m.code, 'detect', [headers], 2000);
          if (r.ok && r.out?.[0]?.ok && r.out[0].v === true) return setTpl(`mod:${m.id}`);
        }
      })();
  };
  useEffect(() => {
    if (!table || !tpl.startsWith('mod:')) return setModCands(null);
    const m = k.evo.modules.get(tpl.slice(4));
    if (!m) return;
    let dead = false;
    runModule<unknown>(m.code, 'mapRow', table.rows, 8000).then((r) => {
      if (dead) return;
      if (!r.ok || !r.out) return setErr(r.error ?? 'The learned importer failed on this file.');
      setModCands({ tpl, cands: r.out.map((o, i) => mappedCandidate(o.ok ? o.v : null, i + 1)) });
    });
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, tpl]);

  const onFile = async (f: File) => {
    setErr(null);
    try {
      if (/\.xlsx?$/i.test(f.name)) {
        load(f.name, (await readFileRows(f)).filter((r) => r.some((x) => x)));
      } else {
        load(f.name, parseCsv(await f.text()));
      }
    } catch (e) {
      setErr(readError(e, 'That file couldn’t be read. Use CSV or Excel (.xlsx).'));
    }
  };

  const candidates = useMemo(() => {
    if (!table) return [];
    if (tpl.startsWith('mod:')) return modCands?.tpl === tpl ? fileCandidates(modCands.cands, dateOrder || undefined) : [];
    const t = TEMPLATES.find((x) => x.id === tpl);
    return fileCandidates(table.rows.map((r, i) => (t ? t.toCandidate(r, i + 1) : genericCandidate(r, i + 1, map))), dateOrder || undefined);
  }, [table, tpl, map, modCands, dateOrder]);
  const idx = useMemo(() => buildIndex(k.list), [k.list]);
  const preview = useMemo(() => candidates.map((c) => resolve(c, idx, k.shipments)), [candidates, idx, k.shipments]);
  const okN = preview.filter(postable).length;
  const dateOrderMissing = candidates.some((c) => c.fileDateOrder === 'ask' && c.errors.some((e) => e.includes('Choose the date order.')));

  const sel = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]';
  return (
    <div className="scroll-y h-full">
      <PageHead title="Import a carrier status file" sub="Each row is matched to a shipment, then sent to the inbox. Nothing reaches the event log until someone posts it." />
      <PracticeEdi />
      <div className="grid gap-px bg-line xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
        <section className="space-y-3 bg-bg p-5">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              const f = e.dataTransfer.files?.[0];
              if (f) onFile(f);
            }}
            className={cx('flex cursor-pointer flex-col items-start gap-1 rounded-[6px] border border-dashed px-5 py-6', drag ? 'border-ai bg-aibg' : 'border-faint bg-panel hover:bg-hover')}
          >
            <span className="text-[14px] font-semibold">Drop a carrier status file, or click to choose</span>
            <span className="text-muted">CSV or Excel. DCSA, IATA FSU and transporter sheets are recognised automatically; anything else you map once.</span>
            <input type="file" accept=".csv,.txt,.xlsx,.xls" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void onFile(f); }} />
          </label>
          {k.canSimulate ? (
            <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
              <span className="text-muted">No file to hand? Build a sample from the practice shipments:</span>
              {(['dcsa', 'fsu', 'road'] as const).map((kind) => (
                <Btn
                  key={kind}
                  kind="line"
                  disabled={!k.list.length}
                  onClick={() => {
                    const f = sampleFile(kind, k.list, k.now);
                    load(f.name, parseCsv(f.text));
                  }}
                >
                  {kind === 'dcsa' ? 'Ocean (DCSA)' : kind === 'fsu' ? 'Air (FSU)' : 'Road sheet'}
                </Btn>
              ))}
            </div>
          ) : (
            <p className="text-[12.5px] text-muted">Sample files are built only in the sandbox: here they would put made-up times on real shipments.</p>
          )}
          {err && <div className="text-red">{err}</div>}
          {table && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{table.name}</span>
                <span className="text-muted">· {table.rows.length} rows · read as</span>
                <select className={sel} value={tpl} onChange={(e) => setTpl(e.target.value)} aria-label="Format">
                  {TEMPLATES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                  {learned.map((m) => (
                    <option key={m.id} value={`mod:${m.id}`}>
                      Learned: {m.title}
                    </option>
                  ))}
                  <option value="generic">Custom column mapping</option>
                </select>
              </div>
              <label className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                Date order
                <select className={sel} value={dateOrder} onChange={(e) => setDateOrder(e.target.value as DateStyle | '')} aria-label="Date order">
                  <option value="">Read from the file</option>
                  <option value="dmy">Day first</option>
                  <option value="mdy">Month first</option>
                </select>
              </label>
              {tpl === 'generic' && (
                <div className="flex flex-wrap items-center gap-2 rounded-[4px] border border-line bg-aibg px-3 py-2 text-[12.5px]">
                  <Btn busy={!!teach.busy}
                    kind="ai"
                    disabled={teach.busy}
                    onClick={async () => {
                      setTeach({ busy: true });
                      try {
                        setTeach({ busy: false, result: await ev.teachFormat(table.headers, table.rows) });
                      } catch (e) {
                        setTeach({ busy: false, err: (e as Error).message });
                      }
                    }}
                  >
                    {teach.busy ? 'Writing an importer…' : 'Teach the OS this format'}
                  </Btn>
                  {!teach.result && !teach.err && <span className="text-muted">Claude writes an importer for this layout, tests it on these rows in a sandbox, and the OS reads this format automatically from then on.</span>}
                  {teach.err && <span className="text-red">{teach.err}</span>}
                  {teach.result && (
                    <>
                      <span>
                        “{teach.result.module.title}” read <b className="tnum">{Math.round(teach.result.metrics.score * 100)}%</b> of {teach.result.metrics.n} rows cleanly · recognises the file: {String(teach.result.metrics.detail['Recognises this file'])}
                      </span>
                      <Btn
                        kind="solid"
                        disabled={!k.canWrite || teach.result.metrics.score < 0.5}
                        onClick={async () => {
                          const r = teach.result!;
                          await ev.adoptMapper(r.module, r.metrics);
                          setTeach({ busy: false });
                          setTpl(`mod:${r.module.id}`);
                        }}
                      >
                        Use this importer
                      </Btn>
                    </>
                  )}
                </div>
              )}
              {tpl === 'generic' && (
                <div className="grid grid-cols-2 gap-2 rounded-[4px] border border-line bg-panel p-3 sm:grid-cols-3">
                  {(
                    [
                      ['ref', 'Reference column'],
                      ['code', 'Status / milestone'],
                      ['at', 'Date (or date-time)'],
                      ['time', 'Time (optional)'],
                      ['location', 'Location (optional)'],
                      ['classifier', 'Actual/estimate (optional)'],
                    ] as [keyof GenericMapping, string][]
                  ).map(([key, label]) => (
                    <label key={key} className="text-[12px] text-muted">
                      {label}
                      <select className={cx(sel, 'mt-0.5 block w-full text-ink')} value={(map[key] as string) ?? ''} onChange={(e) => setMap({ ...map, [key]: e.target.value || undefined })}>
                        <option value="">—</option>
                        {table.headers.map((h) => (
                          <option key={h}>{h}</option>
                        ))}
                      </select>
                    </label>
                  ))}
                  <label className="text-[12px] text-muted">
                    The reference is a
                    <select className={cx(sel, 'mt-0.5 block w-full text-ink')} value={map.refType} onChange={(e) => setMap({ ...map, refType: e.target.value as RefType })}>
                      {['container', 'mbl', 'hbl', 'mawb', 'hawb', 'lr', 'eway', 'po', 'shipment'].map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              <table className="w-full text-[12.5px]">
                <thead>
                  <tr className="text-left text-[11.5px] text-muted">
                    <th className="py-1 pr-2 font-medium">#</th>
                    <th className="py-1 pr-2 font-medium">Reference</th>
                    <th className="py-1 pr-2 font-medium">Milestone</th>
                    <th className="py-1 pr-2 font-medium">Time</th>
                    <th className="py-1 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.slice(0, 12).map((c) => (
                    <tr key={c.row} className="border-t border-line2">
                      <td className="tnum py-1 pr-2 text-muted">{c.row}</td>
                      <td className="mono py-1 pr-2">{c.ref}</td>
                      <td className="py-1 pr-2">{c.code ? MILESTONE_LABEL[c.code] : <span className="text-red">{c.rawCode}</span>}</td>
                      <td className="tnum py-1 pr-2">{c.at ? abs(c.at) : <span className="text-red">{c.rawAt}</span>}</td>
                      <td className={cx('py-1', c.errors.length ? 'text-red' : 'text-ok')}>{c.errors[0] ?? (c.shipmentId ? k.shipments.get(c.shipmentId)?.plan.ref : '')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {preview.length > 12 && <div className="text-[12px] text-muted">…and {preview.length - 12} more rows</div>}
              {dateOrderMissing && <p className="text-[12.5px] text-amber">Choose the date order above before sending these rows.</p>}
              <div className="flex items-center gap-3">
                <Btn
                  kind="solid"
                  disabled={busy || !k.canWrite || !candidates.length || dateOrderMissing}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const id = await k.stage({ source: 'csv', label: table.name, template: tpl === 'generic' || tpl.startsWith('mod:') ? undefined : tpl, candidates, raw: { filename: table.name } });
                      setTable(null);
                      onStaged(id);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Send {candidates.length} rows to the inbox
                </Btn>
                <span className="text-[12.5px] text-muted">
                  {okN} match a shipment and look valid; the rest go to the match queue.
                </span>
              </div>
            </div>
          )}
        </section>
        <aside className="space-y-3 bg-bg p-5">
          <h2 className="text-section font-semibold">Recognised formats</h2>
          {TEMPLATES.map((t) => (
            <div key={t.id} className="rounded-[4px] border border-line bg-panel p-3">
              <div className="font-medium">{t.name}</div>
              <div className="text-[12px] text-muted">{t.source}</div>
              <div className="mono mt-1.5 break-all text-[11px] text-faint">{t.sample}</div>
            </div>
          ))}
          <p className="text-[12px] text-muted">Times without a UTC offset are read as local time at the event’s location. Day-first dates (13-12-2026) are assumed, as used in India and Europe.</p>
        </aside>
      </div>
    </div>
  );
}

// ---------------- email ----------------
const DEFAULT_Q = 'newer_than:14d (subject:(arrival OR ETA OR "revised schedule" OR "status update" OR POD OR "delivery order" OR "cargo arrival") OR from:(maersk.com OR hlag.com OR cma-cgm.com OR one-line.com OR delhivery.com))';

function EmailImport({ onStaged }: { onStaged: (id: string) => void }) {
  const k = useKernel();
  const [q, setQ] = useState(DEFAULT_Q);
  const [threads, setThreads] = useState<MailThread[] | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [step, setStep] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [paste, setPaste] = useState('');
  const ctl = useRef<AbortController | null>(null);

  const search = async () => {
    setErr(null);
    setStep('Searching your inbox…');
    try {
      const t = await gmailSearch(q);
      setThreads(t);
      setPick(new Set());
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setStep(null);
    }
  };

  const extractThreads = async () => {
    setErr(null);
    ctl.current = new AbortController();
    let last = '';
    const chosen = (threads ?? []).filter((t) => pick.has(t.id));
    try {
      for (let i = 0; i < chosen.length; i++) {
        const t = chosen[i];
        setStep(`Reading email ${i + 1} of ${chosen.length}…`);
        const th = await gmailThreadText(t.id);
        setStep(`Claude is extracting events from email ${i + 1} of ${chosen.length}…`);
        const ex = await extractText('email', th.text, ctl.current.signal).catch((e) => {
          if (ctl.current?.signal.aborted) throw e;
          return ruleExtraction('email', th.text);
        });
        last = await k.stage({
          source: 'email',
          label: (th.subject || t.subject).slice(0, 120),
          candidates: ex.candidates,
          raw: { threadId: t.id, viewUrl: th.viewUrl ?? t.viewUrl, snippet: t.snippet.slice(0, 280), summary: ex.summary, docKind: ex.docKind },
          extracted: { references: ex.references, injectionDetected: ex.injectionDetected, sender: senderOf(t.sender), eway: readEway(th.text) },
        });
      }
      if (last) onStaged(last);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setStep(null);
    }
  };

  const extractPaste = async () => {
    setErr(null);
    ctl.current = new AbortController();
    setStep('Claude is extracting events…');
    try {
      const ex = await extractText('email', paste, ctl.current.signal).catch((e) => {
        if (ctl.current?.signal.aborted) throw e;
        return ruleExtraction('email', paste);
      });
      const subj = paste.match(/^Subject:\s*(.+)$/im)?.[1] ?? 'Pasted email';
      const id = await k.stage({
        source: 'email',
        label: subj.slice(0, 120),
        candidates: ex.candidates,
        raw: { snippet: paste.slice(0, 280), summary: ex.summary, docKind: ex.docKind },
        extracted: { references: ex.references, injectionDetected: ex.injectionDetected, sender: senderOf(/^From:\s*(.+)$/im.exec(paste)?.[1]), eway: readEway(paste) },
      });
      setPaste('');
      onStaged(id);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setStep(null);
    }
  };

  const readByRules = async () => {
    setErr(null);
    try {
      const id = await k.stage(stageText('email', paste, paste.match(/^Subject:\s*(.+)$/im)?.[1] ?? 'Pasted email', Date.now()));
      setPaste('');
      onStaged(id);
    } catch {
      setErr('Saving failed. Nothing was kept; try again.');
    }
  };

  return (
    <div className="scroll-y h-full">
      <PageHead
        title="Read carrier emails"
        sub={
          <Intro className="" more="Your Gmail connection sees only your own inbox. Only the events found and a short snippet are stored, never the full email. Each email read is one Claude call.">
            References, milestones and times are pulled out of an email. They land in the inbox, and nothing reaches the event log until someone posts them.
          </Intro>
        }
      />
      <div className="grid gap-px bg-line xl:grid-cols-2">
        <section className="space-y-3 bg-bg p-5">
          <h2 className="text-section font-semibold">From your Gmail</h2>
          <p className="text-muted">Runs with your own Gmail connection, so it only sees your inbox.</p>
          {!connectorsHere() && <p className="text-amber">Gmail works in the Claude version of the OS. Here, paste an email instead.</p>}
          <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={3} className="mono w-full rounded-[4px] border border-line bg-raise p-2 text-[16px] sm:text-[12px]" aria-label="Gmail search" />
          <div className="flex gap-2">
            <Btn kind="solid" disabled={!!step || !connectorsHere()} onClick={search}>
              Search inbox
            </Btn>
            <Btn onClick={() => setQ(DEFAULT_Q)}>Reset query</Btn>
          </div>
          {threads && (
            <div className="rounded-[4px] border border-line">
              <ul className="scroll-y max-h-[340px]">
                {threads.map((t) => (
                  <li key={t.id} className="border-b border-line2 last:border-0">
                    <label className="flex cursor-pointer gap-2 px-3 py-2 hover:bg-hover">
                      <input
                        type="checkbox"
                        checked={pick.has(t.id)}
                        onChange={(e) => {
                          const n = new Set(pick);
                          if (e.target.checked) n.add(t.id);
                          else n.delete(t.id);
                          setPick(n);
                        }}
                        className="mt-0.5 h-4 w-4 accent-[var(--ink)]"
                      />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{t.subject}</span>
                        <span className="block truncate text-[12px] text-muted">
                          {t.sender} · {t.date}
                        </span>
                        <span className="block truncate text-[12px] text-faint">{t.snippet}</span>
                      </span>
                    </label>
                  </li>
                ))}
                {!threads.length && <li className="px-3 py-4 text-muted">No matching emails. Widen the search, or try the paste box.</li>}
              </ul>
              {threads.length > 0 && (
                <div className="flex items-center gap-2 border-t border-line px-3 py-2">
                  <Btn kind="solid" disabled={!!step || !pick.size || !k.canWrite} onClick={extractThreads}>
                    Extract {pick.size || ''} selected
                  </Btn>
                  <span className="text-[12px] text-muted">One Claude call per email.</span>
                </div>
              )}
            </div>
          )}
        </section>
        <section className="space-y-3 bg-bg p-5">
          <h2 className="text-section font-semibold">Or paste an email</h2>
          <p className="text-muted">Forwarded status mails, WhatsApp updates from a transporter, anything with references and times.</p>
          <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={12} placeholder="Paste the email here" className="w-full rounded-[4px] border border-line bg-raise p-2 text-[16px] sm:text-[12.5px]" aria-label="Email text" />
          <div className="flex flex-wrap gap-2">
            <Btn kind="solid" disabled={!!step || paste.trim().length < 30 || !k.canWrite} onClick={extractPaste}>
              Extract events
            </Btn>
            <Btn kind="line" disabled={!!step || paste.trim().length < 30 || !k.canWrite} onClick={readByRules} title="Reads one plain status message by fixed rules, with no Claude call.">
              Read by rules
            </Btn>
            {k.canSimulate && (
              <Btn kind="line" disabled={!k.list.length} onClick={() => setPaste(sampleEmail(k.list, k.now))} title="A realistic arrival notice for one of the practice shipments. It includes a planted instruction, to show the guardrail.">
                Use a sample carrier email
              </Btn>
            )}
          </div>
          <p className="text-[12px] text-muted">{k.canSimulate ? 'The sample includes a planted instruction aimed at the AI, to show it gets ignored and flagged.' : 'Sample emails are built only in the sandbox, so no made-up date is put on a real shipment.'}</p>
        </section>
        <Outreach />
      </div>
      <PracticeWhatsapp onStaged={onStaged} />
      {(step || err) && (
        <div className="sticky bottom-0 flex items-center gap-3 border-t border-line bg-panel px-5 py-2">
          {step && <Waiting inline tone={step.startsWith('Claude') ? 'ai' : 'muted'}>{step}</Waiting>}
          {step && (
            <Btn kind="line" onClick={() => ctl.current?.abort()}>
              Stop
            </Btn>
          )}
          {err && <span className="text-red">{err}</span>}
        </div>
      )}
    </div>
  );
}

