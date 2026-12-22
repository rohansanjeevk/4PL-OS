// What the Processes hub counts from (#728), built once from the kernel so every screen that shows the hub's counts
// (the hub, the Executive home, the control room, #835) reads the very same facts.
import { useMemo } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { ProcessFacts } from '@/kernel/processstatus';

export function useProcessFacts(): ProcessFacts {
  const k = useKernel();
  return useMemo(
    () => ({
      now: k.now,
      events: k.events,
      shipments: k.list,
      exceptions: k.exceptions,
      orders: [...k.orders.values()],
      loads: [...k.loads.values()],
      invoices: k.invoices,
      clientInvoices: k.clientInvoices,
      plans: k.plans,
      claims: k.claims,
      rateCards: k.rateCards.size,
      cards: k.rateCards,
      rfqs: k.rfqs,
      clientContracts: k.clientContracts,
    }),
    [k.now, k.events, k.list, k.exceptions, k.orders, k.loads, k.invoices, k.clientInvoices, k.plans, k.claims, k.rateCards, k.rfqs, k.clientContracts],
  );
}
