// Shipper sign-up, second slice (#495): an invoice file in the team's EDI inbox counts as an invoice audit import
// under the plan, by the same definition the page uses (kernel/plans.ts), and the worker rejects it with the plan's
// reason once the Free plan's one import is used; the 30-day purge of empty self-serve teams is service-role only,
// keeps every team that is not self-serve or holds anything beyond its setup, records each purge, and the worker
// writes a line for the owner and treats a database without the function yet as a note.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { processDrop, type EdiLogRow, type EdiStore } from '../../server/edi/drop';
import { purgeNote, runAll, type RunRow, type WorkerStore } from '../../server/worker/run';
import { SIGNUP_PURGE_DAYS, planUsage } from '../../src/kernel/plans';
import type { KernelEvent } from '../../src/kernel/types';
import { FEED_ID } from '../../src/kernel/openmeteo';

const now = Date.UTC(2026, 11, 22, 10);
const plan = (p: string, ws = 'live', via = 'signup') => ({ id: `evt_plan_${p}_${ws}`, aggregateId: '_team:plan', shipmentId: '_team', type: 'TEAM_PLAN_SET', plan: p, via, occurredAt: 1, recordedAt: 1, source: 'system', actor: 'system', ws }) as unknown as KernelEvent;
const csv = (n: string) => `Carrier,Invoice,Date,Currency,Reference,Description,Amount\nDLV,${n},2026-12-14,INR,LBD778899,Line haul,12000\n`;

function inbox(files: Record<string, string>) {
  const logged: EdiLogRow[] = [];
  const moved: string[] = [];
  const written: KernelEvent[] = [];
  const store: EdiStore = {
    inbox: async () => Object.keys(files).map((f) => `t1/inbox/${f}`),
    read: async (p) => new TextEncoder().encode(files[p.split('/').pop()!]) as Uint8Array<ArrayBuffer>,
    seen: async (_t, sha) => logged.some((r) => r.sha256 === sha),
    move: async (_f, to) => void moved.push(to),
    log: async (r) => void logged.push(r),
    insertEvents: async (_t, evs) => void written.push(...evs),
    insertStaging: async () => {},
  };
  return { store, logged, moved, written };
}

// ---------- invoices from the inbox against the plan ----------
ok('an invoice read from the inbox counts as an audit import, as one from the page does', planUsage([{ type: 'INVOICE_RECEIVED', ws: 'live', source: 'edi' }], [], now).auditImports === 1);

{
  const f = inbox({ 'a.csv': csv('D-1'), 'b.csv': csv('D-2') });
  const r = await processDrop(f.store, 't1', [plan('free')], now);
  ok('Free: the first invoice file is read', f.logged[0]?.status === 'ok' && f.logged[0].invoices === 1 && f.written.length === 1, JSON.stringify(f.logged[0]));
  ok('Free: a second invoice file in the same run is rejected with the plan’s reason', f.logged[1]?.status === 'rejected' && /Free plan includes one invoice audit import, and it is used/.test(f.logged[1].reason ?? '') && /drop the file in the inbox again/.test(f.logged[1].reason ?? ''), f.logged[1]?.reason);
  ok('the refused file writes nothing and goes to rejected/', r.events.length === 1 && f.logged[1]?.invoices === 0 && f.logged[1].event_ids.length === 0 && /^t1\/rejected\//.test(f.moved[1] ?? ''));
  ok('the refusal is logged under its own key, so the file is read when dropped again after a move', /:plan$/.test(f.logged[1]?.sha256 ?? '') && f.logged[1].sha256 !== f.logged[0].sha256);
}
{
  const used = { id: 'evt_inv_old', aggregateId: 'inv_x', shipmentId: 'inv_x', type: 'INVOICE_RECEIVED', occurredAt: 1, recordedAt: 1, source: 'csv', actor: 'u1', ws: 'live' } as unknown as KernelEvent;
  const f = inbox({ 'a.csv': csv('D-1') });
  await processDrop(f.store, 't1', [plan('free'), used], now);
  ok('Free: an import made on the page uses the plan’s one import for the inbox too', f.logged[0]?.status === 'rejected' && f.written.length === 0);
}
for (const [name, evs] of [['Starter', [plan('starter', 'live', 'admin')]], ['no plan', []], ['a sandbox plan only', [plan('free', 'sandbox')]]] as const) {
  const f = inbox({ 'a.csv': csv('D-1'), 'b.csv': csv('D-2') });
  await processDrop(f.store, 't1', [...evs], now);
  ok(`${name}: both invoice files are read`, f.logged.every((r) => r.status === 'ok') && f.written.length === 2, JSON.stringify(f.logged.map((r) => r.reason)));
}
{
  const f = inbox({ 'a.csv': csv('D-1'), 'st.txt': 'not an edi file' });
  await processDrop(f.store, 't1', [plan('free')], now);
  ok('a file with no invoice is not counted or refused by the plan', !f.logged.some((r) => /plan/.test(r.reason ?? '')));
}

// ---------- the purge, in the worker ----------
const base: WorkerStore = { teams: async () => [], docs: async () => [], insertEvents: async () => {}, recordRun: async () => {} };
{
  const runs: RunRow[] = [];
  const rows = await runAll({ ...base, recordRun: async (r) => void runs.push(r), purgeSignups: async () => [{ team_id: '00000000-0000-0000-0000-000000000001', team_name: 'Empty Co', signed_up_at: '2026-11-01T10:00:00Z' }] }, () => null, { now });
  const row = runs.find((r) => /Sign-up purge/.test(r.detail ?? ''));
  ok('a run that purged a team writes a line the owner can see, naming it', row?.status === 'ok' && row.team_id === null && /deleted 1 self-serve team/.test(row.detail ?? '') && /Empty Co/.test(row.detail ?? ''), row?.detail);
  ok('the reply carries the purge line', /Empty Co/.test(purgeNote(rows) ?? ''));
}
{
  const runs: RunRow[] = [];
  const rows = await runAll({ ...base, recordRun: async (r) => void runs.push(r), purgeSignups: async () => [] }, () => null, { now });
  ok('nothing to purge: no run row, a note in the reply', runs.length === 0 && /no empty self-serve team/.test(purgeNote(rows) ?? ''));
}
{
  const runs: RunRow[] = [];
  const rows = await runAll({ ...base, recordRun: async (r) => void runs.push(r), purgeSignups: async () => { throw new Error('purge_empty_signups 404'); } }, () => null, { now });
  ok('a database without the function yet is a note, not a failed run', runs.length === 0 && rows.every((r) => r.status === 'ok') && /not in the database yet/.test(purgeNote(rows) ?? ''));
}
{
  const runs: RunRow[] = [];
  await runAll({ ...base, recordRun: async (r) => void runs.push(r), purgeSignups: async () => { throw new Error('purge_empty_signups 500'); } }, () => null, { now });
  ok('a purge that fails is recorded as a failed run row', runs.some((r) => r.status === 'error' && /Sign-up purge failed/.test(r.detail ?? '')));
}

// ---------- the migration ----------
const sql = readFileSync(join(import.meta.dirname, '../../supabase/migrations/20261222140000_signup_purge.sql'), 'utf8');
const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
ok('the purge waits the same number of days as plans.ts', new RegExp(`keep_days constant int := ${SIGNUP_PURGE_DAYS};`).test(code));
ok('only the service role may run the purge', /revoke all on function public\.purge_empty_signups\(\) from public, anon, authenticated;/.test(code) && /grant execute on function public\.purge_empty_signups\(\) to service_role;/.test(code) && /security definer set search_path = ''/.test(code));
ok('only a self-serve shipper team is a candidate', /from public\.team_signups s\s+join public\.teams t on t\.id = s\.team_id/.test(code) && /t\.kind = 'shipper'/.test(code));
ok('anything beyond the setup keeps the team: documents, a second member, a row in any table referring to the team, stored files', ['public.docs d', 'public.memberships m', 'public.team_has_rows(r.tid)', 'storage.objects o'].every((x) => code.includes(x)) && /c\.confrelid = 'public\.teams'::regclass/.test(code));
ok('only the worker’s own feed records are passed over, by their writer', /actor' = 'system' and data -> 'event' ->> 'type' in \('NEWS_SCAN', 'NEWS_SIGNAL', 'NEWS_ATTENTION', 'NEWS_TRIAGED'\)/.test(code) && new RegExp(`actor' = 'worker:${FEED_ID}'`).test(code));
ok('the setup is the sign-up’s Free plan and the founder’s membership only', /'TEAM_PLAN_SET' and data -> 'event' ->> 'via' = 'signup'/.test(code) && /'TEAM_MEMBER_SET'/.test(code) && !/via' = 'admin'/.test(code));
ok('each purge is recorded before the delete, and the sign-up row is kept', code.indexOf('insert into public.signup_purges') < code.indexOf('delete from public.teams') && !/delete from public\.team_signups/.test(code) && !/delete from auth\.users/.test(code));
ok('the purge leaves sign-up settings alone', !/signup_settings/.test(code));
ok('the record table has row-level security and no policies', /alter table public\.signup_purges enable row level security;/.test(code) && !/create policy/.test(code));
done();
