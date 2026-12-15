import { useState } from 'react';
import { HistoryIntegrity } from './Integrity';
import { useKernel } from '@/kernel/kernel';
import { Btn, cx, ModeIcon } from './bits';
import { PARTIES, MILESTONE_LABEL, STD_CODE, CLIENTS } from '@/kernel/ref';
import { PROFILES } from '@/kernel/sim';
import { RULES } from '@/kernel/rules';
import { SOURCE_MAP } from '@/kernel/sources';
import { CLIENT_PROFILES, MODE_SLA } from '@/kernel/sla';
import type { MilestoneCode, Mode } from '@/kernel/types';
import { rel } from './format';

const CAP = 25_000;

export function SimData() {
  const k = useKernel();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [gen, setGen] = useState<number | null>(null);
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

  const h2 = 'text-[14px] font-semibold';
  return (
    <div className="scroll-y h-full">
      <div className="grid gap-px bg-line lg:grid-cols-2">
        <section className="space-y-3 bg-bg p-5">
          <h2 className={h2}>Simulator</h2>
          {!k.canSimulate && <p className="max-w-[62ch] rounded-[4px] bg-okbg px-3 py-2 text-ok">The simulator is off in the live workspace. Nothing here creates or moves live shipments. Switch to Sandbox at the top right to use it.</p>}
          <p className="max-w-[62ch] text-muted">
            Each simulated shipment's future is a pure function of its plan and seed. Any open copy of the OS computes which milestones are now due and writes them with fixed ids, so two people with the page open never create duplicates. Delays, customs holds, missed connections, breakdowns and unreported milestones are built in.
          </p>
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
          {msg && <div className="text-[12.5px]">{msg}</div>}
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

        <HistoryIntegrity />
        <section className="space-y-3 bg-bg p-5">
          <h2 className={h2}>Store</h2>
          <dl className="grid grid-cols-[160px_minmax(0,1fr)] gap-y-1 text-[12.5px]">
            <dt className="text-muted">Where data lives</dt>
            <dd>{k.mode === 'shared' ? 'Shared artifact database (everyone with access)' : 'This browser only'}</dd>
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
          <p className="max-w-[62ch] text-muted">
            The store caps an artifact at 25,000 documents. Compaction folds each finished shipment (delivered over 3 days ago, POD in, nothing open) into a single archive document and deletes its event documents. Archived shipments leave the live views but still count in Analytics.
          </p>
          <Btn kind="line" disabled={busy || !k.canWrite || !finished} onClick={() => run(async () => `${await k.compact()} shipments archived.`)}>
            Compact {finished} finished shipment{finished === 1 ? '' : 's'}
          </Btn>
        </section>
      </div>

      <div className="grid gap-px border-t border-line bg-line lg:grid-cols-2">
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
          <h2 className={cx(h2, 'mt-5')}>SLA thresholds by mode</h2>
          <p className="mt-0.5 text-[12px] text-muted">Benchmarked defaults, not contract values.</p>
          <table className="mt-2 w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-[11.5px] text-muted">
                <th className="py-1 font-medium">Mode</th>
                <th className="py-1 font-medium">ETA drift</th>
                <th className="py-1 font-medium">Milestone grace</th>
                <th className="py-1 font-medium">Customs</th>
                <th className="py-1 font-medium">Silence</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(MODE_SLA) as Mode[]).map((m) => (
                <tr key={m} className="tnum border-t border-line2">
                  <td className="py-1 capitalize">{m}</td>
                  <td className="py-1">{MODE_SLA[m].etaDriftH}h</td>
                  <td className="py-1">{MODE_SLA[m].milestoneGraceH}h</td>
                  <td className="py-1">{MODE_SLA[m].customsH ? `${MODE_SLA[m].customsH}h` : '—'}</td>
                  <td className="py-1">{MODE_SLA[m].silenceH ? `${MODE_SLA[m].silenceH}h` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h2 className={cx(h2, 'mt-5')}>Exception clocks by client tier</h2>
          <table className="mt-2 w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-[11.5px] text-muted">
                <th className="py-1 font-medium">Tier</th>
                <th className="py-1 font-medium">Ack (crit / high / med / low)</th>
                <th className="py-1 font-medium">Resolve</th>
                <th className="py-1 font-medium">POD</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(CLIENT_PROFILES).map(([n, p]) => (
                <tr key={n} className="tnum border-t border-line2">
                  <td className="py-1 capitalize">
                    {n} <span className="text-faint">({CLIENTS.filter((c) => c.sla === n).map((c) => c.short).join(', ')})</span>
                  </td>
                  <td className="py-1">
                    {p.ackH.critical} / {p.ackH.high} / {p.ackH.medium} / {p.ackH.low}h
                  </td>
                  <td className="py-1">
                    {p.resolveH.critical} / {p.resolveH.high} / {p.resolveH.medium} / {p.resolveH.low}h
                  </td>
                  <td className="py-1">{p.podH}h</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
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
          <h2 className={cx(h2, 'mt-5')}>Milestones mapped to standards</h2>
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
      <section className="border-t border-line bg-bg p-5">
        <h2 className={h2}>Data sources: what feeds the OS today, and what replaces it in production</h2>
        <p className="mt-1 max-w-[90ch] text-[12.5px] text-muted">Every input arrives through a named seam in the code. Going to production means swapping the provider behind a seam; the apps on top do not change.</p>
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
              {SOURCE_MAP.map((r) => (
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
  );
}
