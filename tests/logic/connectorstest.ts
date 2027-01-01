// #550: the connector framework: mapping, checked reads, a repeat sync that adds nothing, retries and the log.
import { ok, done } from './_ok';
import { connectionErrors, connectionId, connectorsFor, fetchWithRetry, guessConnectionMapping, mappingErrors, projectConnections, readRecords, recordFields, runText, simErpItems, simErpOrders, syncLog, SIM_ERP, MAX_ATTEMPTS, type Connection, type Connector } from '../../src/kernel/connectors';
import { projectProducts } from '../../src/kernel/product';
import { allows } from '../../src/kernel/roles';

const now = Date.UTC(2026, 11, 20, 6);
const recs = simErpOrders(now);
ok('the simulated ERP gives the same records all day, and new ones the next day', JSON.stringify(simErpOrders(now + 3600_000)) === JSON.stringify(recs) && JSON.stringify(simErpOrders(now + 864e5)) !== JSON.stringify(recs));
ok('it runs only where sample data is allowed (rule 6)', connectorsFor(false).length === 0 && connectorsFor(true)[0] === SIM_ERP && SIM_ERP.simulated);

// ---- the mapping ----
const fields = recordFields(recs);
const guess = guessConnectionMapping(recs, 'orders');
const missing = mappingErrors(guess, 'orders', fields);
ok('the guess maps what it recognises and names what is left', !guess.po && missing.some((m) => /PO is not mapped/.test(m)), missing.join('; '));
const mapping = { ...guess, po: 'Purchasing document', client: 'Sold-to party', origin: 'Shipping point', destination: 'Ship-to location', ready: 'Material availability', required: 'Requested delivery', incoterm: 'Incoterms', sku: 'Material', description: 'Short text', qty: 'Order quantity', weight: 'Gross weight (KG)', volume: 'Volume (M3)' };
ok('a full mapping has no errors', mappingErrors(mapping, 'orders', fields).length === 0);
ok('a field the connector does not send is caught', mappingErrors({ ...mapping, po: 'Nope' }, 'orders', fields).some((m) => /does not send/.test(m)));
const c: Connection = { id: connectionId('sim-erp', 'orders', 'Simulated ERP orders'), connectorId: 'sim-erp', name: 'Simulated ERP orders', entity: 'orders', mapping, paused: false };
ok('the connection is valid', connectionErrors(c).length === 0 && /^sim-erp-orders-/.test(c.id), connectionErrors(c).join(' '));

// ---- a sync ----
const master = projectProducts([], false);
const first = readRecords(c, recs, { orders: new Set<string>(), master }, false);
const pos = new Set(recs.map((r) => r['Purchasing document']));
ok('valid records become orders; the two that do not fit are refused with their reasons', first.orders.length === pos.size - 2 && first.run.taken === pos.size - 2 && first.run.refused.length === 2, JSON.stringify(first.run.refused));
ok('a refusal names the record and why', first.run.refused.some((r) => /unknown client "Nobody Ltd"/.test(r.msg) && /-X$/.test(r.ref ?? '')) && first.run.refused.some((r) => /Weight "n\/a" must be a number/.test(r.msg)));
// 03-01-2027 fits both day first and month first, so the feed must not write its dates that way
const offDays = Array.from({ length: 31 }, (_, i) => Date.UTC(2027, 0, 1 + i, 6)).filter((t) => readRecords(c, simErpOrders(t), { orders: new Set<string>(), master }, false).run.refusedCount !== 2);
ok('on every day of a month only the two that do not fit are refused', offDays.length === 0, offDays.map((t) => new Date(t).toISOString().slice(0, 10)).join(' '));
const again = readRecords(c, recs, { orders: new Set(first.orders.map((o) => o.id)), master }, false);
ok('a repeat sync adds nothing: every order is already in', again.orders.length === 0 && again.run.already === first.orders.length && again.run.refused.length === 2);
ok('order ids come from the PO, so the same record gives the same id', readRecords(c, recs, { orders: new Set<string>(), master }, false).orders.map((o) => o.id).join() === first.orders.map((o) => o.id).join());
const badMap = readRecords({ ...c, mapping: { ...mapping, po: '' } }, recs, { orders: new Set<string>(), master }, true);
ok('an incomplete mapping refuses the whole run and takes nothing', badMap.run.taken === 0 && badMap.run.refused.length === 1 && /PO is not mapped/.test(badMap.run.refused[0].msg));
ok('the run says what happened in words', /records read, \d+ would be taken, 0 already in, 2 refused/.test(runText({ ...first.run, test: true })));

// ---- items ----
const items = simErpItems();
const ic: Connection = { ...c, id: 'sim-erp-items-x', entity: 'items', mapping: guessConnectionMapping(items, 'items') };
ic.mapping.sku = 'Material';
ic.mapping.description = 'Material description';
const ir = readRecords(ic, items, { orders: new Set<string>(), master }, false);
ok('items come in through the product checks, a bad row refused', ir.products.length > 0 && ir.run.refused.length >= 1, JSON.stringify(ir.run.refused));
const known = { ...master, items: new Map(ir.products.map((p) => [p.sku, p])) };
const ir2 = readRecords(ic, items, { orders: new Set<string>(), master: known }, false);
ok('and a repeat item sync adds nothing', ir2.products.length === 0 && ir2.run.already === ir.products.length);

// ---- retries ----
const noWait = async () => {};
const r1 = await fetchWithRetry(SIM_ERP, c, { now, run: 3 }, noWait);
ok('a timeout is retried and the attempts are counted', r1.attempts === 2 && !r1.error && r1.records.length === recs.length);
const broken: Connector = { ...SIM_ERP, id: 'x', async fetch() { throw new Error('refused by the ERP'); } };
const r2 = await fetchWithRetry(broken, c, { now, run: 0 }, noWait);
ok('a connector that keeps failing stops after the limit, with its error', r2.attempts === MAX_ATTEMPTS && r2.error === 'refused by the ERP' && r2.records.length === 0);
const r3 = await fetchWithRetry(SIM_ERP, { ...c, paused: true }, { now, run: 0 }, noWait);
ok('a paused connection is not fetched', r3.attempts === 0 && /paused/.test(r3.error ?? ''));

// ---- the log ----
const ev = (type: string, at: number, body: object) => ({ type, recordedAt: at, actor: 'u1', ...body });
const events = [ev('CONNECTION_SET', 1, { connection: c }), ev('CONNECTION_SET', 2, { connection: { ...c, paused: true } }), ev('CONNECTION_SET', 3, { connection: { ...c, id: 'BAD ID' } }), ev('CONNECTOR_SYNCED', 4, first.run), ev('CONNECTOR_SYNCED', 5, again.run), ev('CONNECTOR_SYNCED', 6, { ...ir.run })];
const cons = projectConnections(events);
ok('the latest setting of a connection wins; an invalid one is ignored', cons.size === 1 && cons.get(c.id)?.paused === true);
const log = syncLog(events, c.id);
ok('the log lists a connection’s runs, newest first', log.length === 2 && log[0].at === 5 && log[0].already === first.orders.length);
ok('only an admin sets a connection; any contributor runs a sync', allows('admin', 'CONNECTION_SET') && !allows('contributor', 'CONNECTION_SET') && allows('contributor', 'CONNECTOR_SYNCED') && !allows('viewer', 'CONNECTOR_SYNCED'));
done();
