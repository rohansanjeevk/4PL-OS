// "From your team" (#543, part B): playbooks published from how experienced colleagues handled cases (#547) shown as
// Academy lessons. The track is built from the log, so it appears once an admin publishes a playbook as a lesson and
// is never a static track. Each lesson has one step: a question on what the playbook says to do first, with the
// whole playbook in the hint, since its steps are done on real cases and cannot be checked here.
import type { Lesson, Track } from '../academy';
import { creditLine, knowHowLessons, optedOut, projectReviews } from '../knowhow';

export const TEAM_TRACK_ID = 'from-your-team';
const clean = (s: string) => s.replace(/\[\[|\]\]/g, '').trim();
const FILLERS = ['Wait for the client to call before doing anything', 'Close the case without a note', 'Ask the carrier to bill it again'];

/** The team's published playbooks as a track, or null when none is published as a lesson. */
export function teamTrack(events: readonly { type: string; actor: string; recordedAt: number }[], nameOf?: (id: string) => string): Track | null {
  const list = knowHowLessons(projectReviews(events));
  if (!list.length) return null;
  const out = optedOut(events);
  const lessons: Lesson[] = list.map((p) => {
    const steps = p.steps.map(clean).filter(Boolean);
    const first = steps[0] ?? clean(p.title);
    const others = [...steps.slice(1), ...FILLERS].filter((x) => x !== first).slice(0, 3);
    const choices = [first, ...others].sort((a, b) => a.length - b.length || a.localeCompare(b));
    return {
      id: p.id,
      title: clean(p.title),
      why: `${clean(p.summary)} ${creditLine(p, out, nameOf)}. Read the playbook in the hint, then answer one question. Next time you meet a case like this, follow it.`,
      minutes: 2,
      steps: [
        {
          id: 'first',
          do: 'What does the playbook say to do first?',
          hint: `The playbook: ${steps.map((s, i) => `${i + 1}. ${s}`).join(' ')}`,
          ask: { choices: () => choices, answer: () => first },
          done: 'Right. The rest follows in order.',
        },
      ],
      wrap: p.simulated ? 'This playbook came from simulated practice history, not real cases.' : 'This playbook came from cases your team really handled.',
    };
  });
  return { id: TEAM_TRACK_ID, title: 'From your team', blurb: 'Playbooks drawn from how experienced colleagues handled real cases, published by an admin.', badge: 'Learns from the best', lessons };
}

/** The static tracks, then the team's own when it has any. */
export function withTeamTrack(tracks: Track[], events: readonly { type: string; actor: string; recordedAt: number }[], nameOf?: (id: string) => string): Track[] {
  const t = teamTrack(events, nameOf);
  return t ? [...tracks, t] : tracks;
}
