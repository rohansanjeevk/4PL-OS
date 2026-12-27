// A board's chart from a question in plain words, by rule (boards.ts holds the pins and their events).
// Kept apart from boards.ts because the kernel loads that with the first screen and only a screen needs this (#1392).
import type { ExceptionState, ShipmentState } from './types';
import type { ViewSpec } from './evolution';
import { parseQuestion, retrieve } from './ask';
import { CLIENT, LOC, PARTY } from './ref';
import { primaryMode } from './analytics';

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
