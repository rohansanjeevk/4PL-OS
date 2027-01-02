// Read-only comparison of remaining practice pick demand against shared stored practice stock.
import type { WmsState, WmsPick, WmsPallet, WmsCustomer } from './wms';
import type { TeamKind } from './teamkind';
import type { Workspace } from './work';

export interface PracticePickOrderRef { pickId: string; orderRef: string }
export interface PracticePickContention { customerId: string; sku: string; remainingPallets: number; storedPallets: number; orders: PracticePickOrderRef[] }
interface Demand { remaining: number; picks: Set<string>; unknown: boolean }

/** Keep the shared-stock and unknown-quantity views on the same all-practice scope. */
export function practicePickScopeSafe(st: WmsState, customer: WmsCustomer, allPicks: readonly WmsPick[], pallets: readonly WmsPallet[]): boolean {
  if (customer.simulated !== true) return false;
  const isPracticePallet = (p: { customerId: string; site: string; asnId: string }) => p.customerId === customer.id && p.site === customer.site && st.asns.get(p.asnId)?.customerId === customer.id && st.asns.get(p.asnId)?.simulated === true;
  if (new Set(allPicks.map((p) => p.pickId)).size !== allPicks.length || allPicks.some((p) => p.simulated !== true || typeof p.pickId !== 'string' || !p.pickId.trim() || typeof p.orderRef !== 'string' || !['open', 'picking', 'picked', 'dispatched'].includes(p.status) || !Array.isArray(p.lines) || !Array.isArray(p.picked) || p.lines.some((l) => typeof l.sku !== 'string' || !l.sku.trim()) || p.picked.some((x) => !isPracticePallet(x) || !p.lines.some((l) => l.sku === x.sku))) || pallets.some((p) => !isPracticePallet(p) || typeof p.sku !== 'string' || !p.sku.trim())) return false;
  const locations = pallets.map((p) => JSON.stringify([p.site, p.location]));
  if (new Set(locations).size !== locations.length) return false;
  const palletKeys = [...pallets, ...allPicks.flatMap((p) => p.picked)].map((p) => JSON.stringify([p.site, p.location, p.asnId, p.at]));
  return new Set(palletKeys).size === palletKeys.length;
}

/** A warning is not a reservation or a decision about which list gets stock. */
export function practicePickContention(st: WmsState, ws: Workspace, teamKind: TeamKind, canSimulate: boolean): PracticePickContention[] | null {
  if (ws !== 'sandbox' || teamKind !== '4pl' || !canSimulate) return null;
  const picksByCustomer = new Map<string, WmsPick[]>();
  const stockByCustomer = new Map<string, WmsPallet[]>();
  for (const pick of st.picks.values()) { const group = picksByCustomer.get(pick.customerId) ?? []; group.push(pick); picksByCustomer.set(pick.customerId, group); }
  for (const pallet of st.pallets.values()) { const group = stockByCustomer.get(pallet.customerId) ?? []; group.push(pallet); stockByCustomer.set(pallet.customerId, group); }
  const out: PracticePickContention[] = [];
  for (const customer of st.customers.values()) {
    const allPicks = picksByCustomer.get(customer.id) ?? [];
    const pallets = stockByCustomer.get(customer.id) ?? [];
    if (!practicePickScopeSafe(st, customer, allPicks, pallets)) continue;
    const active = allPicks.filter((p) => p.status === 'open' || p.status === 'picking');
    const activeById = new Map(active.map((p) => [p.pickId, p]));
    const demand = new Map<string, Demand>();
    const stored = new Map<string, number>();
    for (const p of pallets) stored.set(p.sku, (stored.get(p.sku) ?? 0) + 1);
    for (const pick of active) {
      const bySku = new Map<string, { pallets: number; unknown: boolean }>();
      for (const line of pick.lines) {
        if (typeof line.sku !== 'string' || !line.sku.trim()) continue;
        const x = bySku.get(line.sku) ?? { pallets: 0, unknown: false };
        if (!Number.isSafeInteger(line.pallets) || line.pallets < 0 || !Number.isFinite(line.units) || line.units < 0 || (line.pallets === 0 && line.units > 0)) x.unknown = true;
        else { x.pallets += line.pallets; if (!Number.isSafeInteger(x.pallets)) x.unknown = true; }
        bySku.set(line.sku, x);
      }
      for (const [sku, x] of bySku) {
        const item = demand.get(sku) ?? { remaining: 0, picks: new Set<string>(), unknown: false };
        const picked = pick.picked.filter((p) => p.sku === sku).length;
        if (picked > x.pallets) x.unknown = true;
        const remaining = Math.max(0, x.pallets - picked);
        item.unknown ||= x.unknown;
        if (remaining > 0) { item.remaining += remaining; item.picks.add(pick.pickId); }
        if (!Number.isSafeInteger(item.remaining)) item.unknown = true;
        demand.set(sku, item);
      }
    }
    for (const [sku, item] of demand) {
      if (item.unknown || item.picks.size < 2) continue;
      const storedPallets = stored.get(sku) ?? 0;
      if (item.remaining > storedPallets) {
        const orders = [...item.picks].map((id) => ({ pickId: id, orderRef: activeById.get(id)!.orderRef.trim() })).sort((a, b) => a.orderRef.localeCompare(b.orderRef) || a.pickId.localeCompare(b.pickId));
        out.push({ customerId: customer.id, sku, remainingPallets: item.remaining, storedPallets, orders });
      }
    }
  }
  return out;
}
