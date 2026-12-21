// Personal boards: charts asked for in plain words, pinned by a person, arranged, and re-run on current data
// every time the board is opened. A pin is either a rule-built chart from a question (no model, no code) or
// a view Claude wrote, whose code runs only in the sandbox (evolution.tsx runView). Pins, order and sharing
// are events owned by one person; a shared board is read-only for everyone else.
import type { ExceptionState, ShipmentState } from './types';
import type { ViewSpec } from './evolution';
import { parseQuestion, retrieve } from './ask';
import { CLIENT, LOC, PARTY } from './ref';
import { primaryMode } from './analytics';
import type { FamilyId } from './eventfamily';

export type PinSource = { kind: 'question'; q: string } | { kind: 'module'; moduleId: string } | { kind: 'query'; ref: string }; // a saved workbench query (#209)
export type BoardEvent =
  | { type: 'BOARD_PINNED'; owner: string; pinId: string; title: string; view: PinSource } // `view`, since every event already has a `source`
  | { type: 'BOARD_UNPINNED'; owner: string; pinId: string }
  | { type: 'BOARD_ORDERED'; owner: string; order: string[] }
  | { type: 'BOARD_SHARED'; owner: string; shared: boolean };

/** Security-pack family of each BoardEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const BOARD_EVENT_FAMILY: Record<BoardEvent['type'], FamilyId> = {
  BOARD_PINNED: 'workspace',
  BOARD_UNPINNED: 'workspace',
  BOARD_ORDERED: 'workspace',
  BOARD_SHARED: 'workspace',
};

export interface Pin {
  id: string;
  title: string;
  source: PinSource;
  at: number;
}
export interface Board {
  owner: string;
  pins: Pin[];
  shared: boolean;
}

export function projectBoards(events: { type: string; recordedAt: number }[]): Map<string, Board> {
  const m = new Map<string, { pins: Map<string, Pin>; order: string[]; shared: boolean }>();
  const get = (o: string) => {
    let b = m.get(o);
    if (!b) m.set(o, (b = { pins: new Map(), order: [], shared: false }));
    return b;
  };
  for (const e0 of events) {
    const e = e0 as typeof e0 & Partial<Record<string, any>>;
    if (!e.type.startsWith('BOARD_') || typeof e.owner !== 'string') continue;
    const b = get(e.owner);
    if (e.type === 'BOARD_PINNED' && e.pinId && e.view?.kind) {
      b.pins.set(e.pinId, { id: e.pinId, title: String(e.title ?? '').slice(0, 90), source: e.view, at: e.recordedAt });
      if (!b.order.includes(e.pinId)) b.order.push(e.pinId);
    } else if (e.type === 'BOARD_UNPINNED' && e.pinId) {
      b.pins.delete(e.pinId);
      b.order = b.order.filter((x) => x !== e.pinId);
    } else if (e.type === 'BOARD_ORDERED' && Array.isArray(e.order)) {
      const known = (e.order as string[]).filter((x) => b.pins.has(x));
      b.order = [...known, ...b.order.filter((x) => !known.includes(x))];
    } else if (e.type === 'BOARD_SHARED') b.shared = !!e.shared;
  }
  const out = new Map<string, Board>();
  for (const [owner, b] of m) out.set(owner, { owner, pins: b.order.map((id) => b.pins.get(id)!).filter(Boolean), shared: b.shared });
  return out;
}
/** Move a pin up or down; returns the new order. */
export function moved(order: string[], id: string, by: -1 | 1): string[] {
  const i = order.indexOf(id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const o = [...order];
  [o[i], o[j]] = [o[j], o[i]];
  return o;
}

// ---------- charts from a question, by rule ----------
type Dim = 'client' | 'carrier' | 'lane' | 'status' | 'mode' | 'week' | 'destination';
const DIMS: [Dim, RegExp][] = [
  ['carrier', /\b(by|per|for each|each) (carrier|airline|line|haulier)s?\b/],
  ['client', /\b(by|per|for each|each) (client|customer|shipper)s?\b/],
  ['lane', /\b(by|per|for each|each) (lane|route)s?\b/],
  ['status', /\b(by|per) (status|stage)\b/],
  ['mode', /\b(by|per) mode\b/],
  ['week', /\b(by|per|each) week\b|\bweekly\b|\bover time\b|\btrend\b/],
  ['destination', /\b(by|per) (destination|site|dc|port)s?\b/],
];
const key = (s: ShipmentState, d: Dim) => {
  const main = s.legs.find((l) => l.mode === primaryMode(s)) ?? s.legs[0];
  if (d === 'client') return CLIENT[s.plan.clientId]?.short ?? s.plan.clientId;
  if (d === 'carrier') return PARTY[main.partyId]?.name ?? main.partyId;
  if (d === 'lane') return `${LOC[main.from]?.name ?? main.from} → ${LOC[main.to]?.name ?? main.to}`;
  if (d === 'status') return s.actualDelivery ? 'Delivered' : s.status;
  if (d === 'mode') return primaryMode(s);
  if (d === 'destination') return LOC[s.plan.destination]?.name ?? s.plan.destination;
  const t = s.actualDelivery ?? s.predictedEta;
  const d0 = new Date(t);
  const monday = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate()) - ((d0.getUTCDay() + 6) % 7) * 86400_000;
  return new Date(monday).toISOString().slice(0, 10);
};
/** A chart from a plain question without any model: the matching shipments counted by the dimension asked for. */
export function questionView(q: string, ships: ShipmentState[], exceptions: ExceptionState[], now: number): ViewSpec & { dim: Dim; matched: number } {
  const p = parseQuestion(q, now);
  const t = q.toLowerCase();
  const dim = DIMS.find(([, re]) => re.test(t))?.[0] ?? (p.client ? 'lane' : 'client');
  const ms = retrieve(ships, exceptions, p, 5000);
  const counts = new Map<string, number>();
  for (const m of ms) counts.set(key(m.s, dim), (counts.get(key(m.s, dim)) ?? 0) + 1);
  const what = p.words.length ? p.words.join(', ') : 'all shipments';
  const title = `${what[0].toUpperCase()}${what.slice(1)}, by ${dim}`.slice(0, 90);
  if (dim === 'week') {
    const pts = [...counts.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([x, y]) => ({ x: x.slice(5), y }));
    return { kind: 'line', title, unit: 'shipments', points: pts.slice(-26), note: `${ms.length} shipments matched; week of delivery (or predicted delivery).`, dim, matched: ms.length };
  }
  const bars = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([label, value]) => ({ label, value }));
  return { kind: 'bar', title, unit: 'shipments', bars, note: `${ms.length} shipments matched${counts.size > 15 ? `; the 15 largest of ${counts.size} shown` : ''}.`, dim, matched: ms.length };
}
