// Sandbox-only illustrative GST payload drafts. No provider, filing, credentials, or assertion of acceptance.
// NIC e-way bill v1.03: https://docs.ewaybillgst.gov.in/apidocs/version1.03/generate-eway-bill.html
// E-invoice 1.1: https://einvoice6.gst.gov.in/content/notified-e-invoice-schema/
import { gstinErrors } from '../gst';
import { LOC } from '../ref';
import type { ClientInvoiceState } from '../billing';
import type { ShipmentState } from '../types';
import type { Workspace } from '../work';

export interface Party { gstin: string; name: string; address: string; place: string; pin: number; state: string }
export interface Goods { name: string; hsn: string; quantity: number; unit: string; taxable: number; cgst: number; sgst: number; igst: number; cess?: number; exempt?: boolean; reverseCharge?: boolean }
export interface EwayInput { shipment: ShipmentState; documentNumber: string; documentDate: string; from: Party; to: Party; goods: Goods[]; distanceKm: number; vehicle: string }
export interface InvoiceInput { invoice: ClientInvoiceState; shipments: ShipmentState[]; documentDate: string; seller: Party; buyer: Party; items: { quantity: number; unitPrice: number; unit: string; cess?: number; exempt?: boolean; reverseCharge?: boolean }[] }
export type Draft = { simulated: true; passesChecks: boolean; errors: string[]; data: Record<string, unknown> | null };
const fail = (errors: string[]): Draft => ({ simulated: true, passesChecks: false, errors, data: null });
const sandbox = (ws: Workspace) => { if (ws !== 'sandbox') throw new Error('Practice GST payloads are sandbox only.'); };
const money = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const validMoney = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1e10 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
const day = (v: string) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false; const n = Date.parse(`${v}T00:00:00Z`); return Number.isFinite(n) && new Date(n).toISOString().slice(0, 10) === v; };
const date = (v: string) => `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}`;
const unsupportedTax = (x: { cess?: unknown; cessInr?: unknown; exempt?: unknown; reverseCharge?: unknown }) => (typeof x.cess === 'number' && x.cess > 0) || (typeof x.cessInr === 'number' && x.cessInr > 0) || x.exempt === true || x.reverseCharge === true;
const partyErrors = (p: Party, label: string) => {
  const e: string[] = [];
  if (!p || typeof p.gstin !== 'string' || gstinErrors(p.gstin).length || p.gstin !== p.gstin.trim().toUpperCase()) e.push(`${label}: valid GSTIN required.`);
  if (!p || !p.name?.trim() || p.name.length > 100 || !p.address?.trim() || p.address.length > 100 || !p.place?.trim() || p.place.length > 50) e.push(`${label}: name, address and place required.`);
  if (!p || !Number.isInteger(p.pin) || p.pin < 100000 || p.pin > 999999 || !/^\d{2}$/.test(p.state) || p.gstin?.slice(0, 2) !== p.state) e.push(`${label}: PIN and matching state required.`);
  return e;
};
/** Produce the e-way data object from the provided practice shipment and explicit goods document. */
export function practiceEway(ws: Workspace, x: EwayInput): Draft {
  sandbox(ws); const e: string[] = [];
  if (!x.shipment?.plan?.sim || !x.shipment.events.length || x.shipment.events.some(ev => ev.ws === 'live') || !x.shipment.legs.some(l => l.mode === 'road' && LOC[l.from]?.country === 'IN' && LOC[l.to]?.country === 'IN' && String(l.details.vehicle ?? '') === x.vehicle)) e.push('A simulated sandbox road shipment is required.');
  if (!/^[A-Za-z0-9/-]{1,16}$/.test(x.documentNumber) || !day(x.documentDate)) e.push('Document number and date are required.');
  e.push(...partyErrors(x.from, 'From'), ...partyErrors(x.to, 'To'));
  if (!Number.isInteger(x.distanceKm) || x.distanceKm < 1 || x.distanceKm >= 4000 || !/^[A-Z0-9]{7,15}$/.test(x.vehicle)) e.push('Road distance and vehicle are required.');
  if (!Array.isArray(x.goods) || !x.goods.length || x.goods.some(g => !g.name?.trim() || !/^\d{4,8}$/.test(g.hsn) || !Number.isFinite(g.quantity) || g.quantity <= 0 || !/^[A-Z]{3}$/.test(g.unit) || ![g.taxable, g.cgst, g.sgst, g.igst].every(validMoney))) e.push('Each goods line needs HSN, quantity, unit and nonnegative amounts.');
  if (Array.isArray(x.goods) && x.goods.some(g => unsupportedTax(g) || (g.taxable > 0 && g.cgst + g.sgst + g.igst === 0))) e.push('Cess, exempt, zero-rated and reverse-charge goods need review; this practice draft does not model them.');
  if (e.length) return fail(e);
  const sum = (f: (g: Goods) => number) => money(x.goods.reduce((n, g) => n + f(g), 0));
  const taxable = sum(g => g.taxable), cgst = sum(g => g.cgst), sgst = sum(g => g.sgst), igst = sum(g => g.igst);
  if ((x.from.state === x.to.state && igst > 0) || (x.from.state !== x.to.state && (cgst > 0 || sgst > 0))) return fail(['Tax heads do not match the stated states.']);
  return { simulated: true, passesChecks: true, errors: [], data: { supplyType: 'O', subSupplyType: '1', docType: 'INV', docNo: x.documentNumber, docDate: date(x.documentDate), fromGstin: x.from.gstin, fromTrdName: x.from.name, fromAddr1: x.from.address, fromPlace: x.from.place, fromPincode: x.from.pin, fromStateCode: Number(x.from.state), actFromStateCode: Number(x.from.state), toGstin: x.to.gstin, toTrdName: x.to.name, toAddr1: x.to.address, toPlace: x.to.place, toPincode: x.to.pin, toStateCode: Number(x.to.state), actToStateCode: Number(x.to.state), transactionType: 1, totalValue: taxable, cgstValue: cgst, sgstValue: sgst, igstValue: igst, totInvValue: money(taxable + cgst + sgst + igst), transMode: '1', transDistance: String(x.distanceKm), vehicleNo: x.vehicle, vehicleType: 'R', itemList: x.goods.map(g => ({ productName: g.name, hsnCode: Number(g.hsn), quantity: g.quantity, qtyUnit: g.unit, taxableAmount: g.taxable, cgstRate: g.taxable ? money(g.cgst * 100 / g.taxable) : 0, sgstRate: g.taxable ? money(g.sgst * 100 / g.taxable) : 0, igstRate: g.taxable ? money(g.igst * 100 / g.taxable) : 0 })) } };
}
/** Draft B2B service-invoice data from an approved, split-tax client invoice and explicit party details. */
export function practiceEinvoice(ws: Workspace, x: InvoiceInput): Draft {
  sandbox(ws); const e = [...partyErrors(x.seller, 'Seller'), ...partyErrors(x.buyer, 'Buyer')], inv = x.invoice;
  if (!inv || inv.status !== 'approved' || !inv.gst || inv.tax || !inv.gst.lines.length) return fail([...e, 'Approved GST-split practice invoice required.']);
  if (!inv.lines.length || !Array.isArray(x.shipments) || inv.lines.some(line => !x.shipments.some(s => s.id === line.shipmentId && !!s.plan.sim && s.events.length > 0 && s.events.every(ev => ev.ws !== 'live')))) e.push('Invoice lines must reference simulated sandbox shipments.');
  if (!Array.isArray(x.items) || x.items.length !== inv.gst.lines.length || x.items.some((item, i) => !Number.isFinite(item.quantity) || item.quantity <= 0 || !/^[A-Z]{3}$/.test(item.unit) || !validMoney(item.unitPrice) || money(item.quantity * item.unitPrice) !== inv.gst!.lines[i].taxableInr)) e.push('Each GST line needs an explicit quantity and unit price matching its taxable amount.');
  if (!/^[A-Za-z0-9/-]{1,16}$/.test(inv.number) || !day(x.documentDate)) e.push('Document number and date are required.');
  if (inv.gst.supplierGstin !== x.seller.gstin || inv.gst.recipientGstin !== x.buyer.gstin || inv.gst.supplierState !== x.seller.state || inv.gst.recipientState !== x.buyer.state || inv.gst.placeOfSupply !== x.buyer.state) e.push('Party GSTINs and states must match the frozen invoice.');
  const lines = inv.gst.lines;
  if (lines.some(l => !/^\d{4,8}$/.test(l.sac) || unsupportedTax(l as typeof l & { cessInr?: unknown; exempt?: unknown }) || l.ratePct === 0 || ![l.taxableInr, l.cgstInr, l.sgstInr, l.igstInr, l.ratePct].every(validMoney)) || (Array.isArray(x.items) && x.items.some(item => unsupportedTax(item)))) e.push('Unsupported or invalid GST line; cess, exempt, zero-rated and reverse-charge invoices need review.');
  const sum = (f: (g: typeof lines[number]) => number) => money(lines.reduce((n, g) => n + f(g), 0));
  if (lines.some(l => money(l.cgstInr + l.sgstInr + l.igstInr) !== money(l.taxableInr * l.ratePct / 100) || (x.seller.state === x.buyer.state ? l.igstInr !== 0 || l.cgstInr !== l.sgstInr : l.cgstInr !== 0 || l.sgstInr !== 0))) e.push('Tax rates and heads do not match the stated states and taxable amounts.');
  const taxable = sum(l => l.taxableInr), cgst = sum(l => l.cgstInr), sgst = sum(l => l.sgstInr), igst = sum(l => l.igstInr);
  if (![inv.subtotalInr, inv.gstInr, inv.totalInr].every(validMoney) || money(inv.subtotalInr) !== taxable || money(inv.gstInr) !== money(cgst + sgst + igst) || money(inv.totalInr) !== money(taxable + cgst + sgst + igst)) e.push('Invoice totals do not match its frozen GST split.');
  if (e.length) return fail(e);
  const party = (p: Party) => ({ Gstin: p.gstin, LglNm: p.name, Addr1: p.address, Loc: p.place, Pin: p.pin, Stcd: p.state });
  return { simulated: true, passesChecks: true, errors: [], data: { Version: '1.1', TranDtls: { TaxSch: 'GST', SupTyp: 'B2B' }, DocDtls: { Typ: 'INV', No: inv.number, Dt: date(x.documentDate) }, SellerDtls: party(x.seller), BuyerDtls: { ...party(x.buyer), Pos: inv.gst.placeOfSupply }, ItemList: lines.map((l, i) => ({ SlNo: String(i + 1), IsServc: 'Y', HsnCd: l.sac, Qty: x.items[i].quantity, Unit: x.items[i].unit, UnitPrice: x.items[i].unitPrice, TotAmt: l.taxableInr, AssAmt: l.taxableInr, GstRt: l.ratePct, CgstAmt: l.cgstInr, SgstAmt: l.sgstInr, IgstAmt: l.igstInr, TotItemVal: money(l.taxableInr + l.cgstInr + l.sgstInr + l.igstInr) })), ValDtls: { AssVal: taxable, CgstVal: cgst, SgstVal: sgst, IgstVal: igst, TotInvVal: inv.totalInr } } };
}

/** Lifecycle drafts (extend, update vehicle, cancel) for an already-generated practice e-way bill.
 *  Review only: these build the data object a person would inspect; nothing is sent anywhere. */
export type EwayExtendReason = 'natural-calamity' | 'law-and-order' | 'transshipment' | 'accident' | 'other';
export type EwayVehicleReason = 'breakdown' | 'transshipment' | 'other';
export type EwayCancelReason = 'duplicate' | 'order-cancelled' | 'data-entry-mistake' | 'other';
interface EwayBillRef { shipment: ShipmentState; ewayBillNumber: string }
export interface EwayExtendInput extends EwayBillRef {
  vehicle: string; fromPlace: string; fromState: string; remainingDistanceKm: number;
  requestedAt: string; currentValidUntil: string; requestedValidUntil: string;
  reasonCode: EwayExtendReason; remarks: string; transDocNumber?: string; transDocDate?: string;
}
export interface EwayUpdateVehicleInput extends EwayBillRef {
  currentVehicle: string; newVehicle: string; fromPlace: string; fromState: string;
  reasonCode: EwayVehicleReason; remarks: string; transDocNumber?: string; transDocDate?: string;
}
export interface EwayCancelInput extends EwayBillRef {
  generatedAt: string; cancelRequestedAt: string; reasonCode: EwayCancelReason; remarks: string;
}
const EXTEND_REASONS: Record<EwayExtendReason, number> = { 'natural-calamity': 1, 'law-and-order': 2, transshipment: 3, accident: 4, other: 5 };
const VEHICLE_REASONS: Record<EwayVehicleReason, number> = { breakdown: 1, transshipment: 2, other: 3 };
const CANCEL_REASONS: Record<EwayCancelReason, number> = { duplicate: 1, 'order-cancelled': 2, 'data-entry-mistake': 3, other: 4 };
const plate = (v: unknown): v is string => typeof v === 'string' && /^[A-Z]{2}[0-9]{1,2}[A-Z]{1,3}[0-9]{4}$/.test(v) && !v.endsWith('0000');
const instant = (v: unknown): number | null => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z$/.test(v) || !day(v.slice(0, 10))) return null;
  const n = Date.parse(v);
  return Number.isFinite(n) && new Date(n).toISOString().slice(0, 16) === v.slice(0, 16) ? n : null;
};
const unknownFields = (x: object, allowed: string[]) => Object.keys(x).filter(k => !allowed.includes(k));
/** The one simulated road leg carrying this e-way bill, or null when missing or ambiguous. */
const billLeg = (x: EwayBillRef) => {
  const s = x?.shipment;
  if (!s?.plan?.sim || !s.events?.length || s.events.some(ev => ev.ws === 'live')) return null;
  if (typeof x.ewayBillNumber !== 'string' || !/^[0-9]{12}$/.test(x.ewayBillNumber)) return null;
  const legs = s.legs.filter(l => l.mode === 'road' && LOC[l.from]?.country === 'IN' && LOC[l.to]?.country === 'IN'
    && String(l.details.ewayBill ?? '') === x.ewayBillNumber);
  return legs.length === 1 ? legs[0] : null;
};
const reasonErrors = (code: unknown, table: Record<string, number>, remarks: unknown) => {
  const e: string[] = [];
  if (typeof code !== 'string' || !(code in table)) e.push('A stated reason code is required; unmodelled reasons need review.');
  if (typeof remarks !== 'string' || remarks.trim().length < 3 || remarks.length > 100) e.push('Remarks explaining the change are required.');
  return e;
};
const placeErrors = (fromPlace: unknown, fromState: unknown) => {
  const e: string[] = [];
  if (typeof fromPlace !== 'string' || !fromPlace.trim() || fromPlace.length > 50) e.push('The place the goods are at is required.');
  if (typeof fromState !== 'string' || !/^[0-9]{2}$/.test(fromState) || Number(fromState) < 1 || Number(fromState) > 38) e.push('A valid state code is required.');
  return e;
};
const transDocErrors = (x: { transDocNumber?: string; transDocDate?: string }) => {
  if (x.transDocNumber === undefined && x.transDocDate === undefined) return [];
  return typeof x.transDocNumber === 'string' && /^[A-Za-z0-9/-]{1,16}$/.test(x.transDocNumber)
    && typeof x.transDocDate === 'string' && day(x.transDocDate)
    ? [] : ['Transport document number and date must be stated together and be valid.'];
};
const transDoc = (x: { transDocNumber?: string; transDocDate?: string }) =>
  x.transDocNumber === undefined ? {} : { transDocNo: x.transDocNumber, transDocDate: date(x.transDocDate as string) };
const REF_FIELDS = ['shipment', 'ewayBillNumber'];
/** Draft an extension of validity for review; refuses anything not bound to one simulated road leg. */
export function practiceEwayExtend(ws: Workspace, x: EwayExtendInput): Draft {
  sandbox(ws); const e: string[] = [];
  const leg = billLeg(x);
  if (!leg) e.push('A simulated sandbox road shipment carrying this e-way bill is required.');
  if (unknownFields(x, [...REF_FIELDS, 'vehicle', 'fromPlace', 'fromState', 'remainingDistanceKm', 'requestedAt', 'currentValidUntil', 'requestedValidUntil', 'reasonCode', 'remarks', 'transDocNumber', 'transDocDate']).length)
    e.push('Unsupported field; this practice draft does not model it.');
  if (!plate(x.vehicle) || (leg && String(leg.details.vehicle ?? '') !== x.vehicle)) e.push('The vehicle on the e-way bill, in standard plate format, is required.');
  e.push(...placeErrors(x.fromPlace, x.fromState), ...reasonErrors(x.reasonCode, EXTEND_REASONS, x.remarks), ...transDocErrors(x));
  if (!Number.isInteger(x.remainingDistanceKm) || x.remainingDistanceKm < 1 || x.remainingDistanceKm >= 4000) e.push('Remaining road distance is required.');
  const asked = instant(x.requestedAt), current = instant(x.currentValidUntil), wanted = instant(x.requestedValidUntil);
  if (asked === null || current === null || wanted === null) e.push('Request and validity times must be stated in UTC.');
  else {
    if (wanted <= current) e.push('The requested validity must be later than the current validity.');
    if (asked > current) e.push('Validity has already lapsed; an extension after expiry needs review.');
    if (asked >= wanted) e.push('The requested validity must be after the request time.');
  }
  if (e.length) return fail(e);
  return { simulated: true, passesChecks: true, errors: [], data: { action: 'extend-validity', ewbNo: x.ewayBillNumber, vehicleNo: x.vehicle, fromPlace: x.fromPlace, fromStateCode: Number(x.fromState), remainingDistance: x.remainingDistanceKm, transMode: '1', extnRsnCode: EXTEND_REASONS[x.reasonCode], extnRemarks: x.remarks.trim(), requestedAt: x.requestedAt, currentValidUntil: x.currentValidUntil, requestedValidUntil: x.requestedValidUntil, ...transDoc(x) } };
}
/** Draft a vehicle update (breakdown or transshipment) for review. */
export function practiceEwayUpdateVehicle(ws: Workspace, x: EwayUpdateVehicleInput): Draft {
  sandbox(ws); const e: string[] = [];
  const leg = billLeg(x);
  if (!leg) e.push('A simulated sandbox road shipment carrying this e-way bill is required.');
  if (unknownFields(x, [...REF_FIELDS, 'currentVehicle', 'newVehicle', 'fromPlace', 'fromState', 'reasonCode', 'remarks', 'transDocNumber', 'transDocDate']).length)
    e.push('Unsupported field; this practice draft does not model it.');
  if (!plate(x.currentVehicle) || (leg && String(leg.details.vehicle ?? '') !== x.currentVehicle)) e.push('The vehicle currently on the e-way bill, in standard plate format, is required.');
  if (!plate(x.newVehicle)) e.push('The new vehicle, in standard plate format, is required.');
  else if (x.newVehicle === x.currentVehicle) e.push('The new vehicle is the vehicle already on the e-way bill.');
  e.push(...placeErrors(x.fromPlace, x.fromState), ...reasonErrors(x.reasonCode, VEHICLE_REASONS, x.remarks), ...transDocErrors(x));
  if (e.length) return fail(e);
  return { simulated: true, passesChecks: true, errors: [], data: { action: 'update-vehicle', ewbNo: x.ewayBillNumber, vehicleNo: x.newVehicle, previousVehicleNo: x.currentVehicle, fromPlace: x.fromPlace, fromStateCode: Number(x.fromState), reasonCode: VEHICLE_REASONS[x.reasonCode], reasonRem: x.remarks.trim(), ...transDoc(x) } };
}
/** Draft a cancellation for review; a bill generated over a day ago needs review, not a draft. */
export function practiceEwayCancel(ws: Workspace, x: EwayCancelInput): Draft {
  sandbox(ws); const e: string[] = [];
  if (!billLeg(x)) e.push('A simulated sandbox road shipment carrying this e-way bill is required.');
  if (unknownFields(x, [...REF_FIELDS, 'generatedAt', 'cancelRequestedAt', 'reasonCode', 'remarks']).length)
    e.push('Unsupported field; this practice draft does not model it.');
  e.push(...reasonErrors(x.reasonCode, CANCEL_REASONS, x.remarks));
  const made = instant(x.generatedAt), asked = instant(x.cancelRequestedAt);
  if (made === null || asked === null) e.push('Generation and cancellation times must be stated in UTC.');
  else if (asked <= made) e.push('Cancellation must be after the e-way bill was generated.');
  else if (asked - made > 24 * 60 * 60 * 1000) e.push('Generated over a day ago; cancellation needs review, not a practice draft.');
  if (e.length) return fail(e);
  return { simulated: true, passesChecks: true, errors: [], data: { action: 'cancel', ewbNo: x.ewayBillNumber, cancelRsnCode: CANCEL_REASONS[x.reasonCode], cancelRmrk: x.remarks.trim(), generatedAt: x.generatedAt, cancelRequestedAt: x.cancelRequestedAt } };
}

/** Draft cancelling a generated practice e-invoice IRN, for review only; nothing is sent anywhere.
 *  The IRP allows cancellation within 24 hours of generation, with a stated reason. */
export type EinvoiceCancelReason = 'duplicate' | 'data-entry-mistake' | 'order-cancelled' | 'other';
export interface EinvoiceCancelInput {
  invoice: ClientInvoiceState; shipments: ShipmentState[]; sellerGstin: string; irn: string;
  generatedAt: string; cancelRequestedAt: string; reasonCode: EinvoiceCancelReason; remarks: string;
}
const EINVOICE_CANCEL_REASONS: Record<EinvoiceCancelReason, number> = { duplicate: 1, 'data-entry-mistake': 2, 'order-cancelled': 3, other: 4 };
export function practiceEinvoiceCancel(ws: Workspace, x: EinvoiceCancelInput): Draft {
  sandbox(ws); const e: string[] = [], inv = x?.invoice;
  if (!x || unknownFields(x, ['invoice', 'shipments', 'sellerGstin', 'irn', 'generatedAt', 'cancelRequestedAt', 'reasonCode', 'remarks']).length)
    e.push('Unsupported field; this practice draft does not model it.');
  if (!inv || inv.status !== 'approved' || !inv.gst || inv.tax || !inv.gst.lines.length)
    e.push('Approved GST-split practice invoice required.');
  else {
    if (!inv.lines.length || !Array.isArray(x.shipments) || inv.lines.some(line => !x.shipments.some(s => s.id === line.shipmentId && !!s.plan.sim && s.events.length > 0 && s.events.every(ev => ev.ws !== 'live'))))
      e.push('Invoice lines must reference simulated sandbox shipments.');
    if (typeof x.sellerGstin !== 'string' || gstinErrors(x.sellerGstin).length || x.sellerGstin !== inv.gst.supplierGstin)
      e.push('Seller GSTIN must match the frozen invoice.');
  }
  if (typeof x?.irn !== 'string' || !/^[0-9a-f]{64}$/.test(x.irn)) e.push('The generated IRN, as 64 lower-case hex characters, is required.');
  e.push(...reasonErrors(x?.reasonCode, EINVOICE_CANCEL_REASONS, x?.remarks));
  const made = instant(x?.generatedAt), asked = instant(x?.cancelRequestedAt);
  if (made === null || asked === null) e.push('Generation and cancellation times must be stated in UTC.');
  else if (asked <= made) e.push('Cancellation must be after the IRN was generated.');
  else if (asked - made > 24 * 60 * 60 * 1000) e.push('Generated over a day ago; cancelling the IRN needs review, not a practice draft.');
  if (e.length) return fail(e);
  return { simulated: true, passesChecks: true, errors: [], data: { action: 'cancel-irn', Irn: x.irn, CnlRsn: String(EINVOICE_CANCEL_REASONS[x.reasonCode]), CnlRem: x.remarks.trim(), sellerGstin: x.sellerGstin, invoiceNumber: inv.number, generatedAt: x.generatedAt, cancelRequestedAt: x.cancelRequestedAt } };
}
