// The kernel's heavy projections as worker tasks (#675 slice 4). Each takes and returns plain,
// structured-cloneable data (Maps of plain values; no functions), so the same call gives the same
// answer in a worker or on the main thread. `contractFor` is a closure, so the audit task returns the
// contracts it worked out and the main thread rebuilds the lookup with makeContractFor (audit.ts).
// Callers pass only the events each projection reads (slice 3's declared types), not the whole log.
import { deriveExceptions, type RuleHit } from '../rules';
import { accruals, matchInvoices, projectAudit } from '../audit';
import type { Gate } from '../surcharges';
import { scorecards, type LoadState, type TenderState } from '../orders';
import type { KernelEvent, ShipmentState } from '../types';

export const PROJECTION_TASKS = {
  /** exception derivation over the fleet; flow is only the exception-workflow events */
  exceptions: (shipments: Map<string, ShipmentState>, flow: KernelEvent[], now: number, extra: { shipmentId: string; rule: string; hit: RuleHit }[]) =>
    deriveExceptions(shipments, flow, now, Infinity, extra),
  /** freight audit: project + match + accruals in one trip, since they share the contract cache */
  audit: (events: KernelEvent[], shipments: Map<string, ShipmentState>, loads: Map<string, LoadState>, gates: Map<string, Gate> | undefined, sandbox: boolean, archived?: Map<string, ShipmentState>) => {
    const p = projectAudit(events, shipments, loads, gates, sandbox, undefined, archived);
    const m = matchInvoices(p);
    return {
      cards: p.cards,
      fx: p.fx,
      invoices: p.invoices,
      flow: p.flow,
      evidence: p.evidence,
      matched: { invoices: m.invoices, contracts: m.contracts, loadByShipment: m.loadByShipment },
      accrualRows: accruals(shipments, m.contractFor, m.invoices),
    };
  },
  /** carrier scorecards from shipment outcomes and tender responses */
  scorecards: (ships: ShipmentState[], tenders: TenderState[]) => scorecards(ships, tenders),
};
export type ProjectionTaskName = keyof typeof PROJECTION_TASKS;
export type ProjectionTaskArgs<N extends ProjectionTaskName> = Parameters<(typeof PROJECTION_TASKS)[N]>;
export type ProjectionTaskResult<N extends ProjectionTaskName> = Awaited<ReturnType<(typeof PROJECTION_TASKS)[N]>>;
