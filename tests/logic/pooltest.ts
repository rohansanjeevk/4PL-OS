// Pooled data store (#546): the app's side and the migration agree (terms version, value keys per use, group sizes,
// the admin rule), the sink sends only what it should, and pooled figures below the thresholds never show.
import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { COLUMNS, MIN_ROWS, TERMS_VERSION, USES, type SharingBatch } from '../../src/kernel/datasharing';
import { ADMIN_ONLY, ADMIN_ONLY_AWAITING_DB, roleFor } from '../../src/kernel/roles';
import { POOL_MIN_PRICES, POOL_MIN_TEAMS, POOL_RESEND_MINUTES, poolSink, sendAll, shownBenchmarks, turnedOff, type PoolApi, type PooledBenchmark } from '../../src/kernel/pool';
import { sources } from '../../src/kernel/sources';

const sql = readFileSync(new URL('../../supabase/migrations/20261222070000_pooled_store.sql', import.meta.url), 'utf8');

// ---------- the migration and the app agree ----------
ok('the store knows the terms in force', sql.includes(`select '${TERMS_VERSION}'`), TERMS_VERSION);
for (const u of USES) {
  const keys = COLUMNS[u].map((c) => c.key);
  const m = sql.match(new RegExp(`when '${u}' then array\\[([^\\]]*)\\]`));
  const got = m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : [];
  ok(`the store takes exactly the ${u} values the app shares`, JSON.stringify(got) === JSON.stringify(keys), `${got} vs ${keys}`);
}
ok('the store refuses a row behind fewer records than the app shares', sql.includes(`(x ->> 'n')::integer < ${MIN_ROWS}`) && sql.includes(`n integer not null check (n between ${MIN_ROWS} and`));
ok('pooled benchmarks need the same group sizes as the app', sql.includes(`count(distinct r.team_id) >= ${POOL_MIN_TEAMS} and sum(r.n) >= ${POOL_MIN_PRICES}`));
ok('pooled figures are rounded to two significant figures, like the shared rows', (sql.match(/pool\.sig2\(percentile_cont/g) ?? []).length === 3 && sql.includes('round(v::numeric, 1 - floor(log(10, v::numeric))::integer)'));
ok('one send per team and use an hour', POOL_RESEND_MINUTES === 60 && sql.includes(`interval '1 hour'`));
ok('consent is read from the live log, not the batch', sql.includes(`e ->> 'type' = 'DATA_SHARING_SET' and e ->> 'ws' = 'live'`));
ok('the agreement is admin-only in the database', /insert into public\.admin_event_types \(type\) values\s*\('DATA_SHARING_SET'\)/.test(sql));
ok('and in the app, no longer awaiting the database', ADMIN_ONLY.has('DATA_SHARING_SET') && !ADMIN_ONLY_AWAITING_DB.has('DATA_SHARING_SET') && roleFor('DATA_SHARING_SET') === 'admin');
ok('the pool schema is closed to the API roles', sql.includes('revoke all on schema pool from public;') && !/grant usage on schema pool to (anon|authenticated)/.test(sql));
ok('pool tables have row-level security on and no policies', (sql.match(/alter table pool\.\w+ enable row level security/g) ?? []).length === 4 && !/create policy/.test(sql));
ok('training functions are for the service role only', sql.includes('revoke all on all functions in schema pool from public, anon, authenticated;') && /grant execute on function pool\.make_version\(text\), pool\.version_rows\(bigint\), pool\.record_training\(text, bigint, jsonb\) to service_role;/.test(sql));
ok('the team functions are for signed-in members, not anon', /revoke all on function public\.pool_contribute\(uuid, jsonb\), public\.pool_withdraw\(uuid\), public\.pool_status\(uuid\), public\.pool_benchmarks\(\) from public, anon;/.test(sql));
ok('a withdrawal removes the team from training versions too', /version_rows[\s\S]*pool\.consent\(r\.team_id, r\.use\) is not null/.test(sql));

// ---------- the sink ----------
const batch = (use: SharingBatch['use'], rows: number): SharingBatch => ({
  use,
  termsVersion: TERMS_VERSION,
  consentFrom: 0,
  madeAt: 0,
  rows: Array.from({ length: rows }, () => ({ use, mode: 'road' as const, from: 'West India', to: 'North India', week: '2026-W50', n: 5, values: {} })),
});
const sentUses: string[] = [];
const fake: PoolApi = {
  contribute: async (b) => {
    if (b.use === 'models') throw new Error('This use was sent less than an hour ago.');
    sentUses.push(b.use);
    return b.rows.length;
  },
  withdraw: async () => 0,
  status: async () => [],
  benchmarks: async () => [],
};

const off = poolSink(undefined, sources.sharing);
ok('without the team database the outgoing seam stays off', off === sources.sharing && !off.enabled);
const on = poolSink(fake, sources.sharing);
ok('signed in, the pooled store is the sink', on.enabled && on.id === 'pool');

const out = await sendAll(on, [batch('benchmarks', 3), batch('lessons', 0), batch('models', 2), batch('marketplace', 1)]);
ok('empty batches are not sent', !sentUses.includes('lessons') && !out.some((o) => o.use === 'lessons'));
ok('one refused batch does not stop the others', sentUses.join() === 'benchmarks,marketplace' && out.find((o) => o.use === 'models')?.error?.includes('hour') === true);
ok('accepted counts come back per use', out.find((o) => o.use === 'benchmarks')?.accepted === 3 && out.find((o) => o.use === 'marketplace')?.accepted === 1);
ok('a sink that is off sends nothing', (await sendAll(off, [batch('benchmarks', 3)])).length === 0);

const none = { benchmarks: false, marketplace: false, models: false, lessons: false };
ok('switching a use off asks the store to delete', turnedOff({ ...none, benchmarks: true }, none) && !turnedOff(none, { ...none, models: true }) && !turnedOff({ ...none, models: true }, { ...none, models: true }));

// ---------- pooled figures ----------
const fig = (teams: number, prices: number): PooledBenchmark => ({ mode: 'road', from: 'West India', to: 'North India', unit: 'trip: 32 ft MXL', week: '2026-W50', teams, prices, priceInr: 54000, lowInr: 52000, highInr: 56000 });
const shown = shownBenchmarks([fig(5, 20), fig(4, 40), fig(9, 19), fig(6, 25)]);
ok('pooled figures below 5 teams or 20 prices never show', shown.length === 2 && shown.every((r) => r.teams >= 5 && r.prices >= 20));

done();
