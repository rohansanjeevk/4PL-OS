// The Academy (#542): tracks of hands-on lessons on simulated data, each learner's progress and badges, a glossary
// of logistics terms in plain words, and, for admins, the team's progress. Lessons run in the lesson bar
// (LessonBar.tsx); everything here is read from the event log (kernel/academy.ts).
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { openAttempt, teamProgress, trackStanding, type Track } from '@/kernel/academy';
import { useTracks } from './useTracks';
import { GLOSSARY } from '@/kernel/glossary';
import { useUi } from './Shell';
import { Btn, cx } from './bits';
import { Terms } from './Terms';
import { orderApps, orderTracks, TOUR_ROLES } from '@/kernel/tourroles';
import { APP_TOURS } from './apptours';
import { StartHere, useTourRole } from './StartHere';
import { orderProcesses, PROCESSES, trackProgress } from '@/kernel/processes';
import { CertificateBadge, certDay, ProcessTrack, useCertificates } from './ProcessTracks';

const mins = (ms: number) => (ms < 60_000 ? 'under 1 min' : `${Math.round(ms / 60_000)} min`);
const day = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function Badge({ track, at }: { track: Track; at?: number }) {
  return (
    <div className={cx('flex items-center gap-2 rounded-[5px] border px-2.5 py-1.5', at ? 'border-ai bg-aibg' : 'border-dashed border-line text-muted')} data-testid={at ? 'badge' : 'badge-locked'} aria-label={at ? `Badge earned: ${track.badge}` : `Badge not yet earned: ${track.badge}`}>
      <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden className={at ? 'text-ai' : 'text-faint'}>
        <circle cx="11" cy="9" r="7" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M7.5 15 6 21l5-2.5L16 21l-1.5-6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        {at && <path d="m8 9 2 2 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
      <div className="text-[12px] leading-tight">
        <div className="font-semibold">{track.badge}</div>
        <div className="text-muted">{at ? `Earned ${day(at)}` : `Finish “${track.title}”`}</div>
      </div>
    </div>
  );
}

export function Academy() {
  const k = useKernel();
  const ui = useUi();
  const [q, setQ] = useState('');
  const mine = k.lessons.get(k.me);
  const TRACKS = useTracks();
  const team = useMemo(() => teamProgress(k.lessons, TRACKS), [k.lessons, TRACKS]);
  const [role, setRole] = useTourRole();
  const tracks = orderTracks(TRACKS, role);
  const appTours = orderApps(APP_TOURS, role);
  const roleLabel = TOUR_ROLES.find((r) => r.id === role)?.label;
  const certs = useCertificates();
  const processes = orderProcesses(PROCESSES, role).filter((p) => p.track);
  const terms = GLOSSARY.filter((t) => !q.trim() || [t.term, ...(t.aka ?? []), t.plain].some((x) => x.toLowerCase().includes(q.trim().toLowerCase())));

  return (
    <div className="scroll-y h-full">
      <div className="mx-auto max-w-[1100px] space-y-5 px-4 py-4">
        <header>
          <h1 className="text-[18px] font-semibold">Academy</h1>
          <p className="mt-0.5 max-w-[95ch] text-[13px] leading-[1.45] text-muted">
            Learn the OS by doing the work. Each lesson starts with why it matters, then asks for a few short steps on a practice case it sets up for you in the sandbox. A step is ticked only when you have really done it. All the data is simulated, so nothing reaches a real client or carrier.
          </p>
          {!k.canSimulate && (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-[4px] border border-line bg-amberbg px-3 py-2 text-[12.5px] text-amber">
              You are in the live workspace. Lessons run in the sandbox.
              <Btn kind="line" onClick={() => (ui.openLesson(null), k.setWorkspace('sandbox'))}>
                Switch to the sandbox
              </Btn>
            </div>
          )}
        </header>

        <div className="space-y-2">
          <StartHere role={role} onPick={(r) => void setRole(r).catch(() => undefined)} />
          <section aria-label="Tours of each app">
            <h2 className="text-[13px] font-semibold">Tours of each app{roleLabel ? `, in order for ${roleLabel.toLowerCase()}` : ''}</h2>
            <p className="text-[12.5px] text-muted">A minute or two each: the guide opens the app, rings each control and says what it is for. Then practise it here.</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {appTours.map((t) => (
                <button key={t.id} type="button" onClick={() => ui.openTour(t.id)} title={t.blurb} aria-label={`Tour of ${t.title}`} className="inline-flex h-7 items-center rounded-[4px] border border-line bg-raise px-2.5 text-[12.5px] font-medium hover:bg-hover">
                  {t.title}
                </button>
              ))}
            </div>
          </section>
        </div>

        <section aria-label="Your badges">
          <h2 className="mb-1.5 text-[13px] font-semibold">Your badges</h2>
          <div className="flex flex-wrap gap-2">
            {tracks.map((t) => (
              <Badge key={t.id} track={t} at={trackStanding(t, mine).badgeAt} />
            ))}
          </div>
        </section>

        <section aria-label="Process tracks" className="space-y-2">
          <h2 className="text-[13px] font-semibold">Process tracks and certificates</h2>
          <p className="text-[12.5px] text-muted">
            Each end-to-end process on the Processes screen has a track made of the lessons that practise it. Complete them all and take the dated certificate.
          </p>
          <div className="flex flex-wrap gap-2" aria-label="Your certificates">
            {processes.map((p) => (
              <CertificateBadge key={p.id} def={p} at={certs.get(k.me)?.get(p.id)?.at} />
            ))}
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            {processes.map((p) => (
              <details key={p.id} className="rounded-[4px] border border-line bg-raise px-2.5 py-1.5 text-[12.5px]">
                <summary className="cursor-pointer font-medium">
                  {p.title} · {trackProgress(p, k.lessons, k.me).done.length} of {p.track!.lessons.length} lessons
                </summary>
                <div className="mt-1.5">
                  <ProcessTrack def={p} certs={certs} />
                </div>
              </details>
            ))}
          </div>
        </section>

        <section aria-label="Tracks" className="space-y-3">
          <h2 className="text-[13px] font-semibold">Tracks</h2>
          {tracks.map((t) => {
            const st = trackStanding(t, mine);
            return (
              <article key={t.id} className="rounded-[5px] border border-line bg-raise" aria-label={`Track: ${t.title}`}>
                <div className="flex flex-wrap items-baseline gap-x-3 border-b border-line px-3 py-2">
                  <h3 className="text-[14px] font-semibold">{t.title}</h3>
                  <span className="tnum text-[12px] text-muted">
                    {st.done} of {st.of} lessons done{st.done ? ` · ${st.minutes < 1 ? 'under 1' : st.minutes} min in all` : ''}
                  </span>
                  {st.badgeAt && <span className="text-[12px] font-medium text-ai">Badge earned</span>}
                  <p className="basis-full text-[12.5px] text-muted">
                    <Terms text={t.blurb} />
                  </p>
                  <div className="mt-1 flex h-1 basis-full gap-1" aria-hidden>
                    {t.lessons.map((l) => (
                      <span key={l.id} className={cx('flex-1 rounded-full', mine?.get(l.id)?.completed ? 'bg-ok' : 'bg-line')} />
                    ))}
                  </div>
                </div>
                <ol>
                  {t.lessons.map((l, i) => {
                    const r = mine?.get(l.id);
                    const open = openAttempt(k.lessons, k.me, l.id);
                    return (
                      <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line2 px-3 py-2 last:border-b-0" aria-label={`Lesson: ${l.title}`}>
                        <span className={cx('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold', r?.completed ? 'bg-okbg text-ok' : 'bg-sel text-muted')} aria-hidden>
                          {r?.completed ? '✓' : i + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="font-medium">{l.title}</div>
                          <div className="text-[12px] text-muted">
                            {l.steps.length} steps · about {l.minutes} min
                            {r?.completed ? ` · done in ${mins(r.completed.ms)} on ${day(r.completed.at)}` : ''}
                            {open ? ` · in progress: ${open.done.size} of ${l.steps.length} steps` : ''}
                          </div>
                        </div>
                        <Btn kind={open || !r ? 'solid' : 'line'} onClick={() => ui.openLesson(l.id)} disabled={!k.canSimulate}>
                          {open ? 'Continue' : r?.completed ? 'Do it again' : 'Start'}
                        </Btn>
                      </li>
                    );
                  })}
                </ol>
              </article>
            );
          })}
          <p className="text-[12px] text-muted">More tracks are on the way. The guided demo’s tours give the quick picture; the lessons here are for doing.</p>
        </section>

        {k.isAdmin && (
          <section aria-label="Team progress">
            <h2 className="mb-1.5 text-[13px] font-semibold">Team progress</h2>
            {team.length === 0 ? (
              <p className="text-[12.5px] text-muted">Nobody has started a lesson in this workspace yet.</p>
            ) : (
              <table className="w-full text-[12.5px]">
                <thead>
                  <tr className="border-b border-line text-left text-[11.5px] text-muted">
                    <th className="py-1 pr-3 font-medium">Person</th>
                    {TRACKS.map((t) => (
                      <th key={t.id} className="py-1 pr-3 font-medium">
                        {t.title}
                      </th>
                    ))}
                    <th className="py-1 pr-3 font-medium">Process certificates</th>
                    <th className="py-1 font-medium">Last active</th>
                  </tr>
                </thead>
                <tbody>
                  {team.map((p) => (
                    <tr key={p.learner} className="border-b border-line2">
                      <td className="py-1 pr-3">{p.learner === k.me ? `${k.nameOf(p.learner)} (you)` : k.nameOf(p.learner)}</td>
                      {p.tracks.map((s, i) => (
                        <td key={TRACKS[i].id} className="tnum py-1 pr-3">
                          {s.done} of {s.of} lessons{s.badgeAt ? ' · badge' : ''}
                        </td>
                      ))}
                      <td className="py-1 pr-3" data-testid="team-certificates">
                        {[...(certs.get(p.learner)?.values() ?? [])].map((c) => `${PROCESSES.find((d) => d.id === c.processId)?.track?.certificate ?? c.processId} (${certDay(c.at)})`).join(', ') || '–'}
                      </td>
                      <td className="tnum py-1 text-muted">{p.lastAt ? day(p.lastAt) : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}

        <section aria-label="Glossary">
          <div className="mb-1.5 flex flex-wrap items-baseline gap-3">
            <h2 className="text-[13px] font-semibold">Glossary</h2>
            <span className="text-[12px] text-muted">Logistics words in plain language. Underlined words in lessons link here.</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a term" aria-label="Find a term" className="ml-auto h-7 w-[220px] rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" />
          </div>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {terms.map((t) => (
              <div key={t.term} className="text-[12.5px] leading-[1.45]">
                <dt className="font-semibold">
                  {t.term}
                  {t.aka?.length ? <span className="font-normal text-muted"> · {t.aka.join(', ')}</span> : null}
                </dt>
                <dd className="text-muted">{t.plain}</dd>
              </div>
            ))}
            {!terms.length && <p className="text-[12.5px] text-muted">No term matches “{q}”.</p>}
          </dl>
        </section>
      </div>
    </div>
  );
}
