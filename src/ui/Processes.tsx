// The Processes hub (#728): one card per end-to-end process the OS runs. Each card says what the process is, the
// framework it follows and why, its stages as a flow with live status from the events (where this cycle stands,
// what is overdue, what waits on a decision), a link to each stage's screen, its health, and the Academy track
// that teaches it with its certificate. The list is data in kernel/processes.ts; the figures come from
// kernel/processstatus.ts. Planned processes are shown as coming, with their issue, and no status.
import { lazy, Suspense, useMemo, useState, type CSSProperties } from 'react';
import { useKernel } from '@/kernel/kernel';
import { orderProcesses, PROCESSES, trackProgress, type ProcessDef } from '@/kernel/processes';
import { processStatus, type ProcessStatus } from '@/kernel/processstatus';
import { TOUR_ROLES } from '@/kernel/tourroles';
import { useUi, type Route } from './Shell';
import { Chevron, cx, PageHead } from './bits';
import { openTab } from './paths';
import type { AppId } from '@/kernel/paths';
import { Terms } from './Terms';
import { findTarget } from './guideTarget';
import { useTourRole } from './StartHere';
import { ProcessTrack, useCertificates, CertificateBadge } from './ProcessTracks';
import { useProcessFacts } from './useProcessFacts';
import { ScreenBoundary } from './screens';

// the live flow of a process (#835): its drawing code arrives only when someone opens a flow
const ProcessFlow = lazy(() => import('./ProcessFlow'));

const waitFor = async (spec: string, ms = 3000) => {
  const t = Date.now();
  for (;;) {
    const el = findTarget(spec);
    if (el || Date.now() - t > ms) return el;
    await new Promise((r) => setTimeout(r, 100));
  }
};

const HEALTH: Record<ProcessStatus['health'], { label: string; cls: string; dot: string }> = {
  attention: { label: 'Needs a person', cls: 'text-amber', dot: 'bg-amber' },
  'in hand': { label: 'In hand', cls: 'text-ok', dot: 'bg-ok' },
  'not started': { label: 'Not started here', cls: 'text-muted', dot: 'border border-current' },
  coming: { label: 'Coming', cls: 'text-muted', dot: 'border border-current' },
};

const Dot = ({ cls }: { cls: string }) => <i aria-hidden="true" className={cx('h-1.5 w-1.5 shrink-0 rounded-full', cls)} />;

/** A clock for overdue, a person for a decision waiting. The words are read out and shown on hover, and the key at the
 *  top of the page says what each sign means. */
function Sign({ kind, n }: { kind: 'overdue' | 'waiting'; n?: number }) {
  const label = n == null ? undefined : kind === 'overdue' ? `${n} overdue` : `${n} waiting for a decision`;
  return (
    <span className={cx('tnum inline-flex items-center gap-1 whitespace-nowrap text-small font-semibold', kind === 'overdue' ? 'text-red' : 'text-amber')} title={label}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {kind === 'overdue' ? (
          <>
            <circle cx="6" cy="6" r="4.6" />
            <path d="M6 3.4V6l1.7 1.2" />
          </>
        ) : (
          <>
            <circle cx="6" cy="3.7" r="2" />
            <path d="M2.2 10.6c.3-2.2 1.8-3.4 3.8-3.4s3.5 1.2 3.8 3.4" />
          </>
        )}
      </svg>
      {n != null && <span aria-hidden="true">{n.toLocaleString('en-IN')}</span>}
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}

export function Processes() {
  const k = useKernel();
  const ui = useUi();
  const [role] = useTourRole();
  const [show, setShow] = useState<'all' | 'needs' | 'coming'>('all');
  const certs = useCertificates();
  const facts = useProcessFacts();
  const defs = useMemo(() => orderProcesses(PROCESSES, role), [role]);
  const status = useMemo(() => new Map(defs.map((d) => [d.id, processStatus(d, facts)])), [defs, facts]);
  const live = defs.filter((d) => d.status === 'live');
  const needs = live.filter((d) => status.get(d.id)!.health === 'attention').length;
  const coming = defs.length - live.length;
  // the last process needing a person can be dealt with while its filter is on
  const view = (show === 'needs' && !needs) || (show === 'coming' && !coming) ? 'all' : show;
  const shown = defs.filter((d) => view === 'all' || (view === 'coming' ? d.status === 'coming' : status.get(d.id)!.health === 'attention'));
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

  const views: ['all' | 'needs' | 'coming', string, number][] = [
    ['all', 'All', defs.length],
    ['needs', 'Needs a person', needs],
    ['coming', 'Coming', coming],
  ];

  return (
    <div className="scroll-y h-full">
      <PageHead
        title="Processes"
        sub={
          <span className="tnum" data-testid="process-summary">
            {live.length} processes live{coming ? ` · ${coming} coming` : ''} · {needs} needing a person now
            {roleLabel ? ` · in order for ${roleLabel.toLowerCase()}` : ''}
          </span>
        }
      >
        {k.workspace === 'sandbox' && (
          <span className="rounded-label bg-amberbg px-2 py-0.5 text-small text-amber" data-testid="process-simulated">
            Sandbox: simulated data
          </span>
        )}
      </PageHead>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-panel px-5 py-2">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Show processes">
          {views
            .filter(([v, , n]) => v === 'all' || n > 0)
            .map(([v, l, n]) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setShow(v)} className={cx('h-7 rounded-control px-2.5 text-body', view === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {l} <span className={cx('tnum', view === v ? 'opacity-70' : 'text-muted')}>{n}</span>
              </button>
            ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-muted sm:ml-auto" aria-label="Key">
          <span className="inline-flex items-center gap-1.5">
            <Sign kind="overdue" /> Overdue
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Sign kind="waiting" /> Waiting for a decision
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Node on="here" /> Look here first
          </span>
        </div>
      </div>

      <div aria-label="Process cards">
        {shown.map((d) => (
          <Card key={d.id} def={d} st={status.get(d.id)!} openStage={openStage} cert={certs.get(k.me)?.get(d.id)?.at} certs={certs} />
        ))}
      </div>
    </div>
  );
}

/** A stage's place on the line: ticked when done this cycle, ringed where to look first, solid when it holds work,
 *  hollow when empty, dashed when it is still to be built. */
function Node({ on }: { on: 'done' | 'here' | 'busy' | 'empty' | 'coming' }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" className={cx('shrink-0', on === 'done' ? 'text-ok' : on === 'here' ? 'text-ai' : on === 'busy' ? 'text-ink' : 'text-faint')}>
      {on === 'done' && (
        <>
          <circle cx="8" cy="8" r="6.5" fill="currentColor" />
          <path d="m5.2 8.2 2 2 3.6-4" stroke="var(--bg)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {on === 'here' && (
        <>
          <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="8" cy="8" r="3.5" fill="currentColor" />
        </>
      )}
      {on === 'busy' && <circle cx="8" cy="8" r="4" fill="currentColor" />}
      {on === 'empty' && <circle cx="8" cy="8" r="3.5" stroke="currentColor" strokeWidth="1.3" />}
      {on === 'coming' && <circle cx="8" cy="8" r="3.5" stroke="currentColor" strokeWidth="1.3" strokeDasharray="2 2" />}
    </svg>
  );
}

function Card({ def, st, openStage, cert, certs }: { def: ProcessDef; st: ProcessStatus; openStage: (route: string, click?: string[], tab?: string) => void; cert?: number; certs: ReturnType<typeof useCertificates> }) {
  const k = useKernel();
  const [learn, setLearn] = useState(false);
  const [about, setAbout] = useState(false);
  const [flow, setFlow] = useState(false);
  const h = HEALTH[st.health];
  const tp = def.track ? trackProgress(def, k.lessons, k.me) : null;
  // the counts on screen say the rest of the line
  const [where] = st.line.split(' · ');
  const quiet = 'inline-flex h-7 items-center gap-1.5 rounded-control px-2 text-small font-medium text-muted hover:bg-hover hover:text-ink';
  return (
    <article className="border-b border-line bg-bg px-5 py-4" aria-label={`Process: ${def.title}`} data-testid={`process-${def.id}`}>
      <div className="grid gap-x-8 gap-y-3 xl:grid-cols-[290px_minmax(0,1fr)]">
        <div className="min-w-0">
          <h2 className="text-section font-semibold">{def.title}</h2>
          {def.short && <p className="mt-0.5 text-body text-muted">{def.short}</p>}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-small">
            <span className={cx('inline-flex items-center gap-1.5 font-medium', h.cls)} data-testid="process-health">
              <Dot cls={h.dot} />
              {h.label}
            </span>
            {def.status === 'coming' && def.issue && <span className="text-muted">#{def.issue}</span>}
            {st.overdue > 0 && <Sign kind="overdue" n={st.overdue} />}
            {st.waiting > 0 && <Sign kind="waiting" n={st.waiting} />}
          </div>
          <div className="-ml-2 mt-1 flex flex-wrap items-center">
            <button type="button" aria-expanded={about} onClick={() => setAbout(!about)} className={quiet}>
              <Chevron open={about} />
              How it works
            </button>
            {def.status === 'live' && (
              <button type="button" aria-expanded={flow} onClick={() => setFlow(!flow)} className={quiet}>
                <Chevron open={flow} />
                See it flow
              </button>
            )}
            {def.track && tp && (
              <button type="button" aria-expanded={learn} aria-label={learn ? undefined : `Learn it (${tp.done.length} of ${tp.of} lesson${tp.of === 1 ? '' : 's'})`} onClick={() => setLearn(!learn)} className={quiet}>
                <Chevron open={learn} />
                {learn ? (
                  'Hide the track'
                ) : (
                  <>
                    Learn it{' '}
                    <span className="tnum font-normal">
                      {tp.done.length}/{tp.of}
                    </span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        <div className="min-w-0">
          <ol className="grid grid-cols-1 gap-y-1 sm:grid-cols-3 sm:gap-y-3 lg:grid-cols-[repeat(var(--n),minmax(0,1fr))]" style={{ '--n': st.stages.length } as CSSProperties} aria-label={`Stages of ${def.title}`}>
            {st.stages.map((s, i) => {
              const sd = def.stages[i];
              const here = st.current === s.id;
              const node = s.coming ? 'coming' : s.done ? 'done' : here ? 'here' : (s.count ?? 0) > 0 ? 'busy' : 'empty';
              return (
                <li key={s.id} className="relative">
                  {i < st.stages.length - 1 && <span aria-hidden="true" className="absolute left-[30px] right-[-2px] top-[15px] hidden h-px bg-line sm:block" />}
                  <button
                    type="button"
                    disabled={!!s.coming}
                    onClick={() => openStage(sd.route, sd.click, sd.tab)}
                    aria-label={s.coming ? `${s.label}: coming, #${s.coming}` : `Open stage: ${s.label}`}
                    title={sd.what || undefined}
                    aria-current={here ? 'step' : undefined}
                    className={cx('relative flex w-full gap-x-2 rounded-control px-1.5 py-[7px] text-left sm:flex-col sm:gap-y-1.5', s.coming ? 'cursor-default text-muted' : 'hover:bg-hover')}
                  >
                    <Node on={node} />
                    <span className="min-w-0">
                      <span className={cx('block text-body leading-tight', here ? 'font-semibold' : 'font-medium')}>{s.label}</span>
                      <StageCount s={s} />
                      {(s.overdue > 0 || s.waiting > 0) && (
                        <span className="mt-1 flex flex-wrap gap-x-2.5">
                          {s.overdue > 0 && <Sign kind="overdue" n={s.overdue} />}
                          {s.waiting > 0 && <Sign kind="waiting" n={s.waiting} />}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="sr-only" data-testid="process-line">
            {where}
          </p>
        </div>
      </div>

      {cert && !learn && (
        <div className="mt-2">
          <CertificateBadge def={def} at={cert} />
        </div>
      )}
      {about && (
        <div className="mt-3 grid gap-x-8 gap-y-3 rounded-card border border-line bg-raise px-4 py-3 text-body md:grid-cols-2">
          <div>
            <h3 className="text-small font-semibold text-muted">What it does</h3>
            <p className="mt-0.5">{def.what}</p>
          </div>
          <div>
            <h3 className="text-small font-semibold text-muted">Framework</h3>
            <p className="mt-0.5">
              <span className="font-medium">{def.framework}.</span> {def.why}
            </p>
            {def.terms?.length ? (
              <p className="mt-1.5 text-small text-muted">
                Terms: <Terms text={def.terms.map((t) => `[[${t}]]`).join(', ')} />
              </p>
            ) : null}
          </div>
        </div>
      )}
      {flow && def.status === 'live' && (
        // the flow brings its own side padding; this keeps its edge on the row's
        <div className="-mx-3 mt-3">
          <ScreenBoundary compact>
            <Suspense fallback={<p className="text-small text-muted">Loading the flow…</p>}>
              <ProcessFlow def={def} st={st} simulated={k.workspace === 'sandbox'} openStage={openStage} />
            </Suspense>
          </ScreenBoundary>
        </div>
      )}
      {learn && def.track && (
        <div className="mt-3">
          <ProcessTrack def={def} certs={certs} />
        </div>
      )}
    </article>
  );
}

/** What sits in a stage: the number first, its unit after. An empty stage stays quiet. */
function StageCount({ s }: { s: ProcessStatus['stages'][number] }) {
  if (s.coming) return <span className="mt-0.5 block text-small">Coming · #{s.coming}</span>;
  if (s.count == null) return <span className="mt-0.5 block text-small text-muted">{s.note ?? (s.done === false ? 'not done yet' : 'open the screen')}</span>;
  return (
    <span className="tnum mt-0.5 block text-small text-muted" title={s.note}>
      <span className={cx(s.count > 0 && 'font-semibold text-ink')}>{s.count.toLocaleString('en-IN')}</span> {s.unit}
    </span>
  );
}
