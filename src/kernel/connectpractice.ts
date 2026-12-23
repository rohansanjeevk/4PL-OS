// Practice files for "Connect your data" (#1204), sandbox only: the screen shows the buttons where k.canSimulate. They
// are untidy on purpose, the way files arrive: title rows, headers that are not ours, a weight that does not say its
// unit, a total at the bottom and rows that cannot be taken. Every shipment in them is made up.
import type { Client } from './ref';

const D = 864e5;
const p2 = (n: number) => String(n).padStart(2, '0');
const dmy = (t: number) => { const d = new Date(t); return `${p2(d.getUTCDate())}/${p2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`; };
const words = (t: number) => { const d = new Date(t); return `${p2(d.getUTCDate())}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}-${d.getUTCFullYear()}`; };

/** A 4PL's tracker: several clients and modes. Two rows cannot be taken. */
export function practice4pl(now: number, clients: Client[], seed: number): string[][] {
  const c = (i: number) => clients[i % Math.max(1, clients.length)]?.name ?? 'Practice client';
  const row = (n: number, client: string, mode: string, from: string, to: string, out: number, days: number, left: boolean, wt: string, carrier: string, box = '') =>
    [`PX-${seed}-${n}`, client, mode, from, to, words(now + out * D), words(now + (out + days) * D), left ? words(now + out * D) : '', wt, carrier, box];
  return [
    ['Control tower tracker (practice file, made up)'],
    ['Prepared', words(now)],
    [],
    ['Job No.', 'Customer A/c', 'Mode of Transport', 'Port of Loading', 'Port of Discharge', 'ETD (planned)', 'ETA (planned)', 'ATD', 'Gross Wt', 'Shipping Line', 'Container No.'],
    row(1, c(0), 'FCL', 'Nhava Sheva', 'Rotterdam', -9, 26, true, '18,400 kg', 'Maersk', `PRAU${seed}01`),
    row(2, c(1), 'FCL', 'Mundra', 'Felixstowe', -6, 28, true, '12.5 MT', 'Hapag-Lloyd', `PRAU${seed}02`),
    row(3, c(2), 'LCL', 'Shanghai', 'Nhava Sheva', -4, 17, true, '2150', 'ONEY'),
    row(4, c(3), 'AIR', 'Mumbai', 'Frankfurt', 2, 1, false, '640', 'LH'),
    row(5, c(0), 'Road', 'Tiruppur', 'Nagpur', -1, 3, true, '7,800', 'Practice Roadways'),
    row(6, c(1), 'By rail', 'Ludhiana', 'Nagpur', 1, 4, false, '9000', 'Practice Roadways'),
    row(7, c(2), 'FCL', 'Chennai', 'Jebel Ali', 3, -2, false, '15,000 kg', 'CMA CGM', `PRAU${seed}07`),
    ['Total', '', '', '', '', '', '', '', '59,540', '', ''],
  ];
}
/** A shipper's own despatch sheet: no client column, because it is all theirs. */
export function practiceShipper(now: number, seed: number): string[][] {
  const row = (n: number, from: string, to: string, out: number, days: number, left: boolean, t: string, carrier: string) => [`DS-${seed}-${n}`, from, to, 'Truck', dmy(now + out * D), dmy(now + (out + days) * D), left ? dmy(now + out * D) : '', t, carrier];
  return [
    ['Despatch register (practice file, made up)'],
    ['Consignment no', 'Dispatch from', 'Deliver to', 'Mode', 'Planned dispatch', 'Delivery due', 'Dispatched on', 'Weight', 'Transporter'],
    row(1, 'Coimbatore', 'Nagpur', -1, 3, true, '8.2', 'TCI Freight'),
    row(2, 'Coimbatore', 'Indore', -2, 4, true, '6.4', 'VRL Logistics'),
    row(3, 'Coimbatore', 'Surat', 1, 3, false, '9', 'TCI Freight'),
    row(4, 'Coimbatore', '', 1, 3, false, '4', 'VRL Logistics'),
  ];
}
