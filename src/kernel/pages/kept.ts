// Kept pages and their search: independent of the page renderer so the command bar stays light.
import type { KeptPageEvent } from '../views';
import { clean } from '../apps/contract';

export const MAX_QUESTION = 300;

/** A page a person kept: the question and the description, never what it showed. */
export interface KeptPage {
  id: string;
  question: string;
  /** as it was written; `readPage` checks it again each time it is opened */
  page: unknown;
  by: 'claude' | 'rules';
  at: number;
}
/** The pages `me` keeps, newest first. Who kept a page is who wrote the event, so nobody can put one on another's list. */
export function projectPages(events: readonly { type: string; recordedAt: number; actor?: string }[], me: string): KeptPage[] {
  const out = new Map<string, KeptPage>();
  for (const e0 of events) {
    if ((e0.type !== 'PAGE_KEPT' && e0.type !== 'PAGE_REMOVED') || e0.actor !== me) continue;
    const e = e0 as typeof e0 & KeptPageEvent;
    if (typeof e.pageId !== 'string') continue;
    if (e.type === 'PAGE_REMOVED') out.delete(e.pageId);
    else out.set(e.pageId, { id: e.pageId, question: clean(e.question, MAX_QUESTION), page: e.page, by: e.by === 'claude' ? 'claude' : 'rules', at: e.recordedAt });
  }
  return [...out.values()].sort((a, b) => b.at - a.at);
}
/** Search only the caller’s current kept pages, in the workspace whose events were supplied. */
export function filterKeptPages(pages: readonly KeptPage[], query: string): KeptPage[] {
  const q = clean(query, MAX_QUESTION).trim().toLocaleLowerCase();
  return pages.filter((p) => !q || p.question.toLocaleLowerCase().includes(q)).slice(0, 8);
}
export function searchKeptPages(events: readonly { type: string; recordedAt: number; actor?: string }[], me: string, query: string): KeptPage[] {
  return filterKeptPages(projectPages(events, me), query);
}

