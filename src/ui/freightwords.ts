// Plain words for the freight terms on the invoice check (#1621, #1628): what a finance head who does not book freight would say.
// Shown in place of the audit's own names; the names in a file, and what the audit matches on, stay as they are.
const LABEL: Record<string, string> = { Equipment: 'Truck or container type', Per: 'Charged for each', 'Free time': 'Days before waiting is charged' };
export const labelOf = (label: string) => LABEL[label] ?? label;

/** What each file is, for the screen. */
export const FILE_HELP = {
  invoices: 'One row for each charge on an invoice: the invoice number, carrier, date, the shipment’s reference (container, lorry receipt, air waybill or bill of lading number), from and to, the charge and its amount. You confirm the rows read from a PDF.',
  rates: 'One row for each price: the carrier, from and to, the rate, and what it is charged for each (container, trip, kg). Leave the charge empty for the freight itself; use a row of its own for each extra, such as fuel, port handling, documents or loading. Prices that change with weight or truck size are listed as not checked. You confirm the rows read from a PDF.',
};

const SAID: [RegExp, string][] = [
  [/; 0 could not be, listed with the reason/g, ''],
  [/\bThe milestones that prove\b/g, 'The dates that prove'],
  [/\bfor the equipment\b/g, 'for this truck or container type'],
  [/\bequipment\b/g, 'truck or container type'],
  [/\bgate-out\b/g, 'leaving the port (gate-out)'],
];
/** A reason or a piece of evidence in plainer words. */
export const plainly = (s: string) => SAID.reduce((a, [from, to]) => a.replace(from, to), s);

const TERMS: [RegExp, string, string][] = [
  [/\bTHC\b|terminal handling/i, 'Terminal handling (THC)', 'what the port or airport terminal charges to move a container on and off the ship or plane'],
  [/\bdemurrage\b/i, 'Demurrage', 'a charge for leaving a container at the port after the free days'],
  [/\bdetention\b/i, 'Detention', 'a charge for keeping the carrier’s container or truck longer than the free time'],
  [/\bbase freight\b/i, 'Base freight', 'the price of the journey itself, before fuel and other extras'],
  [/\bbunker\b|\bfuel surcharge\b/i, 'Fuel or bunker surcharge', 'an extra that follows the price of fuel'],
  [/\bpeak season\b/i, 'Peak season surcharge', 'an extra some carriers add in busy months'],
  [/\bdelivery order\b/i, 'Delivery order', 'the paper that lets you collect the goods, with a fee for issuing it'],
  [/\breverse charge\b/i, 'Reverse charge', 'you pay the GST to the government yourself, so the carrier should not bill it'],
];
/** The terms that a report uses, explained: only those that are in it. */
export const termsIn = (text: string) => TERMS.filter(([re]) => re.test(text)).map(([, term, means]) => ({ term, means }));
