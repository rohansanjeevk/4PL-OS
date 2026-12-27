// How a page is scored against a question of askpagequestions.ts: the right blocks, the filter exactly, and no padding.
import type { AskCase } from './askpagequestions';
import type { PageBlock, PageFilter, PageSpec } from '../../src/kernel/pages/spec';

export type Got = { kind: 'page'; page: PageSpec } | { kind: 'which-client' } | { kind: 'cannot' } | { kind: 'unknown-name'; near: string[] };
export const keyOf = (b: PageBlock): string => (b.kind === 'figure' ? `figure:${b.measure}` : b.kind === 'chart' ? `chart:${b.measure}:${b.by}` : b.kind === 'table' ? `table:${b.of}` : b.kind === 'action' ? `action:${b.open}` : b.kind);
const WHO = ['client', 'mode', 'carrier', 'place'] as const;
/** More parts than this that nobody asked for is a page that hopes to hit something. */
export const MOST_EXTRA = 5;

/** What is wrong with it; empty when it is right. */
export function faults(c: AskCase, g: Got): string[] {
  if (c.cannot) return g.kind === 'cannot' ? [] : [`should say it cannot, gave ${g.kind}`];
  if (c.needs) return g.kind === 'which-client' ? [] : [`should ask which client, gave ${g.kind}`];
  if (c.unknown != null) return g.kind !== 'unknown-name' ? [`should say the name is not on record, gave ${g.kind}`] : c.unknown && !g.near.includes(c.unknown) ? [`offered ${g.near.join(', ') || 'nobody'}`] : [];
  if (g.kind !== 'page') return [`gave ${g.kind}`];
  const out: string[] = [];
  const bs = g.page.blocks;
  const have = new Set(bs.map(keyOf));
  for (const w of c.want!) if (!have.has(w)) out.push(`no ${w}`);
  const extra = bs.filter((b) => !c.want!.includes(keyOf(b))).length;
  if (extra > MOST_EXTRA) out.push(`${extra} parts not asked for`);
  const f: PageFilter = (c.f ?? {}) as PageFilter;
  for (const b of bs) for (const k of WHO) if (b.filter[k] !== f[k]) out.push(`${keyOf(b)}: ${k} ${b.filter[k] ?? 'any'}, not ${f[k] ?? 'any'}`);
  // the state and the period are judged on the headline, or the first part when there is none
  const h = bs.find((b) => b.kind === 'headline') ?? bs[0];
  if (JSON.stringify([...(h.filter.states ?? [])].sort()) !== JSON.stringify([...(f.states ?? [])].sort())) out.push(`states ${h.filter.states?.join('+') ?? 'any'}, not ${f.states?.join('+') ?? 'any'}`);
  if (h.filter.when !== f.when) out.push(`period ${h.filter.when ?? 'none'}, not ${f.when ?? 'none'}`);
  if (JSON.stringify(h.filter.refs ?? []) !== JSON.stringify(f.refs ?? [])) out.push('reference');
  return [...new Set(out)];
}
