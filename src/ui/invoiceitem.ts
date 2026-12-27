import type { StagingItem } from '@/kernel/intake';
import { evtId } from '@/kernel/ids';

/** An invoice that is now in the audit leaves the Intake inbox (#1403), unless events in it still wait for a person. */
export async function settleInvoiceItem(k: { me: string; saveStaging: (s: StagingItem) => Promise<unknown> }, item: StagingItem, invoiceId: string): Promise<void> {
  if (item.status !== 'pending' || item.candidates.length) return;
  await k.saveStaging({ ...item, status: 'posted', postedAt: Date.now(), postedBy: k.me, postedEventIds: [evtId('document', 'inv', invoiceId)] });
}
