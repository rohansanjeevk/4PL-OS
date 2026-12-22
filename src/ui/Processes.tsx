// The Processes hub (#728): one card per end-to-end process the OS runs. Each card says what the process is, the
// framework it follows and why, its stages as a flow with live status from the events (where this cycle stands,
// what is overdue, what waits on a decision), a link to each stage's screen, its health, and the Academy track
// that teaches it with its certificate. The list is data in kernel/processes.ts; the figures come from
// kernel/processstatus.ts. Planned processes are shown as coming, with their issue, and no status.
import { lazy, Suspense, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { orderProcesses, PROCESSES, trackProgress, type ProcessDef } from '@/kernel/processes';
import { processStatus, type ProcessStatus } from '@/kernel/processstatus';
import { useProcessFacts } from './useProcessFacts';
import { ScreenBoundary } from './screens';

// the live flow of a card (#835): its drawing code arrives only when someone opens a flow
const ProcessFlow = lazy(() => import('./ProcessFlow'));
import { TOUR_ROLES } from '@/kernel/tourroles';
import { useUi, type Route } from './Shell';
import { cx } from './bits';
import { openTab } from './paths';
import type { AppId } from '@/kernel/paths';
import { Terms } from './Terms';
import { findTarget } from './guideTarget';
import { useTourRole } from './StartHere';
import { ProcessTrack, useCertificates, CertificateBadge } from './ProcessTracks';

const waitFor = async (spec: string, ms = 3000) => {
  const t = Date.now();
  for (;;) {
    const el = findTarget(spec);
    if (el || Date.now() - t > ms) return el;
    await new Promise((r) => setTimeout(r, 100));
  }
};

const HEALTH: Record<ProcessStatus['health'], { label: string; cls: string }> = {
  attention: { label: 'Needs a person', cls: 'bg-amberbg text-amber' },
  'in hand': { label: 'In hand', cls: 'bg-okbg text-ok' },
  'not started': { label: 'Not started here', cls: 'bg-sel text-muted' },
  coming: { label: 'Coming', cls: 'bg-sel text-muted' },
};

export function Processes() {
  const k = useKernel();
  const ui = useUi();
  const [role] = useTourRole();
  const [show, setShow] = useState<'all' | 'live' | 'coming'>('all');
  const certs = useCertificates();
  const facts = useProcessFacts();
  const defs = useMemo(() => orderProcesses(PROCESSES, role), [role]);
  const status = useMemo(() => new Map(defs.map((d) => [d.id, processStatus(d, facts)])), [defs, facts]);
  const live = defs.filter((d) => d.status === 'live');
  const needs = live.filter((d) => status.get(d.id)!.health === 'attention').length;
  const shown = defs.filter((d) => show === 'all' || d.status === show);
  const roleLabel = TOUR_ROLES.find((r) => r.id === role)?.label;

  const openStage = async (route: string, click?: string[], tab?: string) => {
    // a tab id opens the tab even where the path in view keeps it behind "More"; the labels then click any sub-tab
    if (tab) openTab(route as AppId, tab);
    ui.go(route as Route);
    await new Promise((r) => setTimeout(r, 120));
    for (const c of click ?? []) {
      (await waitFor(c))?.click();
      await new Promise((r) => setTimeout(r, 120));
    }
  };

  return (
    <div className="scroll-y h-full">
      <div className="mx-auto max-w-[1150px] space-y-4 px-4 py-4">
        <header>
          <h1 className="text-[18px] font-semibold">Processes</h1>
          <p className="mt-0.5 max-w-[100ch] text-[13px] leading-[1.45] text-muted">
            The end-to-end processes the OS runs, each as one flow: what it is, the framework it follows and why, where it stands now, and the screen for each stage. Learn each one in the Academy and take its certificate.
          </p>
          <p className="tnum mt-1 text-[12.5px]" data-testid="process-summary">
            {live.length} processes live{defs.length > live.length ? ` · ${defs.length - live.length} coming` : ''} · {needs} needing a person now
            {roleLabel ? ` · in order for ${roleLabel.toLowerCase()}` : ''}
          </p>
          {k.workspace === 'sandbox' && (
            <p className="mt-2 rounded-[4px] bg-amberbg px-3 py-1.5 text-[12px] text-amber" data-testid="process-simulated">
              Sandbox: the figures on these cards are counted from simulated data.
            </p>
          )}
          {defs.length > live.length && (
          <div className="mt-2 flex h-7 w-fit items-center overflow-hidden rounded-[4px] border border-line text-[12.5px]" role="group" aria-label="Show processes">
            {(['all', 'live', 'coming'] as const).map((s) => (
              <button key={s} type="button" aria-pressed={show === s} onClick={() => setShow(s)} className={cx('h-full px-2.5', show === s ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {s === 'all' ? 'All' : s === 'live' ? 'Live' : 'Coming'}
              </button>
            ))}
          </div>
          )}
        </header>

        <div className="grid gap-3 lg:grid-cols-2" aria-label="Process cards">
          {shown.map((d) => (
            <Card key={d.id} def={d} st={status.get(d.id)!} openStage={openStage} cert={certs.get(k.me)?.get(d.id)?.at} certs={certs} />
          ))}
        </div>
        <p className="text-[12px] text-muted">A planned module adds its card here when it merges, with its stages, live status and Academy track; a planned stage of a live process shows as coming, with its issue.</p>
      </div>
    </div>
  );
}

function Card({ def, st, openStage, cert, certs }: { def: ProcessDef; st: ProcessStatus; openStage: (route: string, click?: string[], tab?: string) => void; cert?: number; certs: ReturnType<typeof useCertificates> }) {
  const k = useKernel();
  const [learn, setLearn] = useState(false);
  const [flow, setFlow] = useState(false);
  const h = HEALTH[st.health];
  const tp = def.track ? trackProgress(def, k.lessons, k.me) : null;
  return (
    <article className="flex flex-col rounded-[5px] border border-line bg-raise" aria-label={`Process: ${def.title}`} data-testid={`process-${def.id}`}>
      <div className="border-b border-line px-3 py-2">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h2 className="text-[14px] font-semibold">{def.title}</h2>
          <span className={cx('rounded-[3px] px-1.5 text-[11.5px] font-medium', h.cls)} data-testid="process-health">
            {h.label}
          </span>
          {def.status === 'coming' && def.issue && <span className="text-[11.5px] text-muted">#{def.issue}</span>}
        </div>
        <p className="mt-1 text-[12.5px] leading-[1.45]">{def.what}</p>
        <p className="mt-1 text-[12.5px] leading-[1.45]">
          <span className="font-medium">Framework: {def.framework}.</span> <span className="text-muted">{def.why}</span>
        </p>
        {def.terms?.length ? (
          <p className="mt-1 text-[12px] text-muted">
            Terms: <Terms text={def.terms.map((t) => `[[${t}]]`).join(', ')} />
          </p>
        ) : null}
      </div>

      <ol className="flex flex-wrap items-stretch gap-1 px-3 py-2" aria-label={`Stages of ${def.title}`}>
        {st.stages.map((s, i) => {
          const sd = def.stages[i];
          const here = st.current === s.id;
          return (
            <li key={s.id} className="flex items-center gap-1">
              {i > 0 && <span className="text-faint" aria-hidden>→</span>}
              <button
                type="button"
                disabled={!!s.coming}
                onClick={() => openStage(sd.route, sd.click, sd.tab)}
                aria-label={s.coming ? `${s.label}: coming, #${s.coming}` : `Open stage: ${s.label}`}
                title={sd.what || undefined}
                aria-current={here ? 'step' : undefined}
                className={cx(
                  'flex min-w-[110px] flex-col rounded-[4px] border px-2 py-1 text-left text-[12px] leading-tight',
                  s.coming ? 'cursor-default border-dashed border-line text-muted' : 'border-line hover:bg-hover',
                  here && 'border-ai bg-aibg',
                )}
              >
                <span className="font-medium">
                  {s.label}
                  {s.done && <span className="text-ok"> ✓</span>}
                </span>
                {s.coming ? (
                  <span className="text-[11.5px]">Coming · #{s.coming}</span>
                ) : (
                  <span className="tnum text-[11.5px] text-muted">
                    {s.count != null ? `${s.count} ${s.unit ?? ''}`.trim() : (s.note ?? (s.done === false ? 'not done yet' : 'open the screen'))}
                    {s.count != null && s.note ? ` · ${s.note}` : ''}
                  </span>
                )}
                {(s.overdue > 0 || s.waiting > 0) && (
                  <span className="tnum text-[11.5px] text-amber">
                    {[s.overdue ? `${s.overdue} overdue` : '', s.waiting ? `${s.waiting} waiting` : ''].filter(Boolean).join(' · ')}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
      {flow && def.status === 'live' && (
        <ScreenBoundary compact>
          <Suspense fallback={<div className="px-3 pb-2 text-[12px] text-muted">Loading the flow…</div>}>
            <ProcessFlow def={def} st={st} simulated={k.workspace === 'sandbox'} openStage={openStage} />
          </Suspense>
        </ScreenBoundary>
      )}
      <p className="px-3 text-[12.5px]" data-testid="process-line">
        {st.line}
      </p>

      <div className="mt-auto flex flex-wrap items-center gap-2 px-3 py-2">
        {def.status === 'live' && (
          <button type="button" aria-expanded={flow} onClick={() => setFlow(!flow)} className="h-7 rounded-[4px] border border-line bg-raise px-2.5 text-[12.5px] font-medium hover:bg-hover">
            {flow ? 'Hide the flow' : 'See it flow'}
          </button>
        )}
        {def.track && tp ? (
          <>
            <button type="button" aria-expanded={learn} onClick={() => setLearn(!learn)} className="h-7 rounded-[4px] border border-line bg-raise px-2.5 text-[12.5px] font-medium hover:bg-hover">
              {learn ? 'Hide the track' : `Learn it (${tp.done.length} of ${tp.of} lesson${tp.of === 1 ? '' : 's'})`}
            </button>
            {cert && <CertificateBadge def={def} at={cert} />}
          </>
        ) : (
          <span className="text-[12px] text-muted">Its Academy track arrives with the module.</span>
        )}
      </div>
      {learn && def.track && (
        <div className="px-3 pb-3">
          <ProcessTrack def={def} certs={certs} />
        </div>
      )}
    </article>
  );
}
