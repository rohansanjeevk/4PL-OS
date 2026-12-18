// The analyst workbench (#209): a small read-only SQL engine over flat tables, columns a viewer may not see,
// saved and shared queries, and results as a chart or table for a board.
import { ok, done } from './_ok';
import { run, parse, SqlError } from '../../src/kernel/sqlmini';
import { buildTables, visibleTables, projectQueries, resultView, chartFor } from '../../src/kernel/sqltables';

const T = {
  s: {
    columns: ['id', 'client', 'mode', 'kg', 'on_time', 'delay_h', 'cost_inr', 'at'],
    rows: [
      { id: 'a', client: 'KES', mode: 'road', kg: 100, on_time: true, delay_h: -2, cost_inr: 1000, at: Date.UTC(2026, 10, 3) },
      { id: 'b', client: 'KES', mode: 'ocean', kg: 900, on_time: false, delay_h: 30, cost_inr: 9000, at: Date.UTC(2026, 10, 20) },
      { id: 'c', client: 'AUR', mode: 'road', kg: 300, on_time: true, delay_h: 1, cost_inr: null, at: Date.UTC(2026, 11, 2) },
      { id: 'd', client: 'AUR', mode: 'air', kg: 50, on_time: null, delay_h: null, cost_inr: 5000, at: Date.UTC(2026, 11, 9) },
      { id: "o'k", client: 'VEL', mode: 'road', kg: 10, on_time: false, delay_h: 12, cost_inr: 200, at: Date.UTC(2026, 11, 10) },
    ] as any[],
  },
};
const q = (sql: string) => run(sql, T);
const err = (sql: string) => {
  try {
    q(sql);
    return '';
  } catch (e) {
    return e instanceof SqlError ? e.message : 'NOT A SqlError: ' + (e as Error).message;
  }
};
ok('select star returns every column', q('select * from s').columns.length === 8 && q('select * from s').rows.length === 5);
ok('where with and, or, comparison and in', q("select id from s where (mode = 'road' or mode = 'air') and kg >= 50 and client in ('KES', 'AUR')").rows.map((r) => r[0]).join() === 'a,c,d');
ok('a comparison with null is not true', q('select id from s where on_time = false').rows.map((r) => r[0]).join() === "b,o'k" && q('select id from s where on_time is null').rows[0][0] === 'd');
ok('group by with count, sum, avg and having', JSON.stringify(q('select client, count(*) as n, sum(kg) total, avg(kg) from s group by client having count(*) > 1 order by client').rows) === JSON.stringify([['AUR', 2, 350, 175], ['KES', 2, 1000, 500]]));
ok('aggregates skip nulls; count(distinct) counts values once', JSON.stringify(q('select count(cost_inr), sum(cost_inr), count(distinct mode), median(kg) from s').rows[0]) === JSON.stringify([4, 15200, 3, 100]));
ok('an aggregate over no rows gives one row', JSON.stringify(q("select count(*), sum(kg) from s where mode = 'rail'").rows) === '[[0,null]]');
ok('order by a column, an alias, a position and desc, nulls last', q('select id, delay_h d from s order by d desc').rows.map((r) => r[0]).join() === "b,o'k,c,a,d" && q('select id, kg from s order by 2 limit 2').rows.map((r) => r[0]).join() === "o'k,d");
ok('limit and offset', q('select id from s order by id limit 2 offset 1').rows.map((r) => r[0]).join() === 'b,c');
ok('month and week from times; like; case; round; text with a quote', q('select month(at) m, count(*) from s group by month(at) order by m').rows.map((r) => r.join(':')).join() === '2026-11:2,2026-12:3' && q("select week(at) from s where id = 'c'").rows[0][0] === '2026-11-30' && q("select id from s where id like 'o''%'").rows[0][0] === "o'k" && q("select case when kg > 500 then 'heavy' else 'light' end w from s where id = 'b'").rows[0][0] === 'heavy' && q('select round(avg(kg) / 3, 1) from s').rows[0][0] === 90.7);
ok('a group by can use a select alias', q('select month(at) m, count(*) from s group by m').rows.length === 2);
ok('distinct', q('select distinct mode from s order by mode').rows.map((r) => r[0]).join() === 'air,ocean,road');
ok('division by zero is null, not an error', q('select kg / 0 from s limit 1').rows[0][0] === null);
// read-only and plain errors
for (const bad of ['delete from s', "update s set kg = 0", 'drop table s', 'insert into s values (1)']) ok(`“${bad}” is refused: only SELECT runs`, /Only SELECT/.test(err(bad)));
ok('two statements are refused', /one query at a time|Unexpected/.test(err('select 1 from s; delete from s')));
ok('a join is refused with the reason', /Joins are not supported/.test(err('select * from s, t')) && /Joins are not supported/.test(err('select s.id from s')));
ok('an unknown column, table or function names what exists', /no column foo/.test(err('select foo from s')) && /Tables: s/.test(err('select * from x')) && /no function EVAL/.test(err('select eval(1) from s')));
ok('a bare column outside GROUP BY is an error', /must be in GROUP BY/.test(err('select client, mode, count(*) from s group by client')));
ok('an aggregate in WHERE is an error', /HAVING/.test(err('select id from s where count(*) > 1')));
ok('every error is a plain message', ['select', 'select id from', "select 'x from s", 'select id from s where', 'select id from s limit x', 'select (select 1) from s'].every((s) => err(s) && !err(s).startsWith('NOT A')));
ok('parsing never runs anything', typeof parse('select id from s').from === 'string');

// tables and roles
const H = 36e5;
const ship = { id: 'S1', plan: { ref: 'R1', clientId: 'KES', origin: 'BHW', destination: 'GGN', legs: [{ seq: 1, mode: 'road', partyId: 'VRL', from: 'BHW', to: 'GGN' }], weightKg: 500 }, legs: [{ seq: 1, mode: 'road', partyId: 'VRL', from: 'BHW', to: 'GGN', status: 'done', milestones: [{ plannedAt: 0, act: 0 }, { plannedAt: 10 * H, act: 12 * H }] }], status: 'Delivered', createdAt: 0, plannedEta: 10 * H, predictedEta: 12 * H, actualDelivery: 12 * H } as any;
const src = { ships: new Map([['S1', ship]]), rows: [{ id: 'S1', s: ship, onTime: false, delayH: 2, costInr: 7000, revenueInr: 9000, kg: 500, co2Kg: 40, tkm: 1, exceptions: 1, mode: 'road', carrier: 'VRL', deliveredAt: 12 * H }] as any[], exceptions: [{ id: 'E1', shipmentId: 'S1', rule: 'late', title: 'Late', severity: 'high', state: 'open', openedAt: 1 }] as any[], invoices: [{ id: 'I1', partyId: 'VRL', number: 'N1', date: 1, ccy: 'INR', status: 'Approved', lines: [{}], total: 7000, approvedAmount: 7000, overbilledInr: 0 }] as any[], events: [{ id: 'e1', type: 'SHIPMENT_CREATED', shipmentId: 'S1', aggregateId: 'S1', occurredAt: 0, recordedAt: 0, source: 'manual', actor: 'u', plan: { secret: 1 } }] as any[] };
const admin = buildTables(src, 'admin');
const viewer = buildTables(src, 'viewer');
ok('the shipments table carries the catalogue’s delivered figures', JSON.stringify(run('select on_time, delay_h, margin_inr, exceptions from shipments', admin).rows[0]) === '[false,2,2000,1]');
ok('a viewer’s tables have no cost, revenue, margin or invoice amounts', !viewer.shipments.columns.some((c) => /cost|revenue|margin/.test(c)) && !viewer.invoices.columns.some((c) => /total|approved|overbilled/.test(c)) && Object.keys(viewer.shipments.rows[0]).every((k) => viewer.shipments.columns.includes(k)));
ok('so a viewer’s query naming a cost column fails', (() => { try { run('select sum(cost_inr) from shipments', viewer); return false; } catch (e) { return /no column cost_inr/.test((e as Error).message); } })());
ok('internal columns are marked, and the estimate says so', visibleTables('admin').find((t) => t.name === 'shipments')!.columns.find((c) => c.name === 'co2_kg')!.estimate === true && visibleTables('viewer').every((t) => t.columns.every((c) => !c.internal)));
ok('the event log is read without payloads', admin.events.columns.join() === 'id,type,shipment_id,aggregate_id,occurred_at,recorded_at,source,actor' && !('plan' in admin.events.rows[0]));
ok('legs, exceptions and invoices are there', run('select count(*) from legs', admin).rows[0][0] === 1 && run("select count(*) from exceptions where state = 'open'", admin).rows[0][0] === 1 && run('select approved_inr from invoices', admin).rows[0][0] === 7000);

// saved queries
let t = 1;
const E = (actor: string, x: any) => ({ id: 'q' + t, aggregateId: '_sql', shipmentId: '_sql', occurredAt: t, recordedAt: t++, source: 'manual', ws: 'sandbox', actor, ...x }) as any;
const evs = [E('ana', { type: 'SQL_QUERY_SAVED', ref: 'q1', name: 'Late by carrier', sql: 'select 1 from s', shared: true }), E('ana', { type: 'SQL_QUERY_SAVED', ref: 'q2', name: 'Mine', sql: 'select 2 from s', shared: false }), E('bob', { type: 'SQL_QUERY_SAVED', ref: 'q1', name: 'Hijack', sql: 'select 3 from s', shared: true }), E('bob', { type: 'SQL_QUERY_REMOVED', ref: 'q1' })];
ok('a person sees their own queries and the shared ones', projectQueries(evs, 'ana').length === 2 && projectQueries(evs, 'bob').map((x) => x.ref).join() === 'q1');
ok('only the owner can change or remove a query', projectQueries(evs, 'bob')[0].name === 'Late by carrier');
// results as a view
const byMode = q('select mode, count(*) from s group by mode order by mode');
const byMonth = q('select month(at), sum(kg) from s group by month(at)');
ok('a label and a number make a bar chart; months and a number a line; anything else a table', chartFor(byMode) === 'bar' && chartFor(byMonth) === 'line' && chartFor(q('select * from s')) === null);
ok('a pinned view carries the result', resultView(byMode, 'By mode').bars!.length === 3 && resultView(q('select id, client from s'), 'x').kind === 'table');
done();
