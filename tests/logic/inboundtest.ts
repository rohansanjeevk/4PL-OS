// Inbound purchase orders and supplier links (#497): reading the sheet, the update checks, the projection, line status
// with its transit assumption, late lines for stock at risk, what a supplier sees, the database function, and sample data.
import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { PORTAL_EVENT_TYPES } from '../../src/kernel/portal';
import { allows } from '../../src/kernel/roles';
import {
  TRANSIT_DAYS,
  guessPoMapping,
  lateInboundLines,
  lineStatus,
  linkState,
  poId,
  practiceUpdates,
  projectInbound,
  readInboundPos,
  samplePoRows,
  supplierLinkUrl,
  supplierView,
  updateErrors,
  type InboundPo,
} from '../../src/kernel/inbound';
import { CLIENTS, LOCATIONS } from '../../src/kernel/ref';

const D = 864e5;
const now = Date.parse('2026-12-20T06:00:00Z');
const plant = LOCATIONS.find((l) => l.kind === 'plant' || l.kind === 'dc')!;
const client = CLIENTS[0];
const day = (n: number) => new Date(now + n * D).toISOString().slice(0, 10);

// ---------- the sheet ----------
const rows = [
  ['PO number', 'Buyer', 'Vendor', 'Line', 'Material', 'Material description', 'Order quantity', 'Delivery date', 'Plant'],
  ['PO-1', client.short, 'Acme', '1', 'A-1', 'Housing', '100', day(10), plant.code],
  ['PO-1', client.short, 'Acme', '2', 'A-2', 'Panel', '50', day(12), plant.code],
  ['PO-2', client.short, 'Beta', '1', 'B-1', 'Motor', 'ten', day(10), plant.code],
  ['PO-3', 'Nobody Ltd', 'Gamma', '1', 'C-1', 'Gasket', '5', day(10), plant.code],
];
const m = guessPoMapping(rows[0]);
ok('the mapping finds every required column from common ERP headers', ['po', 'client', 'supplier', 'sku', 'qty', 'due', 'site'].every((k) => !!m[k]), JSON.stringify(m));
const r = readInboundPos(rows, m);
ok('a good purchase order is read with its lines', r.pos.length === 1 && r.pos[0].ref === 'PO-1' && r.pos[0].lines.length === 2, JSON.stringify(r.pos));
ok('a bad quantity and an unknown client are refused with reasons', r.errors.length >= 2 && r.errors.some((e) => /quantity|ten/i.test(e.msg)) && r.errors.some((e) => /client|Nobody/i.test(e.msg)), JSON.stringify(r.errors));
ok('the id is stable for the same client and PO', r.pos[0].id === poId(client.id, 'PO-1') && r.pos[0].id.startsWith('ipo_'));
ok('a line number used twice refuses the purchase order', readInboundPos([rows[0], rows[1], rows[1]], m).pos.length === 0);
ok('missing required columns are named', readInboundPos([['PO number', 'Vendor'], ['X', 'Y']], guessPoMapping(['PO number', 'Vendor'])).errors.length > 0);

// ---------- updates and projection ----------
const po: InboundPo = r.pos[0];
ok('an update for a line not on the order is refused', updateErrors([{ line: 9, readyAt: now }], po).length === 1);
ok('a quantity far beyond the order is refused', updateErrors([{ line: 1, qtyShipped: 1000 }], po).length === 1);
ok('a ready date far from the due date is refused', updateErrors([{ line: 1, readyAt: now + 900 * D }], po).length === 1);
ok('an empty update is refused', updateErrors([], po).length === 1);
ok('a sound update passes', updateErrors([{ line: 1, readyAt: now + 2 * D, qtyShipped: 0 }], po).length === 0);

const ev = (type: string, extra: object, at = now) => ({ type, recordedAt: at, actor: 'u', ...extra });
const state = projectInbound([
  ev('INBOUND_PO_IMPORTED', { pos: [po] }),
  ev('SUPPLIER_UPDATE', { poId: po.id, updates: [{ line: 1, readyAt: now + 1 * D }], via: 'link' }, now + 1),
  ev('SUPPLIER_UPDATE', { poId: po.id, updates: [{ line: 2, readyAt: now + 10 * D }], via: 'manual' }, now + 2),
  ev('SUPPLIER_UPDATE', { poId: po.id, updates: [{ line: 9, readyAt: now }], via: 'link' }, now + 3),
  ev('SUPPLIER_UPDATE', { poId: 'ipo_unknown', updates: [{ line: 1, readyAt: now }], via: 'link' }, now + 4),
]);
const p = state.get(po.id)!;
ok('the projection applies sound updates with who said it', p.lines[0].readyAt === now + D && p.lines[0].via === 'link' && p.lines[1].via === 'manual');
ok('an update with a bad line or for an unknown order is ignored', state.size === 1 && !p.lines.some((l) => l.line === 9));
const again = projectInbound([ev('INBOUND_PO_IMPORTED', { pos: [po] }), ev('INBOUND_PO_IMPORTED', { pos: [{ ...po, lines: [po.lines[0]] }] }, now + 5)]);
ok('a purchase order imported again replaces its lines', again.get(po.id)!.lines.length === 1);

// ---------- status ----------
ok('ready early enough is on track', lineStatus(p.lines[0], now).status === 'on track', JSON.stringify(lineStatus(p.lines[0], now)));
const late = lineStatus(p.lines[1], now);
ok(`ready date plus ${TRANSIT_DAYS} days in transit after the due date is late, by the gap`, late.status === 'late' && Math.abs((late.gapD ?? 0) - (10 + TRANSIT_DAYS - 12)) <= 1, JSON.stringify(late));
ok('no word before the due date is no word', lineStatus({ ...po.lines[0] }, now).status === 'no word');
ok('the due date passed without the line shipped is late', lineStatus({ ...po.lines[0], dueAt: now - 2 * D }, now).status === 'late');
ok('shipped in full is shipped, even after the due date', lineStatus({ ...po.lines[0], dueAt: now - 2 * D, qtyShipped: 100 }, now).status === 'shipped');
ok('a ready date in the past counts from today', lineStatus({ ...po.lines[0], readyAt: now - 30 * D, dueAt: now + 3 * D }, now).status === 'late');
const lateLines = lateInboundLines(state, now);
ok('stock at risk gets the late lines only, worst first', lateLines.length === 1 && lateLines[0].line.line === 2);
ok('late lines can be read for one client', lateInboundLines(state, now, 'nobody').length === 0);

// ---------- the supplier's link ----------
const v = supplierView(po);
ok('the supplier sees its order, lines, quantities, due dates and plant', v.po === 'PO-1' && v.lines.length === 2 && v.lines[0].qty === 100 && typeof v.lines[0].site === 'string');
ok('the supplier never sees prices, other orders or ids', !/price|rate|cost|margin|ipo_/i.test(JSON.stringify(v)), JSON.stringify(v));
ok('the link keeps the token after the #', supplierLinkUrl('https://x.org/app', 'a b') === 'https://x.org/app/supplier.html#t=a%20b');
const row = { poId: po.id, createdAt: now, expiresAt: now + 7 * D, answers: 0 };
ok('link state: open, answered, expired, withdrawn', linkState(row, now) === 'open' && linkState({ ...row, answers: 1 }, now) === 'answered' && linkState(row, now + 8 * D) === 'expired' && linkState({ ...row, revokedAt: now }, now) === 'revoked');
ok('purchase orders and supplier word never reach the client portal', !(PORTAL_EVENT_TYPES as readonly string[]).includes('INBOUND_PO_IMPORTED') && !(PORTAL_EVENT_TYPES as readonly string[]).includes('SUPPLIER_UPDATE'));
ok('a contributor may import and record supplier word', allows('contributor', 'INBOUND_PO_IMPORTED') && allows('contributor', 'SUPPLIER_UPDATE'));

const sql = readFileSync(new URL('../../supabase/migrations/20261222030000_supplier_links.sql', import.meta.url), 'utf8');
ok('the database keeps token hashes, not tokens', /token_hash/.test(sql) && /sha256/i.test(sql));
ok('the database refuses withdrawn and expired links', /revoked_at/.test(sql) && /expires_at/.test(sql));
ok('the database writes the update as a link answer with a bounded count', /'link'/.test(sql) && /SUPPLIER_UPDATE/.test(sql) && /answers/.test(sql));
ok('the database view has no price field', !/price|cost|margin/i.test(sql.slice(sql.indexOf('jsonb_build_object'), sql.indexOf('jsonb_build_object') + 600)));

// ---------- sample data ----------
const sample = readInboundPos(samplePoRows(now), guessPoMapping(samplePoRows(now)[0]));
ok('the sample gives four purchase orders and one refused row to show the checks', sample.pos.length === 4 && sample.errors.length > 0, JSON.stringify(sample.errors));
ok('the sample is the same within a day', JSON.stringify(samplePoRows(now)) === JSON.stringify(samplePoRows(now + 3600e3)));
const sampled = projectInbound([ev('INBOUND_PO_IMPORTED', { pos: sample.pos, sample: true })]);
const answers = practiceUpdates([...sampled.values()], now);
ok('practice answers cover three of four sample orders and pass the checks', answers.length === 3 && answers.every((a) => updateErrors(a.updates, sampled.get(a.poId)!).length === 0));
const after = projectInbound([ev('INBOUND_PO_IMPORTED', { pos: sample.pos, sample: true }), ...answers.map((a, i) => ev('SUPPLIER_UPDATE', { ...a, via: 'sample' }, now + i + 1))]);
const statuses = [...after.values()].flatMap((x) => x.lines.map((l) => lineStatus(l, now).status));
ok('practice answers give on-track, late and silent lines', statuses.includes('on track') && statuses.includes('late') && statuses.includes('no word'), statuses.join(','));
ok('practice answers are never made for imported real orders', practiceUpdates([p], now).length === 0);

done();
