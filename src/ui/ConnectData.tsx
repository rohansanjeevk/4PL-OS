// Intake → Connect your data (#1204): one place to bring a team's data in. What the team uses gives the list of
// connections to make; a file is dropped, matched, checked and only then written; and the page says what that switched
// on. The reading is in kernel/sheetclean.ts and kernel/shipsheet.ts, the list of feeds in kernel/datafeeds.ts.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useKernel } from '@/kernel/kernel';
import { sources } from '@/kernel/sources';
import { connectorsHere } from '@/kernel/ai';
import { CLIENTS, PARTIES } from '@/kernel/ref';
import { ARRIVES, connectionPlan, feedSources, filterImports, HOLDS, projectDataPlan, projectImports, ROUTE_WORD, SYSTEMS, type ArriveId, type DataPlan, type FeedEnv, type Holds, type ImportQueue, type SystemId } from '@/kernel/datafeeds';
import { practice4pl, practiceShipper } from '@/kernel/connectpractice';
import { connectPracticeOptions, tryConnectPractice, type ConnectPracticeAttempt } from '@/kernel/connectpracticereaders';
import { untouched, withdrawEvents } from '@/kernel/shipsheet';
import { useUi } from './Shell';
import { openTab } from './paths';
import { PRACTICE_FEED, STATE_WORD } from '@/kernel/feedhealth';
import { openStageWith } from './openStage';
import { useFeedHealth } from './useFeedHealth';
import { Btn, Chevron, cx, PageHead, SectionHead } from './bits';
import { abs } from './format';
import { readError, readTables } from './xlsx';
import { ConnectFile, Link, Unlocks, type OpenFile } from './ConnectFile';
import type { AppId } from '@/kernel/paths';
import { onConnectChoice, takeConnectChoice } from './connectChoice';

/** What is here, as the plan and the unlocks need it. */
function useHave() {
  const k = useKernel();
  return useMemo(() => {
    const feeds = feedSources(k.events);
    return { feeds, shipments: k.shipments.size + k.archived.size, orders: k.orders.size, rates: k.rateCards.size, status: feeds.some((f) => (f.kind === 'mail' || f.kind === 'edi' || f.kind === 'tracking') && f.runs.length > 0), connection: feeds.some((f) => f.kind === 'connection') };
  }, [k.events, k.shipments, k.archived, k.orders, k.rateCards]);
}

export function ConnectData() {
  const k = useKernel();
  const ui = useUi();
  const [holds, setHolds] = useState<Holds>('shipments');
  useEffect(() => {
    const take = () => { const choice = takeConnectChoice(); if (choice) setHolds(choice); };
    const unsubscribe = onConnectChoice(take);
    take();
    return unsubscribe;
  }, []);
  const [file, setFile] = useState<OpenFile | null>(null);
  const [err, setErr] = useState('');
  const [over, setOver] = useState(false);
  const have = useHave();
  const env: FeedEnv = { artifact: connectorsHere(), canSimulate: k.canSimulate, gmail: connectorsHere(), server: sources.feeds };
  const go = (route: string, tab?: string) => {
    if (tab) openTab(route as AppId, tab);
    ui.go(route as Parameters<typeof ui.go>[0]);
  };
  const open = async (f: File, practice = false) => {
    setErr('');
    try {
      const sheets = (await readTables(f)).filter((s) => s.rows.some((r) => r.some((c) => c.trim())));
      if (!sheets.length) throw new Error('empty');
      const orderSheets = /\.(xlsx|xlsm|xls|ods)$/i.test(f.name) ? sheets : (await readTables(f, true)).filter((s) => s.rows.some((r) => r.some((c) => c.trim())));
      setFile({ name: f.name, sheets, orderSheets, practice });
    } catch (e) {
      setErr((e as Error).message === 'empty' ? `${f.name} has no rows in it.` : readError(e, `${f.name} could not be read. Save it as Excel (.xlsx) or CSV and try again; a password on the file stops it too.`));
    }
  };
  const practice = (rows: string[][], name: string) => {
    setHolds('shipments');
    setErr('');
    setFile({ name, sheets: [{ name: 'Practice', rows }], practice: true });
  };

  if (file) return <ConnectFile key={file.name} file={file} holds={holds} setHolds={setHolds} onClose={() => setFile(null)} go={go} have={have} />;
  const seed = () => 100 + Math.floor(Math.random() * 900);
  return (
    <div className="scroll-y h-full" data-testid="connect-data">
      <PageHead title={have.shipments || holds !== 'shipments' ? 'Connect your data' : 'Start with one spreadsheet of your shipments'} sub="Drop the file you already keep. The OS works out the columns, asks about what it cannot tell, and shows every row before anything is saved." />

      {env.artifact && (
        <p role="note" className="border-b border-line bg-amberbg px-5 py-2.5 text-body text-amber">
          <b className="font-semibold">This is a public demo.</b> Do not bring real client data in here: it belongs on the standalone site. Use the practice files, or a file of made-up rows.
        </p>
      )}

      <div className="grid gap-x-8 gap-y-6 px-5 py-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-label="Bring in a file" className="min-w-0">
          <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="What the file holds">
            {(Object.keys(HOLDS) as Holds[]).map((h) => (
              <button key={h} type="button" role="radio" aria-checked={holds === h} onClick={() => setHolds(h)} className={cx('min-h-7 rounded-control px-2.5 text-body', holds === h ? 'bg-sel font-medium' : 'text-muted hover:bg-hover')}>
                {HOLDS[h].label}
              </button>
            ))}
          </div>
          <label
            onDragOver={(e) => (e.preventDefault(), setOver(true))}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              if (e.dataTransfer.files[0]) void open(e.dataTransfer.files[0]);
            }}
            className={cx('mt-2 flex min-h-[180px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-card border border-dashed px-6 py-8 text-center focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[color:var(--ai)]', over ? 'border-[color:var(--ai)] bg-aibg' : 'border-[color:var(--axis)] bg-raise hover:bg-hover')}
          >
            <span className="text-section font-semibold">Drop a file here, or choose one</span>
            <span className="max-w-[52ch] text-body text-muted">{HOLDS[holds].what}</span>
            <span className="text-small text-muted">Excel or CSV. It is read in this page; nothing is saved until you confirm.</span>
            <input type="file" accept=".xlsx,.xlsm,.xls,.ods,.csv,.tsv,.txt" className="sr-only" aria-label="Your spreadsheet" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void open(f); }} />
          </label>
          {err && <p role="alert" className="mt-2 text-body text-red">{err}</p>}
          {k.canSimulate ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-body">
              <span className="text-muted">Sandbox. No file at hand?</span>
              <Btn kind="line" onClick={() => practice(practice4pl(Date.now(), CLIENTS, seed()), 'practice-4pl-tracker.xlsx')}>Practice file: a 4PL’s tracker</Btn>
              <Btn kind="line" onClick={() => practice(practiceShipper(Date.now(), seed()), 'practice-despatch-register.xlsx')}>Practice file: a shipper’s register</Btn>
            </div>
          ) : null}
          <p className="mt-2 text-small text-muted">{k.canSimulate ? 'What you bring in here stays with the practice data. For real work, switch to Live at the top right first.' : 'You are in the live workspace: what you bring in is your team’s real book.'}</p>
          <p className="mt-2 text-small text-muted">
            Also by spreadsheet:{' '}
            <Link onClick={() => go('network', 'master')}>clients, carriers, sites and lanes</Link>, <Link onClick={() => go('intake', 'sheet')}>carrier scorecards</Link>, <Link onClick={() => go('intake', 'file')}>a carrier’s status file</Link>.
          </p>
        </section>
        <Unlocks have={have} go={go} />
      </div>

      <PlanView env={env} have={have} go={go} pick={setHolds} />
      <Feeds have={have} />
      <Imports />
    </div>
  );
}

const Tick = ({ on, onChange, children }: { on: boolean; onChange: () => void; children: ReactNode }) => (
  <label className={cx('inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-control border px-2.5 text-body', on ? 'border-[color:var(--ink)] bg-sel' : 'border-line bg-raise hover:bg-hover')}>
    <input type="checkbox" checked={on} onChange={onChange} className="h-3.5 w-3.5 accent-[var(--ink)]" />
    {children}
  </label>
);

/** What the team uses, and from it the connections to make, in order, each with its easiest route and whether it works yet. */
function PlanView({ env, have, go, pick }: { env: FeedEnv; have: ReturnType<typeof useHave>; go: (route: string, tab?: string) => void; pick: (h: Holds) => void }) {
  const k = useKernel();
  const saved = useMemo(() => projectDataPlan(k.events), [k.events]);
  const [draft, setDraft] = useState<DataPlan | null>(null);
  const [msg, setMsg] = useState('');
  const [practiceRuns, setPracticeRuns] = useState<Record<string, ConnectPracticeAttempt | { state: 'loading' }>>({});
  const p = draft ?? saved ?? { systems: [], arrives: [], carriers: [] };
  const flip = <T,>(l: T[], x: T) => (l.includes(x) ? l.filter((y) => y !== x) : [...l, x]);
  const items = connectionPlan(p, env, have);
  const practiceOptions = connectPracticeOptions(p.systems);
  const may = k.canWrite && k.can('DATA_PLAN_SET');
  return (
    <section aria-label="Your connections" className="border-t border-line" data-testid="connection-plan">
      <SectionHead title="Your connections, in order" note="Tick what you use, and the list follows" />
      <div className="grid gap-x-8 gap-y-4 px-5 pb-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-3">
          <fieldset>
            <legend className="mb-1 text-small text-muted">Where your data is kept today</legend>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(SYSTEMS) as SystemId[]).map((s) => <Tick key={s} on={p.systems.includes(s)} onChange={() => setDraft({ ...p, systems: flip(p.systems, s) })}>{SYSTEMS[s]}</Tick>)}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1 text-small text-muted">How it reaches you</legend>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(ARRIVES) as ArriveId[]).map((s) => <Tick key={s} on={p.arrives.includes(s)} onChange={() => setDraft({ ...p, arrives: flip(p.arrives, s) })}>{ARRIVES[s]}</Tick>)}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1 text-small text-muted">Carriers you use most</legend>
            <div className="flex flex-wrap gap-1.5">
              {PARTIES.filter((c) => c.kind !== 'warehouse').slice(0, 14).map((c) => <Tick key={c.id} on={p.carriers.includes(c.id)} onChange={() => setDraft({ ...p, carriers: flip(p.carriers, c.id) })}>{c.name}</Tick>)}
            </div>
          </fieldset>
          <div className="flex items-center gap-2 text-small text-muted">
            <Btn kind="line" disabled={!draft || !may} onClick={() => k.record({ type: 'DATA_PLAN_SET', plan: p }, 'feeds', `plan:${Date.now()}`).then(() => (setDraft(null), setMsg('Kept for the team.')), (e) => setMsg((e as Error).message))}>
              Keep this list
            </Btn>
            {msg}
          </div>
        </div>
        <ol className="min-w-0">
          {items.map((x, i) => (
            <li key={x.id} className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-start gap-x-2 border-b border-line2 py-2.5 text-body last:border-b-0">
              <span className={cx('tnum', x.done ? 'text-ok' : 'text-muted')} aria-label={x.done ? 'Done' : undefined}>{x.done ? '✓' : i + 1}</span>
              <div className="min-w-0">
                <span className="font-medium">{x.title}</span> <span className="text-muted">{x.why}</span>
                <div className="text-small text-muted">
                  {x.route}. {x.note}
                </div>
                {x.id === 'system' && k.canSimulate && k.workspace === 'sandbox' && practiceOptions.length > 0 && (
                  <div className="mt-2 space-y-2" aria-label="Simulated system samples">
                    <p className="text-small text-muted">These samples are simulated and stay in this page. A live connection needs a sign-in or key kept on the server (#1206).</p>
                    {practiceOptions.map(option => {
                      const attempt = practiceRuns[option.id];
                      const run = attempt?.state === 'ready' ? attempt.run : undefined;
                      return <div key={option.id} className="text-small">
                        <Btn kind="line" disabled={attempt?.state === 'loading'} onClick={() => {
                          setPracticeRuns(previous => ({ ...previous, [option.id]: { state: 'loading' } }));
                          void tryConnectPractice(option.id, k.workspace).then(result => setPracticeRuns(previous => ({ ...previous, [option.id]: result })));
                        }}>Try a sample from {option.name}</Btn>
                        {attempt?.state === 'loading' && <p role="status">Loading the practice sample…</p>}
                        {attempt?.state === 'unavailable' && <p role="alert">{attempt.message}</p>}

                        {run && <div className="mt-1" data-testid={`connect-practice-${option.id}`}>
                          <p className="font-medium">Simulated candidates</p>
                          {run.candidates.length ? <ul className="list-disc pl-5">{run.candidates.map((c, i) => <li key={i}>{c}</li>)}</ul> : <p>None.</p>}
                          <p className="font-medium">Refused from the sample</p>
                          {run.refused.length ? <ul className="list-disc pl-5">{run.refused.map((reason, i) => <li key={i}>{reason}</li>)}</ul> : <p>Nothing refused.</p>}
                          <p className="font-medium">Refused from a deliberately broken sample</p>
                          {run.brokenRefused.length ? <ul className="list-disc pl-5">{run.brokenRefused.map((reason, i) => <li key={i}>{reason}</li>)}</ul> : <p>Nothing refused.</p>}
                        </div>}
                      </div>;
                    })}
                  </div>
                )}
              </div>
              <div className="flex flex-col items-end gap-1 text-small">
                <span className={x.state === 'now' ? 'text-ok' : x.state === 'practice' ? 'text-amber' : 'text-muted'}>{x.done ? 'Here' : ROUTE_WORD[x.state]}</span>
                {x.go && x.state !== 'waits' && (
                  <Link onClick={() => {
                    if (x.go!.holds) {
                      pick(x.go!.holds);
                      document.querySelector('[data-testid=connect-data]')?.scrollTo({ top: 0 });
                    } else go(x.go!.route, x.go!.tab);
                  }}>
                    {x.go.holds ? 'Drop a file' : 'Open'}
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>
      <p className="border-t border-line2 px-5 py-2.5 text-small text-muted">Passwords and keys are never typed into this page or kept in the browser. {env.server.enabled ? 'They are entered on the server’s own form.' : `A connection that needs one waits. ${env.server.waits}`}</p>
    </section>
  );
}

/** Every feed on record. Feed health (#1205) adds its state beside each. */
function Feeds({ have }: { have: ReturnType<typeof useHave> }) {
  const ui = useUi();
  const health = new Map(useFeedHealth().map((h) => [h.source.id, h.state]));
  if (!have.feeds.length) return null;
  return (
    <section id="feeds" aria-label="Your feeds" className="border-t border-line" data-testid="feeds">
      <SectionHead title="Your feeds" note={`${have.feeds.length} on record`} />
      <div className="overflow-x-auto pb-4">
        <table className="w-full min-w-[760px] text-body">
          <thead>
            <tr className="border-b border-line text-left text-small text-muted">
              <th className="px-5 py-1.5 font-medium">Feed</th>
              <th className="px-3 font-medium">Holds</th>
              <th className="px-3 font-medium">Last data</th>
              <th className="px-3 font-medium">Health</th>
              <th className="px-3 text-right font-medium">Taken</th>
              <th className="px-3 text-right font-medium">Already here</th>
              <th className="px-5 text-right font-medium">Refused</th>
            </tr>
          </thead>
          <tbody>
            {have.feeds.map((f) => {
              const r = f.runs[0];
              return (
                <tr key={f.id} className="border-b border-line2">
                  <td className="px-5 py-1.5 font-medium">{f.name}{f.simulated && <span className="font-normal text-muted"> · practice</span>}</td>
                  <td className="px-3">{f.holds}</td>
                  <td className="px-3">{r ? abs(r.at) : 'Nothing yet'}</td>
                  <td className="px-3">
                    <button className="text-left text-ai hover:underline" onClick={() => void openStageWith(ui.go, 'intake', [], 'feeds')}>
                      {STATE_WORD[health.get(f.id) ?? 'unknown']}
                    </button>
                  </td>
                  <td className="tnum px-3 text-right">{r?.taken ?? ''}</td>
                  <td className="tnum px-3 text-right">{r?.already ?? ''}</td>
                  <td className="tnum px-5 text-right">{r ? (r.refused ?? <span className="text-muted">not known</span>) : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** The files brought in, each to be found again and, while nobody has worked on its shipments, taken back out. */
function Imports() {
  const k = useKernel();
  const ui = useUi();
  const list = useMemo(() => projectImports(k.events).filter((r) => !r.sourceId.startsWith(PRACTICE_FEED)), [k.events]) /* a practice feed's runs brought in no file */;
  const [open, setOpen] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState<ImportQueue>('all');
  if (!list.length) return null;
  const shown = filterImports(list, queue);
  return (
    <section aria-label="Files brought in" className="border-t border-line pb-8" data-testid="imports">
      <SectionHead title="Files brought in" note="Open one to see its shipments, or to take it back out" />
      {msg && <p role="status" className="px-5 pb-2 text-body text-muted">{msg}</p>}
      <div className="flex flex-wrap items-center gap-1 px-5 pb-2">
        {(
          [
            ['attention', 'Needs attention', 'Queue: files with refused rows'],
            ['clean', 'Nothing refused', 'Queue: files with nothing refused'],
            ['practice', 'Practice files', 'Queue: practice files brought in'],
            ['all', 'All files', 'Queue: every file brought in'],
          ] as const
        ).map(([v, label, aria]) => (
          <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {label}
          </button>
        ))}
        <span className="ml-auto text-[12px] text-muted">
          {shown.length} of {list.length} shown
        </span>
      </div>
      {shown.length === 0 && <p className="px-5 pb-2 text-[12.5px] text-muted">No files in this queue.</p>}
      <ul>
        {shown.slice(0, 40).map((r) => {
          const ships = (r.ids ?? []).flatMap((id) => k.shipments.get(id) ?? []);
          const free = ships.filter(untouched);
          const on = open === r.importId;
          return (
            <li key={r.importId} className="border-t border-line2 first:border-t-0">
              <button type="button" aria-expanded={on} onClick={() => (setOpen(on ? '' : r.importId), setReason(''))} className="flex w-full flex-wrap items-baseline gap-x-2 px-5 py-2 text-left text-body hover:bg-hover">
                <Chevron open={on} />
                <span className="font-medium">{r.file}</span>
                <span className="text-muted">{r.sourceName} · {abs(r.at)} · {r.taken} taken{r.updated ? `, ${r.updated} of them updates` : ''}, {r.already} already here, {r.refused} refused{r.practice ? ' · practice file' : ''}</span>
              </button>
              {on && (
                <div className="space-y-3 px-5 pb-4 pl-9 text-body">
                  {r.reasons.length > 0 && (
                    <div>
                      <div className="text-small text-muted">Refused</div>
                      <ul>{r.reasons.slice(0, 12).map((x, i) => <li key={i}>Row {x.row}: {x.msg}</li>)}</ul>
                      {r.reasons.length > 12 && <div className="text-muted">and {r.reasons.length - 12} more</div>}
                    </div>
                  )}
                  {(r.ids?.length ?? 0) > 0 && (
                    <div>
                      <div className="text-small text-muted">Shipments it created</div>
                      <div className="flex flex-wrap gap-x-3">
                        {ships.slice(0, 30).map((s) => <Link key={s.id} onClick={() => ui.select(s.id)}>{s.plan.refs['Shipment no'] ?? s.plan.ref}</Link>)}
                        {ships.length > 30 && <span className="text-muted">and {ships.length - 30} more</span>}
                        {!ships.length && <span className="text-muted">None are here any more: taken out, or delivered and filed.</span>}
                      </div>
                    </div>
                  )}
                  {ships.length > 0 && (
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="text-small text-muted">
                        Wrong file? Why it is taken out
                        <input value={reason} onChange={(e) => setReason(e.target.value)} className="mt-0.5 block h-8 w-72 max-w-full rounded-control border border-line bg-raise px-2 text-[16px] text-ink sm:text-body" />
                      </label>
                      <Btn
                        kind="line"
                        busy={busy}
                        disabled={busy || !free.length || !reason.trim() || !k.canWrite}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await k.importShipments((c) => withdrawEvents(free.map((s) => s.id), k.shipments, { importId: r.importId, reason: reason.trim(), now: c.now, me: c.me }), `Taken out: ${r.file}`);
                            setMsg(`${free.length} shipment${free.length === 1 ? '' : 's'} from ${r.file} taken out. Bring the corrected file in as usual.`);
                          } catch (e) {
                            setMsg((e as Error).message);
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        Take {free.length} out again
                      </Btn>
                      {free.length < ships.length && <span className="text-small text-muted">{ships.length - free.length} stay: somebody has worked on them since. Correct those one by one.</span>}
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
