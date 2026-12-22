// A process's Academy track (#728): the existing lessons that teach it, the learner's progress, and the dated
// certificate once every lesson is complete. Shown on each card of the Processes hub and in the Academy; the
// certificate is the PROCESS_CERTIFIED event, counted by `projectCertificates` (kernel/processes.ts).
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { findLesson, openAttempt } from '@/kernel/academy';
import { certify, projectCertificates, trackProgress, PROCESSES, type Certificates, type ProcessDef } from '@/kernel/processes';
import { useTracks } from './useTracks';
import { useUi } from './Shell';
import { Btn, cx } from './bits';

export const certDay = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Every learner's certificates in this workspace. */
export function useCertificates(): Certificates {
  const k = useKernel();
  return useMemo(() => projectCertificates(k.events, PROCESSES, k.lessons), [k.events, k.lessons]);
}

export function CertificateBadge({ def, at }: { def: ProcessDef; at?: number }) {
  if (!def.track) return null;
  return (
    <div
      className={cx('inline-flex items-center gap-2 rounded-[5px] border px-2.5 py-1.5', at ? 'border-ai bg-aibg' : 'border-dashed border-line text-muted')}
      data-testid={at ? 'certificate' : 'certificate-locked'}
      aria-label={at ? `Certificate earned: ${def.track.certificate}, ${certDay(at)}` : `Certificate not yet earned: ${def.track.certificate}`}
    >
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden className={at ? 'text-ai' : 'text-faint'}>
        <rect x="2.5" y="3" width="15" height="11" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M5.5 6.5h9M5.5 9h6" stroke="currentColor" strokeWidth="1.3" />
        <path d="m12 14 1 4 1.5-1 1.5 1 1-4" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      </svg>
      <div className="text-[12px] leading-tight">
        <div className="font-semibold">{def.track.certificate}</div>
        <div className="text-muted">{at ? `Certificate earned ${certDay(at)}` : 'Complete every lesson of the track'}</div>
      </div>
    </div>
  );
}

export function ProcessTrack({ def, certs }: { def: ProcessDef; certs: Certificates }) {
  const k = useKernel();
  const ui = useUi();
  const tracks = useTracks();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!def.track) return null;
  const st = trackProgress(def, k.lessons, k.me);
  const cert = certs.get(k.me)?.get(def.id);
  const mine = k.lessons.get(k.me);
  const take = async () => {
    const r = certify(def, k.lessons, k.me);
    if (!r.ok) return setErr(r.reason);
    setBusy(true);
    setErr(null);
    try {
      await k.record(r.e, 'lesson', r.key);
    } catch (e) {
      setErr(String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label={`Track: ${def.title}`} className="rounded-[4px] border border-line2 bg-panel px-2.5 py-2">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h4 className="text-[12.5px] font-semibold">Learn it: {def.title}</h4>
        <span className="tnum text-[12px] text-muted">
          {st.done.length} of {st.of} lessons done
        </span>
      </div>
      <ol className="mt-1 space-y-1">
        {def.track.lessons.map((id, i) => {
          const found = findLesson(tracks, id);
          const r = mine?.get(id);
          const open = openAttempt(k.lessons, k.me, id);
          return (
            <li key={id} className="flex flex-wrap items-center gap-2 text-[12.5px]" aria-label={`Track lesson: ${found?.lesson.title ?? id}`}>
              <span className={cx('flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold', r?.completed ? 'bg-okbg text-ok' : 'bg-sel text-muted')} aria-hidden>
                {r?.completed ? '✓' : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                {found?.lesson.title ?? id}
                {found && <span className="text-muted"> · {found.track.title} · about {found.lesson.minutes} min</span>}
              </span>
              <Btn kind={r?.completed ? 'line' : 'solid'} onClick={() => ui.openLesson(id)} disabled={!k.canSimulate || !found}>
                {open ? 'Continue' : r?.completed ? 'Do it again' : 'Start'}
              </Btn>
            </li>
          );
        })}
      </ol>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <CertificateBadge def={def} at={cert?.at} />
        {!cert && st.complete && (
          <Btn kind="solid" onClick={() => void take()} disabled={busy || !k.canWrite}>
            Take the certificate
          </Btn>
        )}
        {!k.canSimulate && <span className="text-[12px] text-muted">Lessons run in the sandbox: switch to it to practise.</span>}
      </div>
      {err && (
        <p role="alert" className="mt-1 text-[12px] text-red">
          {err}
        </p>
      )}
    </section>
  );
}
