// Inbound visibility (#497): a shipper's purchase orders with its suppliers, line by line, and what each supplier
// says about them through a link with no account (the tender-link pattern, #381).
//
//   purchase orders  imported from a sheet: PO, client, supplier, line, item, quantity, due date, plant. One
//                    INBOUND_PO_IMPORTED event per batch. A PO imported again replaces its lines
//   supplier word    SUPPLIER_UPDATE: per line, the ready date, the quantity shipped, the carrier and its reference.
//                    From the supplier's link (via 'link', written by the database), typed in by the team from a
//                    call or email (via 'manual'), or practice answers in the sandbox (via 'sample'). The latest
//                    word on a line wins
//   status           against the line's due date: shipped in full; on track when the ready date plus the transit
//                    allowance lands by the due date; late when it does not, or the due date has passed without
//                    the line shipped in full; no word otherwise. The transit allowance is an assumption, stated
//                    wherever the status is shown (rule 10)
//   the link         a supplier sees its own purchase order's lines only: item, quantity, due date and plant.
//                    Never a price, another supplier or another purchase order (an allowlist, here and in the
//                    database). Uploading an invoice or packing list through the link is not built yet
import type { RowError, SheetMapping, Field } from './sheets';
import { guessMapping, sheetDate, toRecords } from './sheets';
import { CLIENT, CLIENTS, LOC, LOCATIONS } from './ref';
import { hash, rng } from './ids';
import type { FamilyId } from './eventfamily';

const D = 864e5;
export const TRANSIT_DAYS = 7;

export interface PoLine {
  line: number;
  sku: string;
  description: string;
  qty: number;
  dueAt: number;
  site: string; // location id of the plant
}
export interface InboundPo {
  id: string; // ipo_…
  ref: string; // the PO number
  clientId: string;
  supplier: string;
  lines: PoLine[];
}
export interface LineUpdate {
  line: number;
  readyAt?: number;
  qtyShipped?: number;
  carrier?: string;
  reference?: string;
}
export type InboundEvent = { type: 'INBOUND_PO_IMPORTED'; pos: InboundPo[]; sample?: boolean } | { type: 'SUPPLIER_UPDATE'; poId: string; updates: LineUpdate[]; note?: string; via: 'link' | 'manual' | 'sample' };

// ---------- the sheet ----------
export const PO_FIELDS: Field[] = [
  { key: 'po', label: 'PO', required: true, aliases: ['po', 'po number', 'purchase order', 'po no', 'order number', 'purchasing document'] },
  { key: 'client', label: 'Client', required: true, aliases: ['client', 'buyer', 'company', 'customer'] },
  { key: 'supplier', label: 'Supplier', required: true, aliases: ['supplier', 'vendor', 'supplier name', 'vendor name'] },
  { key: 'line', label: 'Line', aliases: ['line', 'line no', 'item no', 'po line', 'line number'] },
  { key: 'sku', label: 'Item', required: true, aliases: ['item', 'sku', 'material', 'item code', 'part number', 'part'] },
  { key: 'description', label: 'Description', aliases: ['description', 'item description', 'material description', 'short text'] },
  { key: 'qty', label: 'Quantity', required: true, aliases: ['quantity', 'qty', 'order quantity', 'units'] },
  { key: 'due', label: 'Due date', required: true, aliases: ['due date', 'due', 'delivery date', 'need by', 'required by', 'requested delivery'] },
  { key: 'site', label: 'Plant', required: true, aliases: ['plant', 'site', 'receiving site', 'ship to', 'deliver to', 'warehouse'] },
];
export const guessPoMapping = (headers: string[]) => guessMapping(headers, PO_FIELDS);
const clientBy = (t: string) => {
  const s = t.trim().toLowerCase();
  return CLIENTS.find((c) => c.id.toLowerCase() === s || c.short.toLowerCase() === s || c.name.toLowerCase() === s)?.id;
};
const siteBy = (t: string) => {
  const s = t.trim().toLowerCase();
  return LOCATIONS.find((l) => l.id.toLowerCase() === s || l.code.toLowerCase() === s || l.name.toLowerCase() === s)?.id;
};
export const poId = (clientId: string, ref: string) => `ipo_${hash(`${clientId}:${ref.trim()}`).replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 12)}`;

/** Purchase order lines from a sheet, each checked; a PO with any bad line is refused whole, with every reason. */
export function readInboundPos(rows: string[][], m: SheetMapping): { pos: InboundPo[]; errors: RowError[]; rows: number } {
  const { records } = toRecords(rows);
  const miss = PO_FIELDS.filter((f) => f.required && !m[f.key]).map((f) => f.label);
  if (miss.length) return { pos: [], errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }], rows: records.length };
  const by = new Map<string, { po: InboundPo; bad: boolean }>();
  const errors: RowError[] = [];
  for (const { row, r } of records) {
    const g = (k: string) => (m[k] ? (r[m[k]] ?? '').trim() : '');
    const ref = g('po');
    if (!ref) {
      errors.push({ row, msg: 'no PO' });
      continue;
    }
    const err: string[] = [];
    const clientId = clientBy(g('client'));
    if (!clientId) err.push(`unknown client "${g('client')}"`);
    const site = siteBy(g('site'));
    if (!site) err.push(`unknown plant "${g('site')}"`);
    const qty = Number(g('qty').replace(/,/g, ''));
    if (!(qty > 0)) err.push(`quantity "${g('qty')}" is not a number above zero`);
    const dueAt = site ? sheetDate(g('due'), LOC[site].tz) : undefined;
    if (site && !dueAt) err.push(`unreadable due date "${g('due')}"`);
    if (!g('supplier')) err.push('no supplier');
    if (!g('sku')) err.push('no item');
    const key = `${clientId ?? g('client')}|${ref}`;
    const had = by.get(key) ?? { po: { id: clientId ? poId(clientId, ref) : '', ref, clientId: clientId ?? '', supplier: g('supplier').slice(0, 80), lines: [] }, bad: false };
    if (had.po.lines.length && g('supplier') && g('supplier').slice(0, 80) !== had.po.supplier) err.push(`a second supplier for PO ${ref}`);
    const lineNo = g('line') ? Number(g('line')) : had.po.lines.length + 1;
    if (!Number.isInteger(lineNo) || lineNo < 1 || lineNo > 9999) err.push(`line "${g('line')}" is not a line number`);
    else if (had.po.lines.some((l) => l.line === lineNo)) err.push(`line ${lineNo} twice on PO ${ref}`);
    if (err.length) {
      errors.push(...err.map((msg) => ({ row, msg })));
      had.bad = true;
    } else had.po.lines.push({ line: lineNo, sku: g('sku').slice(0, 40), description: g('description').slice(0, 120), qty, dueAt: dueAt!, site: site! });
    by.set(key, had);
  }
  const pos = [...by.values()].filter((x) => !x.bad && x.po.lines.length).map((x) => x.po);
  return { pos, errors: errors.sort((a, b) => a.row - b.row), rows: records.length };
}

// ---------- the state ----------
export interface LineState extends PoLine {
  readyAt?: number;
  qtyShipped?: number;
  carrier?: string;
  reference?: string;
  heardAt?: number;
  via?: string;
}
export interface PoState extends InboundPo {
  lines: LineState[];
  importedAt: number;
  sample: boolean;
}
type Ev = { type: string; recordedAt: number; actor: string };
export function updateErrors(updates: LineUpdate[], po: Pick<InboundPo, 'lines'>): string[] {
  const e: string[] = [];
  if (!Array.isArray(updates) || !updates.length) return ['Give at least one line.'];
  const seen = new Set<number>();
  for (const u of updates) {
    const l = po.lines.find((x) => x.line === u.line);
    if (!l) e.push(`Line ${u.line} is not on this purchase order.`);
    else {
      if (seen.has(u.line)) e.push(`Line ${u.line} twice.`);
      if (u.qtyShipped != null && !(u.qtyShipped >= 0 && u.qtyShipped <= l.qty * 1.5)) e.push(`Line ${u.line}: the quantity shipped is from 0 to ${Math.floor(l.qty * 1.5)}.`);
      if (u.readyAt != null && !(Number.isFinite(u.readyAt) && Math.abs(u.readyAt - l.dueAt) < 400 * D)) e.push(`Line ${u.line}: the ready date is not a date near the due date.`);
      if ((u.carrier ?? '').length > 80 || (u.reference ?? '').length > 60) e.push(`Line ${u.line}: the carrier or reference is too long.`);
    }
    seen.add(u.line);
  }
  return e;
}
export function projectInbound(events: readonly Ev[]): Map<string, PoState> {
  const m = new Map<string, PoState>();
  for (const e0 of events) {
    const e = e0 as Ev & Partial<{ pos: InboundPo[]; sample: boolean; poId: string; updates: LineUpdate[]; via: string }>;
    if (e.type === 'INBOUND_PO_IMPORTED' && Array.isArray(e.pos)) {
      for (const p of e.pos) {
        if (!p?.id || !Array.isArray(p.lines) || !p.lines.length) continue;
        m.set(p.id, { ...p, lines: p.lines.map((l) => ({ ...l })), importedAt: e.recordedAt, sample: !!e.sample });
      }
    } else if (e.type === 'SUPPLIER_UPDATE' && e.poId) {
      const p = m.get(e.poId);
      if (!p || !Array.isArray(e.updates) || updateErrors(e.updates, p).length) continue;
      for (const u of e.updates) {
        const l = p.lines.find((x) => x.line === u.line)!;
        Object.assign(l, { ...(u.readyAt != null ? { readyAt: u.readyAt } : {}), ...(u.qtyShipped != null ? { qtyShipped: u.qtyShipped } : {}), ...(u.carrier ? { carrier: u.carrier } : {}), ...(u.reference ? { reference: u.reference } : {}), heardAt: e.recordedAt, via: e.via });
      }
    }
  }
  return m;
}
export type LineStatus = 'shipped' | 'on track' | 'late' | 'no word';
export function lineStatus(l: Pick<LineState, 'dueAt' | 'qty' | 'qtyShipped' | 'readyAt'>, now: number, transitDays = TRANSIT_DAYS): { status: LineStatus; expectedAt?: number; gapD?: number } {
  if (l.qtyShipped != null && l.qtyShipped >= l.qty) return { status: 'shipped', ...(l.readyAt ? { expectedAt: l.readyAt + transitDays * D } : {}) };
  if (l.readyAt != null) {
    const expectedAt = Math.max(l.readyAt, now) + transitDays * D;
    const gapD = Math.round(((expectedAt - l.dueAt) / D) * 10) / 10;
    return { status: gapD > 0 ? 'late' : 'on track', expectedAt, gapD };
  }
  if (now > l.dueAt) return { status: 'late', gapD: Math.round(((now - l.dueAt) / D) * 10) / 10 };
  return { status: 'no word' };
}
/** Purchase-order queues (#1870): a purchase order sits in a queue when one of its lines shows that
 *  status, read through lineStatus so queue and row agree. Needs attention is a late line or a line
 *  with no word yet; on track or shipped means every line is one of those, so it never overlaps
 *  needs attention. The narrower queues overlap on purpose. */
export type InboundQueue = 'attention' | 'late' | 'silent' | 'moving' | 'all';
export function filterInboundPos<T extends { lines: readonly Pick<LineState, 'dueAt' | 'qty' | 'qtyShipped' | 'readyAt'>[] }>(
  pos: readonly T[],
  queue: InboundQueue,
  now: number,
): T[] {
  const has = (p: T, status: LineStatus) => p.lines.some((l) => lineStatus(l, now).status === status);
  switch (queue) {
    case 'late': return pos.filter((p) => has(p, 'late'));
    case 'silent': return pos.filter((p) => has(p, 'no word'));
    case 'attention': return pos.filter((p) => has(p, 'late') || has(p, 'no word'));
    case 'moving': return pos.filter((p) => p.lines.length > 0 && !has(p, 'late') && !has(p, 'no word'));
    case 'all': return [...pos];
  }
}

/** Lines not shipped in full that will miss their due date, worst first: what stock at risk adds for goods not yet shipped. */
export function lateInboundLines(pos: Map<string, PoState>, now: number, client?: string) {
  const out: { po: PoState; line: LineState; gapD: number; expectedAt?: number }[] = [];
  for (const p of pos.values()) {
    if (client && p.clientId !== client) continue;
    for (const l of p.lines) {
      const s = lineStatus(l, now);
      if (s.status === 'late') out.push({ po: p, line: l, gapD: s.gapD ?? 0, expectedAt: s.expectedAt });
    }
  }
  return out.sort((a, b) => b.gapD - a.gapD);
}

// ---------- the supplier's link ----------
export const SUPPLIER_VIEW_KEYS = ['po', 'supplier', 'client', 'lines'] as const;
/** What a supplier sees: its purchase order's lines, with no price, other supplier or other order. */
export function supplierView(p: InboundPo) {
  return { po: p.ref, supplier: p.supplier, client: CLIENT[p.clientId]?.name ?? p.clientId, lines: p.lines.map((l) => ({ line: l.line, sku: l.sku, description: l.description, qty: l.qty, dueAt: l.dueAt, site: LOC[l.site]?.name ?? l.site })) };
}
export const supplierLinkUrl = (base: string, token: string) => `${base.replace(/\/?$/, '/')}supplier.html#t=${encodeURIComponent(token)}`;
export interface SupplierLinkRow {
  poId: string;
  createdAt: number;
  expiresAt: number;
  revokedAt?: number;
  answers: number;
  lastAnswerAt?: number;
}
export const linkState = (r: SupplierLinkRow, now: number) => (r.revokedAt ? 'revoked' : now > r.expiresAt ? 'expired' : r.answers ? 'answered' : 'open');

// ---------- the sandbox ----------
const SAMPLE_SUPPLIERS = ['Shree Ganesh Castings', 'Coastal Polymers', 'Precision Fasteners Ltd', 'Everbright Electricals'];
const SAMPLE_ITEMS = [
  ['CMP-110', 'Compressor housing'],
  ['PNL-220', 'Front panel, moulded'],
  ['FST-008', 'Fastener kit'],
  ['MTR-450', 'Fan motor 45W'],
  ['GSK-031', 'Door gasket'],
];
/** Sample purchase orders for the sandbox (the screen offers them only where sample data is allowed), as sheet rows. */
export function samplePoRows(now: number, seed = 1): string[][] {
  const r = rng(seed + Math.floor(now / D));
  const rows = [['PO number', 'Buyer', 'Vendor', 'Line', 'Material', 'Material description', 'Order quantity', 'Delivery date', 'Plant']];
  const plants = LOCATIONS.filter((l) => l.country === 'IN' && (l.kind === 'plant' || l.kind === 'dc')).slice(0, 3);
  for (let i = 0; i < 4; i++) {
    const po = `PO-${45000 + Math.floor(r() * 9000)}`;
    const sup = SAMPLE_SUPPLIERS[i];
    const plant = plants[i % plants.length] ?? LOCATIONS[0];
    for (let j = 0; j < 2 + (i % 2); j++) {
      const [sku, desc] = SAMPLE_ITEMS[(i + j) % SAMPLE_ITEMS.length];
      const due = new Date(now + (5 + Math.floor(r() * 20)) * D).toISOString().slice(0, 10);
      rows.push([po, CLIENTS[i % CLIENTS.length].short, sup, String(j + 1), sku, desc, String(100 * (1 + Math.floor(r() * 9))), due, plant.code]);
    }
  }
  rows.push(['PO-BAD-1', 'Nobody Ltd', 'Unknown', '1', 'X', 'Sample error', 'ten', '2026-13-40', 'Nowhere']);
  return rows;
}
/** Practice supplier answers for sample purchase orders: most on time, one late, one silent. */
export function practiceUpdates(pos: PoState[], now: number): { poId: string; updates: LineUpdate[] }[] {
  return pos
    .filter((p) => p.sample)
    .map((p, i) => ({ p, i }))
    .filter(({ i }) => i % 4 !== 3)
    .map(({ p, i }) => ({
      poId: p.id,
      updates: p.lines.map((l) => ({ line: l.line, readyAt: Math.max(now + D, l.dueAt - (i % 4 === 2 ? 2 : TRANSIT_DAYS + 3) * D), ...(i % 4 === 0 ? { qtyShipped: Math.floor(l.qty / 2), carrier: 'Practice Roadways', reference: `LR-${hash(p.id + l.line).slice(0, 6).toUpperCase()}` } : {}) })),
    }));
}

/** Security-pack family of each InboundEvent (#487, per-module maps). */
export const INBOUND_EVENT_FAMILY: Record<InboundEvent['type'], FamilyId> = {
  INBOUND_PO_IMPORTED: 'orders',
  SUPPLIER_UPDATE: 'orders',
};
