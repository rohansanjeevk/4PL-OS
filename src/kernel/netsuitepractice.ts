// Narrow NetSuite REST sales-order practice reader (#551). Synthetic files only; no connection or writes.
import { CLIENT, LOC } from './ref';
import type { Order, OrderLine } from './orders';
import type { Workspace } from './work';

type Obj = Record<string, unknown>;
export interface NetSuitePracticeMapping {
  customers: Record<string, string>;
  /** Per source unit, explicitly supplied by the user; not measured by this reader. */
  items: Record<string, { sku: string; description: string; unit: string; weightKg: number; volumeCbm: number }>;
  orders: Record<string, { id: string; origin: string; destination: string; readyAt: number; requiredAt: number; incoterm: string }>;
}
export interface NetSuiteCandidate { order: Order; sourceId: string; simulated: true; mappingSupplied: true }
export interface NetSuiteRead { records: NetSuiteCandidate[]; refused: { index: number; reason: string }[]; simulated: true; error?: string }
const obj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown) => typeof x === 'string' && x.trim() === x && x.length > 0 && x.length <= 120 ? x : '';
const identifier = (x: unknown) => str(x) || (typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 ? String(x) : '');
const value = <T>(o: Record<string, T>, k: string): T | undefined => Object.hasOwn(o, k) ? o[k] : undefined;
const next = (x: Obj) => x.hasMore === true || (Array.isArray(x.links) && x.links.some(l => obj(l) && l.rel === 'next')) || (typeof x.offset === 'number' && x.offset !== 0);
function unpack(text: string): { records: unknown[]; error?: string } {
  if (new TextEncoder().encode(text).length > 2_000_000) return { records: [], error: 'File exceeds 2 MB.' };
  let j: unknown; try { j = JSON.parse(text); } catch { return { records: [], error: 'Invalid JSON.' }; }
  if (!obj(j)) return { records: [], error: 'Expected a NetSuite sales-order object or complete collection.' };
  if (Array.isArray(j.items)) {
    if (next(j) || j.hasMore !== false || !Number.isInteger(j.totalResults) || j.totalResults !== j.items.length || j.items.length > 1000) return { records: [], error: 'A complete collection of at most 1000 records is required.' };
    return { records: j.items };
  }
  return { records: [j] };
}
/** Return complete, labelled order candidates only when every required mapping is explicitly supplied. */
export function readNetSuiteOrders(ws: Workspace, text: string, mapping: NetSuitePracticeMapping): NetSuiteRead {
  const out: NetSuiteRead = { records: [], refused: [], simulated: true };
  if (ws !== 'sandbox') return { ...out, error: 'NetSuite practice files are available only in the sandbox.' };
  const data = unpack(text); if (data.error) return { ...out, error: data.error };
  if (!obj(mapping) || !obj(mapping.customers) || !obj(mapping.items) || !obj(mapping.orders)) return { ...out, error: 'Explicit customer, item and order mappings are required.' };
  const ids = data.records.map(r => obj(r) ? identifier(r.id) : ''), refs = data.records.map(r => obj(r) ? str(r.tranId) : '');
  const mappedIds = ids.map(id => id && value(mapping.orders, id)?.id).filter(Boolean);
  data.records.forEach((r, i) => {
    const reject = (reason: string) => out.refused.push({ index: i + 1, reason });
    if (!obj(r)) return reject('Sales order must be an object.');
    const id = ids[i], ref = refs[i], customer = obj(r.entity) ? identifier(r.entity.id) : '', clientId = customer && value(mapping.customers, customer), ext = id && value(mapping.orders, id), sub = r.item;
    if (!id || !ref || ids.filter(x => x === id).length !== 1 || refs.filter(x => x === ref).length !== 1) return reject('Order id and transaction reference must be present and unique.');
    if (!clientId || !Object.hasOwn(CLIENT, clientId)) return reject('Customer needs an explicit existing client mapping.');
    if (!ext || !str(ext.id) || mappedIds.filter(x => x === ext.id).length !== 1 || !Object.hasOwn(LOC, ext.origin) || !Object.hasOwn(LOC, ext.destination) || !Number.isFinite(ext.readyAt) || !Number.isFinite(ext.requiredAt) || ext.requiredAt < ext.readyAt || !str(ext.incoterm)) return reject('Order needs unique id, mapped places, explicit ready/required times and incoterm.');
    if (!obj(sub) || !Array.isArray(sub.items) || !sub.items.length || sub.items.length > 200 || next(sub) || sub.hasMore !== false || !Number.isInteger(sub.totalResults) || sub.totalResults !== sub.items.length) return reject('Order needs a complete expanded item collection.');
    const lines: OrderLine[] = [];
    for (const line of sub.items) {
      if (!obj(line)) return reject('An item is not an object.');
      const sourceId = obj(line.item) ? identifier(line.item.id) : '', unit = obj(line.units) ? identifier(line.units.id) : '', qty = line.quantity, item = sourceId && value(mapping.items, sourceId);
      if (!sourceId || !unit || typeof qty !== 'number' || !Number.isFinite(qty) || qty <= 0 || qty > 1e10 || !item || !str(item.sku) || !str(item.description) || item.unit !== unit || !Number.isFinite(item.weightKg) || item.weightKg < 0 || !Number.isFinite(item.volumeCbm) || item.volumeCbm < 0) return reject('Each line needs an item, positive quantity and an explicit unit-matched item mapping with physical figures.');
      const weightKg = qty * item.weightKg, volumeCbm = qty * item.volumeCbm;
      if (!Number.isFinite(weightKg) || !Number.isFinite(volumeCbm)) return reject('Mapped item totals are too large.');
      lines.push({ sku: item.sku, description: item.description, qty, weightKg, volumeCbm });
    }
    const weightKg = lines.reduce((n, l) => n + l.weightKg, 0), volumeCbm = lines.reduce((n, l) => n + l.volumeCbm, 0);
    if (!Number.isFinite(weightKg) || !Number.isFinite(volumeCbm)) return reject('Mapped order totals are too large.');
    out.records.push({ order: { id: ext.id, ref, clientId, origin: ext.origin, destination: ext.destination, readyAt: ext.readyAt, requiredAt: ext.requiredAt, incoterm: ext.incoterm, lines, weightKg, volumeCbm }, sourceId: id, simulated: true, mappingSupplied: true });
  });
  return out;
}
export function netSuitePracticeSample(ws: Workspace) {
  if (ws !== 'sandbox') throw new Error('NetSuite practice files are available only in the sandbox.');
  const sample = { id: 'SIM-NS-1', tranId: 'SIM-NS-SO-1', entity: { id: 'SIM-CUST-1' }, item: { hasMore: false, totalResults: 1, items: [{ item: { id: 'SIM-ITEM-1' }, units: { id: 'EA' }, quantity: 2 }] } };
  const mapping: NetSuitePracticeMapping = { customers: { 'SIM-CUST-1': 'KES' }, items: { 'SIM-ITEM-1': { sku: 'SIM-SKU-1', description: 'Practice item', unit: 'EA', weightKg: 5, volumeCbm: 0.1 } }, orders: { 'SIM-NS-1': { id: 'SIM-ORDER-NS-1', origin: 'BHW', destination: 'GGN', readyAt: Date.UTC(2026, 11, 20), requiredAt: Date.UTC(2026, 11, 24), incoterm: 'DAP' } } };
  return { text: JSON.stringify(sample), mapping, simulated: true as const };
}
