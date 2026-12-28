// The payment export from Audit (#1594): approved carrier invoices, one a row, for an ERP or accounts payable upload.
import { csvCell } from './feed';
import type { InvoiceState } from './audit';
import type { Ccy } from './orders';

/** Money to the paisa or cent, rounded as the purchase voucher of the accounting export rounds it, so the two files agree. */
const r2 = (v: number) => (Math.round(v * 100) / 100).toFixed(2);

export function paymentCsv(
  batch: string,
  invoices: Pick<InvoiceState, 'partyId' | 'number' | 'date' | 'ccy' | 'total' | 'approvedAmount' | 'matches'>[],
  x: { toInr: (v: number, ccy: Ccy) => number; carrier: (partyId: string) => string | undefined; ref: (shipmentId?: string) => string | undefined },
): string {
  const rows = [['Batch', 'Carrier', 'Invoice', 'Date', 'Currency', 'Billed', 'Approved', 'INR', 'Shipments'].join(',')];
  for (const i of invoices) {
    const approved = i.approvedAmount ?? i.total;
    const refs = [...new Set(i.matches.map((m) => x.ref(m.shipmentId)).filter(Boolean))].join(' ');
    // carrier names and invoice numbers come from carriers' documents: quoted, and never run as a formula (#487)
    rows.push([batch, x.carrier(i.partyId) ?? '', i.number, new Date(i.date).toISOString().slice(0, 10), i.ccy, r2(i.total), r2(approved), r2(x.toInr(approved, i.ccy)), refs].map((v) => csvCell(v)).join(','));
  }
  return rows.join('\n');
}
