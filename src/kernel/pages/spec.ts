// Ask for a screen (#1411): what a page is. A page is a short list of blocks from the fixed list below, and nothing else.
//
//   it holds no figure   a figure block names a measure of metrics.ts and a filter; `fill.ts` works the figure out from the
//                        log each time the page is drawn, so a page kept last month opens with today's data
//   it cannot act        an action block names a screen where a person already approves things, and opens it
//   it is untrusted      Claude may have written it, and a kept one comes from a log others can write to, so `readPage` checks
//                        it every time. A block with anything unknown in it is left out whole and the page says so: leaving out
//                        only the part it does not know (a filter, say) would turn a narrow answer into a wrong, wide one
//
// Why this is not the list of "Your own apps" (#1388, kernel/apps/contract.ts): a part there is a finished value that code in
// the sandbox worked out ({ n: 12 }), and a part here is a request that may never hold one. One type for both would have to
// allow a figure to arrive with its number, which is the one thing `readPage` exists to refuse. What the two do share is how
// text is made safe to show (`clean`).
import { PARTY, CLIENT, LOC } from '../ref';
import { DIMENSION, MEASURE } from '../metrics';
import { parseQuestion, REF_RE, type Parsed, type State } from '../ask';
import type { Mode } from '../types';
import { hash } from '../ids';
import type { KeptPageEvent } from '../views';
import { clean } from '../apps/contract';

/** What a block is about. Every part is optional; what is absent does not limit anything. */
export interface PageFilter {
  client?: string;
  mode?: Mode;
  carrier?: string;
  place?: string;
  refs?: string[];
  states?: State[];
  /** a period in the words `parseQuestion` reads ("last week", "next 3 days"), worked out again each time the page opens */
  when?: string;
}
export type OpenId = 'shipments' | 'exceptions' | 'plans' | 'agents' | 'updates' | 'invoices' | 'clientInvoices' | 'claims' | 'loads' | 'staged';
export type HeadlineAbout = 'shipments' | 'client' | 'decisions' | 'measure';
export type PageBlock =
  | { kind: 'headline'; about: HeadlineAbout; filter: PageFilter; measure?: string; /** names the group at one end of the measure: which carrier, which client */ by?: string; end?: 'best' | 'worst'; /** the other side of a comparison: `filter` against this */ against?: PageFilter }
  | { kind: 'figure'; measure: string; filter: PageFilter }
  | { kind: 'chart'; measure: string; by: string; filter: PageFilter }
  | { kind: 'table'; of: 'shipments' | 'exceptions'; filter: PageFilter }
  | { kind: 'timeline'; filter: PageFilter }
  | { kind: 'map'; filter: PageFilter }
  | { kind: 'decisions'; filter: PageFilter }
  | { kind: 'recovery' | 'declines' | 'changes'; filter: PageFilter }
  | { kind: 'action'; open: OpenId; filter: PageFilter };
export interface PageSpec {
  blocks: PageBlock[];
  /** asked for as something to show a client: no money, no exceptions, nothing to decide (rule 11) */
  clientSafe?: true;
}

export const MAX_BLOCKS = 12;
export const MAX_QUESTION = 300;
export const OPENS: readonly OpenId[] = ['shipments', 'exceptions', 'plans', 'agents', 'updates', 'invoices', 'clientInvoices', 'claims', 'loads', 'staged'];
const STATES: readonly State[] = ['late', 'at_risk', 'customs', 'delivered', 'in_transit', 'planned', 'exceptions'];
const MODES: readonly Mode[] = ['ocean', 'air', 'road'];
const WHEN = /^(today|yesterday|tomorrow|(this|last|next) week|(this|last) month|(last|next) (\d{1,3}) days)$/;
export const isWhen = (x: unknown): x is string => typeof x === 'string' && WHEN.test(x) && Number(/\d+/.exec(x)?.[0] ?? 1) >= 1 && Number(/\d+/.exec(x)?.[0] ?? 1) <= 366;
export const isPast = (when?: string) => !!when && (when === 'yesterday' || when.startsWith('last'));
/** The dimensions a page may group by. */
export const PAGE_DIMS = ['client', 'lane', 'carrier', 'mode', 'origin', 'destination', 'week', 'month'] as const;

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : null);
const known = (book: Record<string, unknown>, x: unknown): x is string => typeof x === 'string' && Object.hasOwn(book, x);

/** The filter, or the reason it cannot be used. */
export function readFilter(x: unknown): PageFilter | string {
  if (x == null) return {};
  const o = obj(x);
  if (!o) return 'its filter could not be read';
  const out: PageFilter = {};
  for (const [k, v] of Object.entries(o)) {
    if (v == null) continue;
    if (k === 'client') {
      if (!known(CLIENT, v)) return 'it names a client that is not on record';
      out.client = v;
    } else if (k === 'carrier') {
      if (!known(PARTY, v)) return 'it names a carrier that is not on record';
      out.carrier = v;
    } else if (k === 'place') {
      if (!known(LOC, v)) return 'it names a place that is not on record';
      out.place = v;
    } else if (k === 'mode') {
      if (!MODES.includes(v as Mode)) return 'it names a mode that is not on record';
      out.mode = v as Mode;
    } else if (k === 'refs') {
      const whole = new RegExp(`^(?:${REF_RE.source})$`, 'i');
      if (!Array.isArray(v) || v.length > 5 || !v.every((r) => typeof r === 'string' && whole.test(r))) return 'it names a reference that is not one';
      if (v.length) out.refs = v.map((r: string) => r.toUpperCase());
    } else if (k === 'states') {
      if (!Array.isArray(v) || !v.every((s) => STATES.includes(s as State))) return 'it asks for a state that does not exist';
      if (v.length) out.states = [...new Set(v as State[])];
    } else if (k === 'when') {
      if (!isWhen(v)) return 'it names a period that could not be read';
      out.when = v;
    } else return `its filter has “${k.slice(0, 20)}”, which is not known`;
  }
  return out;
}

const FIELDS: Record<PageBlock['kind'], readonly string[]> = {
  headline: ['kind', 'about', 'filter', 'measure', 'by', 'end', 'against'],
  figure: ['kind', 'measure', 'filter'],
  chart: ['kind', 'measure', 'by', 'filter'],
  table: ['kind', 'of', 'filter'],
  timeline: ['kind', 'filter'],
  map: ['kind', 'filter'],
  decisions: ['kind', 'filter'],
  recovery: ['kind', 'filter'],
  declines: ['kind', 'filter'],
  changes: ['kind', 'filter'],
  action: ['kind', 'open', 'filter'],
};
const NAME: Record<PageBlock['kind'], string> = { headline: 'A headline', figure: 'A figure', chart: 'A chart', table: 'A table', timeline: 'A timeline', map: 'A map', decisions: 'A list of decisions', recovery: 'Open recovery requests', declines: 'Tender refusals', changes: 'Shipment changes', action: 'A button' };

function readBlock(x: unknown): PageBlock | string {
  const b = obj(x);
  if (!b) return 'A part that could not be read';
  const kind = b.kind as PageBlock['kind'];
  if (typeof kind !== 'string' || !Object.hasOwn(FIELDS, kind)) return `A part of a kind that does not exist (“${String(b.kind).slice(0, 24)}”)`;
  const name = NAME[kind];
  // a figure sent along with its number, or a button with a command, is not trimmed to size: it is not used
  const extra = Object.keys(b).find((k) => !FIELDS[kind].includes(k));
  if (extra) return ['value', 'n', 'number', 'text', 'values', 'rows', 'data'].includes(extra) ? `${name} that came with its own content: only the log may fill it` : `${name} with “${extra.slice(0, 20)}”, which it cannot have`;
  const filter = readFilter(b.filter);
  if (typeof filter === 'string') return `${name}: ${filter}`;
  const measure = b.measure;
  if ((kind === 'figure' || kind === 'chart' || measure != null) && !known(MEASURE, measure)) return `${name}: its measure is not in the catalogue`;
  // the catalogue measures delivered shipments: a figure cannot be of late ones only, or of next week
  if (kind === 'figure' || kind === 'chart' || (kind === 'headline' && b.about === 'measure')) {
    if (filter.states?.some((s) => s !== 'delivered')) return `${name}: a figure counts delivered shipments, so it cannot be only of those ${STATE_WORD[filter.states.find((s) => s !== 'delivered')!]}`;
    if (filter.when && /^(tomorrow|next)/.test(filter.when)) return `${name}: nothing is delivered ${filter.when} yet`;
  }
  if (['recovery', 'declines', 'changes'].includes(kind) && Object.keys(filter).length) return `${name}: this part cannot apply a filter`;
  switch (kind) {
    case 'headline': {
      const about = b.about as HeadlineAbout;
      if (!['shipments', 'client', 'decisions', 'measure'].includes(about)) return `${name} about something that does not exist`;
      if (about === 'client' && !filter.client) return `${name} about a client, with no client named`;
      if (about === 'measure' && !measure) return `${name} about a measure, with none named`;
      if (about !== 'measure') return { kind, about, filter };
      if (b.against != null) {
        const against = readFilter(b.against);
        if (typeof against === 'string') return `${name}: ${against}`;
        if (against.states || JSON.stringify(against) === JSON.stringify(filter)) return `${name}: it compares something with itself`;
        return { kind, about, filter, measure: measure as string, against };
      }
      if (b.by == null) return { kind, about, filter, measure: measure as string };
      if (!(PAGE_DIMS as readonly unknown[]).includes(b.by) || !known(DIMENSION, b.by) || DIMENSION[b.by].ordered) return `${name}: it cannot name one of those`;
      return { kind, about, filter, measure: measure as string, by: b.by, end: b.end === 'best' ? 'best' : 'worst' };
    }
    case 'figure':
      return { kind, measure: measure as string, filter };
    case 'chart':
      if (!(PAGE_DIMS as readonly unknown[]).includes(b.by) || !known(DIMENSION, b.by)) return `${name}: it cannot be grouped that way`;
      return { kind, measure: measure as string, by: b.by, filter };
    case 'table':
      return b.of === 'shipments' || b.of === 'exceptions' ? { kind, of: b.of, filter } : `${name} of something that does not exist`;
    case 'action':
      return OPENS.includes(b.open as OpenId) ? { kind, open: b.open as OpenId, filter } : `${name} for something a page cannot open`;
    default:
      return { kind, filter };
  }
}

/** A page with only what it may have, and what was left out in plain words. Never throws; no usable block gives no page. */
export function readPage(x: unknown): { page: PageSpec | null; dropped: string[] } {
  const o = obj(x);
  const list = Array.isArray(o?.blocks) ? (o!.blocks as unknown[]) : [];
  const dropped: string[] = [];
  const blocks: PageBlock[] = [];
  const seen = new Set<string>();
  for (const b0 of list.slice(0, 40)) {
    const b = readBlock(b0);
    if (typeof b === 'string') {
      dropped.push(b);
      continue;
    }
    const key = JSON.stringify(b);
    if (seen.has(key)) continue;
    seen.add(key);
    if (b.kind === 'headline' && blocks.some((y) => y.kind === 'headline')) dropped.push('A second headline');
    else if (blocks.length >= MAX_BLOCKS) dropped.push('Parts past the most a page may have');
    else blocks.push(b);
  }
  // the answer comes first, whatever order it was written in
  blocks.sort((a, b) => Number(b.kind === 'headline') - Number(a.kind === 'headline'));
  // a button and nothing else answers no question
  if (!blocks.some((b) => b.kind !== 'action')) return { page: null, dropped: [...new Set(dropped)] };
  return { page: { blocks, ...(o?.clientSafe === true ? { clientSafe: true as const } : {}) }, dropped: [...new Set(dropped)] };
}

/** The filter as `retrieve` in ask.ts takes it, with the period worked out for `now`. */
export function parsedOf(f: PageFilter, now: number): Parsed {
  const window = f.when ? parseQuestion(f.when, now).window : undefined;
  return { client: f.client, mode: f.mode, carrier: f.carrier, place: f.place, refs: f.refs ?? [], states: f.states ?? [], window, past: isPast(f.when) || !!f.states?.includes('delivered'), words: [] };
}
const STATE_WORD: Record<State, string> = { late: 'late', at_risk: 'at risk', customs: 'in customs', delivered: 'delivered', in_transit: 'in transit', planned: 'not started', exceptions: 'with open exceptions' };
/** The filter in words, for "Read as". */
export function filterWords(f: PageFilter): string[] {
  return [
    f.client && CLIENT[f.client]?.short,
    f.refs?.join(', '),
    f.mode,
    f.carrier && PARTY[f.carrier]?.name,
    f.place && LOC[f.place]?.name,
    f.states?.map((s) => STATE_WORD[s]).join(' or '),
    f.when,
  ].filter((x): x is string => !!x);
}

// ---------- kept pages ----------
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
/** The same page kept twice in a row is one page; kept again after it was removed, it is a new one. */
export function pageIdOf(me: string, question: string, page: PageSpec, events: readonly { type: string; actor?: string }[]): string {
  const removed = events.filter((e) => e.type === 'PAGE_REMOVED' && e.actor === me).length;
  return `pg_${hash(JSON.stringify([me, question.trim().toLowerCase(), page, removed])).slice(0, 12)}`;
}
