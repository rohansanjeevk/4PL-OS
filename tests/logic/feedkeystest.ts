// Feed keys screen (#191): the form is checked by the same rules as the database (#173's migration), a key's
// state and days left, the address to paste into Power BI, rows read defensively, and the Supabase provider
// calling create_feed_key, feed_keys_list and revoke_feed_key with the right arguments and nothing else.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { CLIENT_ID_RE, KEY_RE, MAX_DAYS, SHOWN_ONCE, TEAM_KEY_WARNING, daysLeft, feedUrl, fromRow, keyState, newKeyErrors, type NewFeedKey } from '../../src/kernel/feedkeys';
import { supabaseBackend } from '../../src/kernel/providers/supabase';

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 17, 12);
const base: NewFeedKey = { name: 'Weekly report', scope: 'client', client: 'KES', days: 365 };

// 1. the form
ok('a client key with a name, a client and a year is accepted', newKeyErrors(base).length === 0);
ok('a team key names no client', newKeyErrors({ ...base, scope: 'team', client: null }).length === 0 && newKeyErrors({ ...base, scope: 'team_money', client: 'KES' }).some((e) => /names no client/.test(e)));
ok('a client key needs a client', newKeyErrors({ ...base, client: null }).some((e) => /Choose the client/.test(e)));
ok('a client id outside the database rule is refused', newKeyErrors({ ...base, client: 'K E S' }).length === 1 && newKeyErrors({ ...base, client: 'x'.repeat(61) }).length === 1);
ok('a blank name is refused, spaces alone included', newKeyErrors({ ...base, name: '   ' }).some((e) => /name/.test(e)));
ok('a name over 80 characters is refused', newKeyErrors({ ...base, name: 'n'.repeat(81) }).length === 1 && newKeyErrors({ ...base, name: 'n'.repeat(80) }).length === 0);
ok('a key lasts 1 to 730 whole days', [0, 731, 1.5, Number.NaN].every((d) => newKeyErrors({ ...base, days: d }).length === 1) && [1, 730].every((d) => newKeyErrors({ ...base, days: d }).length === 0));
ok('an unknown scope is refused', newKeyErrors({ ...base, scope: 'all' as never, client: null }).length >= 1);

// 2. the same rules as the migration
const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20261218040000_feed_keys.sql'), 'utf8');
ok('the name rule matches the table', sql.includes('length(name) between 1 and 80'));
ok('the days rule matches create_feed_key', sql.includes('days < 1 or days > 730') && MAX_DAYS === 730);
ok('the client id rule matches the table', sql.includes(`client_id ~ '${CLIENT_ID_RE.source}'`));
ok('the key shape matches feed_key_row', sql.includes(`key ~ '${KEY_RE.source}'`));
ok('the scopes match the table', sql.includes("scope in ('team', 'team_money', 'client')"));

// 3. state, days left, words
ok('a key before its expiry works', keyState({ expiresAt: now + DAY, revokedAt: null }, now) === 'live');
ok('a key past its expiry has expired', keyState({ expiresAt: now - 1, revokedAt: null }, now) === 'expired' && keyState({ expiresAt: now, revokedAt: null }, now) === 'expired');
ok('a revoked key is revoked even before its expiry', keyState({ expiresAt: now + DAY, revokedAt: now - DAY }, now) === 'revoked');
ok('days left count whole days', daysLeft({ expiresAt: now + 10 * DAY + 5, revokedAt: null }, now) === 10 && daysLeft({ expiresAt: now + 5, revokedAt: null }, now) === 0);
ok('no days left once a key stops working', daysLeft({ expiresAt: now - 1, revokedAt: null }, now) === null && daysLeft({ expiresAt: now + DAY, revokedAt: now }, now) === null);
ok('the key is said to be shown once', /shown once/.test(SHOWN_ONCE) && /Power BI/.test(SHOWN_ONCE));
ok('the team key warning says money is in the raw events and who gets a client key', /money in the raw events/.test(TEAM_KEY_WARNING) && /client key/.test(TEAM_KEY_WARNING) && /viewer/.test(TEAM_KEY_WARNING));

// 4. the feed address
const team = '11111111-2222-3333-4444-555555555555';
ok('the team address is the feed function with the team', feedUrl('https://abc.supabase.co/', team) === `https://abc.supabase.co/functions/v1/feed?team=${team}`);
ok('a client key\u2019s address adds the scope and client', feedUrl('https://abc.supabase.co', team, 'KES') === `https://abc.supabase.co/functions/v1/feed?team=${team}&scope=client&client=KES`);

// 5. rows
const row = { id: 'k1', name: 'Report', scope: 'client', client_id: 'KES', created_by: null, created_at: '2026-12-01T00:00:00Z', expires_at: '2027-12-01T00:00:00Z', last_used_at: null, revoked_at: null };
const r = fromRow(row);
ok('a list row becomes a key with epoch times', !!r && r.createdAt === Date.UTC(2026, 11, 1) && r.expiresAt === Date.UTC(2027, 11, 1) && r.lastUsedAt === null && r.clientId === 'KES');
ok('a malformed row is left out', fromRow({ ...row, scope: 'everything' }) === null && fromRow({ ...row, expires_at: null }) === null && fromRow({ ...row, id: 5 }) === null);
ok('a row never carries the key or its hash', !('key' in (r ?? {})) && !('key_hash' in (r ?? {})));

// 6. the provider
const calls: { fn: string; args: Record<string, unknown> }[] = [];
const answers: Record<string, { data: unknown; error: { message: string } | null }> = {};
const fakeSb = { rpc: async (fn: string, args: Record<string, unknown>) => (calls.push({ fn, args }), answers[fn] ?? { data: null, error: null }) } as never;
const be = supabaseBackend(fakeSb, { teamId: team, teamName: 'Team', role: 'admin' });
const fk = be.feedKeys!;
const goodKey = `fk_${'a'.repeat(43)}`;

await (async () => {
  answers.feed_keys_list = { data: [row, { ...row, id: 'k2', scope: 'bad' }], error: null };
  const list = await fk.list();
  ok('the list asks for this team\u2019s keys', calls.at(-1)?.fn === 'feed_keys_list' && calls.at(-1)?.args.team === team);
  ok('the list drops malformed rows', list.length === 1 && list[0].id === 'k1');

  answers.create_feed_key = { data: goodKey, error: null };
  const key = await fk.create({ name: '  Weekly report ', scope: 'team', client: null, days: 90 });
  const c = calls.at(-1)!;
  ok('making a key sends the team, trimmed name, scope, no client and the days', c.fn === 'create_feed_key' && c.args.team === team && c.args.name === 'Weekly report' && c.args.scope === 'team' && c.args.client === null && c.args.days === 90);
  ok('the key comes back once, as made', key === goodKey);

  await fk.create({ name: 'Kestrel', scope: 'client', client: 'KES', days: 30 });
  ok('a client key sends its client', calls.at(-1)?.args.client === 'KES' && calls.at(-1)?.args.scope === 'client');

  const before = calls.length;
  const refused = await fk.create({ name: '', scope: 'client', client: null, days: 0 }).then(() => null, (e: Error) => e.message);
  ok('a wrong form is refused before anything is sent', refused !== null && calls.length === before);

  answers.create_feed_key = { data: 'not a key', error: null };
  const odd = await fk.create(base).then(() => null, (e: Error) => e.message);
  ok('an answer that is not a key is refused', odd === 'No key came back.');

  answers.create_feed_key = { data: null, error: { message: 'Only admins can make feed keys.' } };
  const denied = await fk.create(base).then(() => null, (e: Error) => e.message);
  ok('the database\u2019s refusal is shown as it said it', denied === 'Only admins can make feed keys.');

  await fk.revoke('k1');
  ok('revoking sends the key\u2019s id only', calls.at(-1)?.fn === 'revoke_feed_key' && JSON.stringify(calls.at(-1)?.args) === JSON.stringify({ key_id: 'k1' }));

  ok('with no project address known there is no feed address', fk.feedUrl() === null);
  (globalThis as { window?: unknown }).window = { __BACKEND: { supabaseUrl: 'https://abc.supabase.co', supabaseKey: 'pk' } };
  ok('with the project address the feed address is built for this team', fk.feedUrl() === feedUrl('https://abc.supabase.co', team) && fk.feedUrl('KES')!.endsWith('client=KES'));
  delete (globalThis as { window?: unknown }).window;
})();

done();
