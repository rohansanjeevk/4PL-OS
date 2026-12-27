// A made-up client's pile of files, for "Client setup" in the sandbox (#1384). Every name and figure is invented, and
// every file says so. The pile holds what such piles hold: an agreement, a rate sheet and the old one it replaced, 90 days
// of shipments, the first week's orders and their trips, a site list, carrier invoices and two mails, one of which does not say
// the same as the agreement.
import type { DropFile } from './setupcrew';

const D = 864e5;
const MADE = 'MADE UP, for practice only';
const two = (n: number) => String(n).padStart(2, '0');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (t: number) => { const d = new Date(t); return `${two(d.getUTCDate())}-${MON[d.getUTCMonth()]}-${d.getUTCFullYear()}`; };
const at = (t: number) => { const d = new Date(t); return `${day(t)} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`; };
/** Small, repeatable chance, so the same day gives the same pile. */
const dice = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

interface Lane { carrier: string; from: string; to: string; size: string; rate: number; ccy: string; per: string; hours: number }
const LANES: Lane[] = [
  { carrier: 'Harivelu Roadlines', from: 'Chakan', to: 'Bengaluru', size: '32 ft closed', rate: 46500, ccy: 'INR', per: 'trip', hours: 34 },
  { carrier: 'Harivelu Roadlines', from: 'Chakan', to: 'Hyderabad', size: '32 ft closed', rate: 33800, ccy: 'INR', per: 'trip', hours: 22 },
  { carrier: 'Tawnyridge Transport', from: 'Chakan', to: 'Ahmedabad', size: '24 ft closed', rate: 29400, ccy: 'INR', per: 'trip', hours: 25 },
  { carrier: 'Tawnyridge Transport', from: 'Chakan', to: 'Indore', size: '24 ft closed', rate: 27250, ccy: 'INR', per: 'trip', hours: 23 },
  { carrier: 'Marrowstrait Line', from: 'Mundra', to: 'Jebel Ali', size: '40HC', rate: 1180, ccy: 'USD', per: 'container', hours: 144 },
];
export const SAMPLE_CLIENT = 'Kestrelay Home Appliances Private Limited';

export function sampleSetup(now: number, seed = 7): DropFile[] {
  const rnd = dice(seed);
  const today = Math.floor(now / D) * D;
  const start = today - 120 * D;
  const end = start + 365 * D - D;
  const agreement = `${MADE}

SERVICE AGREEMENT KHA-4PL-26
between ${SAMPLE_CLIENT} (the "Client") and the 4PL.

1. Term. This agreement runs from ${day(start).replace(/-/g, ' ')} to ${day(end).replace(/-/g, ' ')}.
2. Payment. The Client pays each invoice within 45 days from the invoice date.
3. On time. 95% of deliveries reach the consignee on time.
4. Lateness. A road delivery is late when it arrives more than 4 hours after the planned time. An ocean delivery is late when it arrives more than 24 hours after the planned time.
5. Penalty. The 4PL credits INR 1,500 for each late delivery.
6. Proof of delivery. Proof of delivery is sent within 48 hours of delivery.
7. Problems. A critical exception is acknowledged within 30 minutes and resolved within 8 hours.
8. Notice. Either party may end this agreement with 60 days' written notice.
9. Charges. The 4PL pays the carrier. The Client pays the 4PL the carrier's freight plus 6% of that freight, and INR 350 for each order.

Signed for both parties, ${day(start - 9 * D).replace(/-/g, ' ')}
`;
  const head = ['Carrier', 'From', 'To', 'Equipment', 'Rate', 'Currency', 'Per', 'Valid from', 'Valid to', 'Remark'];
  const sheet = (k: number, a: number, b: number, note: string) => [head, ...LANES.map((l) => [l.carrier, l.from, l.to, l.size, String(Math.round((l.rate * k) / 10) * 10), l.ccy, l.per, day(a), day(b), note])];
  const ships: string[][] = [['Shipment no', 'Carrier', 'From', 'To', 'Planned dispatch', 'Planned delivery', 'Actual delivery', 'Weight (kg)', 'Remark']];
  const inv: string[][] = [['Invoice no', 'Carrier', 'Invoice date', 'Shipment', 'From', 'To', 'Charge', 'Equipment', 'Amount', 'Currency', 'Service date', 'Remark']];
  for (let i = 0; i < 44; i++) {
    const l = LANES[Math.floor(rnd() * LANES.length)];
    const out = today - 86 * D + Math.floor((i * 84) / 44) * D + 18 * 36e5;
    const due = out + l.hours * 36e5;
    // about one in five comes in behind, a few by more than a day; what is due after today has not arrived
    const slip = rnd() < 0.2 ? (6 + rnd() * 40) * 36e5 : -rnd() * 3 * 36e5;
    const came = Math.floor((due + slip) / 36e5) * 36e5;
    const ref = `KHA-${4101 + i}`;
    ships.push([ref, l.carrier, l.from, l.to, at(out), at(due), came < today ? at(came) : '', String(l.per === 'container' ? 11800 + Math.floor(rnd() * 40) * 100 : 5200 + Math.floor(rnd() * 30) * 100), MADE]);
    if (i % 3 === 0 && came < today - 6 * D) {
      // one invoice in six asks for more than the rate, as invoices do
      const over = i % 18 === 6 ? 1.12 : 1;
      inv.push([`${l.carrier.slice(0, 3).toUpperCase()}-${700 + i}`, l.carrier, day(came + 3 * D), ref, l.from, l.to, 'Freight', l.size, String(Math.round(l.rate * over)), l.ccy, day(out), MADE]);
    }
  }
  // the next ten orders and the trips booked for them: one on a lane its carrier gave no price for
  const NEXT: [to: string, carrier: string, from: string, size: string, kg: number][] = [
    ['Bengaluru', 'Harivelu Roadlines', 'Chakan', '32 ft closed', 6420], ['Hyderabad', 'Harivelu Roadlines', 'Chakan', '32 ft closed', 7150], ['Ahmedabad', 'Tawnyridge Transport', 'Chakan', '24 ft closed', 5380], ['Surat', 'Tawnyridge Transport', 'Chakan', '32 ft closed', 6900], ['Indore', 'Tawnyridge Transport', 'Chakan', '24 ft closed', 5140],
    ['Jebel Ali', 'Marrowstrait Line', 'Mundra', '40HC', 12800], ['Nagpur', 'Tawnyridge Transport', 'Chakan', '32 ft closed', 7060], ['Bengaluru', 'Harivelu Roadlines', 'Chakan', '32 ft closed', 6680], ['Surat', 'Harivelu Roadlines', 'Chakan', '32 ft closed', 5990], ['Hyderabad', 'Harivelu Roadlines', 'Chakan', '32 ft closed', 7420],
  ];
  const book = [['PO number', 'Deliver to', 'Goods', 'Gross weight (kg)', 'Remark'], ...NEXT.map((x, i) => [`KPO-${880 + i}`, x[0], ['Washing machines', 'Refrigerators', 'Microwave ovens'][i % 3], String(x[4]), MADE])];
  const trips = [['Shipment no', 'PO number', 'Carrier', 'From', 'To', 'Equipment', 'Planned dispatch', 'Planned delivery', 'Status', 'Remark'], ...NEXT.map((x, i) => [`KHA-${4201 + i}`, `KPO-${880 + i}`, x[1], x[2], x[0], x[3], day(today + (3 + i) * D), day(today + (3 + i + (x[1] === 'Marrowstrait Line' ? 6 : 2)) * D), 'Planned', MADE])];
  const again = inv[3];
  inv.push([`${again[0]}A`, ...again.slice(1)]);
  return [
    { name: 'KHA service agreement.txt', text: agreement },
    { name: 'rates in force.csv', sheets: [{ name: 'Sheet1', rows: sheet(1, start, end, MADE) }] },
    { name: 'truck prices by carrier.csv', sheets: [{ name: 'Sheet1', rows: [[`${MADE}. 32 ft closed, INR per trip, from ${day(start)} to ${day(end)}`, '', '', ''], ['From', 'To', 'Harivelu Roadlines', 'Tawnyridge Transport'], ['Chakan', 'Nagpur', '29,400', '28,900'], ['Chakan', 'Surat', '17,250', 'no quote']] }] },
    { name: 'rates last year - superseded.csv', sheets: [{ name: 'Sheet1', rows: [['SUPERSEDED, replaced by the sheet in force', ...Array(9).fill('')], ...sheet(0.93, start - 365 * D, start - D, MADE)] }] },
    { name: 'shipments last 90 days.csv', sheets: [{ name: 'Sheet1', rows: ships }] },
    { name: 'orders for the first week.csv', sheets: [{ name: 'Sheet1', rows: book }] },
    { name: 'trips for the first week.csv', sheets: [{ name: 'Sheet1', rows: trips }] },
    { name: 'sites.csv', sheets: [{ name: 'Sheet1', rows: [['Site name', 'City', 'Country', 'Type', 'Remark'], ['Kestrelay Chakan Plant', 'Chakan', 'India', 'Plant', MADE], ['Kestrelay Bengaluru Warehouse', 'Bengaluru', 'India', 'Warehouse', MADE], ['Kestrelay Hyderabad Warehouse', 'Hyderabad', 'India', 'Warehouse', MADE], ['Kestrelay Ahmedabad Store', 'Ahmedabad', 'India', '', MADE]] }] },
    { name: 'carrier invoices.csv', sheets: [{ name: 'Sheet1', rows: inv }] },
    { name: 'mail from the warehouse.txt', text: `${MADE}\nFrom: warehouse desk, Kestrelay\nSubject: how we receive goods\n\nHello,\n\nThe Kestrelay Bengaluru Warehouse takes no trucks after 18:00.\nWashing machines must stay upright and are never stacked more than two high.\nThe canteen is closed next week.\nOur own van brings spare parts to Chakan at 11:00 on the first Tuesday of the month.\n\nThanks\n` },
    { name: 'mail from finance.txt', text: `${MADE}\nFrom: finance, Kestrelay\nSubject: payment\n\nHello,\n\nPlease note that we pay invoices within 60 days from the invoice date.\n\nRegards\n` },
  ];
}
