// The blank sheets a visitor can fill in (#1621), for somebody whose rates are only in emails. The headings are the audit's own
// names for its columns, so a filled sheet needs no matching. The first cell of an example row says EXAMPLE and a number, and
// ui/InvoiceCheck.tsx leaves such rows out.
import { PROSPECT_FIELDS, type ProspectFile } from '@/kernel/prospect';

type Which = Extract<ProspectFile, 'invoices' | 'rates'>;
const ROWS: Record<Which, { file: string; keys: string[]; examples: string[][] }> = {
  invoices: {
    file: 'freight-invoices-blank.xlsx',
    keys: ['invoice', 'carrier', 'date', 'ref', 'origin', 'destination', 'charge', 'amount', 'currency', 'equipment', 'total'],
    examples: [
      ['EXAMPLE 1', 'Sample Roadways', '05 Nov 2026', 'LR1001', 'Pune', 'Delhi', 'Freight', '48500', 'INR', '32 ft MXL', '49300'],
      ['EXAMPLE 1', 'Sample Roadways', '05 Nov 2026', 'LR1001', 'Pune', 'Delhi', 'Loading', '800', 'INR', '32 ft MXL', '49300'],
    ],
  },
  rates: {
    file: 'agreed-rates-blank.xlsx',
    keys: ['carrier', 'origin', 'destination', 'rate', 'charge', 'per', 'equipment', 'currency', 'validFrom', 'validTo'],
    examples: [
      ['EXAMPLE 1', 'Pune', 'Delhi', '45000', 'Freight', 'trip', '32 ft MXL', 'INR', '01 Apr 2026', '31 Mar 2027'],
      ['EXAMPLE 2', 'Pune', 'Delhi', '800', 'Loading', 'trip', '32 ft MXL', 'INR', '01 Apr 2026', '31 Mar 2027'],
    ],
  },
};
/** Plainer headings that the audit also knows its columns by. */
const HEADING: Record<string, string> = { equipment: 'Truck type', per: 'Charged per' };
export const blankName = (f: Which) => ROWS[f].file;
export const blankRows = (f: Which): string[][] => [ROWS[f].keys.map((k) => HEADING[k] ?? PROSPECT_FIELDS[f].fields.find((x) => x.key === k)!.label), ...ROWS[f].examples];
