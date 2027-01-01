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
  /** the container the charge is for; none for the invoice's own total, the last thing on the paper */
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
  { charge: 'Invoice total', ref: '', amount: 363600 },
];
/** Per 40 ft container. The agreement lists every charge there is. */
export const AGREED: { charge: string; amount: number }[] = [
  { charge: 'Ocean freight', amount: 124000 },
  { charge: 'Fuel surcharge', amount: 19750 },
  { charge: 'Terminal handling', amount: 14500 },
];
const CHARGES = LINES.filter((l) => l.ref);
/** What the carrier asks for. Amounts are before tax, and the paper says so. */
export const TOTAL = LINES[CHARGES.length].amount;
export const rupees = (n: number) => n.toLocaleString('en-IN');

const DATE = '12-Nov-2026';
/** The two sheets as a company would send them, read by the audit's own readers. */
export const SHEETS = {
  invoices: [
    ['Invoice No', 'Carrier', 'Invoice Date', 'Reference', 'From', 'To', 'Mode', 'Equipment', 'Particulars', 'Amount', 'Invoice total', 'Currency'],
    ...CHARGES.map((l) => [NUMBER, CARRIER, DATE, l.ref, 'Nhava Sheva', 'Rotterdam', 'Ocean', '40HC', l.charge, String(l.amount), String(TOTAL), 'INR']),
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
    .findings.map((f) => ({ line: at(f), kind: f.kind, agreed: f.expected ?? null, over: f.recoverable, why: plain(f) }))
    .sort((a, b) => a.line - b.line);
}

/** Where a finding is on the paper. The sum of the invoice is found on the whole of it, so it is the last line. */
const at = (f: Finding) => (f.kind === 'arithmetic' ? CHARGES.length : f.row - 2);

/** One plain reason, from the audit's finding and its figures. */
function plain(f: Finding): string {
  const l = LINES[at(f)];
  if (f.kind === 'rate') return `The agreed rate is ₹${rupees(f.expected ?? 0)}.`;
  if (f.kind === 'duplicate') return `Already billed on line ${LINES.findIndex((x) => x.charge === l.charge && x.ref === l.ref) + 1}, for the same container.`;
  if (f.kind === 'nobasis') return 'Nothing in the agreement allows this charge.';
  if (f.kind === 'arithmetic') return `The lines add up to ₹${rupees(f.expected ?? 0)}.`;
  return f.evidence;
}
