// The made-up list that opens the public delivery check (#2160). The marks on it are written here so the page shows at once; a test
// (tests/logic/latepagetest.ts) runs the page's own check on the same rows and holds the two to one answer.
export const COMPANY = 'Ottertail Home Textiles';
export interface Delivery {
  ref: string;
  from: string;
  to: string;
  /** days of November 2026 */
  promised: number;
  delivered: number | null;
}
export const LIST: Delivery[] = [
  { ref: 'OT-311', from: 'Pune', to: 'Delhi', promised: 10, delivered: 10 },
  { ref: 'OT-312', from: 'Mumbai', to: 'Chennai', promised: 11, delivered: 10 },
  { ref: 'OT-313', from: 'Bengaluru', to: 'Kolkata', promised: 12, delivered: 17 },
  { ref: 'OT-314', from: 'Pune', to: 'Hyderabad', promised: 13, delivered: 13 },
  { ref: 'OT-315', from: 'Mumbai', to: 'Chennai', promised: 14, delivered: 16 },
  { ref: 'OT-316', from: 'Pune', to: 'Hyderabad', promised: 15, delivered: null },
  { ref: 'OT-317', from: 'Pune', to: 'Delhi', promised: 16, delivered: 16 },
];
export const FIRST = 9;
export const LAST = 18;
export const late = (x: Delivery) => (x.delivered == null ? 0 : Math.max(0, x.delivered - x.promised));
const day = (d: number) => `2026-11-${String(d).padStart(2, '0')}`;
/** The list as a company would send it. */
export const SHEET = [['Shipment no', 'From', 'To', 'Promised date', 'Delivered on', 'Status'], ...LIST.map((x) => [x.ref, x.from, x.to, day(x.promised), x.delivered == null ? '' : day(x.delivered), x.delivered == null ? '' : 'Delivered'])];
