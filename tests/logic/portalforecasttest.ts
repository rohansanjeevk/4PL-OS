// The client's demand forecast in the portal (#1043): a planner shares one client's consensus lines, the client sees
// only its own with ranges and no margin, proposes a figure, and a planner accepting it changes the draft plan with
// the client recorded as the source. The database half is supabase/migrations/20261222230000_demand_client_proposal.sql.
import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { forecastAll } from '../../src/kernel/demandfc';
import { addPeriods, buildHistory, decideProposal, finaliseEvents, importEvents, planFor, portalForecast, projectDemand, runEvents, shareForecastEvent, type SalesRow } from '../../src/kernel/demand';
import { portalEvents, PORTAL_EVENT_TYPES } from '../../src/kernel/portal';
import { EVENT_FAMILY } from '../../src/kernel/securitypack';
import type { KernelEvent } from '../../src/kernel/types';

let n = 0;
const ev = (e: Record<string, unknown>, actor = 'ana', ws: 'live' | undefined = 'live'): KernelEvent =>
  ({ id: `e${++n}`, aggregateId: '_demand', shipmentId: '_demand', occurredAt: 1e12 + n, recordedAt: 1e12 + n, source: 'manual', actor, ...(ws ? { ws } : {}), ...e }) as unknown as KernelEvent;
const NOW = Date.parse('2026-12-15T10:00:00Z');
const rows: SalesRow[] = [];
for (let i = 0; i < 24; i++) {
  const m = addPeriods('2024-11', 'month', i);
  rows.push({ sku: 'A1', customer: 'Shop', site: 'BHW', date: `${m}-05`, qty: 100 + (i % 12 < 6 ? 20 : -20) });
  rows.push({ sku: 'B2', customer: 'Web', site: 'GGN', date: `${m}-10`, qty: 50 + i });
}
const log: KernelEvent[] = importEvents(rows, 'test.xlsx', false).map((x) => ev(x.event));
const h = buildHistory(projectDemand(log), 'month', NOW);
log.push(...runEvents(h, forecastAll(h.series.map((s) => ({ key: s.key, y: s.y })), 'month'), false, 1).map((x) => ev(x.event)));
let st = projectDemand(log);

// ---------- sharing ----------
const sh = shareForecastEvent(st, 'month', 'Shop');
ok('a planner can share a client’s draft forecast', sh.ok && sh.event.status === 'draft' && sh.event.lines.length === 12);
ok('the share holds only that client’s series', sh.ok && sh.event.lines.every((l) => l.key.split('|')[1] === 'Shop'));
ok('each shared line has its range and nothing else', sh.ok && sh.event.lines.every((l) => l.finalLo <= l.final && l.final <= l.finalHi && Object.keys(l).sort().join() === 'final,finalHi,finalLo,key,period,site,sku'));
ok('no money field anywhere in the share', sh.ok && !/margin|cost|revenue|inr|price/i.test(JSON.stringify(sh.event)));
ok('a client with no series has nothing to share', !shareForecastEvent(st, 'month', 'Nobody').ok);
{
  const sim: KernelEvent[] = importEvents(rows, 'p.xlsx', true).map((x) => ev(x.event, 'ana', undefined));
  const hs = buildHistory(projectDemand(sim), 'month', NOW);
  sim.push(...runEvents(hs, forecastAll(hs.series.map((s) => ({ key: s.key, y: s.y })), 'month'), true, 1).map((x) => ev(x.event, 'ana', undefined)));
  ok('a plan from practice history is never shared', !shareForecastEvent(projectDemand(sim), 'month', 'Shop').ok);
}
if (!sh.ok) throw new Error('share failed');
log.push(ev(sh.event));
const other = shareForecastEvent(st, 'month', 'Web');
if (other.ok) log.push(ev(other.event));

// ---------- what the portal shows ----------
ok('the three demand types reach the portal copy', ['DEMAND_FORECAST_SHARED', 'DEMAND_CLIENT_PROPOSAL_SET', 'DEMAND_CLIENT_PROPOSAL_DECIDED'].every((t) => (PORTAL_EVENT_TYPES as readonly string[]).includes(t)));
ok('the run and the overrides never reach it', !(PORTAL_EVENT_TYPES as readonly string[]).some((t) => ['DEMAND_FORECAST_RUN', 'DEMAND_OVERRIDE_SET', 'DEMAND_HISTORY_IMPORTED', 'DEMAND_PLAN_FINALISED'].includes(t)));
let pf = portalForecast(portalEvents(log), 'Shop');
ok('the client sees its forecast with ranges', !!pf && pf.status === 'draft' && pf.lines.length === 12 && pf.lines.every((l) => l.key.includes('|Shop|') && l.finalLo <= l.final && l.final <= l.finalHi));
ok('a share naming another client is not shown', !!pf && pf.lines.every((l) => !l.key.includes('|Web|')));
// a forged share line of another client's series inside this client's share is dropped
const forged = ev({ ...sh.event, lines: [...sh.event.lines, { key: 'B2|Web|GGN', sku: 'B2', site: 'GGN', period: '2026-11', final: 1, finalLo: 0, finalHi: 2 }] });
ok('a line of another client’s series is never shown', portalForecast([...portalEvents(log), forged], 'Shop')!.lines.every((l) => !l.key.includes('|Web|')));
ok('a client with no share sees nothing', portalForecast(portalEvents(log), 'Nobody') === null);

// ---------- the client proposes, a planner accepts ----------
const line = pf!.lines.find((l) => l.period === '2026-11')!;
const proposed = Math.round(line.final) + 80;
// what propose_portal_forecast writes: the client forced to the caller's own, source portal
log.push(ev({ type: 'DEMAND_CLIENT_PROPOSAL_SET', proposalId: 'cp_abc123', cycle: pf!.cycle, grain: 'month', key: line.key, period: line.period, qty: proposed, comment: 'Festival listing confirmed', client: 'Shop' }, 'client:u1'));
log.push(ev({ type: 'DEMAND_CLIENT_PROPOSAL_SET', proposalId: 'cp_web999', cycle: pf!.cycle, grain: 'month', key: 'B2|Web|GGN', period: '2026-11', qty: 1, comment: 'not yours', client: 'Web' }, 'client:u2'));
pf = portalForecast(portalEvents(log), 'Shop');
ok('the client sees its own proposal, waiting', pf!.proposals.length === 1 && pf!.proposals[0].status === 'pending' && pf!.proposals[0].qty === proposed);
st = projectDemand(log);
ok('the planner sees the proposal', st.proposals.get('cp_abc123')?.status === 'pending');
ok('a proposal changes nothing by itself', planFor(st, 'month')!.lines.find((l) => l.key === line.key && l.period === line.period)!.final === line.final);
const acc = decideProposal(st, 'cp_abc123', 'accepted', 'Agreed on the call');
ok('the planner accepts it', acc.ok);
if (acc.ok) log.push(...acc.events.map((x) => ev(x.event)));
st = projectDemand(log);
const after = planFor(st, 'month')!.lines.find((l) => l.key === line.key && l.period === line.period)!;
ok('accepting changes the draft plan', after.final === proposed && after.override?.team === 'client');
ok('with the client recorded as the source', after.override?.sourceClient === 'Shop');
pf = portalForecast(portalEvents(log), 'Shop');
ok('the client sees it was accepted', pf!.proposals[0].status === 'accepted');
// the new figure reaches the client when the planner shares again
const again = shareForecastEvent(st, 'month', 'Shop');
if (again.ok) log.push(ev(again.event));
pf = portalForecast(portalEvents(log), 'Shop');
ok('a later share shows the accepted figure', again.ok && pf!.lines.find((l) => l.key === line.key && l.period === line.period)!.final === proposed);
const fin = finaliseEvents(planFor(st, 'month')!)!;
log.push(...fin.map((x) => ev(x.event)));
const finShare = shareForecastEvent(projectDemand(log), 'month', 'Shop');
ok('a final plan is shared as final', finShare.ok && finShare.event.status === 'final');

// ---------- security and the database ----------
ok('the share event has a security family', 'DEMAND_FORECAST_SHARED' in EVENT_FAMILY);
const sql = readFileSync(new URL('../../supabase/migrations/20261222230000_demand_client_proposal.sql', import.meta.url), 'utf8');
ok('the migration rebuilds the share from named fields', /'DEMAND_FORECAST_SHARED'/.test(sql) && /array\['key', 'sku', 'site', 'period', 'final', 'finalLo', 'finalHi'\]/.test(sql));
ok('the migration keeps only the client’s own series', /split_part\(l ->> 'key', '\|', 2\) = e ->> 'client'/.test(sql));
ok('the proposal function forces the caller’s client and its shared draft', /public\.my_client\(team\)/.test(sql) && /shared ->> 'status' <> 'draft'/.test(sql) && /'client', c,/.test(sql));
ok('no portal user can call it without signing in', /revoke all on function public\.propose_portal_forecast\(uuid, jsonb\) from public, anon;/.test(sql));
done();
