// Limited synthetic SAP S/4HANA OData practice reader (#551). No transport, writes or provider access.
import { CLIENT, LOC } from './ref';
import type { Order, OrderLine } from './orders';
import type { Workspace } from './work';

type Obj = Record<string, unknown>;
export interface SapPracticeMapping {
  /** SAP sold-to party -> existing local client id. */
  customers: Record<string, string>;
  /** SAP material -> explicitly supplied local item and physical figures per source quantity unit. */
  materials: Record<string, { sku: string; description: string; unit: string; weightKg: number; volumeCbm: number }>;
  /** Reviewed order-specific fields not established by this limited SAP payload. */
  orders: Record<string, { id: string; origin: string; destination: string; readyAt: number; requiredAt: number; incoterm: string }>;
}
export interface SapOrderCandidate {
  order: Order;
  sourceRef: string;
  sourceItems: { item: string; material: string; sku: string; qty: number; unit: string }[];
  simulated: true;
  /** Physical figures and planning details are provided in the mapping, not measured by this reader. */
  mappingSupplied: true;
}
export interface SapDeliveryCandidate {
  ref: string;
  items: { item: string; sourceOrder: string; sourceOrderItem: string; orderId: string; sku: string; qty: number; unit: string }[];
  simulated: true;
}
export interface SapRead<T> { records: T[]; refused: { index: number; reason: string }[]; simulated: true; error?: string }
const obj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown) => typeof x === 'string' && x.trim() === x && x.length > 0 && x.length <= 120 ? x : '';
const value = <T>(o: Record<string, T>, k: string): T | undefined => Object.hasOwn(o, k) ? o[k] : undefined;
const decimal = (x: unknown): number | null => {
  if (typeof x !== 'string' || !/^(?:0|[1-9]\d{0,9})(?:\.\d{1,6})?$/.test(x)) return null;
  const n = Number(x); return Number.isFinite(n) && n > 0 ? n : null;
};
function rows(text: string): { records: unknown[]; error?: string } {
  if (new TextEncoder().encode(text).length > 2_000_000) return { records: [], error: 'File exceeds 2 MB.' };
  let j: unknown; try { j = JSON.parse(text); } catch { return { records: [], error: 'Invalid JSON.' }; }
  if (!obj(j)) return { records: [], error: 'Expected an OData response object.' };
  const d = obj(j.d) ? j.d : j;
  if (d.__next || d['@odata.nextLink']) return { records: [], error: 'Paged responses are not complete; provide a complete practice response.' };
  const r = Array.isArray(d.results) ? d.results : Array.isArray(d.value) ? d.value : obj(j.d) ? [d] : null;
  if (!r || r.length > 1000) return { records: [], error: 'Expected at most 1000 OData records.' };
  return { records: r };
}
function nested(x: unknown): unknown[] | null {
  if (!obj(x) || x.__next || x['@odata.nextLink'] || !Array.isArray(x.results) || !x.results.length || x.results.length > 200) return null;
  return x.results;
}
function start<T>(ws: Workspace, text: string): { out: SapRead<T>; records: unknown[] } {
  const out: SapRead<T> = { records: [], refused: [], simulated: true };
  if (ws !== 'sandbox') return { out: { ...out, error: 'SAP practice files are available only in the sandbox.' }, records: [] };
  const r = rows(text); if (r.error) out.error = r.error;
  return { out, records: r.records };
}
/** Produce complete order candidates only when every missing local field is supplied explicitly. */
export function readSapOrders(ws: Workspace, text: string, mapping: SapPracticeMapping): SapRead<SapOrderCandidate> {
  const { out, records } = start<SapOrderCandidate>(ws, text);
  if (!obj(mapping) || !obj(mapping.customers) || !obj(mapping.materials) || !obj(mapping.orders)) return { ...out, error: 'Explicit client, material and order mappings are required.' };
  const refs = records.map(r => obj(r) ? str(r.SalesOrder) : '');
  const mappedIds = refs.map(ref => ref && value(mapping.orders, ref)?.id).filter(Boolean);
  records.forEach((r, i) => {
    const reject = (reason: string) => out.refused.push({ index: i + 1, reason });
    if (!obj(r)) return reject('Sales order must be an object.');
    const ref = refs[i], soldTo = str(r.SoldToParty), ext = ref && value(mapping.orders, ref), clientId = soldTo && value(mapping.customers, soldTo), items = nested(r.to_Item);
    if (!ref || refs.filter(x => x === ref).length !== 1) return reject('Sales order reference is missing or duplicated.');
    if (!clientId || !Object.hasOwn(CLIENT, clientId)) return reject('Sold-to party needs an explicit existing client mapping.');
    if (!ext || !str(ext.id) || mappedIds.filter(id => id === ext.id).length !== 1 || !Object.hasOwn(LOC, ext.origin) || !Object.hasOwn(LOC, ext.destination) || !Number.isFinite(ext.readyAt) || !Number.isFinite(ext.requiredAt) || ext.requiredAt < ext.readyAt || !str(ext.incoterm)) return reject('Order needs unique id, mapped places, explicit ready/required times and incoterm.');
    if (!items) return reject('Sales order needs a complete expanded item list.');
    const lines: OrderLine[] = [], sourceItems: SapOrderCandidate['sourceItems'] = [], seen = new Set<string>();
    for (const raw of items) {
      if (!obj(raw)) return reject('An item is not an object.');
      const item = str(raw.SalesOrderItem), material = str(raw.Material), unit = str(raw.RequestedQuantityUnit), qty = decimal(raw.RequestedQuantity), m = material && value(mapping.materials, material);
      if (!item || seen.has(item) || !material || !unit || !qty || !m || !str(m.sku) || !str(m.description) || m.unit !== unit || !Number.isFinite(m.weightKg) || m.weightKg < 0 || !Number.isFinite(m.volumeCbm) || m.volumeCbm < 0) return reject('Each item needs a unique id, positive quantity and an explicit unit-matched material mapping with physical figures.');
      const weightKg = qty * m.weightKg, volumeCbm = qty * m.volumeCbm;
      if (!Number.isFinite(weightKg) || !Number.isFinite(volumeCbm)) return reject('Mapped item totals are too large.');
      seen.add(item); lines.push({ sku: m.sku, description: m.description, qty, weightKg, volumeCbm }); sourceItems.push({ item, material, sku: m.sku, qty, unit });
    }
    const weightKg = lines.reduce((n, l) => n + l.weightKg, 0), volumeCbm = lines.reduce((n, l) => n + l.volumeCbm, 0);
    if (!Number.isFinite(weightKg) || !Number.isFinite(volumeCbm)) return reject('Mapped order totals are too large.');
    out.records.push({ order: { id: ext.id, ref, clientId, origin: ext.origin, destination: ext.destination, readyAt: ext.readyAt, requiredAt: ext.requiredAt, incoterm: ext.incoterm, lines, weightKg, volumeCbm }, sourceRef: ref, sourceItems, simulated: true, mappingSupplied: true });
  });
  return out;
}
/** Delivery items are review candidates only; a delivery does not prove a shipment milestone occurred. */
export function readSapDeliveries(ws: Workspace, text: string, orders: readonly SapOrderCandidate[]): SapRead<SapDeliveryCandidate> {
  const { out, records } = start<SapDeliveryCandidate>(ws, text);
  if (!Array.isArray(orders)) return { ...out, error: 'A list of reviewed practice order candidates is required.' };
  const refs = records.map(r => obj(r) ? str(r.DeliveryDocument) : '');
  const batchUsed = new Map<string, number>();
  records.forEach((r, i) => {
    const reject = (reason: string) => out.refused.push({ index: i + 1, reason });
    if (!obj(r)) return reject('Delivery must be an object.');
    const ref = refs[i], list = nested(r.to_DeliveryDocumentItem);
    if (!ref || refs.filter(x => x === ref).length !== 1 || !list) return reject('Delivery needs a unique reference and complete expanded item list.');
    const items: SapDeliveryCandidate['items'] = [], seen = new Set<string>(), used = new Map<string, number>();
    for (const raw of list) {
      if (!obj(raw)) return reject('A delivery item is not an object.');
      const item = str(raw.DeliveryDocumentItem), sourceOrder = str(raw.ReferenceSDDocument), sourceOrderItem = str(raw.ReferenceSDDocumentItem), material = str(raw.Material), unit = str(raw.DeliveryQuantityUnit), qty = decimal(raw.ActualDeliveryQuantity);
      const matching = orders.filter(o => o && o.simulated === true && o.sourceRef === sourceOrder && Array.isArray(o.sourceItems) && !!o.order && !!str(o.order.id)), source = matching.length === 1 ? matching[0].sourceItems.find((x: SapOrderCandidate['sourceItems'][number]) => x.item === sourceOrderItem) : undefined;
      if (!item || seen.has(item) || !source || !material || source.material !== material || unit !== source.unit || !qty || qty > source.qty) return reject('Delivery item must uniquely match a simulated order item, material, unit and quantity.');
      const key = JSON.stringify([sourceOrder, sourceOrderItem]), total = (used.get(key) ?? 0) + qty;
      if (total + (batchUsed.get(key) ?? 0) > source.qty) return reject('Delivery quantities exceed the referenced order item in this file.');
      used.set(key, total); seen.add(item); items.push({ item, sourceOrder, sourceOrderItem, orderId: matching[0].order.id, sku: source.sku, qty, unit });
    }
    for (const [key, qty] of used) batchUsed.set(key, (batchUsed.get(key) ?? 0) + qty);
    out.records.push({ ref, items, simulated: true });
  });
  return out;
}
/** A purchase-order review candidate: what a synthetic file says was ordered, never proof anything was received. */
export interface SapPurchaseMapping {
  /** SAP supplier -> the name a person reviewed for it. */
  suppliers: Record<string, string>;
  materials: SapPracticeMapping['materials'];
  /** SAP plant -> an existing local place id. */
  plants: Record<string, string>;
}
export interface SapPurchaseCandidate {
  ref: string;
  supplier: string;
  plant: string;
  items: { item: string; material: string; sku: string; qty: number; unit: string }[];
  simulated: true;
  mappingSupplied: true;
}
/** Purchase orders fail closed like sales orders: every supplier, material and plant must be mapped explicitly. */
export function readSapPurchaseOrders(ws: Workspace, text: string, mapping: SapPurchaseMapping): SapRead<SapPurchaseCandidate> {
  const { out, records } = start<SapPurchaseCandidate>(ws, text);
  if (!obj(mapping) || !obj(mapping.suppliers) || !obj(mapping.materials) || !obj(mapping.plants)) return { ...out, error: 'Explicit supplier, material and plant mappings are required.' };
  const refs = records.map(r => obj(r) ? str(r.PurchaseOrder) : '');
  records.forEach((r, i) => {
    const reject = (reason: string) => out.refused.push({ index: i + 1, reason });
    if (!obj(r)) return reject('Purchase order must be an object.');
    const ref = refs[i], supplier = str(r.Supplier), supplierName = supplier && value(mapping.suppliers, supplier), items = nested(r.to_PurchaseOrderItem);
    if (!ref || refs.filter(x => x === ref).length !== 1) return reject('Purchase order reference is missing or duplicated.');
    if (!supplierName || !str(supplierName)) return reject('Supplier needs an explicit reviewed name mapping.');
    if (!items) return reject('Purchase order needs a complete expanded item list.');
    const lines: SapPurchaseCandidate['items'] = [], seen = new Set<string>();
    let plant = '';
    for (const raw of items) {
      if (!obj(raw)) return reject('An item is not an object.');
      const item = str(raw.PurchaseOrderItem), material = str(raw.Material), unit = str(raw.OrderQuantityUnit), qty = decimal(raw.OrderQuantity), m = material && value(mapping.materials, material);
      const plantId = str(raw.Plant) && value(mapping.plants, str(raw.Plant));
      if (!item || seen.has(item) || !material || !unit || !qty || !m || !str(m.sku) || m.unit !== unit) return reject('Each item needs a unique id, positive quantity and an explicit unit-matched material mapping.');
      if (!plantId || !Object.hasOwn(LOC, plantId)) return reject('Each item plant needs an explicit existing place mapping.');
      if (plant && plant !== plantId) return reject('Items for more than one plant need review, not one candidate.');
      plant = plantId; seen.add(item); lines.push({ item, material, sku: m.sku, qty, unit });
    }
    out.records.push({ ref, supplier: supplierName, plant, items: lines, simulated: true, mappingSupplied: true });
  });
  return out;
}
/** Synthetic sample payloads only; never a live connection. */
export function sapPracticeSamples(ws: Workspace) {
  if (ws !== 'sandbox') throw new Error('SAP practice files are available only in the sandbox.');
  const order = { d: { results: [{ SalesOrder: 'SIM-SO-1', SoldToParty: 'SIM-CUSTOMER-1', to_Item: { results: [{ SalesOrderItem: '10', Material: 'SIM-MAT-1', RequestedQuantity: '2', RequestedQuantityUnit: 'EA' }] } }] } };
  const delivery = { d: { results: [{ DeliveryDocument: 'SIM-DEL-1', to_DeliveryDocumentItem: { results: [{ DeliveryDocumentItem: '10', ReferenceSDDocument: 'SIM-SO-1', ReferenceSDDocumentItem: '10', Material: 'SIM-MAT-1', ActualDeliveryQuantity: '2', DeliveryQuantityUnit: 'EA' }] } }] } };
  const mapping: SapPracticeMapping = { customers: { 'SIM-CUSTOMER-1': 'KES' }, materials: { 'SIM-MAT-1': { sku: 'SIM-SKU-1', description: 'Practice item', unit: 'EA', weightKg: 5, volumeCbm: 0.1 } }, orders: { 'SIM-SO-1': { id: 'SIM-ORDER-1', origin: 'BHW', destination: 'GGN', readyAt: Date.UTC(2026, 11, 20), requiredAt: Date.UTC(2026, 11, 24), incoterm: 'DAP' } } };
  const purchase = { d: { results: [{ PurchaseOrder: 'SIM-PO-1', Supplier: 'SIM-SUPPLIER-1', to_PurchaseOrderItem: { results: [{ PurchaseOrderItem: '10', Material: 'SIM-MAT-1', OrderQuantity: '4', OrderQuantityUnit: 'EA', Plant: 'SIM-PLANT-1' }] } }] } };
  const purchaseMapping: SapPurchaseMapping = { suppliers: { 'SIM-SUPPLIER-1': 'Practice Supplier (simulated)' }, materials: mapping.materials, plants: { 'SIM-PLANT-1': 'BHW' } };
  return { order: JSON.stringify(order), delivery: JSON.stringify(delivery), mapping, purchase: JSON.stringify(purchase), purchaseMapping, simulated: true as const };
}
