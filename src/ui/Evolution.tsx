import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { useEvolution } from '@/kernel/evolutioncontext';
import type { ViewSpec } from '@/kernel/evolution';
import { lift, BASE_MARGIN, MAX_FINAL_CHECKS, type ModuleDef, type ModuleKind, gated, type GatedKind, provenReal, type ModuleState } from '@/kernel/evolve';
import { Btn, cx, Intro, PageHead, rowOpen, Waiting } from './bits';
import { EvoImpact } from './EvoImpact';
import { EvoShadow, LiveChecks } from './EvoShadow';
import { EvoOverview } from './EvoOverview';
import { EvoWeak } from './EvoWeak';
import { TabNav, usePathTabs } from './paths';
import { awaiting, needReal } from '@/kernel/evooverview';
import { waiting } from '@/kernel/evoshadow';
import { rel } from './format';

const KIND_LABEL: Record<ModuleKind, string> = { eta: 'ETA predictor', rule: 'Early-warning rule', customs: 'Customs clearance predictor', mapper: 'File importer', view: 'Analytics view' };
const STATUS_TONE: Record<ModuleState['status'], string> = {
  active: 'bg-okbg text-ok',
  proposed: 'bg-aibg text-ai',
  retired: 'bg-hover text-muted',
  rejected: 'bg-hover text-muted',
  rolled_back: 'bg-redbg text-red',
};
const STATUS_LABEL: Record<ModuleState['status'], string> = { active: 'Live', proposed: 'Proposed', retired: 'Superseded', rejected: 'Rejected', rolled_back: 'Rolled back' };
const pct = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`;

type Tab = 'overview' | 'versions' | 'data' | 'strategy';
const TABS: [Tab, string][] = [
  ['overview', 'Overview'],
  ['versions', 'Versions'],
  ['data', 'Test data'],
  ['strategy', 'Strategy'],
];

export function Evolution() {
  const k = useKernel();
  const [tab, setTab] = useState<Tab>('overview');
  const [sel, setSel] = useState<string | null>(null);
  const split = usePathTabs('evolution', TABS.map(([t]) => t), tab, setTab);
  const label = (t: Tab) => TABS.find((x) => x[0] === t)![1];
  const [jump, setJump] = useState(false); // opened to look at one version: go to it, past the controls
  const review = (id?: string) => {
    if (id) setSel(id);
    setJump(!!id);
    setTab('versions');
  };
  return (
    <div className="flex h-full flex-col xl:flex-row">
      <TabNav app="evolution" name="Evolution views" front={split.front} more={split.more} open={tab} label={label} onTab={(t) => (setJump(false), setTab(t))} />
      <div className="scroll-y min-h-0 min-w-0 flex-1">
        {tab === 'overview' && <EvoOverview onReview={review} onData={() => setTab('data')} />}
        {tab === 'versions' && <Versions sel={sel ?? awaiting(k.evo)[0]?.id ?? needReal(k.evo)[0]?.id ?? null} setSel={setSel} jump={jump} />}
        {tab === 'data' && <TrainingData />}
        {tab === 'strategy' && (
          <>
            <StrategyPanel />
            <Frozen />
          </>
        )}
      </div>
    </div>
  );
}

function Versions({ sel, setSel, jump }: { sel: string | null; setSel: (id: string) => void; jump: boolean }) {
  const detail = useRef<HTMLElement>(null);
  useEffect(() => {
    if (jump) detail.current?.scrollIntoView({ block: 'start' });
  }, [jump]);
  const k = useKernel();
  const ev = useEvolution();
  const evo = k.evo;
  const [kindF, setKindF] = useState<ModuleKind | ''>('');
  const mods = useMemo(() => [...evo.modules.values()].filter((m) => !kindF || m.kind === kindF).sort((a, b) => (b.status === 'active' ? 1 : 0) - (a.status === 'active' ? 1 : 0) || b.proposedAt - a.proposedAt), [evo.modules, kindF]);
  const cur = sel ? evo.modules.get(sel) : undefined;
  const busy = !!ev.job && !ev.job.label.endsWith('done');
  return (
    <>
      <PageHead title="Versions" sub="Every version of the code the OS has written, how it scored and whether it is live." />
      {/* controls */}
      <div className="grid gap-px border-b border-line bg-line lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
        <section className="space-y-3 bg-bg px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <Btn kind="ai" disabled={busy || !k.canWrite} onClick={() => ev.improve('eta')}>
              Rewrite the ETA predictor
            </Btn>
            <Btn kind="ai" disabled={busy || !k.canWrite} onClick={() => ev.improve('rule')}>
              Rewrite the early-warning rule
            </Btn>
            <Btn kind="ai" disabled={busy || !k.canWrite} onClick={() => ev.improve('customs')}>
              Rewrite customs clearance
            </Btn>
            <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => ev.evolveStrategy(false)} title="Claude rewrites the instructions it uses to improve the code">
              Rewrite the strategy
            </Btn>
            <label className="flex items-center gap-1.5 text-[12.5px] text-muted">
              Competing versions per round
              <select className="h-7 rounded-[4px] border border-line bg-raise px-1.5 text-ink" value={ev.candidates} onChange={(e) => ev.setCandidates(Number(e.target.value))}>
                {[1, 3, 5].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <span className="text-[12px] text-muted">{ev.dataset ? `Bench: ${ev.dataset.label}, ${ev.dataset.eta.length.toLocaleString('en-IN')} journeys` : 'No bench yet'}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Without Claude">
            <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => ev.improve('eta', false, 'search')}>
              Tune the ETA predictor
            </Btn>
            <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => ev.improve('rule', false, 'search')}>
              Tune the early-warning rule
            </Btn>
            <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => ev.improve('customs', false, 'search')}>
              Tune customs clearance
            </Btn>
            <span className="min-w-0 text-[12px] text-muted">Built-in search, no Claude usage. Same checks. Does best with about a year of deliveries.</span>
          </div>
          <label className="flex items-start gap-2.5 rounded-[5px] border border-line bg-panel p-3">
            <input type="checkbox" className="mt-0.5" checked={ev.autonomous} disabled={!k.canWrite} onChange={(e) => ev.setAutonomous(e.target.checked)} />
            <span>
              <span className="font-medium">Autonomous evolution</span>
              <span className="block text-[12.5px] text-muted">
                While this tab is open, the OS rewrites its ETA predictor, early-warning rule and customs clearance predictor in turn, has its competing versions fight it out on the held-out data, ships a winner only if it is better with 95% confidence, watches it on live deliveries, rolls it back if it underperforms, and rewrites its own strategy every 8 attempts. Each round uses your Claude usage; if Claude cannot be reached, the built-in search takes the turn.
              </span>
              {ev.autonomous && (
                <span className="mt-1 flex items-center gap-2 text-[12px]">
                  <span className="tnum text-ai">{ev.cyclesLeft} rounds left this session</span>
                  <select className="h-6 rounded-[4px] border border-line bg-raise px-1 text-[12px]" value={ev.cadenceMin} onChange={(e) => ev.setCadenceMin(Number(e.target.value))} aria-label="Cadence">
                    {[1, 3, 10].map((n) => (
                      <option key={n} value={n}>
                        every {n} min
                      </option>
                    ))}
                  </select>
                  {ev.nextCycleAt && <span className="text-muted">· next {rel(ev.nextCycleAt, Date.now())}</span>}
                  <button className="text-ai underline" onClick={() => ev.addCycles(12)}>
                    +12
                  </button>
                </span>
              )}
            </span>
          </label>
        </section>
        <section className="bg-bg p-4">
          <h3 className="mb-1.5 text-[13px] font-semibold">{ev.job ? ev.job.label : 'Engine log'}</h3>
          {ev.error && <div className="mb-1.5 text-[12.5px] text-red">{ev.error}</div>}
          {ev.job ? (
            <ol className="space-y-1 text-[12.5px]">
              {ev.job.steps.map((s, i) => (
                <li key={i} className="flex gap-2">
                  <span className="tnum text-faint">{i + 1}</span>
                  <span>{s}</span>
                </li>
              ))}
              {busy && <li><Waiting inline tone="ai">Working…</Waiting></li>}
            </ol>
          ) : (
            <ul className="space-y-1 text-[12.5px] text-muted">
              {evo.log
                .slice(-6)
                .reverse()
                .map((e) => (
                  <li key={e.id}>
                    {logLine(e, evo.modules)} <span className="text-faint">· {rel(e.recordedAt, Date.now())}</span>
                  </li>
                ))}
              {!evo.log.length && <li>Nothing yet. The OS is running the code it shipped with.</li>}
            </ul>
          )}
        </section>
      </div>

      {ev.dataset && <EvoWeak />}

      {/* modules + detail */}
      <div className="grid gap-px bg-line xl:grid-cols-[minmax(0,1fr)_minmax(0,560px)]">
        <section className="bg-bg">
          <div className="flex flex-wrap items-center gap-1 border-b border-line px-3 py-2">
            {(['', 'eta', 'rule', 'customs', 'mapper', 'view'] as const).map((x) => (
              <button key={x} onClick={() => setKindF(x)} className={cx('h-6 rounded-[4px] px-2 text-[12px]', kindF === x ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {x ? KIND_LABEL[x] : 'All modules'}
              </button>
            ))}
          </div>
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-[11.5px] text-muted">
                <th className="px-3 py-1.5 font-medium">Module</th>
                <th className="py-1.5 pr-2 font-medium">Author</th>
                <th className="py-1.5 pr-2 font-medium">Score</th>
                <th className="py-1.5 pr-2 font-medium">vs live</th>
                <th className="py-1.5 pr-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {mods.map((m) => (
                <tr key={m.id} {...rowOpen(() => setSel(m.id))} className={cx('cursor-pointer border-t border-line2', sel === m.id ? 'bg-sel' : 'hover:bg-hover')}>
                  <td className="px-3 py-1.5">
                    <div className="font-medium">{m.title}</div>
                    <div className="text-[11.5px] text-muted">
                      {KIND_LABEL[m.kind]} · v{m.version} · {m.proposedAt ? rel(m.proposedAt, Date.now()) : 'shipped'}
                    </div>
                  </td>
                  <td className="py-1.5 pr-2 text-muted">{m.author === 'claude' ? 'Claude' : m.author === 'search' ? 'Built-in search' : m.author === 'system' ? 'Shipped' : 'Human'}</td>
                  <td className="tnum py-1.5 pr-2">{m.metrics && !(m.outdated && m.status === 'active') ? m.metrics.score : m.status === 'active' && gated(m.kind) ? ev.incumbent[m.kind]?.metrics.score ?? '…' : '—'}</td>
                  <td className={cx('tnum py-1.5 pr-2', m.metrics && m.baseline && !m.outdated ? (lift(m.metrics, m.baseline) >= 0 ? 'text-ok' : 'text-red') : 'text-muted')}>{m.metrics && m.baseline && !m.outdated ? pct(lift(m.metrics, m.baseline)) : '—'}</td>
                  <td className="py-1.5 pr-3">
                    <span className={cx('rounded-[3px] px-1.5 py-0.5 text-[11px] font-medium', STATUS_TONE[m.status])}>{STATUS_LABEL[m.status]}</span>
                    {m.outdated && <span className="ml-1 text-[11px] text-muted">earlier test</span>}
                    {m.status === 'proposed' && m.passed && <span className="ml-1 text-[11px] text-ok">passed held-out</span>}
                    {m.status === 'proposed' && m.final && <span className={cx('ml-1 text-[11px]', m.final.passed ? 'text-ok' : 'text-muted')}>{m.final.passed ? '· passed final' : '· failed final'}</span>}
                    {m.status === 'proposed' && m.passed === false && <span className="ml-1 text-[11px] text-muted">failed held-out</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section ref={detail} className="bg-bg">{cur ? <ModuleDetail m={cur} /> : <p className="px-5 py-4 text-body text-muted">Choose a version to see its tests, what it would change and its code.</p>}</section>
      </div>
    </>
  );
}

function TrainingData() {
  const k = useKernel();
  const ev = useEvolution();
  const [cfg, setCfg] = useState(ev.worldCfg);
  const o = cfg.opts;
  const setO = (p: Partial<typeof o>) => setCfg({ ...cfg, opts: { ...o, ...p } });
  const info = ev.worldInfo;
  const sel = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]';
  const sizes: [number, number, string][] = [
    [90, 25, '90 days · ~2,300 shipments'],
    [365, 25, '1 year · ~9,000 shipments'],
    [730, 30, '2 years · ~22,000 shipments'],
  ];
  const sizeKey = `${cfg.days}:${cfg.perDay}`;
  return (
    <>
    <PageHead title="Test data" sub="What new versions are tested on: a simulated world, or your own delivered shipments." />
    <div className="grid gap-px border-b border-line bg-line lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)]">
      <section className="space-y-3 bg-bg px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex max-w-full flex-wrap overflow-hidden rounded-[4px] border border-line" role="group" aria-label="Training data source">
            {(
              [
                ['world', 'Simulated world'],
                ['live', 'Live history'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} onClick={() => ev.setSource(v)} className={cx('h-[26px] px-2.5 text-[12px]', ev.source === v ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
                {l}
              </button>
            ))}
          </div>
          {ev.source === 'live' && (
            <span className="text-[12px] text-muted">
              {ev.liveBench ? `${ev.liveBench.eta.length.toLocaleString('en-IN')} delivered journeys in the shared store` : ev.deliveredN < ev.minDelivered ? `Only ${ev.deliveredN} delivered shipments; needs ${ev.minDelivered}. Use a simulated world.` : 'Replaying…'}
            </span>
          )}
        </div>
        {ev.source === 'world' && (
          <>
            <Intro
              className="text-muted"
              more="It follows the same hidden physics as the live simulator: port congestion that builds and clears, monsoon, Diwali and Chinese New Year, peak season, strikes, storms and customs outages, carriers that differ in reliability and in how honestly they report ETAs, and one carrier that quietly gets worse."
            >
              A whole year (or two) of operations, simulated in your browser. It stays in memory and never touches the shared database.
            </Intro>
            <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
              <select className={sel} value={sizeKey} onChange={(e) => { const [d, p] = e.target.value.split(':').map(Number); setCfg({ ...cfg, days: d, perDay: p }); }} aria-label="World size">
                {sizes.map(([d, p, l]) => (
                  <option key={`${d}:${p}`} value={`${d}:${p}`}>
                    {l}
                  </option>
                ))}
              </select>
              <select className={sel} value={o.volatility} onChange={(e) => setO({ volatility: Number(e.target.value) })} aria-label="Volatility">
                <option value={0.6}>Calm year</option>
                <option value={1}>Normal year</option>
                <option value={1.6}>Chaotic year</option>
              </select>
              <label className="flex items-center gap-1 text-muted">
                Seed
                <input type="number" className={cx(sel, 'w-[86px] text-ink')} value={o.seed} onChange={(e) => setO({ seed: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} />
              </label>
              {(
                [
                  ['monsoon', 'Monsoon'],
                  ['cny', 'Chinese New Year'],
                  ['peak', 'Peak season & Diwali'],
                  ['shocks', 'Strikes, storms, outages'],
                  ['drift', 'Carrier decline'],
                ] as const
              ).map(([key, l]) => (
                <label key={key} className="flex items-center gap-1">
                  <input type="checkbox" checked={o[key]} onChange={(e) => setO({ [key]: e.target.checked })} />
                  {l}
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Btn busy={!!ev.building}
                kind="solid"
                disabled={ev.building}
                onClick={() => {
                  ev.setWorldCfg(cfg);
                  ev.generateWorld(cfg);
                }}
              >
                {ev.building ? 'Simulating…' : info ? 'Generate a new world' : 'Generate the world'}
              </Btn>
              {ev.progress && <span className="text-[12.5px] text-ai">{ev.progress}</span>}
              {!ev.progress && o.seed === 2026 && <span className="text-[12px] text-muted">Seed 2026 is the live world’s own past.</span>}
            </div>
            {info && ev.worldBench && (
              <div className="grid grid-cols-2 gap-3 text-[12.5px] sm:grid-cols-4">
                {(
                  [
                    ['Shipments', info.shipments.toLocaleString('en-IN')],
                    ['Events', info.events.toLocaleString('en-IN')],
                    ['Delivered late', `${info.latePct}%`],
                    ['Built in', `${((info.genMs + ev.worldBench.ms) / 1000).toFixed(1)} s`],
                  ] as const
                ).map(([l, v]) => (
                  <div key={l}>
                    <div className="text-[11.5px] text-muted">{l}</div>
                    <div className="tnum text-[18px] font-semibold">{v}</div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
        {!k.canWrite && <div className="text-[12px] text-muted">Read-only access: you can explore, but only editors can ship code.</div>}
      </section>
      <section className="bg-bg p-4">
        {ev.source === 'world' && info ? (
          <>
            <div className="text-[13px] font-semibold">Late deliveries by week in this world</div>
            <div className="text-[11.5px] text-muted">Share of shipments delivered past the late threshold, %</div>
            {info.weekly.length > 1 && <LineSvg pts={info.weekly} unit="%" fmtN={(v) => String(Math.round(v))} />}
            <div className="mt-2 text-[11.5px] text-muted">{info.shocks.length} shocks hit this world, including</div>
            <ul className="mt-0.5 space-y-0.5 text-[12px]">
              {[...info.shocks]
                .sort((a, b) => b.end - b.start - (a.end - a.start))
                .slice(0, 5)
                .map((x, i) => (
                  <li key={i}>
                    {x.kind} at {x.loc}, {new Date(x.start).toISOString().slice(5, 10)} for {Math.max(1, Math.round((x.end - x.start) / 864e5))} days
                  </li>
                ))}
            </ul>
          </>
        ) : (
          <div className="text-[12.5px] text-muted">
            {ev.source === 'world' ? 'Generate a world to see what its year looked like.' : 'Live history is the shared store’s delivered shipments, replayed as they were known at the time. It is also what promoted code is checked against after it ships.'}
          </div>
        )}
      </section>
    </div>
    </>
  );
}

/** the untouched final set (#88): shown apart from held-out results, because only promotion may use it */
function FinalPanel({ m }: { m: ModuleState }) {
  const k = useKernel();
  const ev = useEvolution();
  const kind = m.kind as GatedKind;
  const open = ev.finalSet(kind);
  const f = m.final;
  const set = f ? k.evo.finalSets.get(f.key) : open;
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  return (
    <div className="rounded-[5px] border border-line" data-testid="final-panel">
      <div className="border-b border-line px-3 py-1.5 text-[11.5px] font-medium text-muted">Final check on untouched deliveries</div>
      {f ? (
        <table className="w-full text-[12.5px]">
          <tbody>
            <tr className="text-left text-[11.5px] text-muted">
              <td className="px-3 py-1.5">Final set ({f.metrics.n} shipments)</td>
              <td className="py-1.5 pr-2">This version</td>
              <td className="py-1.5 pr-3">Live at the time</td>
            </tr>
            <tr className="border-t border-line2">
              <td className="px-3 py-1.5">{f.metrics.label}</td>
              <td className="tnum py-1.5 pr-2 font-semibold">{f.metrics.score}</td>
              <td className="tnum py-1.5 pr-3">{f.baseline.score}</td>
            </tr>
            <tr className="border-t border-line2">
              <td className={cx('px-3 py-1.5', f.passed ? 'text-ok' : 'text-muted')} colSpan={3}>
                {pct(lift(f.metrics, f.baseline))} vs live, {Math.round(f.conf * 100)}% confident; needed {pct(f.margin)} at 95%. {f.passed ? 'Confirmed on data no attempt or strategy rewrite has seen.' : 'Not confirmed, so it cannot go live.'}
              </td>
            </tr>
          </tbody>
        </table>
      ) : (
        <div className="px-3 py-1.5 text-[12.5px] text-muted">{m.passed ? 'Not checked yet. Only a held-out winner is checked, once.' : 'Only versions that pass on held-out data are checked here.'}</div>
      )}
      <div className="border-t border-line px-3 py-1.5 text-[11.5px] text-muted">
        {set
          ? `Set: ${set.n} deliveries from ${day(set.after)} to ${day(set.until)}${set.retired ? `; retired (${set.retired.reason})` : `; ${set.checks.length} of ${MAX_FINAL_CHECKS} checks used`}. The strategy rewriter is never told these results.`
          : 'No final set yet: one is reserved from the newest deliveries the next time an attempt is scored.'}
      </div>
    </div>
  );
}

function ModuleDetail({ m }: { m: ModuleState }) {
  const k = useKernel();
  const ev = useEvolution();
  const finalOk = !!(m.final?.passed && !k.evo.finalSets.get(m.final.key)?.retired);
  // Live runs only what also passed on the team's own deliveries (#908); the kernel holds this, the screen explains it
  const inLive = k.workspace === 'live' && gated(m.kind);
  const realOk = !inLive || provenReal(m, k.evo.finalSets);
  const [testing, setTesting] = useState(false);
  const [tested, setTested] = useState(''); // the version last tested here: its error is shown beside the button
  const [reason, setReason] = useState('');
  const parent = m.parentId ? k.evo.modules.get(m.parentId) : undefined;
  const [viewSpec, setViewSpec] = useState<ViewSpec | null>(null);
  useEffect(() => {
    setViewSpec(null);
    if (m.kind === 'view') ev.runView(m.code).then(setViewSpec, () => setViewSpec(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id]);
  const canGate = k.canWrite;
  const watchN = m.promotedAt && ev.liveBench ? ev.liveBench[m.kind === 'customs' ? 'customs' : 'eta'].filter((i) => i.deliveredAt > m.promotedAt!).length : 0;
  return (
    <div className="space-y-3 p-4">
      <div>
        <div className="flex items-center gap-2">
          <span className={cx('rounded-[3px] px-1.5 py-0.5 text-[11px] font-medium', STATUS_TONE[m.status])}>{STATUS_LABEL[m.status]}</span>
          <span className="text-[12px] text-muted">
            {KIND_LABEL[m.kind]} v{m.version} · {m.author === 'claude' ? `written by Claude under strategy v${m.strategyVersion}` : m.author === 'search' ? 'found by the built-in search, without Claude' : m.author === 'system' ? 'shipped with the OS' : 'written by a person'}
          </span>
        </div>
        <h2 className="mt-1 text-[16px] font-semibold">{m.title}</h2>
        {m.goal && <div className="text-[12.5px] text-muted">Asked for: {m.goal}</div>}
        <p className="mt-1 text-[13px]">{m.rationale}</p>
        {parent && <div className="mt-1 text-[12px] text-muted">Built on “{parent.title}” (v{parent.version})</div>}
        {m.rolledBackReason && <div className="mt-1 text-[12.5px] text-red">Rolled back: {m.rolledBackReason}</div>}
      </div>

      {m.metrics && (
        <div className="rounded-[5px] border border-line">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-[11.5px] text-muted">
                <th className="px-3 py-1.5 font-medium">Held-out test ({m.metrics.n} shipments)</th>
                <th className="py-1.5 pr-2 font-medium">This version</th>
                <th className="py-1.5 pr-3 font-medium">Live at the time</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-line2">
                <td className="px-3 py-1.5">{m.metrics.label}</td>
                <td className="tnum py-1.5 pr-2 font-semibold">{m.metrics.score}</td>
                <td className="tnum py-1.5 pr-3">{m.baseline?.score ?? '—'}</td>
              </tr>
              {Object.entries(m.metrics.detail).map(([key, v]) => (
                <tr key={key} className="border-t border-line2">
                  <td className="px-3 py-1.5 text-muted">{key}</td>
                  <td className="tnum py-1.5 pr-2">{v}</td>
                  <td className="tnum py-1.5 pr-3">{m.baseline?.detail[key] ?? '—'}</td>
                </tr>
              ))}
              <tr className="border-t border-line2">
                <td className="px-3 py-1.5 text-muted">Runtime errors · time</td>
                <td className="tnum py-1.5 pr-2">
                  {m.metrics.errors} · {m.metrics.ms} ms
                </td>
                <td className="tnum py-1.5 pr-3">{m.baseline ? `${m.baseline.errors} · ${m.baseline.ms} ms` : '—'}</td>
              </tr>
            </tbody>
          </table>
          {m.outdated ? (
            <div className="border-t border-line px-3 py-1.5 text-[12.5px] text-amber">
              Scored by an earlier version of the test, which could give away the answer. Not comparable with scores from now on{m.status === 'proposed' ? '; re-test it before relying on it.' : m.status === 'active' ? '; its live check is being taken again.' : '.'}
            </div>
          ) : m.baseline && (
            <div className={cx('border-t border-line px-3 py-1.5 text-[12.5px]', m.passed ? 'text-ok' : 'text-muted')}>
              {pct(lift(m.metrics, m.baseline))} vs live; needed {pct(m.margin ?? 0)}. {m.passed ? 'Passed on held-out data, where attempts are ranked.' : 'Did not pass on held-out data.'}
            </div>
          )}
        </div>
      )}
      {gated(m.kind) && (m.author === 'claude' || m.author === 'search') && <FinalPanel m={m} />}
      {gated(m.kind) && m.status === 'proposed' && <EvoImpact m={m} />}
      {waiting(m) && <EvoShadow m={m} />}
      {m.status === 'active' && m.promotedAt && gated(m.kind) && m.author !== 'system' && (
        <div className="rounded-[5px] border border-line bg-panel px-3 py-2 text-[12.5px]">
          {m.watch ? (
            <>
              First live check: {pct(m.watch.realizedLift)} vs the version before it on {m.watch.n} new deliveries (backtest promised {pct(m.expectedLift ?? 0)}). Verdict: {m.watch.verdict === 'held' ? 'kept' : 'rolled back'}.
              <LiveChecks m={m} />
            </>
          ) : (
            <>
              Promoted {m.promotedAuto ? 'autonomously' : 'by a person'} {rel(m.promotedAt, Date.now())}. Watching: {watchN} of 6 {m.kind === 'customs' ? 'clearances' : 'deliveries'} since promotion needed for the live check.
            </>
          )}
        </div>
      )}
      {viewSpec && (
        <div className="rounded-[5px] border border-line p-3">
          <ViewRender spec={viewSpec} />
        </div>
      )}

      {inLive && m.status === 'proposed' && (
        <p className={cx('text-body', realOk ? 'text-ok' : 'text-muted')} data-testid="real-proof">
          {realOk
            ? 'Passed the held-out test and the final check on your real deliveries, so it can run in Live.'
            : m.real?.final?.passed === false || m.real?.held?.passed === false
              ? 'Did not pass on your real deliveries, so it cannot run in Live.'
              : 'Not yet proven on your real deliveries. Passing on simulated or practice deliveries is not enough to run in Live, and Live keeps the version it has.'}
        </p>
      )}
      {tested === m.id && !testing && ev.error && <p className="text-body text-red" role="status">{ev.error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {m.status === 'proposed' && gated(m.kind) && (
          <>
            <Btn kind="solid" disabled={!canGate || !m.passed || !finalOk || !realOk || !k.can('MODULE_PROMOTED')} onClick={() => ev.promote(m)} title={!realOk ? 'It must also pass on your real deliveries before it can run in Live' : finalOk ? 'Ship this version live' : 'Only versions that pass held-out data and then the untouched final set can go live'}>
              Approve and ship live
            </Btn>
            {inLive && !realOk && m.final?.passed !== false && (
              <Btn
                kind="line"
                disabled={!canGate || testing}
                onClick={() => {
                  setTesting(true);
                  setTested(m.id);
                  void ev.testReal(m).finally(() => setTesting(false));
                }}
              >
                {testing ? 'Testing…' : 'Test on real deliveries'}
              </Btn>
            )}
            {m.passed && !m.final && !(inLive && !realOk) && (
              <Btn kind="line" disabled={!canGate} onClick={() => ev.checkFinal(m)}>
                Check on the final set
              </Btn>
            )}
            <Btn kind="line" disabled={!canGate} onClick={() => ev.evaluate(m)}>
              Re-test on current history
            </Btn>
            <input className="h-7 min-w-0 flex-1 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]" aria-label="Reason" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
            <Btn kind="ghost" disabled={!canGate} onClick={() => ev.reject(m, reason || 'Rejected by reviewer')}>
              Reject
            </Btn>
          </>
        )}
        {m.status === 'active' && m.author !== 'system' && (
          <>
            <input className="h-7 min-w-0 flex-1 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]" aria-label="Reason" placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            <Btn kind="line" disabled={!canGate} onClick={() => (m.kind === 'view' ? ev.unpinView(m) : ev.rollback(m, reason || 'Rolled back by a person'))}>
              {m.kind === 'view' ? 'Unpin' : m.kind === 'mapper' ? 'Retire importer' : 'Roll back to the previous version'}
            </Btn>
          </>
        )}
      </div>

      <div>
        <div className="mb-1 text-[11.5px] text-muted">Source (runs in an isolated worker: no network, no database, time-limited)</div>
        <pre className="mono max-h-[420px] overflow-auto rounded-[5px] border border-line bg-panel p-3 text-[11.5px] leading-[1.55]">{m.code}</pre>
      </div>
    </div>
  );
}

function StrategyPanel() {
  const k = useKernel();
  const ev = useEvolution();
  const evo = k.evo;
  const all = [...evo.strategies.values()].sort((a, b) => b.version - a.version);
  const busy = !!ev.job && !ev.job.label.endsWith('done');
  return (
    <>
    <PageHead title={`Improvement strategy v${evo.strategy.version}`} sub="The instructions the OS follows when it rewrites its code. It rewrites these itself from the results of its attempts, and reverts a strategy that does worse than the one before it." />
    <div className="space-y-3 px-5 py-4">
      <div>
        <pre className="whitespace-pre-wrap rounded-[5px] border border-line bg-panel p-3 text-[12.5px] leading-[1.55]">{evo.strategy.text}</pre>
      </div>
      {all.length > 1 && (
        <div>
          <div className="mb-1 text-[11.5px] text-muted">History</div>
          <ul className="space-y-1.5 text-[12.5px]">
            {all.map((s) => {
              const adopted = evo.strategyHistory.filter((h) => h.version === s.version).pop();
              return (
                <li key={s.version} className="flex items-start gap-2">
                  <span className={cx('tnum shrink-0 font-medium', s.version === evo.strategy.version && 'text-ai')}>v{s.version}</span>
                  <span className="min-w-0 flex-1">
                    {s.rationale || 'Seed strategy'}
                    {adopted && <span className="block text-[11.5px] text-muted">{adopted.reason}</span>}
                  </span>
                  {s.version !== evo.strategy.version && (
                    <button className="shrink-0 text-[12px] text-ai underline disabled:opacity-40" disabled={busy || !k.canWrite} onClick={() => ev.adoptStrategy(s.version, 'Adopted by a person')}>
                      Adopt
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <p className="text-body">
        A new version must win by {(((ev.dataset && ev.dataset.eta.length * 0.4 >= 800 ? 0.01 : BASE_MARGIN) / evo.trust) * 100).toFixed(1)}% at 95% confidence. The bar rises when live versions deliver less than their tests promised.
      </p>
      {evo.watches.length > 0 && (
        <div>
          <div className="mb-1 text-[11.5px] text-muted">Live checks (backtest promise vs what happened)</div>
          <ul className="space-y-1 text-[12.5px]">
            {evo.watches.map((w) => (
              <li key={`${w.moduleId}:${w.at}`}>
                {evo.modules.get(w.moduleId)?.title}: promised {pct(w.expectedLift)}, delivered {pct(w.realizedLift)} on {w.n} {w.live ? 'deliveries' : 'practice deliveries'} · {w.verdict === 'held' ? 'kept' : 'rolled back'}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
    </>
  );
}

function Frozen() {
  return (
    <div className="border-t border-line bg-panel px-5 py-3 text-[12.5px] text-muted">
      <span className="font-medium text-ink">Frozen on purpose. </span>
      The OS cannot rewrite the test bench that scores its code, the sandbox its code runs in, the event log, or the approval gates. Self-written code never touches the database, the network, Gmail or money. It only reads a snapshot of shipment facts and returns a number, a warning, a parsed row or a chart.
    </div>
  );
}

function logLine(e: { type: string } & Record<string, any>, mods: Map<string, ModuleState>): string {
  const t = (id: string) => `“${mods.get(id)?.title ?? id}”`;
  switch (e.type) {
    case 'MODULE_PROPOSED':
      return `Proposed ${KIND_LABEL[e.module.kind as ModuleKind].toLowerCase()} ${t(e.module.id)}`;
    case 'MODULE_PROMOTED':
      return `${e.auto ? 'Autonomously shipped' : 'Shipped'} ${t(e.moduleId)}`;
    case 'MODULE_REJECTED':
      return `Rejected ${t(e.moduleId)}`;
    case 'MODULE_ROLLED_BACK':
      return `${e.auto ? 'Auto-rolled back' : 'Rolled back'} ${t(e.moduleId)}: ${e.reason}`;
    case 'WATCH_CLOSED':
      return `Live check on ${t(e.moduleId)}: ${pct(e.realizedLift)}`;
    case 'FINAL_SET_CHOSEN':
      return `Kept ${e.n.toLocaleString('en-IN')} deliveries untouched for the final check`;
    case 'FINAL_CHECKED':
      return `Final check on ${t(e.moduleId)}: ${e.passed ? 'passed' : 'did not pass'}`;
    case 'LIVE_CHECKED':
      return `Live check on ${t(e.moduleId)}: ${pct(e.lift)} on ${e.n} deliveries, ${e.verdict === 'worse' ? 'worse' : 'holding'}`;
    case 'STRATEGY_PROPOSED':
      return `Drafted strategy v${e.strategy.version}`;
    case 'STRATEGY_ADOPTED':
      return `Adopted strategy v${e.version}`;
    default:
      return e.type;
  }
}

// ---------- generated views (Analytics) ----------
export function GeneratedViews() {
  const k = useKernel();
  const ev = useEvolution();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ module: ModuleDef; spec: ViewSpec } | null>(null);
  const pinned = k.evo.pinnedViews;
  const ask = async () => {
    if (!q.trim()) return;
    setBusy(true);
    setErr(null);
    setDraft(null);
    try {
      setDraft(await ev.draftView(q.trim()));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="scroll-y h-full">
      <PageHead title="Ask for a view the OS doesn’t have" sub="Claude writes the code for a new chart or table, it runs sandboxed on live data, and you pin it if it’s useful. Pinned views re-run on fresh data every time." />
      <div className="space-y-3 border-b border-line px-5 py-4">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            ask();
          }}
        >
          <input className="h-8 min-w-0 flex-1 rounded-[4px] border border-line bg-raise px-2.5 text-[13px]" aria-label="Question for a new view" placeholder="e.g. Which lanes had the most late deliveries this month?" value={q} onChange={(e) => setQ(e.target.value)} maxLength={400} />
          <Btn busy={!!busy} kind="ai" type="submit" disabled={busy || !q.trim()}>
            {busy ? 'Writing code…' : 'Build view'}
          </Btn>
        </form>
        {err && <div className="text-[12.5px] text-red">{err}</div>}
        {draft && (
          <div className="rounded-[5px] border border-ai bg-panel p-3">
            <ViewRender spec={draft.spec} />
            <div className="mt-2 flex items-center gap-2">
              <Btn
                kind="solid"
                disabled={!k.canWrite}
                onClick={async () => {
                  await ev.pinView(draft.module);
                  setDraft(null);
                  setQ('');
                }}
              >
                Pin to Analytics
              </Btn>
              <Btn kind="ghost" onClick={() => setDraft(null)}>
                Discard
              </Btn>
              <span className="text-[12px] text-muted">{draft.module.rationale}</span>
            </div>
          </div>
        )}
      </div>
      <div className="grid gap-px bg-line lg:grid-cols-2">
        {pinned.map((m) => (
          <PinnedView key={m.id} m={m} />
        ))}
        {pinned.length % 2 === 1 && <div className="hidden bg-bg lg:block" />}
        {!pinned.length && <div className="bg-bg p-4 text-[12.5px] text-muted lg:col-span-2">No pinned views yet.</div>}
      </div>
    </div>
  );
}

function PinnedView({ m }: { m: ModuleState }) {
  const k = useKernel();
  const ev = useEvolution();
  const [spec, setSpec] = useState<ViewSpec | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const tick = Math.floor(k.now / 300_000);
  useEffect(() => {
    ev.runView(m.code).then(
      (s) => {
        setSpec(s);
        setErr(null);
      },
      (e) => setErr((e as Error).message),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id, k.shipments.size, k.exceptions.length, k.invoices.length, tick]);
  return (
    <div className="bg-bg p-4">
      <div className="mb-1 flex items-center gap-2 text-[11.5px] text-muted">
        <span className="min-w-0 flex-1 truncate">{m.goal}</span>
        <button className="text-ai underline disabled:opacity-40" disabled={!k.canWrite} onClick={() => ev.unpinView(m)}>
          Unpin
        </button>
      </div>
      {err ? <div className="text-[12.5px] text-red">{err}</div> : spec ? <ViewRender spec={spec} /> : <Waiting>Running…</Waiting>}
    </div>
  );
}

export function ViewRender({ spec }: { spec: ViewSpec }) {
  const fmtN = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString('en-IN', { maximumFractionDigits: 0 }) : String(Math.round(v * 10) / 10));
  return (
    <div>
      <div className="text-[13px] font-semibold">{spec.title}</div>
      {spec.kind === 'stat' && <div className="tnum mt-1 text-[30px] font-semibold leading-none">{spec.value}</div>}
      {spec.kind === 'bar' && spec.bars && (
        <div className="mt-2 space-y-[3px]">
          {(() => {
            const max = Math.max(1e-9, ...spec.bars.map((b) => Math.abs(b.value)));
            return spec.bars.map((b, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,140px)_minmax(0,1fr)_auto] items-center gap-2 text-[12px]" title={`${b.label}: ${fmtN(b.value)}${spec.unit ? ` ${spec.unit}` : ''}`}>
                <span className="truncate text-muted">{b.label}</span>
                <span className="h-[14px]">
                  <span className="block h-full rounded-r-[4px]" style={{ width: `${Math.max(1, (Math.abs(b.value) / max) * 100)}%`, background: 'var(--s1)' }} />
                </span>
                <span className="tnum">
                  {fmtN(b.value)}
                  {spec.unit ? ` ${spec.unit}` : ''}
                </span>
              </div>
            ));
          })()}
        </div>
      )}
      {spec.kind === 'line' && spec.points && spec.points.length > 0 && <LineSvg pts={spec.points} unit={spec.unit} fmtN={fmtN} />}
      {spec.kind === 'table' && spec.columns && spec.rows && (
        <div className="mt-2 max-h-[320px] overflow-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[11.5px] text-muted">
                {spec.columns.map((c, i) => (
                  <th key={i} className="py-1 pr-3 font-medium">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {spec.rows.map((r, i) => (
                <tr key={i} className="border-t border-line2">
                  {r.map((c, j) => (
                    <td key={j} className={cx('py-1 pr-3', typeof c === 'number' && 'tnum')}>
                      {typeof c === 'number' ? fmtN(c) : c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {spec.note && <div className="mt-1.5 text-[11.5px] text-muted">{spec.note}</div>}
    </div>
  );
}

function LineSvg({ pts, unit, fmtN }: { pts: { x: string; y: number }[]; unit?: string; fmtN: (v: number) => string }) {
  const W = 520,
    Hh = 160,
    p = { l: 40, r: 10, t: 8, b: 22 };
  const lo = Math.min(0, ...pts.map((x) => x.y));
  const hi = Math.max(...pts.map((x) => x.y), lo + 1);
  const X = (i: number) => p.l + (pts.length < 2 ? (W - p.l - p.r) / 2 : (i / (pts.length - 1)) * (W - p.l - p.r));
  const Y = (v: number) => p.t + (1 - (v - lo) / (hi - lo)) * (Hh - p.t - p.b);
  const [hv, setHv] = useState<number | null>(null);
  return (
    <svg viewBox={`0 0 ${W} ${Hh}`} className="mt-2 w-full" onMouseLeave={() => setHv(null)} role="img" aria-label="Line chart">
      {[lo, (lo + hi) / 2, hi].map((v, i) => (
        <g key={i}>
          <line x1={p.l} x2={W - p.r} y1={Y(v)} y2={Y(v)} stroke="var(--grid)" />
          <text x={p.l - 6} y={Y(v) + 3} textAnchor="end" fontSize="10" fill="var(--axis)">
            {fmtN(v)}
          </text>
        </g>
      ))}
      <text x={X(0)} y={Hh - 6} fontSize="10" fill="var(--axis)">
        {pts[0].x}
      </text>
      <text x={X(pts.length - 1)} y={Hh - 6} fontSize="10" fill="var(--axis)" textAnchor="end">
        {pts[pts.length - 1].x}
      </text>
      <polyline fill="none" stroke="var(--s1)" strokeWidth="2" points={pts.map((q, i) => `${X(i)},${Y(q.y)}`).join(' ')} />
      {pts.map((_q, i) => (
        <rect key={i} x={X(i) - (W - p.l - p.r) / Math.max(1, pts.length) / 2} y={p.t} width={(W - p.l - p.r) / Math.max(1, pts.length)} height={Hh - p.t - p.b} fill="transparent" onMouseEnter={() => setHv(i)} />
      ))}
      {hv != null && (
        <g pointerEvents="none">
          <line x1={X(hv)} x2={X(hv)} y1={p.t} y2={Hh - p.b} stroke="var(--axis)" strokeDasharray="2 2" />
          <circle cx={X(hv)} cy={Y(pts[hv].y)} r="4" fill="var(--s1)" stroke="var(--panel)" strokeWidth="2" />
          <text x={Math.min(W - 120, X(hv) + 6)} y={p.t + 12} fontSize="11" fill="currentColor">
            {pts[hv].x}: {fmtN(pts[hv].y)}
            {unit ? ` ${unit}` : ''}
          </text>
        </g>
      )}
    </svg>
  );
}
