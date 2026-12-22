// The Executive path's home (#800): the headline measures with their ranges and changes, the decisions waiting
// across processes, and one line per live process with its health. Loaded only when the Executive path is open.
// Every figure is read through kernel/exechome.ts from kernel/metrics.ts and the Processes hub's counts.
import { lazy, Suspense, useMemo } from 'react';
import { useKernel } from '@/kernel/kernel';
import { revenueOfFor } from '@/kernel/teamkind';
import type { ShipmentState } from '@/kernel/types';
import { buildRows, previous, DAY } from '@/kernel/metrics';
import { PROCESSES } from '@/kernel/processes';
import { processStatus, type Health } from '@/kernel/processstatus';
import { projectRecoveries } from '@/kernel/recovery';
import { accuracyPairs, buildHistory, projectDemand } from '@/kernel/demand';
import { EXEC_WINDOW_D, HEALTH_TEXT, decisionsWaiting, demandFigure, headlineMeasures, processLines, recoveredFigure, type HeadlineFigure } from '@/kernel/exechome';
import type { AppId } from '@/kernel/paths';
import { useUi, type Route } from './Shell';
import { openTab } from './paths';
import { findTarget } from './guideTarget';
import { cx } from './bits';
import { useProcessFacts } from './useProcessFacts';
import { ScreenBoundary } from './screens';

// the pulse (#835): range bands and the radial health view arrive after the home itself
const ExecPulse = lazy(() => import('./ExecPulse'));

const HEALTH_CLS: Record<Health, string> = { attention: 'bg-amberbg text-amber', 'in hand': 'bg-okbg text-ok', 'not started': 'bg-sel text-muted', coming: 'bg-sel text-muted' };
const TONE: Record<string, string> = { better: 'text-ok', worse: 'text-red' };

const waitFor = async (spec: string, ms = 3000) => {
  const t = Date.now();
  for (;;) {
    const el = findTarget(spec);
    if (el || Date.now() - t > ms) return el;
    await new Promise((r) => setTimeout(r, 100));
  }
};

export default function ExecHome() {
  const k = useKernel();
  const ui = useUi();
  const sim = k.workspace === 'sandbox';
  const go = (app: AppId, tab?: string) => {
    if (tab) openTab(app, tab);
    ui.go(app as Route);
  };
  const openStage = async (route: string, click?: string[]) => {
    ui.go(route as Route);
    await new Promise((r) => setTimeout(r, 120));
    for (const c of click ?? []) {
      (await waitFor(c))?.click();
      await new Promise((r) => setTimeout(r, 120));
    }
  };

  // headline shipment measures: the same rows every analytics view builds, this window and the one before
  const revenueOf = useMemo(() => revenueOfFor<ShipmentState>(k.teamKind, k.billRow), [k.teamKind, k.billRow]);
  const recoveredOf = useMemo(() => (s: ShipmentState) => k.billRow(s).recoveredInr ?? 0, [k.billRow]);
  const headline = useMemo(() => {
    const ships = k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()];
    const f = { from: k.now - EXEC_WINDOW_D * DAY, to: k.now + 1 };
    const now = buildRows(f, ships, k.exceptions, k.contractFor, k.orders, k.loads, revenueOf, recoveredOf);
    const before = buildRows(previous(f), ships, k.exceptions, k.contractFor, k.orders, k.loads, revenueOf, recoveredOf);
    return headlineMeasures(now, before, { role: k.role, teamKind: k.teamKind });
  }, [k.archived, k.shipments, k.now, k.exceptions, k.contractFor, k.orders, k.loads, revenueOf, recoveredOf, k.role, k.teamKind]);
  const recovered = useMemo(() => recoveredFigure(projectRecoveries(k.events, k.now).cases, k.invoices, k.now, k.role), [k.events, k.now, k.invoices, k.role]);
  const demand = useMemo(() => {
    const st = projectDemand(k.events);
    return demandFigure(accuracyPairs(st, buildHistory(st, 'month', k.now, st.rows.size === 0 ? k.orders.values() : undefined)));
  }, [k.events, k.now, k.orders]);

  // the Processes hub's own counts
  const facts = useProcessFacts();
  const status = useMemo(() => new Map(PROCESSES.filter((d) => d.status === 'live').map((d) => [d.id, processStatus(d, facts)])), [facts]);
  const decisions = useMemo(() => decisionsWaiting(PROCESSES, status), [status]);
  const lines = useMemo(() => processLines(PROCESSES, status), [status]);

  const measured = headline.filter((h) => !h.estimate);
  const estimated = headline.filter((h) => h.estimate);
  const other = [recovered, demand].filter((h): h is HeadlineFigure => !!h);

  return (
    <>
      <ScreenBoundary compact>
        <Suspense fallback={null}>
          <ExecPulse figures={[...measured, ...other, ...estimated]} status={status} simulated={sim} onProcess={() => go('processes')} />
        </Suspense>
      </ScreenBoundary>
      <section aria-label="Headline measures" className="rounded-[5px] border border-line bg-raise p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[14px] font-semibold">Headline measures</h2>
          <button onClick={() => go('analytics', 'dash')} className="text-[12.5px] text-ai hover:underline">
            Open the dashboard
          </button>
        </div>
        <p className="text-[12px] text-muted">Shipments delivered in the last {EXEC_WINDOW_D} days, each with its likely range; a change is called real only when it is more than chance.</p>
        {sim && (
          <p className="mt-1 text-[12px] text-amber" data-testid="exec-simulated">
            Sandbox: these figures are from simulated shipments, not real results.
          </p>
        )}
        <h3 className="mt-2 text-[12.5px] font-semibold">Measured</h3>
        <Tiles items={[...measured, ...other]} />
        {estimated.length > 0 && (
          <>
            <h3 className="mt-3 text-[12.5px] font-semibold">Estimated</h3>
            <p className="text-[12px] text-muted">Worked out from assumed emission factors, never added to a measured figure.</p>
            <Tiles items={estimated} />
          </>
        )}
      </section>

      <section aria-label="Decisions waiting" className="rounded-[5px] border border-line bg-raise p-3">
        <h2 className="text-[14px] font-semibold">Decisions waiting</h2>
        <p className="text-[12px] text-muted">From the Processes hub: each stage where a person must decide, or something is overdue. Each opens where it is decided.</p>
        {decisions.length ? (
          <ul className="mt-1.5 grid gap-1.5 sm:grid-cols-2" data-testid="exec-decisions">
            {decisions.map((d) => (
              <li key={`${d.processId}:${d.stageId}`}>
                <button onClick={() => void openStage(d.route, d.click)} className="flex w-full items-center gap-3 rounded-[4px] border border-line bg-panel px-3 py-2 text-left hover:border-ai">
                  <span className={cx('tnum min-w-[2.5ch] text-[18px] font-semibold', d.overdue ? 'text-red' : '')}>{d.waiting + d.overdue}</span>
                  <span className="text-[13px]">
                    {d.stage}
                    <span className="block text-[11.5px] text-muted">
                      {d.process}
                      {d.waiting ? ` · ${d.waiting} ${d.waiting === 1 ? 'decision' : 'decisions'} waiting` : ''}
                      {d.overdue ? ` · ${d.overdue} overdue` : ''}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-[12.5px] text-ok">No process has a decision waiting right now.</p>
        )}
      </section>

      <section aria-label="Processes at a glance" className="rounded-[5px] border border-line bg-raise p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[14px] font-semibold">Processes at a glance</h2>
          <button onClick={() => go('processes')} className="text-[12.5px] text-ai hover:underline">
            Open Processes
          </button>
        </div>
        <ul className="mt-1 divide-y divide-line2" data-testid="exec-processes">
          {lines.map((l) => (
            <li key={l.id} className="flex flex-wrap items-baseline gap-x-2 py-1 text-[12.5px]">
              <span className="font-medium">{l.title}</span>
              <span className={cx('rounded-[3px] px-1.5 text-[11.5px] font-medium', HEALTH_CLS[l.health])}>{HEALTH_TEXT[l.health]}</span>
              <span className="text-muted">{l.line}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function Tiles({ items }: { items: HeadlineFigure[] }) {
  return (
    <ul className="mt-1 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((h) => (
        <li key={h.id} className="rounded-[4px] border border-line bg-panel p-2" data-testid={`exec-measure-${h.id}`} title={h.definition}>
          <div className="text-[12px] text-muted">
            {h.name}
            {h.internal && <span className="ml-1 text-[11px]">· internal</span>}
            {h.estimate && <span className="ml-1 text-[11px]">· an estimate</span>}
          </div>
          <div className="tnum text-[18px] font-semibold">{h.value}</div>
          <div className="tnum text-[11.5px] text-muted">{h.range}</div>
          <div className="text-[11.5px] text-muted">{h.basis}</div>
          {h.change && <div className={cx('text-[11.5px]', TONE[h.change.verdict] ?? 'text-muted')}>{h.change.text}</div>}
        </li>
      ))}
    </ul>
  );
}
