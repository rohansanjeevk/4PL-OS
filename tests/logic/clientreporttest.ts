// #489: the SLA scorecard against the client's contract, the value report and the review pack shared with the portal.
import { readdirSync, readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { podOverdue, scorecard, scorecardLines, shareReportEvent, sharePackEvent, sharedPacks, sharedReports, valueReport, REVIEW_PACK_MAX } from '../../src/kernel/clientreport';
import { MEASURE, type Row } from '../../src/kernel/metrics';
import type { ValueLine } from '../../src/kernel/value';
import { allows } from '../../src/kernel/roles';
import { PORTAL_EVENT_TYPES, portalCsv, portalEvents, portalSheet, portalView } from '../../src/kernel/portal';
import { quarterReview } from '../../src/kernel/clientreview';
import type { KernelEvent } from '../../src/kernel/types';

const row = (id: string, onTime: boolean) => ({ id, onTime, delayH: onTime ? 0 : 30, costInr: 5000, revenueInr: 7000, mode: 'road', deliveredAt: 1 }) as unknown as Row;
const rows = [...Array.from({ length: 18 }, (_, i) => row(`s${i}`, true)), row('s18', false), row('s19', false)];
const now = Date.UTC(2026, 11, 20);
const base = { clientId: 'KES', month: '2026-11', now, monthTo: Date.UTC(2026, 11, 1), rows, target: { value: 0.9, source: 'default' as const }, podLimitH: 48, podOverdue: 1, simulated: false };

// ---- the scorecard ----
const sc = scorecard({ ...base, terms: { onTimeTarget: 0.85, late: { road: 6 }, podH: 24 } });
const ot = MEASURE.onTime.calc(rows);
ok('on time comes from the catalogue, with its range', sc.onTime.value === ot.value && sc.onTime.lo === ot.lo && sc.onTime.hi === ot.hi && sc.delivered === 20);
ok('the contract target wins over the standard one', sc.target.value === 0.85 && sc.target.source === 'contract' && sc.verdict === 'met');
ok('late deliveries are set against what the target allows', sc.late === 2 && sc.allowedLate === 3);
ok('what counts as late quotes the contract allowance', /6 hours after plan by road/.test(sc.lateRule));
ok('proof of delivery is against the contract hours', sc.pod.source === 'contract' && sc.pod.overdue === 1 && sc.pod.of === 20 && !sc.partial);
const std = scorecard({ ...base, target: { value: 0.95, source: 'default' } });
ok('without a contract the standard target and allowance apply, and a miss inside the range says so', std.target.source === 'standard' && std.verdict === 'below, within the range' && /standard allowance/.test(std.lateRule) && std.pod.source === 'standard');
ok('far below the target is a miss', scorecard({ ...base, rows: rows.map((r, i) => (i < 10 ? r : row(r.id, false))), target: { value: 0.95, source: 'set' } }).verdict === 'missed');
ok('no deliveries is said plainly', scorecard({ ...base, rows: [] }).verdict === 'no deliveries');
ok('a month not over is marked partial', scorecard({ ...base, monthTo: now + 1 }).partial);
const words = scorecardLines(sc);
ok('the scorecard in words gives the range and units', words.some((w) => /range/.test(w.value)) && words.some((w) => /24 hours \(contract\)/.test(w.value)));
ok('overdue proof of delivery counts each delivery once', podOverdue(rows, [{ shipmentId: 's1', rule: 'POD_MISSING' }, { shipmentId: 's1', rule: 'POD_MISSING' }, { shipmentId: 's2', rule: 'RADAR' }, { shipmentId: 'x', rule: 'POD_MISSING' }]) === 1);
ok('no cost, revenue or margin is in the scorecard', !/cost|revenue|margin/i.test(JSON.stringify(sc)));

// ---- the value report ----
const line = (id: ValueLine['id'], basis: ValueLine['basis']): ValueLine => ({ id, title: id, amount: 1234.56, unit: id === 'hours' ? 'hours' : 'INR', basis, headline: `${id} headline`, how: `${id} how`, items: [{ label: 'INV-1 · Carrier', amount: 9 }] });
const vr = valueReport([line('overbilling', 'measured'), line('plans', 'estimated'), line('warnings', 'measured'), line('hours', 'estimated')]);
ok('the delay cost avoided by plans, net of what the moves cost, stays internal', vr.length === 3 && !vr.some((l) => (l.id as string) === 'plans'));
ok('an estimate keeps its assumption; a measured line has none', vr.find((l) => l.id === 'hours')?.assumption === 'hours how' && vr.find((l) => l.id === 'overbilling')?.assumption === undefined);
ok('the records behind a line (carrier invoices) are not copied', !/INV-1|items/.test(JSON.stringify(vr)));

// ---- sharing ----
const report = { scorecard: sc, value: vr };
const refuse = (f: () => unknown) => {
  try {
    f();
    return '';
  } catch (x) {
    return (x as Error).message;
  }
};
ok('only an admin shares a report, in the database too', /admin/.test(refuse(() => shareReportEvent(report, false))) && allows('admin', 'CLIENT_REPORT_SHARED') && !allows('contributor', 'CLIENT_REPORT_SHARED') && !allows('contributor', 'REVIEW_PACK_SHARED'));
ok('a simulated report is never shared', /practice/.test(refuse(() => shareReportEvent({ ...report, scorecard: { ...sc, simulated: true } }, true))));
const e = shareReportEvent(report, true);
ok('the shared event names the client and month', e.type === 'CLIENT_REPORT_SHARED' && e.clientId === 'KES' && e.month === '2026-11' && e.report.value.length === 3);
const pk = { clientId: 'KES', quarter: '2026-Q4', from: Date.UTC(2026, 9, 1), md: '# Review', simulated: false };
ok('a review pack: admin only, never simulated, a real quarter, not too long', /admin/.test(refuse(() => sharePackEvent(pk, false))) && /practice/.test(refuse(() => sharePackEvent({ ...pk, simulated: true }, true))) && /quarter/.test(refuse(() => sharePackEvent({ ...pk, quarter: 'Q4' }, true))) && /too long/.test(refuse(() => sharePackEvent({ ...pk, md: 'x'.repeat(REVIEW_PACK_MAX + 1) }, true))) && sharePackEvent(pk, true).md === '# Review');

// ---- what the portal shows ----
let n = 0;
const live = (type: string, at: number, body: Record<string, unknown>) => ({ id: `e${n++}`, aggregateId: '_client-report:x', shipmentId: '_client-report', occurredAt: at, recordedAt: at, source: 'manual', actor: 'u1', ws: 'live', type, ...body }) as unknown as KernelEvent;
const r1 = live('CLIENT_REPORT_SHARED', 1, { clientId: 'KES', month: '2026-11', report: { ...report, scorecard: { ...sc, late: 9 } } });
const r2 = live('CLIENT_REPORT_SHARED', 2, e as unknown as Record<string, unknown>);
const r3 = live('CLIENT_REPORT_SHARED', 2, { ...e, month: '2026-10', clientId: 'AUR' });
const r4 = live('CLIENT_REPORT_SHARED', 3, { ...e, month: '2026-09', report: { ...report, scorecard: { ...sc, simulated: true } } });
const got = sharedReports([r2, r1, r3, r4], 'KES');
ok('the portal shows the latest version per month, for this client only, never a simulated one', got.length === 1 && got[0].report.scorecard.late === 2);
const p1 = live('REVIEW_PACK_SHARED', 1, { clientId: 'KES', quarter: '2026-Q3', from: 0, md: 'old' });
const p2 = live('REVIEW_PACK_SHARED', 2, { clientId: 'KES', quarter: '2026-Q3', from: 0, md: 'new' });
const p3 = live('REVIEW_PACK_SHARED', 2, { clientId: 'KES', quarter: '2026-Q4', from: 0, md: 'q4' });
const packs = sharedPacks([p1, p2, p3], 'KES');
ok('packs: the latest of each quarter, newest first', packs.length === 2 && packs[0].quarter === '2026-Q4' && packs[1].md === 'new');
ok('the portal keeps both types', ['CLIENT_REPORT_SHARED', 'REVIEW_PACK_SHARED'].every((t) => (PORTAL_EVENT_TYPES as readonly string[]).includes(t)) && portalEvents([r2, p3]).length === 2);

// ---- the server's copy is an allowlist ----
const dir = 'supabase/migrations';
const sql = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(`${dir}/${f}`, 'utf8'));
const lastDef = (name: string) => {
  const x = sql.filter((y) => new RegExp(`function public\\.${name}\\(`).test(y)).pop() ?? '';
  return x.slice(x.search(new RegExp(`function public\\.${name}\\(`)));
};
const safe = lastDef('client_safe');
const rep = safe.slice(safe.indexOf("'CLIENT_REPORT_SHARED'"), safe.indexOf("'REVIEW_PACK_SHARED'"));
ok('the client-safe copy rebuilds a report from named fields, drops a simulated one and keeps only the client value lines', rep.length > 200 && /simulated/.test(rep) && /public\.pick/.test(rep) && /'overbilling', 'warnings', 'hours'/.test(rep) && !/'plans'|cost|revenue|margin/i.test(rep));
const pack = safe.slice(safe.indexOf("'REVIEW_PACK_SHARED'"), safe.indexOf('else null'));
ok('and a pack only as text within the length cap', /length\(e ->> 'md'\) <= 30000/.test(pack));
ok('both go to the client the event names', /'CLIENT_REPORT_SHARED', 'REVIEW_PACK_SHARED'\) then nullif\(e ->> 'clientId'/.test(lastDef('copy_client_events')));

// ---- the credit limit never reaches a client (#2332) ----
// A limit an admin set is internal: the scorecard, the shared report, the quarterly
// review pack and the portal (view and exports) carry no limit, exposure or headroom,
// and the contract event that holds it is not in the client-safe copy at all.
const LIMIT = 987_654_321;
const leak = /creditLimit|credit limit|exposure|headroom|987654321|98,76,54,321/i;
const scLimit = scorecard({ ...base, terms: { onTimeTarget: 0.85, late: { road: 6 }, podH: 24, paymentDays: 45, creditLimitInr: LIMIT } });
ok('the scorecard reads the target from the terms and carries no credit limit', scLimit.target.value === 0.85 && !leak.test(JSON.stringify(scLimit)) && !leak.test(JSON.stringify(scorecardLines(scLimit))));
const sharedLimit = shareReportEvent({ scorecard: scLimit, value: vr }, true);
ok('the report shared with the portal carries no credit limit', !leak.test(JSON.stringify(sharedLimit)));
const packMd = quarterReview({
  clientId: 'KES',
  q: { label: '2026-Q4', from: Date.UTC(2026, 9, 1), to: Date.UTC(2027, 0, 1) },
  now,
  rows,
  before: [],
  target: { value: 0.9, source: 'default' },
  contract: { clientId: 'KES', terms: { paymentDays: 45, creditLimitInr: LIMIT }, evidence: {}, by: 'admin', at: now },
  pen: [],
  credited: { draftInr: 0, approvedInr: 0 },
  exceptions: [],
  refOf: (id) => id,
  simulated: false,
});
ok('the quarterly review pack shows payment terms and no credit limit', /Payment terms: 45 days/.test(packMd) && !leak.test(packMd));
ok('the contract event holding the limit is not copied to the portal', !(PORTAL_EVENT_TYPES as readonly string[]).includes('CLIENT_CONTRACT_SET') && portalEvents([live('CLIENT_CONTRACT_SET', 4, { clientId: 'KES', terms: { creditLimitInr: LIMIT } })]).length === 0);
ok('only an admin may set a contract, and so its credit limit', allows('admin', 'CLIENT_CONTRACT_SET') && !allows('contributor', 'CLIENT_CONTRACT_SET') && !allows('viewer', 'CLIENT_CONTRACT_SET'));
const portalHanded = [live('CLIENT_CONTRACT_SET', 4, { clientId: 'KES', terms: { creditLimitInr: LIMIT } }), r2, p3];
ok('the portal view and its exports carry no credit limit, even handed the contract event', !leak.test(JSON.stringify(portalView(portalHanded, 'KES', now))) && !leak.test(portalCsv(portalHanded, 'KES', now)) && !leak.test(JSON.stringify(portalSheet(portalHanded, 'KES', now))));
done();
