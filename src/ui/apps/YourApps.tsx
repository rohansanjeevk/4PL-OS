// Analytics → Your apps (#1388): the small apps the team has added, each run in the sandbox on practice data and drawn by
// the host; the ready-made ones; and, for an admin, adding, changing and removing them. What an app may see is shown
// before it is added. A changed app starts as a preview beside the version in use.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { appIdOf, defErrors, newReads, projectApps, READS, readDef, seesText, versionIdOf, type AppDef, type AppEvent, type AppState, type Propose, type Read } from '@/kernel/apps/contract';
import { mayOpen } from '@/kernel/apps/commands';
import type { AppFacts } from '@/kernel/apps/feed';
import { runApp, type AppRun } from '@/kernel/apps/run';
import { ordersWithGaps, STARTERS, starterDef, type Starter } from '@/kernel/apps/starters';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, CLIENTS } from '@/kernel/ref';
import { newBatchSeed } from '@/kernel/sim';
import { Btn, cx, Empty, Intro, PageHead, SectionHead, Waiting } from '../bits';
import { day } from '../format';
import { useUi } from '../Shell';
import { AppScreen, Confirm, type Handlers } from './AppScreen';

const clientName = (id: string) => CLIENT[id]?.short ?? id;
const field = 'w-full rounded-control border border-line bg-raise px-2 py-1.5 text-[16px] sm:text-body';
/** new data runs an app again, at most this often */
const AGAIN_MS = 15_000;

/** Runs one version and draws it, with a strip of the host's own above it saying what it is and what it may see. */
function Runner({ def, label, preview }: { def: AppDef; label: string; preview?: boolean }) {
  const k = useKernel();
  const ui = useUi();
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [run, setRun] = useState<AppRun | null>(null);
  const [asked, setAsked] = useState<Propose | null>(null);
  const [did, setDid] = useState<string | null>(null);
  const [sees, setSees] = useState(false);
  const [again, setAgain] = useState(0);
  const kRef = useRef(k);
  kRef.current = k;
  const last = useRef(0);
  const vid = versionIdOf(def);
  const go = useCallback(async () => {
    last.current = Date.now();
    const kk = kRef.current;
    const facts: AppFacts = { now: Date.now(), me: kk.me, shipments: [...kk.shipments.values(), ...kk.archived.values()], exceptions: kk.exceptions, orders: [...kk.orders.values()], money: (s) => kk.billRow(s) };
    return runApp(def, facts, filters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vid, filters]);
  // only the newest run is shown: one that started with the old filter may finish later
  const newest = useRef(0);
  const goRef = useRef(go);
  goRef.current = go;
  const start = useCallback(() => {
    const mine = ++newest.current;
    void goRef.current().then((r) => mine === newest.current && setRun(r));
  }, []);
  useEffect(() => () => void newest.current++, []);
  // the version, a filter or "try again": at once
  useEffect(start, [start, go, again]);
  // new data: once things have been quiet for a moment, and not too often
  useEffect(() => {
    const t = setTimeout(() => document.hidden || start(), Math.max(1000, last.current + AGAIN_MS - Date.now()));
    return () => clearTimeout(t);
  }, [start, k.shipments, k.exceptions, k.orders]);

  const h: Handlers = {
    preview,
    setFilter: (id, v) => setFilters((f) => ({ ...f, [id]: v })),
    propose: (p) => {
      setDid(null);
      setAsked(p);
    },
    open: (o) => {
      if ('shipment' in o) ui.select(o.shipment);
      else {
        ui.setExcSel(o.exception);
        ui.go('exceptions');
      }
    },
  };
  return (
    <section aria-label={`${def.title}, ${label}`} className="min-w-0 rounded-card border border-line bg-raise shadow-rest">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-panel px-5 py-2 text-small text-muted">
        <span className="font-medium text-ink">{label}</span>
        <span className="text-amber">Practice data</span>
        <button type="button" aria-expanded={sees} className="font-medium text-ai hover:underline" onClick={() => setSees(!sees)}>
          What it may see
        </button>
        <span role="status" className="ml-auto text-ok">
          {did}
        </span>
      </div>
      {sees && (
        <div className="border-b border-line px-5 py-3">
          <Sees def={def} />
        </div>
      )}
      {!run ? (
        <Waiting className="p-5">Running…</Waiting>
      ) : run.ok ? (
        <AppScreen screen={run.screen} h={h} />
      ) : (
        <div role="alert" className="p-5 text-body">
          <p className="font-medium">This app could not be shown.</p>
          <p className="mt-1 text-muted [overflow-wrap:anywhere]">{run.why}</p>
          <div className="mt-2">
            <Btn kind="line" onClick={() => { setRun(null); setAgain(again + 1); }}>
              Try again
            </Btn>
          </div>
        </div>
      )}
      {asked && (
        <Confirm
          p={asked}
          app={def.title}
          onClose={(d) => {
            setAsked(null);
            setDid(d);
            if (d) setAgain((n) => n + 1);
          }}
        />
      )}
    </section>
  );
}

function Sees({ def }: { def: Pick<AppDef, 'reads' | 'client'> }) {
  const t = seesText(def, clientName);
  return (
    <div className="grid gap-4 text-body sm:grid-cols-2">
      <div>
        <div className="font-medium">It may see</div>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">
          {t.sees.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </div>
      <div>
        <div className="font-medium">It cannot see</div>
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted">
          {t.not.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
        <p className="mt-2 text-small text-muted">It changes nothing by itself. A button only proposes, and a person confirms. Clients never see an app.</p>
      </div>
    </div>
  );
}

type Writer = (e: AppEvent) => Promise<void>;

/** Before anything is added: what it may see, how it looks on today's data, and one button. */
function Look({ def, app, starter, onBack, write }: { def: AppDef; app?: AppState; starter?: string; onBack: (id?: string) => void; write: Writer }) {
  const k = useKernel();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const more = newReads(app?.live?.def, def, clientName);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const versionId = versionIdOf(def);
      if (app?.versions.some((v) => v.id === versionId)) throw new Error('This is the same as a version the app already has.');
      const appId = app?.id ?? appIdOf(def, Date.now());
      await write({ type: 'APP_VERSION_ADDED', appId, versionId, def, ...(starter ? { starter } : {}) });
      if (!app) await write({ type: 'APP_VERSION_USED', appId, versionId });
      onBack(appId);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div>
      <PageHead title={def.title} sub={def.about}>
        <Btn onClick={() => onBack(app?.id)}>Back</Btn>
        <Btn kind="solid" busy={busy} disabled={busy || !k.can('APP_VERSION_ADDED')} title={k.can('APP_VERSION_ADDED') ? undefined : 'Only an admin can add an app'} onClick={save}>
          {app ? 'Save as a preview' : 'Add this app'}
        </Btn>
      </PageHead>
      <div className="space-y-4 px-5 py-4">
        {!k.can('APP_VERSION_ADDED') && <p className="text-body text-muted">Only an admin can add an app. You can look at it here.</p>}
        {more.length > 0 && <p className="text-body text-amber">This version may see more than the one in use: {more.join(', ')}.</p>}
        {err && <p className="text-body text-red">{err}</p>}
        <Sees def={def} />
        <Runner def={def} label="How it looks on today’s data" preview />
      </div>
    </div>
  );
}

const BLANK = `function app(data) {
  return [
    { kind: 'figures', items: [{ label: 'Shipments not delivered yet', value: data.shipments.filter(function (s) { return !s.delivered; }).length }] }
  ];
}`;

/** An app written or changed by hand. Writing one from a description is the next step; it goes through the same door. */
function Write({ app, onBack, onLook }: { app?: AppState; onBack: () => void; onLook: (d: AppDef) => void }) {
  const was = (app?.preview ?? app?.live)?.def;
  const [d, setD] = useState<AppDef>(was ?? { title: '', about: '', reads: ['shipments'], code: BLANK });
  const [errs, setErrs] = useState<string[]>([]);
  const set = (x: Partial<AppDef>) => setD({ ...d, ...x });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const bad = defErrors(d);
        setErrs(bad);
        const def = readDef(d);
        if (!bad.length && def) onLook(def);
      }}
    >
      <PageHead title={app ? `Change “${was?.title}”` : 'Write an app'} sub="Plain JavaScript that turns the data into a screen. It runs in a closed box with no network, and draws with the OS’s own parts.">
        <Btn onClick={onBack}>Back</Btn>
        <Btn kind="solid" type="submit">
          Look at it first
        </Btn>
      </PageHead>
      <div className="grid gap-4 px-5 py-4 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <div className="space-y-3 text-body">
          <label className="block">
            <span className="text-small text-muted">Name</span>
            <input className={field} maxLength={60} value={d.title} onChange={(e) => set({ title: e.target.value })} />
          </label>
          <label className="block">
            <span className="text-small text-muted">What it is for</span>
            <input className={field} maxLength={200} value={d.about} onChange={(e) => set({ about: e.target.value })} />
          </label>
          <fieldset>
            <legend className="text-small text-muted">What it may read</legend>
            {(Object.keys(READS) as Read[]).map((r) => (
              <label key={r} className="mt-1 flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={d.reads.includes(r)} onChange={(e) => set({ reads: e.target.checked ? [...d.reads, r] : d.reads.filter((x) => x !== r) })} />
                <span>{READS[r]}</span>
              </label>
            ))}
          </fieldset>
          <label className="block">
            <span className="text-small text-muted">Which clients</span>
            <select className={cx(field, 'h-9')} value={d.client ?? ''} onChange={(e) => set({ client: e.target.value || undefined })}>
              <option value="">All clients</option>
              {CLIENTS.map((c) => (
                <option key={c.id} value={c.id}>
                  Only {c.short}
                </option>
              ))}
            </select>
          </label>
          {errs.length > 0 && (
            <ul role="alert" className="list-disc pl-4 text-red">
              {errs.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          )}
        </div>
        <label className="block min-w-0">
          <span className="text-small text-muted">Code: function app(data)</span>
          <textarea className={cx(field, 'mono h-[460px] whitespace-pre')} spellCheck={false} value={d.code} onChange={(e) => set({ code: e.target.value })} />
        </label>
      </div>
    </form>
  );
}

function OpenApp({ app, onBack, onChange, write }: { app: AppState; onBack: () => void; onChange: () => void; write: Writer }) {
  const k = useKernel();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const admin = k.can('APP_VERSION_USED');
  const { live, preview } = app;
  const act = (name: string, e: AppEvent, then?: () => void) => async () => {
    setBusy(name);
    setErr(null);
    try {
      await write(e);
      then?.();
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const top = live ?? preview;
  if (!top) return null;
  const more = preview && live ? newReads(live.def, preview.def, clientName) : [];
  const see = (d: AppDef) => mayOpen(d, k.role);
  return (
    <div>
      <PageHead title={top.def.title} sub={top.def.about}>
        <Btn onClick={onBack}>All apps</Btn>
        {admin && (
          <>
            <Btn kind="line" onClick={onChange}>
              Change it
            </Btn>
            {sure ? (
              <Btn kind="line" className="text-red" busy={busy === 'remove'} disabled={!!busy} onClick={act('remove', { type: 'APP_REMOVED', appId: app.id }, onBack)}>
                Remove for everyone
              </Btn>
            ) : (
              <Btn onClick={() => setSure(true)}>Remove</Btn>
            )}
          </>
        )}
      </PageHead>
      <div className="space-y-4 px-5 py-4">
        {err && <p className="text-body text-red">{err}</p>}
        {preview && admin && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card border border-line bg-panel px-4 py-3 text-body">
            <span className="min-w-0 flex-1">
              Version {preview.n} is a preview. Only admins see it.{more.length > 0 && <span className="text-amber"> It may see more than the one in use: {more.join(', ')}.</span>}
            </span>
            <Btn kind="solid" busy={busy === 'use'} disabled={!!busy} onClick={act('use', { type: 'APP_VERSION_USED', appId: app.id, versionId: preview.id })}>
              Use version {preview.n}
            </Btn>
            <Btn disabled={!!busy} busy={busy === 'drop'} onClick={act('drop', { type: 'APP_REMOVED', appId: app.id, versionId: preview.id })}>
              Set it aside
            </Btn>
          </div>
        )}
        <div className={cx('grid gap-4', preview && live && admin && 'xl:grid-cols-2')}>
          {live &&
            (see(live.def) ? (
              <Runner key={live.id} def={live.def} label={`Version ${live.n}, in use since ${day(app.liveSince ?? live.at)}`} />
            ) : (
              <Empty title="Only an admin can open this app">It reads cost and margin.</Empty>
            ))}
          {preview && admin && see(preview.def) && <Runner key={preview.id} def={preview.def} label={`Version ${preview.n}, a preview`} preview />}
        </div>
      </div>
    </div>
  );
}

type Where = { at: 'list' } | { at: 'open'; id: string } | { at: 'write'; id?: string } | { at: 'look'; def: AppDef; id?: string; starter?: string };

export function YourApps() {
  const k = useKernel();
  const apps = useMemo(() => projectApps(k.events), [k.events]);
  const [where, setWhere] = useState<Where>({ at: 'list' });
  const [pick, setPick] = useState(CLIENTS[0]?.id ?? '');
  const [adding, setAdding] = useState(false);
  const recorded = k.record;
  const write: Writer = useCallback((e) => recorded(e as unknown as { type: string } & Record<string, unknown>, 'apps', `${e.appId}:${'versionId' in e ? e.versionId : ''}:${Date.now()}`), [recorded]);

  if (k.workspace === 'live')
    return (
      <Empty title="Apps run on practice data for now">
        Small apps made for your team open in the sandbox workspace. Switch to it at the top of the page to try them.
      </Empty>
    );
  const find = (id?: string) => apps.find((a) => a.id === id);
  if (where.at === 'open') {
    const a = find(where.id);
    if (a) return <OpenApp key={a.id} app={a} write={write} onBack={() => setWhere({ at: 'list' })} onChange={() => setWhere({ at: 'write', id: a.id })} />;
    return <Waiting className="p-5">Saving…</Waiting>;
  }
  if (where.at === 'write') return <Write app={find(where.id)} onBack={() => setWhere(where.id ? { at: 'open', id: where.id } : { at: 'list' })} onLook={(def) => setWhere({ at: 'look', def, id: where.id })} />;
  if (where.at === 'look') return <Look def={where.def} app={find(where.id)} starter={where.starter} write={write} onBack={(id) => setWhere(id ? { at: 'open', id } : { at: 'list' })} />;

  const shown = apps.filter((a) => a.live || k.can('APP_VERSION_USED'));
  const admin = k.can('APP_VERSION_ADDED');
  const ready = STARTERS.filter((s) => s.oneClient || !apps.some((a) => a.starter === s.id));
  const look = (s: Starter) => setWhere({ at: 'look', starter: s.id, def: starterDef(s, CLIENT[pick]) });
  // the practice orders with gaps always hold one with no incoterm; an imported one may too
  const noGaps = ![...k.orders.values()].some((o) => !o.incoterm) && apps.some((a) => a.starter === 'missing');
  return (
    <div>
      <PageHead
        title={shown.length ? `${shown.length} small app${shown.length === 1 ? '' : 's'} for your team` : 'Small apps for the needs no product covers'}
        sub={
          <Intro
            className=""
            more="An app says what it wants to read and returns a description of a screen. It runs in a closed box with no network, no storage and 3 seconds to finish, and the OS draws the screen. A button can only propose one of a few things, such as acknowledging an exception, and a person confirms it. An admin adds, changes and removes apps, and every version is on record."
          >
            Each one sees only what it says it sees, and changes nothing by itself. <span className="text-amber">They run on simulated practice data.</span>
          </Intro>
        }
      >
        {admin && (
          <Btn kind="line" onClick={() => setWhere({ at: 'write' })}>
            Write an app
          </Btn>
        )}
      </PageHead>
      {shown.length > 0 && (
        <ul aria-label="Your apps" className="grid gap-3 px-5 py-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((a) => {
            const d = (a.live ?? a.preview)!.def;
            return (
              <li key={a.id} className="flex flex-col rounded-card border border-line bg-raise p-4 shadow-rest">
                <h2 className="text-section font-semibold">{d.title}</h2>
                <p className="mt-1 flex-1 text-body text-muted">{d.about}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Btn kind="line" disabled={!mayOpen(d, k.role)} title={mayOpen(d, k.role) ? undefined : 'It reads cost and margin, so only an admin can open it'} onClick={() => setWhere({ at: 'open', id: a.id })}>
                    Open<span className="sr-only"> {d.title}</span>
                  </Btn>
                  {a.preview && admin && <span className="text-small text-amber">{a.live ? 'A new version to look at' : 'Not in use yet'}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {noGaps && k.canSimulate && (
        <div className="flex flex-wrap items-center gap-3 px-5 pb-3 text-body text-muted">
          <span>The orders app has little to find: practice orders come with every detail.</span>
          <Btn
            kind="line"
            busy={adding}
            disabled={adding || !k.canWrite}
            onClick={async () => {
              setAdding(true);
              try {
                await k.createOrders(ordersWithGaps(Date.now(), newBatchSeed(k.orders.size, 7, 0)), 'sim');
              } finally {
                setAdding(false);
              }
            }}
          >
            Add practice orders with gaps
          </Btn>
        </div>
      )}
      {ready.length > 0 && (
        <>
          <SectionHead title="Ready to add" note="Written by hand, run like any other app" />
          <ul className="border-t border-line2">
            {ready.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line2 px-5 py-3">
                <div className="min-w-0 flex-1 basis-[260px]">
                  <div className="text-body font-medium">{s.def.title}</div>
                  <div className="text-small text-muted">{s.def.about}</div>
                </div>
                {s.oneClient && (
                  <select aria-label="Client for this app" className="h-8 rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body" value={pick} onChange={(e) => setPick(e.target.value)}>
                    {CLIENTS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.short}
                      </option>
                    ))}
                  </select>
                )}
                <Btn kind="line" onClick={() => look(s)}>
                  Look at it<span className="sr-only">: {s.def.title}</span>
                </Btn>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
