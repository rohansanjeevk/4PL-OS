import { RolePanel } from './RolePanel';
import { AlertSettings } from './AlertSettings';
import { FeedKeys } from './FeedKeys';
import { Connectors } from './Connectors';
import { SensorKeys } from './SensorKeys';
import { TeamPeople } from './TeamPeople';
import { TeamPlan } from './TeamPlan';
import { ClientWebhooks } from './ClientWebhooks';
import { useRef, useState } from 'react';
import { HistoryIntegrity } from './Integrity';
import { COPY_NOTE, NEEDS_ACCOUNT } from '@/kernel/keptwhere';
import { inPractice } from '@/kernel/practice';
import { useKernel } from '@/kernel/kernel';
import { Btn, cx, Intro, ModeIcon, PageHead } from './bits';
import { JumpList } from './JumpList';
import { PARTIES, MILESTONE_LABEL, STD_CODE } from '@/kernel/ref';
import { PROFILES } from '@/kernel/sim';
import { RULES } from '@/kernel/rules';
import { SOURCE_MAP, filterSources, type SourceQueue } from '@/kernel/sourcemap';
import { SlaEditor } from './SlaEditor';
import { SensorLimitsEditor } from './Sensors';
import { LatenessEditor } from './LatenessEditor';
import type { MilestoneCode } from '@/kernel/types';
import { rel } from './format';
import { DataSharing, Later, OutsideAgents, PracticeReaders, SecurityPrivacy } from './screens';

const CAP = 25_000;

const SECTIONS = [
  ['sd-sim', 'Simulator'],
  ['sd-history', 'History and storage'],
  ['sd-rules', 'Rules and limits'],
  ['sd-team', 'Team and connections'],
  ['sd-reference', 'Carriers and standards'],
  ['sd-sharing', 'Data sharing'],
  ['sd-security', 'Security and privacy'],
  ['sd-practice', 'Practice readers'],
  ['sd-outside', 'Outside agents'],
  ['sd-sources', 'What feeds the OS'],
] as const;

export function SimData() {
  const k = useKernel();
  const box = useRef<HTMLDivElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [gen, setGen] = useState<number | null>(null);
  const [sourceQueue, setSourceQueue] = useState<SourceQueue>('all');
  const shownSources = filterSources(SOURCE_MAP, sourceQueue);
  const [scale, setScale] = useState<{ n: number; done: number } | null>(null);
  const active = k.list.filter((s) => !s.actualDelivery).length;
  const docCount = new Set([...k.docIndex.values()].flatMap((s) => [...s])).size;
  const topUp = Math.max(0, 100 - active);
  const finished = k.list.filter((s) => s.actualDelivery && s.podUploaded && k.now - s.actualDelivery > 3 * 864e5).length;

  const run = async (f: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg(await f());
    } catch (e) {
      setMsg(`That didn't work: ${(e as { message?: string })?.message ?? String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const h2 = 'text-section font-semibold';
  return (
    // laid out by the width of the pane, not the window, so it holds beside an open shipment drawer (#1170)
    <div className="flex h-full flex-col [container-type:inline-size]">
      <PageHead
        eyebrow="Sim and data"
        title={`${k.list.length.toLocaleString('en-IN')} shipments from ${k.events.length.toLocaleString('en-IN')} events`}
        sub={(k.canSimulate ? 'Simulated shipments. ' : '') + (k.mode === 'shared' ? 'Kept in the shared artifact database, for everyone with access.' : COPY_NOTE)}
      />
      <div className="flex min-h-0 flex-1 flex-col [@container(min-width:1080px)]:flex-row">
      <JumpList name="Sections" sections={SECTIONS} box={box} />
      <div ref={box} className="scroll-y min-h-0 min-w-0 flex-1 [container-type:inline-size]">
      <div id="sd-sim" className="grid gap-px bg-line [&>*]:min-w-0 [@container(min-width:840px)]:grid-cols-2">
        <section className="space-y-3 bg-bg p-5">
          <h2 className={h2}>Simulator</h2>
          {!k.canSimulate && <p className="max-w-[62ch] rounded-[4px] bg-okbg px-3 py-2 text-ok">The simulator is off in the live workspace. Nothing here creates or moves live shipments. Switch to Sandbox at the top right to use it.</p>}
          <Intro className="text-muted" more="Each simulated shipment's future is a pure function of its plan and seed. Any open copy of the OS computes which milestones are now due and writes them with fixed ids, so two people with the page open never create duplicates.">
            Made-up shipments that move by themselves, with delays, customs holds, missed connections, breakdowns and unreported milestones built in.
          </Intro>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={k.autoSim && k.canSimulate} disabled={!k.canSimulate} onChange={(e) => k.setAutoSim(e.target.checked)} className="h-4 w-4 accent-[var(--ink)]" />
              Advance automatically every minute while this page is open
            </label>
          </div>
          <div className="text-[12.5px] text-muted">Last advanced {k.lastTick ? rel(k.lastTick, k.now) : 'not yet in this session'}.</div>
          <div className="flex flex-wrap gap-2">
            <Btn kind="line" disabled={busy || !k.canWrite || !k.canSimulate} onClick={() => run(async () => `${await k.simTick()} new events written.`)}>
              Advance now
            </Btn>
            <Btn
              kind="solid"
              disabled={busy || !k.canWrite || !k.canSimulate || topUp === 0}
              onClick={() =>
                run(async () => {
                  setGen(0);
                  await k.simGenerate(topUp, (d) => setGen(d));
                  setGen(null);
                  return `${topUp} shipments created.`;
                })
              }
            >
              {gen !== null ? `Creating… ${gen}/${topUp}` : topUp ? `Top up to 100 active (+${topUp})` : '100 active shipments'}
            </Btn>
          </div>
          <Btn
            kind="line"
            disabled={busy || !k.canWrite || !k.canSimulate}
            onClick={() =>
              run(async () => {
                setGen(0);
                await k.simGenerate(150, (d) => setGen(d), 60);
                setGen(null);
                return '150 completed shipments added across the past 60 days, for analytics.';
              })
            }
          >
            Backfill 60 days of history (150 shipments)
          </Btn>
          <div role="group" className="flex flex-wrap items-center gap-2 text-[12.5px]" aria-label="Scale test">
            <span className="text-muted">Scale test, 180 days of history:</span>
            {[1000, 5000, 10000].map((n) => (
              <Btn
                key={n}
                kind="line"
                disabled={busy || !k.canWrite || !k.canSimulate}
                onClick={() =>
                  run(async () => {
                    setScale({ n, done: 0 });
                    const t0 = performance.now();
                    await k.simScale(n, 180, (d) => setScale({ n, done: d }));
                    setScale(null);
                    return `${n.toLocaleString('en-IN')} simulated shipments added in ${((performance.now() - t0) / 1000).toFixed(1)} s.`;
                  })
                }
              >
                {scale?.n === n ? `Adding… ${scale.done.toLocaleString('en-IN')}` : `+${n.toLocaleString('en-IN')}`}
              </Btn>
            ))}
            <span className="tnum text-muted" data-testid="perf">
              Last projection: {k.perf.shipments.toLocaleString('en-IN')} shipments from {k.perf.events.toLocaleString('en-IN')} events in {k.perf.projectMs} ms, {k.perf.reused.toLocaleString('en-IN')} delivered ones reused from the snapshot.
            </span>
          </div>
          {msg && <div className="text-[12.5px]">{msg}</div>}
        </section>
        <section className="bg-bg p-5">
          <h2 className={h2}>Simulated lanes</h2>
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-[11.5px] text-muted">
                <th className="py-1 font-medium">Lane profile</th>
                <th className="py-1 font-medium">Legs</th>
                <th className="py-1 text-right font-medium">Shipments</th>
              </tr>
            </thead>
            <tbody>
              {PROFILES.map((p) => (
                <tr key={p.id} className="border-t border-line2">
                  <td className="py-1">{p.label}</td>
                  <td className="py-1">
                    <span className="inline-flex gap-1 text-muted">
                      {p.legs.map((l, i) => (
                        <ModeIcon key={i} m={l.mode} />
                      ))}
                    </span>
                  </td>
                  <td className="tnum py-1 text-right">{k.list.filter((s) => s.plan.sim?.profile === p.id).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <div id="sd-history" className="grid gap-px border-t border-line bg-line [&>*]:min-w-0 [@container(min-width:840px)]:grid-cols-2">
        <HistoryIntegrity />
        <section className="space-y-3 bg-bg p-5">
          <h2 className={h2}>Store</h2>
          <dl className="grid grid-cols-[160px_minmax(0,1fr)] gap-y-1 text-[12.5px]">
            <dt className="text-muted">Where data lives</dt>
            <dd>{k.mode === 'shared' ? 'Shared artifact database (everyone with access)' : COPY_NOTE}</dd>
            {inPractice && (
              <>
                <dt className="text-muted">Needs an account</dt>
                <dd>{NEEDS_ACCOUNT}</dd>
              </>
            )}
            <dt className="text-muted">Events in the log</dt>
            <dd className="tnum">{k.events.length.toLocaleString('en-IN')}</dd>
            <dt className="text-muted">Documents used</dt>
            <dd className="tnum">
              {(docCount + k.list.length * 0).toLocaleString('en-IN')} of {CAP.toLocaleString('en-IN')} (plus one telemetry document per moving truck)
            </dd>
          </dl>
          <div className="h-2 overflow-hidden rounded-[2px] bg-line2" aria-hidden>
            <div className={cx('h-full', docCount / CAP > 0.8 ? 'bg-red' : 'bg-ink/70')} style={{ width: `${Math.min(100, (docCount / CAP) * 100)}%` }} />
          </div>
          <Intro className="text-muted" more="Compaction folds each finished shipment (delivered over 3 days ago, POD in, nothing open) into a single archive document and deletes its event documents. Archived shipments leave the live views but still count in Analytics.">
            The store caps an artifact at 25,000 documents; compacting makes room. Only an admin compacts.
          </Intro>
          <Btn kind="line" disabled={busy || !k.canWrite || !k.isAdmin || !finished} onClick={() => run(async () => `${await k.compact()} shipments archived.`)}>
            Compact {finished} finished shipment{finished === 1 ? '' : 's'}
          </Btn>
        </section>
      </div>

      {/* the edit tables need about 660 px each, so they sit side by side only where two of them fit */}
      <div id="sd-rules" className="grid gap-px border-t border-line bg-line [&>*>*]:max-w-[820px] [&>*]:min-w-0 [@container(min-width:1440px)]:grid-cols-2 [@container(min-width:1440px)]:[&>*>*]:max-w-none">
        <section className="bg-bg p-5">
          <h2 className={h2}>Exception rules</h2>
          <table className="mt-2 w-full text-[12.5px]">
            <tbody>
              {RULES.map((r) => (
                <tr key={r.id} className="border-t border-line2">
                  <td className="mono py-1 pr-3 text-muted">{r.id}</td>
                  <td className="py-1">{r.name}</td>
                  <td className="py-1 text-right text-muted">v{r.version}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <SlaEditor />
        </section>
        <section className="bg-bg p-5 [&>*:first-child>*:first-child]:mt-0">
          <SensorLimitsEditor />
          <LatenessEditor />
        </section>
      </div>
      <div id="sd-team" className="border-t border-line bg-bg">
        <section className="gap-10 px-5 pb-5 [@container(min-width:840px)]:columns-2 [&>*]:!mt-0 [&>*]:break-inside-avoid [&>*]:pt-5">
          <RolePanel />
          <TeamPeople />
          <TeamPlan />
          <ClientWebhooks />
          <AlertSettings />
          <FeedKeys />
          <Connectors />
          <SensorKeys />
        </section>
      </div>
      <div id="sd-reference" className="grid gap-px border-t border-line bg-line [&>*]:min-w-0 [@container(min-width:840px)]:grid-cols-2">
        <section className="bg-bg p-5">
          <h2 className={h2}>Carriers and their data feeds</h2>
          <table className="mt-2 w-full text-[12.5px]">
            <tbody>
              {PARTIES.map((p) => (
                <tr key={p.id} className="border-t border-line2">
                  <td className="py-1 pr-2">
                    <ModeIcon m={p.kind} className="text-muted" />
                  </td>
                  <td className="py-1">{p.name}</td>
                  <td className="mono py-1 text-muted">{p.code}</td>
                  <td className="py-1 text-right text-muted">{p.feed}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </section>
        <section className="bg-bg p-5">
          <h2 className={h2}>Milestones mapped to standards</h2>
          <table className="mt-2 w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-[11.5px] text-muted">
                <th className="py-1 font-medium">Internal</th>
                <th className="py-1 font-medium">Ocean</th>
                <th className="py-1 font-medium">Air</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(MILESTONE_LABEL) as MilestoneCode[]).map((c) => (
                <tr key={c} className="border-t border-line2">
                  <td className="py-1">{MILESTONE_LABEL[c]}</td>
                  <td className="mono py-1 text-muted">{STD_CODE.ocean?.[c] ?? '—'}</td>
                  <td className="mono py-1 text-muted">{STD_CODE.air?.[c] ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <div id="sd-sharing">
        <Later>
          <DataSharing />
        </Later>
      </div>
      <div id="sd-security">
        <Later>
          <SecurityPrivacy />
        </Later>
      </div>
      <div id="sd-practice">
        <Later>
          <PracticeReaders />
        </Later>
      </div>
      <div id="sd-outside">
        <Later>
          <OutsideAgents />
        </Later>
      </div>
      <section id="sd-sources" className="border-t border-line bg-bg p-5">
        <h2 className={h2}>Data sources: what feeds the OS today, and what replaces it in production</h2>
        <p className="mt-1 max-w-[90ch] text-[12.5px] text-muted">Every input arrives through a named seam in the code. Going to production means swapping the provider behind a seam; the apps on top do not change.</p>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {(
            [
              ['attention', 'Needs attention', 'Queue: inputs with no live feed yet'],
              ['simulated', 'Simulated', 'Queue: inputs simulated today'],
              ['manual', 'Manual', 'Queue: inputs entered by hand'],
              ['connected', 'Connected', 'Queue: inputs from a connected feed'],
              ['ai', 'AI', 'Queue: inputs read by AI'],
              ['all', 'All inputs', 'Queue: every input'],
            ] as const
          ).map(([v, label, aria]) => (
            <button key={v} aria-label={aria} aria-pressed={sourceQueue === v} onClick={() => setSourceQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', sourceQueue === v ? 'bg-ink text-raise' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted">
            {shownSources.length} of {SOURCE_MAP.length} shown
          </span>
        </div>
        {shownSources.length === 0 && <p className="mt-2 text-[12.5px] text-muted">No inputs in this queue.</p>}
        <div className="scroll-x mt-2">
          <table className="w-full min-w-[860px] text-[12.5px]">
            <thead>
              <tr className="text-left text-[11.5px] text-muted">
                <th className="py-1 pr-3 font-medium">Input</th>
                <th className="py-1 pr-3 font-medium">Today</th>
                <th className="py-1 pr-3 font-medium">In production</th>
                <th className="py-1 font-medium">Seam in the code</th>
              </tr>
            </thead>
            <tbody>
              {shownSources.map((r) => (
                <tr key={r.area} className="border-t border-line2 align-top">
                  <td className="py-1.5 pr-3">
                    <div className="font-medium">{r.area}</div>
                    <div className="text-[11.5px] text-muted">{r.feeds}</div>
                  </td>
                  <td className="py-1.5 pr-3">
                    <span className={cx('mr-1.5 rounded-[3px] px-1.5 py-0.5 text-[11px] font-medium', r.kind === 'simulated' ? 'bg-amberbg text-amber' : r.kind === 'ai' ? 'bg-aibg text-ai' : r.kind === 'connected' ? 'bg-okbg text-ok' : 'bg-hover text-muted')}>
                      {r.kind === 'simulated' ? 'Simulated' : r.kind === 'ai' ? 'AI' : r.kind === 'connected' ? 'Connected' : 'Manual'}
                    </span>
                    {r.today}
                  </td>
                  <td className="py-1.5 pr-3">{r.production}</td>
                  <td className="mono py-1.5 text-[11.5px] text-muted">{r.seam}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      </div>
      </div>
    </div>
  );
}
