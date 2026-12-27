// Narrow Zoho Books sales-order practice reader (#551). Synthetic files only; no connection or writes.
import { CLIENT, LOC } from './ref';
import type { Order, OrderLine } from './orders';
import type { Workspace } from './work';
import type { NetSuitePracticeMapping } from './netsuitepractice';

type Obj = Record<string, unknown>;
/** Explicit local customer, unit-matched item and planning values; physical figures are not measured here. */
export type ZohoPracticeMapping = NetSuitePracticeMapping;
export interface ZohoCandidate { order: Order; sourceId: string; simulated: true; mappingSupplied: true }
export interface ZohoRead { records: ZohoCandidate[]; refused: { index: number; reason: string }[]; simulated: true; error?: string }
const obj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown) => typeof x === 'string' && x.trim() === x && x.length > 0 && x.length <= 120 ? x : '';
const value = <T>(o: Record<string, T>, k: string): T | undefined => Object.hasOwn(o, k) ? o[k] : undefined;
function unpack(text: string): { records: unknown[]; error?: string } {
  if (new TextEncoder().encode(text).length > 2_000_000) return { records: [], error: 'File exceeds 2 MB.' };
  let j: unknown; try { j = JSON.parse(text); } catch { return { records: [], error: 'Invalid JSON.' }; }
  if (!obj(j) || j.code !== 0) return { records: [], error: 'Expected a successful Zoho Books response.' };
  if (j.page_context !== undefined && (!obj(j.page_context) || j.page_context.has_more_page !== false || (j.page_context.page !== undefined && j.page_context.page !== 1))) return { records: [], error: 'Paged responses are not complete; provide a complete practice response.' };
  const records = Array.isArray(j.salesorder) ? j.salesorder : obj(j.salesorder) ? [j.salesorder] : null;
  if (!records || records.length > 1000) return { records: [], error: 'Expected at most 1000 complete sales-order details.' };
  return { records };
}
/** Produce complete order candidates only when every required local field is supplied explicitly. */
export function readZohoOrders(ws: Workspace, text: string, mapping: ZohoPracticeMapping): ZohoRead {
  const out: ZohoRead = { records: [], refused: [], simulated: true };
  if (ws !== 'sandbox') return { ...out, error: 'Zoho practice files are available only in the sandbox.' };
  const data = unpack(text); if (data.error) return { ...out, error: data.error };
  if (!obj(mapping) || !obj(mapping.customers) || !obj(mapping.items) || !obj(mapping.orders)) return { ...out, error: 'Explicit customer, item and order mappings are required.' };
  const ids = data.records.map(r => obj(r) ? str(r.salesorder_id) : ''), refs = data.records.map(r => obj(r) ? str(r.salesorder_number) : '');
  const mappedIds = ids.map(id => id && value(mapping.orders, id)?.id).filter(Boolean);
  data.records.forEach((r, i) => {
    const reject = (reason: string) => out.refused.push({ index: i + 1, reason });
    if (!obj(r)) return reject('Sales order must be an object.');
    const id = ids[i], ref = refs[i], customer = str(r.customer_id), clientId = customer && value(mapping.customers, customer), ext = id && value(mapping.orders, id), sub = r.line_items;
    if (!id || !ref || ids.filter(x => x === id).length !== 1 || refs.filter(x => x === ref).length !== 1) return reject('Order id and reference must be present and unique.');
    if (r.status !== 'open') return reject('Only an open practice sales order is supported.');
    if (!clientId || !Object.hasOwn(CLIENT, clientId)) return reject('Customer needs an explicit existing client mapping.');
    if (!ext || !str(ext.id) || mappedIds.filter(x => x === ext.id).length !== 1 || !Object.hasOwn(LOC, ext.origin) || !Object.hasOwn(LOC, ext.destination) || !Number.isFinite(ext.readyAt) || !Number.isFinite(ext.requiredAt) || ext.requiredAt < ext.readyAt || !str(ext.incoterm)) return reject('Order needs unique id, mapped places, explicit ready/required times and incoterm.');
    if (!Array.isArray(sub) || !sub.length || sub.length > 200) return reject('Order needs 1 to 200 complete line items.');
    const lines: OrderLine[] = [], seen = new Set<string>();
    for (const line of sub) {
      if (!obj(line)) return reject('A line item is not an object.');
      const lineId = str(line.line_item_id), itemId = str(line.item_id), unit = str(line.unit), qty = line.quantity, item = itemId && value(mapping.items, itemId);
      if (!lineId || seen.has(lineId) || !itemId || line.product_type !== 'goods' || !unit || typeof qty !== 'number' || !Number.isFinite(qty) || qty <= 0 || qty > 1e10 || !item || !str(item.sku) || !str(item.description) || item.unit !== unit || !Number.isFinite(item.weightKg) || item.weightKg < 0 || !Number.isFinite(item.volumeCbm) || item.volumeCbm < 0) return reject('Each line needs a unique id, goods item, positive quantity and explicit unit-matched item mapping with physical figures.');
      const weightKg = qty * item.weightKg, volumeCbm = qty * item.volumeCbm;
      if (!Number.isFinite(weightKg) || !Number.isFinite(volumeCbm)) return reject('Mapped item totals are too large.');
      seen.add(lineId); lines.push({ sku: item.sku, description: item.description, qty, weightKg, volumeCbm });
    }
    const weightKg = lines.reduce((n, l) => n + l.weightKg, 0), volumeCbm = lines.reduce((n, l) => n + l.volumeCbm, 0);
    if (!Number.isFinite(weightKg) || !Number.isFinite(volumeCbm)) return reject('Mapped order totals are too large.');
    out.records.push({ order: { id: ext.id, ref, clientId, origin: ext.origin, destination: ext.destination, readyAt: ext.readyAt, requiredAt: ext.requiredAt, incoterm: ext.incoterm, lines, weightKg, volumeCbm }, sourceId: id, simulated: true, mappingSupplied: true });
  });
  return out;
}
export function zohoPracticeSample(ws: Workspace) {
  if (ws !== 'sandbox') throw new Error('Zoho practice files are available only in the sandbox.');
  const sample = { code: 0, salesorder: { salesorder_id: 'SIM-ZOHO-1', salesorder_number: 'SIM-ZOHO-SO-1', status: 'open', customer_id: 'SIM-CUST-1', line_items: [{ line_item_id: 'SIM-LINE-1', item_id: 'SIM-ITEM-1', product_type: 'goods', quantity: 2, unit: 'Nos' }] } };
  const mapping: ZohoPracticeMapping = { customers: { 'SIM-CUST-1': 'KES' }, items: { 'SIM-ITEM-1': { sku: 'SIM-SKU-1', description: 'Practice item', unit: 'Nos', weightKg: 5, volumeCbm: 0.1 } }, orders: { 'SIM-ZOHO-1': { id: 'SIM-ORDER-ZOHO-1', origin: 'BHW', destination: 'GGN', readyAt: Date.UTC(2026, 11, 20), requiredAt: Date.UTC(2026, 11, 24), incoterm: 'DAP' } } };
  return { text: JSON.stringify(sample), mapping, simulated: true as const };
}
