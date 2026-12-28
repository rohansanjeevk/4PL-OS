// The invoice that opens the public check page (#1621), and what was agreed for it. Every name and figure is made up. Nothing here
// says which lines are wrong: the freight audit is run on it in the visitor's own browser, and says so itself.
import type { Finding } from '@/kernel/prospect';

export const CARRIER = 'Marrowby Line';
export const CUSTOMER = 'Ottertail Home Textiles';
export const NUMBER = 'MRB-20418';
const ONE = 'MRBU 4403861';
const TWO = 'MRBU 7129054';

export interface PracticeLine {
  charge: string;
  /** the container the charge is for; none for the tax on the whole invoice */
  ref: string;
  amount: number;
}
export const LINES: PracticeLine[] = [
  { charge: 'Ocean freight', ref: ONE, amount: 124000 },
  { charge: 'Ocean freight', ref: TWO, amount: 142000 },
  { charge: 'Fuel surcharge', ref: ONE, amount: 19750 },
  { charge: 'Fuel surcharge', ref: TWO, amount: 19750 },
  { charge: 'Terminal handling', ref: ONE, amount: 14500 },
  { charge: 'Terminal handling', ref: TWO, amount: 14500 },
  { charge: 'Equipment repositioning', ref: TWO, amount: 11000 },
  { charge: 'Terminal handling', ref: ONE, amount: 14500 },
  { charge: 'GST at 18%', ref: '', amount: 68400 },
];
/** Per 40 ft container. The agreement lists every charge there is. */
export const AGREED: { charge: string; amount: number }[] = [
  { charge: 'Ocean freight', amount: 124000 },
  { charge: 'Fuel surcharge', amount: 19750 },
  { charge: 'Terminal handling', amount: 14500 },
];
export const BEFORE_TAX = LINES.reduce((t, l) => t + (l.ref ? l.amount : 0), 0);
export const TOTAL = LINES.reduce((t, l) => t + l.amount, 0);
export const rupees = (n: number) => n.toLocaleString('en-IN');

const DATE = '12-Nov-2026';
/** The two sheets as a company would send them, read by the audit's own readers. */
export const SHEETS = {
  invoices: [
    ['Invoice No', 'Carrier', 'Invoice Date', 'Reference', 'From', 'To', 'Mode', 'Equipment', 'Particulars', 'Amount', 'Currency'],
    ...LINES.map((l) => [NUMBER, CARRIER, DATE, l.ref || ONE, 'Nhava Sheva', 'Rotterdam', 'Ocean', '40HC', l.charge, String(l.amount), 'INR']),
  ],
  rates: [
    ['Carrier', 'Origin', 'Destination', 'Charge', 'Per', 'Rate', 'Equipment', 'Currency', 'Valid from', 'Valid to'],
    ...AGREED.map((a) => [CARRIER, 'Nhava Sheva', 'Rotterdam', a.charge, 'container', String(a.amount), '40HC', 'INR', '01-Jan-2026', '31-Dec-2026']),
  ],
};

export interface Mistake {
  line: number; // in LINES
  kind: Finding['kind'];
  /** what the agreement supports, where that is a figure for this line */
  agreed: number | null;
  over: number;
  why: string;
}
/** The freight invoice check itself, run on this invoice. */
export async function check(): Promise<Mistake[]> {
  const { auditProspect, guessProspect } = await import('@/kernel/prospect');
  const pack = guessProspect(SHEETS, true);
  return auditProspect(pack, Date.UTC(2026, 10, 30))
    .findings.map((f) => ({ line: f.row - 2, kind: f.kind, agreed: f.expected ?? null, over: f.recoverable, why: plain(f) }))
    .sort((a, b) => a.line - b.line);
}

/** One plain reason, from the audit's finding and its figures. */
function plain(f: Finding): string {
  const l = LINES[f.row - 2];
  if (f.kind === 'rate') return `The agreed rate is ₹${rupees(f.expected ?? 0)}.`;
  if (f.kind === 'duplicate') return `Already billed on line ${LINES.findIndex((x) => x.charge === l.charge && x.ref === l.ref) + 1}, for the same container.`;
  if (f.kind === 'nobasis') return 'Nothing in the agreement allows this charge.';
  if (f.kind === 'gst') return `On ₹${rupees(BEFORE_TAX)} it should be ₹${rupees(f.expected ?? 0)}.`;
  return f.evidence;
}
