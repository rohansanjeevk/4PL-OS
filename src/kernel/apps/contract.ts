// Your own apps (#1388): what a small app is, what it may read, and what it may put on screen.
//
// An app is a name, a list of what it may read, and one pure function from that data to a screen described as data.
// It runs in the sandbox (kernel/sandbox.ts) and never touches the page. The walls are here and in `feed.ts`:
//
//   read    only what its definition asks for, from a fixed list; `feed.ts` leaves out the rest, field by field
//   draw    only the parts below, checked and cut to size by `readScreen`; the host draws them, so an app has no
//           HTML, colours, links or place outside its own frame
//   write   nothing. A button proposes one of the commands in `commands.ts`; a person confirms it in words the host
//           wrote, and their role is checked as for any other write
//
// Definitions come from the log, which anyone with access to the store could have written, so they are read as
// untrusted here too (`readDef`). Apps run in the sandbox workspace only for now.
import type { FamilyId } from '../eventfamily';
import { hash } from '../ids';

// ---------- the definition ----------
/** Everything an app can ask to read. One client only is a limit on these, not an item. */
export const READS = {
  shipments: 'Shipments: reference, client, route, carriers, steps with planned and actual times, weight and pieces',
  exceptions: 'Exceptions: what is wrong with which shipment, how serious it is, its deadline and whether somebody has it',
  orders: 'Orders: reference, client, route, dates, goods, weight and volume',
  money: 'Cost and margin of each shipment. Only an admin can open an app that reads this',
} as const;
export type Read = keyof typeof READS;
export const READ_NAME: Record<Read, string> = { shipments: 'shipments', exceptions: 'exceptions', orders: 'orders', money: 'cost and margin' };

export interface AppDef {
  title: string;
  /** what it is for, in a sentence */
  about: string;
  reads: Read[];
  /** one client only: everything it reads is cut to this client */
  client?: string;
  /** plain JavaScript that defines `function app(data)` and returns a screen */
  code: string;
}
export const MAX_CODE = 20_000;
export const APP_FN = 'app';

const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;
/** Text an app may show: one kind of space, nothing invisible, nothing that turns the reading direction round, at most
 *  two marks on a letter (a stack of them climbs out of its line), and no longer than `max`. */
export function clean(x: unknown, max: number): string {
  if (x == null) return '';
  if (typeof x !== 'string' && typeof x !== 'number' && typeof x !== 'boolean') return '';
  const t = String(x)
    .slice(0, max * 8)
    .replace(CONTROL, '')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  const letters = [...t];
  return letters.length > max ? `${letters.slice(0, max - 1).join('').trimEnd()}…` : t;
}

/** Why a definition cannot be used, in plain words; empty when it can. */
export function defErrors(d: Partial<Record<keyof AppDef, unknown>> | null | undefined): string[] {
  if (!d || typeof d !== 'object') return ['There is no app here.'];
  const out: string[] = [];
  if (!clean(d.title, 60)) out.push('Give the app a name.');
  if (!clean(d.about, 200)) out.push('Say what the app is for.');
  const reads = Array.isArray(d.reads) ? d.reads : [];
  if (!reads.length) out.push('Choose what the app may read.');
  if (reads.some((r) => typeof r !== 'string' || !Object.hasOwn(READS, r))) out.push('The app asks for something that is not on the list.');
  if (reads.includes('money') && !reads.includes('shipments')) out.push('Cost and margin belong to shipments: let the app read those too.');
  if (d.client != null && (typeof d.client !== 'string' || !/^[\w-]{1,40}$/.test(d.client))) out.push('The client is not one on record.');
  if (typeof d.code !== 'string' || !d.code.trim()) out.push('The app has no code.');
  else if (d.code.length > MAX_CODE) out.push(`The code is longer than ${MAX_CODE.toLocaleString('en-IN')} characters.`);
  else if (!/\bfunction\s+app\s*\(/.test(d.code)) out.push('The code does not define function app(data).');
  return out;
}
/** A definition with only the fields it may have, or null when it cannot be used. */
export function readDef(x: unknown): AppDef | null {
  const d = x as Partial<AppDef> | null;
  if (defErrors(d).length) return null;
  const reads = (Object.keys(READS) as Read[]).filter((r) => d!.reads!.includes(r));
  return { title: clean(d!.title, 60), about: clean(d!.about, 200), reads, ...(d!.client ? { client: d!.client } : {}), code: d!.code! };
}
export const needsAdmin = (d: Pick<AppDef, 'reads'>) => d.reads.includes('money');

/** What an app may see, one line each, shown before it is added and whenever somebody asks. */
export function seesText(d: Pick<AppDef, 'reads' | 'client'>, clientName: (id: string) => string): { sees: string[]; not: string[] } {
  const only = d.client ? `Only ${clientName(d.client)}. Nothing about any other client.` : 'All clients.';
  return {
    sees: [...(Object.keys(READS) as Read[]).filter((r) => d.reads.includes(r)).map((r) => READS[r]), only],
    not: [
      ...(d.reads.includes('money') ? [] : ['Cost, revenue or margin']),
      ...(['shipments', 'exceptions', 'orders'] as Read[]).filter((r) => !d.reads.includes(r)).map((r) => `${READ_NAME[r][0].toUpperCase()}${READ_NAME[r].slice(1)}`),
      'The internet, your files or anything saved in this browser',
      'Who wrote or handled what: it sees no names of colleagues',
    ],
  };
}

// ---------- the screen ----------
export type Tone = 'red' | 'amber' | 'ok' | 'muted';
/** A value in a table, a figure or a list. Dates are written by the host, in the reader's own time. */
export type Cell = { text: string; tone?: Tone } | { n: number; unit?: string; tone?: Tone } | { at: number; as: 'date' | 'time' | 'both'; tone?: Tone };
export type Do = 'acknowledge' | 'take' | 'comment' | 'note' | 'watch';
export interface Propose {
  do: Do;
  shipment?: string;
  exception?: string;
  text?: string;
}
export interface AppButton {
  label: string;
  propose: Propose;
}
/** a record the reader can open: it must be one the app was given */
export type Open = { shipment: string } | { exception: string };
export type Block =
  | { kind: 'text'; text: string; tone?: Tone }
  | { kind: 'figures'; items: { label: string; value: Cell; note?: string }[] }
  | { kind: 'table'; title?: string; columns: { label: string; right?: boolean }[]; rows: { cells: Cell[]; open?: Open; button?: AppButton }[]; empty: string }
  | { kind: 'list'; title?: string; items: { text: string; note?: string; tone?: Tone; open?: Open; button?: AppButton }[]; empty: string }
  | { kind: 'bars'; title: string; unit?: string; bars: { label: string; n: number; tone?: Tone }[] }
  | { kind: 'timeline'; title: string; from: number; to: number; rows: { label: string; open?: Open; points: { at: number; label: string; tone?: Tone; done?: boolean }[] }[]; empty: string }
  | { kind: 'filter'; id: string; label: string; options: { value: string; label: string }[]; value: string }
  | { kind: 'button'; label: string; propose: Propose };
export interface Screen {
  blocks: Block[];
  /** what the host had to leave out, said on screen so a cut list never reads as the whole */
  cut: string[];
}

export const LIMITS = { blocks: 20, figures: 8, columns: 10, rows: 200, items: 100, bars: 30, timelineRows: 60, points: 12, options: 40, filters: 6, buttons: 6 } as const;
export class ScreenError extends Error {}

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const tone = (x: unknown): { tone?: Tone } => (x === 'red' || x === 'amber' || x === 'ok' || x === 'muted' ? { tone: x } : {});
/** a time the calendar can show: 1990 to 2100 */
const isTime = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 631_152_000_000 && x < 4_102_444_800_000;

function cell(x: unknown): Cell {
  if (typeof x === 'number') return Number.isFinite(x) ? { n: x } : { text: '' };
  const o = obj(x);
  if (!o) return { text: clean(x, 160) };
  if ('at' in o) return isTime(o.at) ? { at: o.at, as: o.as === 'date' || o.as === 'time' ? o.as : 'both', ...tone(o.tone) } : { text: '' };
  if ('n' in o) return typeof o.n === 'number' && Number.isFinite(o.n) ? { n: o.n, ...(clean(o.unit, 16) ? { unit: clean(o.unit, 16) } : {}), ...tone(o.tone) } : { text: '' };
  return { text: clean(o.text, 160), ...tone(o.tone) };
}
function open(x: unknown, given: Given): { open?: Open } {
  const o = obj(x);
  if (o && typeof o.shipment === 'string' && given.shipments.has(o.shipment)) return { open: { shipment: o.shipment } };
  if (o && typeof o.exception === 'string' && given.exceptions.has(o.exception)) return { open: { exception: o.exception } };
  return {};
}
const DOES: Record<Do, 'exception' | 'shipment'> = { acknowledge: 'exception', take: 'exception', comment: 'exception', note: 'shipment', watch: 'shipment' };
/** The most an app may write into a comment or a note; the person reads all of it before confirming. */
export const MAX_NOTE = 400;
function button(x: unknown, given: Given): AppButton | null {
  const o = obj(x);
  const p = obj(o?.propose);
  if (!o || !p) return null;
  const label = clean(o.label, 40);
  const what = p.do as Do;
  if (!label || typeof what !== 'string' || !Object.hasOwn(DOES, what)) throw new ScreenError(`A button asks for “${clean(p.do, 40) || 'nothing'}”, which an app cannot do.`);
  const on = DOES[what];
  const id = p[on];
  // an app that was not given a record cannot act on it, whatever id it makes up
  if (typeof id !== 'string' || !(on === 'exception' ? given.exceptions : given.shipments).has(id)) throw new ScreenError(`The button “${label}” is about a record this app was not given.`);
  const text = what === 'comment' || what === 'note' ? clean(p.text, MAX_NOTE) : '';
  if ((what === 'comment' || what === 'note') && !text) throw new ScreenError(`The button “${label}” has nothing to write.`);
  return { label, propose: { do: what, [on]: id, ...(text ? { text } : {}) } };
}
const withButton = (x: unknown, given: Given) => {
  const b = button(x, given);
  return b ? { button: b } : {};
};

/** The ids of what an app was given; a screen can open or act on nothing else. */
export interface Given {
  shipments: Set<string>;
  exceptions: Set<string>;
}

/** What the app returned, as a screen the host can draw. Anything not in the contract is dropped, long lists are cut and
 *  said to be cut, and what cannot be made sense of is refused in plain words. */
export function readScreen(x: unknown, given: Given, filters: Record<string, string> = {}): Screen {
  const top = obj(x);
  const list = Array.isArray(x) ? x : top && Array.isArray(top.blocks) ? top.blocks : null;
  if (!list) throw new ScreenError('The app did not return a screen.');
  const cut: string[] = [];
  const some = (xs: unknown, max: number, what: string): unknown[] => {
    const a = arr(xs);
    if (a.length > max) cut.push(`Only the first ${max} of ${a.length.toLocaleString('en-IN')} ${what} are shown.`);
    return a.slice(0, max);
  };
  const blocks: Block[] = [];
  let filterN = 0;
  let buttonN = 0;
  const seen = new Set<string>();
  for (const b0 of some(list, LIMITS.blocks, 'parts of this screen')) {
    const b = obj(b0);
    if (!b) continue;
    const title = clean(b.title, 90);
    const empty = clean(b.empty, 160) || 'Nothing to show.';
    switch (b.kind) {
      case 'text': {
        const text = clean(b.text, 600);
        if (text) blocks.push({ kind: 'text', text, ...tone(b.tone) });
        break;
      }
      case 'figures': {
        const items = some(b.items, LIMITS.figures, 'figures').flatMap((i) => {
          const o = obj(i);
          const label = clean(o?.label, 50);
          return o && label ? [{ label, value: cell(o.value), ...(clean(o.note, 80) ? { note: clean(o.note, 80) } : {}) }] : [];
        });
        if (items.length) blocks.push({ kind: 'figures', items });
        break;
      }
      case 'table': {
        const columns = some(b.columns, LIMITS.columns, 'columns').map((c) => {
          const o = obj(c);
          return { label: clean(o ? o.label : c, 40), ...(o?.right === true ? { right: true } : {}) };
        });
        if (!columns.length) throw new ScreenError('A table has no columns.');
        const rows = some(b.rows, LIMITS.rows, 'rows').flatMap((r) => {
          const o = obj(r);
          const cells = Array.isArray(r) ? r : arr(o?.cells);
          return cells.length ? [{ cells: columns.map((_, i) => cell(cells[i])), ...open(o?.open, given), ...withButton(o?.button, given) }] : [];
        });
        blocks.push({ kind: 'table', ...(title ? { title } : {}), columns, rows, empty });
        break;
      }
      case 'list': {
        const items = some(b.items, LIMITS.items, 'items').flatMap((i) => {
          const o = obj(i);
          const text = clean(o ? o.text : i, 200);
          return text ? [{ text, ...(clean(o?.note, 160) ? { note: clean(o?.note, 160) } : {}), ...tone(o?.tone), ...open(o?.open, given), ...withButton(o?.button, given) }] : [];
        });
        blocks.push({ kind: 'list', ...(title ? { title } : {}), items, empty });
        break;
      }
      case 'bars': {
        const bars = some(b.bars, LIMITS.bars, 'bars').flatMap((i) => {
          const o = obj(i);
          const label = clean(o?.label, 60);
          return o && label && typeof o.n === 'number' && Number.isFinite(o.n) && o.n >= 0 ? [{ label, n: o.n, ...tone(o.tone) }] : [];
        });
        blocks.push({ kind: 'bars', title: title || 'Compared', ...(clean(b.unit, 24) ? { unit: clean(b.unit, 24) } : {}), bars });
        break;
      }
      case 'timeline': {
        if (!isTime(b.from) || !isTime(b.to) || b.to <= b.from) throw new ScreenError('A timeline has no start and end.');
        const { from, to } = b as { from: number; to: number };
        const rows = some(b.rows, LIMITS.timelineRows, 'timeline rows').flatMap((r) => {
          const o = obj(r);
          const label = clean(o?.label, 60);
          if (!o || !label) return [];
          const points = some(o.points, LIMITS.points, `times for ${label}`).flatMap((p) => {
            const q = obj(p);
            return q && isTime(q.at) && q.at >= from && q.at <= to ? [{ at: q.at, label: clean(q.label, 60), ...tone(q.tone), ...(q.done === true ? { done: true } : {}) }] : [];
          });
          return [{ label, points, ...open(o.open, given) }];
        });
        blocks.push({ kind: 'timeline', title: title || 'Timeline', from, to, rows, empty });
        break;
      }
      case 'filter': {
        const id = clean(b.id, 24);
        const options = some(b.options, LIMITS.options, 'choices').flatMap((o0) => {
          const o = obj(o0);
          const value = clean(o ? o.value : o0, 60);
          return [{ value, label: clean(o ? o.label : o0, 60) || value || 'All' }];
        });
        if (!/^\w+$/.test(id) || seen.has(id) || options.length < 2 || ++filterN > LIMITS.filters) break;
        seen.add(id);
        const want = filters[id] ?? clean(b.value, 60);
        blocks.push({ kind: 'filter', id, label: clean(b.label, 40) || id, options, value: options.some((o) => o.value === want) ? want : options[0].value });
        break;
      }
      case 'button': {
        const x1 = button(b, given);
        if (x1 && ++buttonN <= LIMITS.buttons) blocks.push({ kind: 'button', ...x1 });
        break;
      }
      default:
        throw new ScreenError(`The app wants to draw “${clean(b.kind, 40) || 'something'}”, which is not one of the parts a screen can have.`);
    }
  }
  if (!blocks.length) throw new ScreenError('The app returned an empty screen.');
  return { blocks, cut: [...new Set(cut)] };
}

// ---------- the log ----------
export type AppEvent =
  /** a version of an app, with everything it is; the first one of an app starts it, a later one is a preview until used */
  | { type: 'APP_VERSION_ADDED'; appId: string; versionId: string; def: AppDef; starter?: string }
  /** this version is the one people open from now on */
  | { type: 'APP_VERSION_USED'; appId: string; versionId: string }
  /** the whole app taken away, or with `versionId` only a preview nobody wanted */
  | { type: 'APP_REMOVED'; appId: string; versionId?: string };

/** Security-pack family of each AppEvent event (#487): a new type above does not type-check until it is mapped here. */
export const APP_EVENT_FAMILY: Record<AppEvent['type'], FamilyId> = {
  APP_VERSION_ADDED: 'automation',
  APP_VERSION_USED: 'automation',
  APP_REMOVED: 'automation',
};

export const versionIdOf = (d: AppDef) => `v${hash(JSON.stringify([d.title, d.about, d.reads, d.client ?? '', d.code])).slice(0, 10)}`;
export const appIdOf = (d: AppDef, at: number) => `app_${hash(`${d.title}:${d.client ?? ''}:${at}`).slice(0, 10)}`;

export interface AppVersion {
  id: string;
  /** 1 for the first, in the order they were added */
  n: number;
  def: AppDef;
  by: string;
  at: number;
}
export interface AppState {
  id: string;
  /** the version people open; absent when none has been put in use */
  live?: AppVersion;
  liveSince?: number;
  /** the newest version added since, waiting for an admin */
  preview?: AppVersion;
  versions: AppVersion[];
  /** which of the ready-made apps it came from */
  starter?: string;
}

/** The apps the team has, oldest first. Live-workspace events are ignored: apps are for practice data for now. */
export function projectApps(events: readonly { type: string; recordedAt: number; actor?: string; ws?: string }[]): AppState[] {
  const apps = new Map<string, AppState & { count: number }>();
  // events of the same millisecond come in the order of their ids, so a version can be put in use before it is added
  const late = (e: { type: string }) => (e.type === 'APP_VERSION_ADDED' ? 0 : 1);
  const own = events.filter((e) => e.type.startsWith('APP_') && e.ws !== 'live').sort((a, b) => a.recordedAt - b.recordedAt || late(a) - late(b));
  for (const e0 of own) {
    const e = e0 as typeof e0 & AppEvent;
    if (typeof e.appId !== 'string' || !e.appId) continue;
    const a = apps.get(e.appId);
    if (e.type === 'APP_VERSION_ADDED') {
      const def = readDef(e.def);
      // the id is worked out from the content, so a version whose code was changed afterwards is not that version
      if (!def || e.versionId !== versionIdOf(def)) continue;
      const app = a ?? { id: e.appId, versions: [], count: 0, ...(typeof e.starter === 'string' ? { starter: e.starter } : {}) };
      apps.set(e.appId, app);
      if (app.versions.some((v) => v.id === e.versionId)) continue;
      const v: AppVersion = { id: e.versionId, n: ++app.count, def, by: String(e0.actor ?? ''), at: e0.recordedAt };
      app.versions.push(v);
      app.preview = v;
    } else if (e.type === 'APP_VERSION_USED' && a) {
      const v = a.versions.find((x) => x.id === e.versionId);
      if (!v) continue;
      a.live = v;
      a.liveSince = e0.recordedAt;
      if (a.preview && a.preview.n <= v.n) a.preview = undefined;
    } else if (e.type === 'APP_REMOVED' && a) {
      if (!e.versionId) apps.delete(e.appId);
      else if (a.live?.id !== e.versionId) {
        a.versions = a.versions.filter((v) => v.id !== e.versionId);
        if (a.preview?.id === e.versionId) a.preview = undefined;
        if (!a.versions.length) apps.delete(e.appId);
      }
    }
  }
  return [...apps.values()].map(({ count: _, ...a }) => a);
}
/** What a new version may read that the one in use may not. */
export function newReads(live: AppDef | undefined, next: AppDef, clientName: (id: string) => string): string[] {
  if (!live) return [];
  const out = next.reads.filter((r) => !live.reads.includes(r)).map((r) => READ_NAME[r]);
  if (live.client && live.client !== next.client) out.push(next.client ? `${clientName(next.client)} instead of ${clientName(live.client)}` : 'every client, not only ' + clientName(live.client));
  return out;
}
