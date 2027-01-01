// What is wrong with a set of Academy tracks (#542): the checks the tests run so a new track cannot ship
// broken — duplicate ids, a step with no check or question, and glossary links to terms that do not exist.
// This lives apart from kernel/academy.ts because it reads the whole glossary, which only the Academy and
// lesson screens show; keeping it here keeps the glossary off the try page's first screen (#2123). Nothing in
// the app imports this file.
import { SITUATIONS, txt, type Facts, type Track, type Txt } from './academy';
import { glossaryErrors } from './glossary';

/** What is wrong with a set of tracks: for the tests, so a new track cannot ship broken. */
export function lessonErrors(tracks: Track[]): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  const sample: Facts = new Proxy({}, { get: () => 'x' }) as Facts;
  const texts = (where: string, ...ts: (Txt | undefined)[]) => {
    for (const t of ts) for (const g of glossaryErrors(txt(t, sample))) out.push(`${where}: “${g}” is not in the glossary`);
  };
  const trackIds = new Set<string>();
  for (const t of tracks) {
    if (trackIds.has(t.id)) out.push(`track ${t.id}: id used twice`);
    trackIds.add(t.id);
    if (!t.lessons.length) out.push(`track ${t.id}: no lessons`);
    texts(`track ${t.id}`, t.blurb);
    for (const l of t.lessons) {
      if (ids.has(l.id)) out.push(`lesson ${l.id}: id used twice`);
      ids.add(l.id);
      if (!l.why.trim()) out.push(`lesson ${l.id}: no reason why it matters`);
      if (!l.steps.length) out.push(`lesson ${l.id}: no steps`);
      if (l.situation && !SITUATIONS[l.situation]) out.push(`lesson ${l.id}: practice case ${l.situation} does not exist`);
      texts(`lesson ${l.id}`, l.why, l.wrap);
      const stepIds = new Set<string>();
      for (const s of l.steps) {
        if (stepIds.has(s.id)) out.push(`lesson ${l.id}, step ${s.id}: id used twice`);
        stepIds.add(s.id);
        if (!s.check && !s.ask) out.push(`lesson ${l.id}, step ${s.id}: no check and no question`);
        if (s.check && s.ask) out.push(`lesson ${l.id}, step ${s.id}: both a check and a question`);
        if (!txt(s.hint, sample).trim()) out.push(`lesson ${l.id}, step ${s.id}: no hint`);
        texts(`lesson ${l.id}, step ${s.id}`, s.do, s.hint, s.done);
      }
    }
  }
  return out;
}
