// A made-up shipment list with known answers (#1405): what each shipment must come out as is written down as the row is made, not
// worked out by the reader. Simulated, and the page says so (rule 8).
import { rng } from './ids';
import type { LeftOut } from './pastlist';

const DAY = 864e5;
export const LIST_SAMPLE_NAME = 'Sample company (made up)';
const HEAD = ['Shipment no', 'Transporter', 'From', 'To', 'Dispatch date', 'Promised delivery', 'Delivered on', 'Status'];
/** share of each carrier's shipments that come after the promised day */
const CARRIERS: [string, number][] = [['Blue Harbour Lines', 0.1], ['Deccan Freight Carriers', 0.12], ['Konkan Roadways', 0.36], ['Sahyadri Roadlines', 0.09]];
const ROUTES: [string, string, number][] = [['Pune', 'Delhi', 4], ['Mumbai', 'Chennai', 3], ['Bengaluru', 'Kolkata', 5], ['Pune', 'Hyderabad', 2]];
export type ListAnswer = { late: number } | { left: LeftOut } | 'open' | 'notDue';
const iso = (d: number) => new Date(d * DAY).toISOString().slice(0, 10);

/** `now`: the list ends some days before it. */
export function sampleList(now: number): { rows: string[][]; answers: Map<string, ListAnswer> } {
  const r = rng(1405);
  const end = Math.floor(now / DAY) - 4;
  const rows = [HEAD];
  const answers = new Map<string, ListAnswer>();
  for (let i = 0; i < 260; i++) {
    const ref = `MU-${1001 + i}`;
    const [carrier, lateShare] = CARRIERS[Math.floor(r() * CARRIERS.length)];
    const [from, to, take] = ROUTES[Math.floor(r() * ROUTES.length)];
    const sent = end - 180 + Math.floor((i / 260) * 172);
    const promised = sent + take;
    const late = r() < lateShare ? 1 + Math.floor(r() ** 1.5 * 13) : 0;
    const delivered = Math.min(end, promised + (late || -Math.floor(r() * Math.min(3, take))));
    const row = (d: string, status: string) => rows.push([ref, carrier, from, to, iso(sent), iso(promised), d, status]);
    if (i % 41 === 7) (row('', 'Cancelled'), answers.set(ref, { left: 'cancelled' }));
    else if (i % 37 === 5) (row('', ''), answers.set(ref, 'open'));
    else {
      row(iso(delivered), 'Delivered');
      // some have a line for each item: the same shipment, counted once
      if (i % 19 === 3) (row(iso(delivered), 'Delivered'), row(iso(delivered), 'Delivered'));
      answers.set(ref, { late: Math.max(0, delivered - promised) });
    }
  }
  for (let i = 0; i < 3; i++) {
    const ref = `MU-${1301 + i}`;
    rows.push([ref, CARRIERS[0][0], 'Pune', 'Delhi', iso(end - 1), iso(end + 3 + i), '', 'In transit']);
    answers.set(ref, 'notDue');
  }
  return { rows, answers };
}
