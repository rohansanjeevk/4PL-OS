// Hands-on Ask for a screen lesson (#1671). Each tick is backed by a learner's own page event.
import type { Lesson, LessonCtx, Track } from '../academy';
import { readPage } from '../pages/spec';
import type { KernelEvent } from '../types';

type KeptEvent = Extract<KernelEvent, { type: 'PAGE_KEPT' }>;
const kept = (c: LessonCtx): KeptEvent[] => c.since.filter((e): e is KeptEvent => e.type === 'PAGE_KEPT' && e.actor === c.me && e.recordedAt >= c.startedAt && !!readPage(e.page).page);

export const ASK_SCREEN_LESSON: Lesson = {
  id: 'ask-screen',
  title: 'Ask for a screen',
  why: 'A question can become a page assembled from the OS’s own parts. Figures come from the log with their [[likely range]]; nothing on the page sends a message or approves a decision. Practise in the [[sandbox]].',
  minutes: 3,
  steps: [
    {
      id: 'keep-page',
      do: 'Ask a question as a page, then keep the page.',
      hint: 'Press Ctrl K (⌘K on a Mac), choose Ask the OS, and ask “Why is Kestrel unhappy?”. Choose Page if needed, then press “Keep this page”.',
      show: { target: 'Find a shipment, run a command, or ask a question' },
      check: (c) => kept(c).length > 0,
      done: 'Your [[kept page]] is yours alone and will be filled from the current log when reopened.',
    },
    {
      id: 'remove-page',
      do: 'Find the page you just kept and remove it.',
      hint: 'Close Ask, press Ctrl K (⌘K), type words from your question and choose your kept page. Press “Remove from your pages”.',
      show: { target: 'Find a shipment, run a command, or ask a question' },
      check: (c) => kept(c).some((k) => c.since.some((e) => e.type === 'PAGE_REMOVED' && e.actor === c.me && e.pageId === k.pageId && e.recordedAt >= k.recordedAt)),
      done: 'The page is removed from your list; the underlying records remain.',
    },
  ],
  wrap: 'A [[page block]] names what to show, not a number. Read “[[read as]]” and anything left out, check the ranges, and use the buttons to open the normal screen for a person to decide.',
};
export const ASK_SCREEN_TRACK: Track = { id: 'ask-screen', title: 'Ask for a screen', blurb: 'Turn a question into a page and keep it for yourself.', badge: 'Page maker', lessons: [ASK_SCREEN_LESSON] };
