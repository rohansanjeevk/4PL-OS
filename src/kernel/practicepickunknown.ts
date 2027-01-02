// Identify practice pick lines whose units cannot be expressed in known pallet quantities.
import type { WmsState, WmsPick, WmsPallet } from './wms';
import type { TeamKind } from './teamkind';
import type { Workspace } from './work';
import { practicePickScopeSafe } from './practicepickcontention';

export interface PracticePickUnknown { customerId: string; pickId: string; orderRef: string; sku: string }
/** A zero pallet quantity alongside positive units is unknown, not a zero requirement. */
export function practicePickUnknown(st: WmsState, ws: Workspace, teamKind: TeamKind, canSimulate: boolean): PracticePickUnknown[] | null {
  if (ws !== 'sandbox' || teamKind !== '4pl' || !canSimulate) return null;
  const groups = new Map<string, WmsPick[]>();
  for (const p of st.picks.values()) { const group = groups.get(p.customerId) ?? []; group.push(p); groups.set(p.customerId, group); }
  const stock = new Map<string, WmsPallet[]>();
  for (const pallet of st.pallets.values()) { const group = stock.get(pallet.customerId) ?? []; group.push(pallet); stock.set(pallet.customerId, group); }
  const out: PracticePickUnknown[] = [];
  for (const [customerId, picks] of groups) {
    const customer = st.customers.get(customerId);
    const pallets = stock.get(customerId) ?? [];
    if (!customer || !practicePickScopeSafe(st, customer, picks, pallets)) continue;
    for (const p of picks) {
      if (p.status === 'dispatched') continue;
      const seen = new Set<string>();
      for (const line of p.lines) {
        if (typeof line.sku !== 'string' || !line.sku.trim() || seen.has(line.sku)) continue;
        if (line.pallets === 0 && Number.isFinite(line.units) && line.units > 0) {
          seen.add(line.sku);
          out.push({ customerId, pickId: p.pickId, orderRef: p.orderRef, sku: line.sku });
        }
      }
    }
  }
  return out;
}

/** An invented, read-only mixed-line case; it is not a customer's order or a recorded pick. */
export function practicePickUnknownExample(ws: Workspace, teamKind: TeamKind, canSimulate: boolean): PracticePickUnknown[] | null {
  if (ws !== 'sandbox' || teamKind !== '4pl' || !canSimulate) return null;
  const example = {
    customers: new Map([['example-customer', { id: 'example-customer', site: 'example-site', simulated: true }]]),
    asns: new Map(), pallets: new Map(),
    picks: new Map([['example-list', { pickId: 'example-list', customerId: 'example-customer', orderRef: 'EXAMPLE-ORDER', simulated: true, status: 'open', picked: [], lines: [{ sku: 'EXAMPLE-UNKNOWN', pallets: 0, units: 8 }, { sku: 'EXAMPLE-KNOWN', pallets: 1, units: 10 }] }]]),
  } as unknown as WmsState;
  return practicePickUnknown(example, ws, teamKind, canSimulate);
}
