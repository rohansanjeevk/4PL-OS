// Limited synthetic Dynamics 365 Finance and Operations OData practice reader (#551). No connection or writes.
import { CLIENT, LOC } from './ref';
import type { Order, OrderLine } from './orders';
import type { Workspace } from './work';
type Obj = Record<string, unknown>;
/** Use an unambiguous company/key pair for all supplied mappings. */
export const dynamicsKey = (company: string, id: string) => JSON.stringify([company, id]);
export interface DynamicsPracticeMapping {
  customers: Record<string, string>;
  items: Record<string, { sku: string; description: string; unit: string; weightKg: number; volumeCbm: number }>;
  orders: Record<string, { id: string; origin: string; destination: string; readyAt: number; requiredAt: number; incoterm: string }>;
}
export interface DynamicsCandidate { order: Order; company: string; simulated: true; mappingSupplied: true }
export interface DynamicsRead { records: DynamicsCandidate[]; refused: { kind: 'header' | 'line'; index: number; reason: string }[]; simulated: true; error?: string }
const obj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown) => typeof x === 'string' && x.trim() === x && x.length > 0 && x.length <= 120 ? x : '';
const value = <T>(o: Record<string, T>, k: string): T | undefined => Object.hasOwn(o, k) ? o[k] : undefined;
function rows(text: string): { rows: unknown[]; error?: string } {
  if (new TextEncoder().encode(text).length > 2_000_000) return { rows: [], error: 'File exceeds 2 MB.' };
  let j: unknown; try { j = JSON.parse(text); } catch { return { rows: [], error: 'Invalid JSON.' }; }
  if (!obj(j) || !Array.isArray(j.value) || j.value.length > 1000 || j['@odata.nextLink']) return { rows: [], error: 'A complete OData value list of at most 1000 records is required.' };
  return { rows: j.value };
}
/** Join complete header/line practice files. Refuse a whole order if any linked line cannot be mapped. */
export function readDynamicsOrders(ws: Workspace, headersText: string, linesText: string, mapping: DynamicsPracticeMapping): DynamicsRead {
  const out: DynamicsRead = { records: [], refused: [], simulated: true };
  if (ws !== 'sandbox') return { ...out, error: 'Dynamics practice files are available only in the sandbox.' };
  const headers = rows(headersText), lines = rows(linesText);
  if (headers.error || lines.error) return { ...out, error: headers.error ?? lines.error };
  if (!obj(mapping) || !obj(mapping.customers) || !obj(mapping.items) || !obj(mapping.orders)) return { ...out, error: 'Explicit customer, item and order mappings are required.' };
  const headerKeys = headers.rows.map(h => obj(h) && str(h.dataAreaId) && str(h.SalesOrderNumber) ? dynamicsKey(str(h.dataAreaId), str(h.SalesOrderNumber)) : '');
  const refs = headers.rows.map(h => obj(h) ? str(h.SalesOrderNumber) : '');
  const mappedIds = headerKeys.map(k => k && value(mapping.orders, k)?.id).filter(Boolean);
  const grouped = new Map<string, { raw: unknown; index: number }[]>();
  let unattributable = false;
  lines.rows.forEach((raw, i) => {
    const company = obj(raw) ? str(raw.dataAreaId) : '', ref = obj(raw) ? str(raw.SalesOrderNumber) : '', key = company && ref ? dynamicsKey(company, ref) : '';
    if (!key || !headerKeys.includes(key)) {
      if (!key) unattributable = true;
      out.refused.push({ kind: 'line', index: i + 1, reason: 'Line has no matching company and order header.' }); return;
    }
    const list = grouped.get(key) ?? []; list.push({ raw, index: i + 1 }); grouped.set(key, list);
  });
  if (unattributable) return { ...out, error: 'A line lacks a company or order key; no order can be safely completed.' };
  headers.rows.forEach((h, i) => {
    const reject = (reason: string) => out.refused.push({ kind: 'header', index: i + 1, reason });
    if (!obj(h)) return reject('Header must be an object.');
    const company = str(h.dataAreaId), ref = refs[i], key = headerKeys[i], customer = str(h.OrderingCustomerAccountNumber);
    if (!company || !ref || !key || headerKeys.filter(x => x === key).length !== 1 || refs.filter(x => x === ref).length !== 1) return reject('Company and order reference must be present and unambiguous in this file.');
    const clientId = customer && value(mapping.customers, dynamicsKey(company, customer)), ext = value(mapping.orders, key), input = grouped.get(key) ?? [];
    if (!clientId || !Object.hasOwn(CLIENT, clientId)) return reject('Customer needs an explicit existing client mapping for this company.');
    if (!ext || !str(ext.id) || mappedIds.filter(x => x === ext.id).length !== 1 || !Object.hasOwn(LOC, ext.origin) || !Object.hasOwn(LOC, ext.destination) || !Number.isFinite(ext.readyAt) || !Number.isFinite(ext.requiredAt) || ext.requiredAt < ext.readyAt || !str(ext.incoterm)) return reject('Order needs unique id, mapped places, explicit ready/required times and incoterm.');
    if (!input.length || input.length > 200) return reject('Order needs 1 to 200 linked lines.');
    const orderLines: OrderLine[] = [], seen = new Set<string>();
    for (const entry of input) {
      const line = entry.raw;
      if (!obj(line)) return reject(`Line ${entry.index} is not an object.`);
      const lot = str(line.InventoryLotId), itemNo = str(line.ItemNumber), unit = str(line.SalesUnitSymbol), qty = line.OrderedSalesQuantity, item = itemNo && value(mapping.items, dynamicsKey(company, itemNo));
      if (!lot || seen.has(lot) || !itemNo || !unit || typeof qty !== 'number' || !Number.isFinite(qty) || qty <= 0 || qty > 1e10 || !item || !str(item.sku) || !str(item.description) || item.unit !== unit || !Number.isFinite(item.weightKg) || item.weightKg < 0 || !Number.isFinite(item.volumeCbm) || item.volumeCbm < 0) return reject(`Line ${entry.index} needs a unique lot id, positive quantity and an explicit unit-matched item mapping with physical figures.`);
      const weightKg = qty * item.weightKg, volumeCbm = qty * item.volumeCbm;
      if (!Number.isFinite(weightKg) || !Number.isFinite(volumeCbm)) return reject(`Line ${entry.index} has totals that are too large.`);
      seen.add(lot); orderLines.push({ sku: item.sku, description: item.description, qty, weightKg, volumeCbm });
    }
    const weightKg = orderLines.reduce((n, l) => n + l.weightKg, 0), volumeCbm = orderLines.reduce((n, l) => n + l.volumeCbm, 0);
    if (!Number.isFinite(weightKg) || !Number.isFinite(volumeCbm)) return reject('Mapped order totals are too large.');
    out.records.push({ order: { id: ext.id, ref, clientId, origin: ext.origin, destination: ext.destination, readyAt: ext.readyAt, requiredAt: ext.requiredAt, incoterm: ext.incoterm, lines: orderLines, weightKg, volumeCbm }, company, simulated: true, mappingSupplied: true });
  });
  return out;
}
export function dynamicsPracticeSample(ws: Workspace) {
  if (ws !== 'sandbox') throw new Error('Dynamics practice files are available only in the sandbox.');
  const company = 'SIM', ref = 'SIM-D365-1', customer = 'SIM-CUST-1', item = 'SIM-ITEM-1';
  const headers = { value: [{ dataAreaId: company, SalesOrderNumber: ref, OrderingCustomerAccountNumber: customer }] };
  const lines = { value: [{ dataAreaId: company, SalesOrderNumber: ref, InventoryLotId: 'SIM-LOT-1', ItemNumber: item, OrderedSalesQuantity: 2, SalesUnitSymbol: 'ea' }] };
  const mapping: DynamicsPracticeMapping = { customers: { [dynamicsKey(company, customer)]: 'KES' }, items: { [dynamicsKey(company, item)]: { sku: 'SIM-SKU-1', description: 'Practice item', unit: 'ea', weightKg: 5, volumeCbm: 0.1 } }, orders: { [dynamicsKey(company, ref)]: { id: 'SIM-D365-ORDER-1', origin: 'BHW', destination: 'GGN', readyAt: Date.UTC(2026, 11, 20), requiredAt: Date.UTC(2026, 11, 24), incoterm: 'DAP' } } };
  return { headers: JSON.stringify(headers), lines: JSON.stringify(lines), mapping, simulated: true as const };
}
