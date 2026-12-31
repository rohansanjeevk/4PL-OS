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
