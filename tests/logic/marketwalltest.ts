// The marketplace's walls (#504): PAN from a GSTIN, name matching, the protect event and its admin rule, what a
// team's log shows, and that the database side matches the code and adds no table another team could read.
import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { BLOCK_NOTE, MIN_BENCHMARK_TEAMS, blocksRecorded, nameKey, panOf, protectEvent, protectedClients } from '../../src/kernel/marketwall';
import { allows, ADMIN_ONLY } from '../../src/kernel/roles';
import { PORTAL_EVENT_TYPES } from '../../src/kernel/portal';

ok('the PAN is characters 3 to 12 of a GSTIN', panOf('27AAPFU0939F1ZV') === 'AAPFU0939F');
ok('a PAN is its own PAN, in any case and spacing', panOf(' aapfu 0939f ') === 'AAPFU0939F');
ok('anything else has no PAN', panOf('hello') === null && panOf('') === null && panOf(undefined) === null && panOf('27AAPFU0939F1Z') === null);
ok('names match without legal suffixes, case or punctuation', nameKey('Acme Industries Pvt. Ltd.') === nameKey('ACME INDUSTRIES PRIVATE LIMITED') && nameKey('Acme Industries Pvt. Ltd.') === 'acmeindustries');
ok('different companies do not match', nameKey('Acme Industries') !== nameKey('Acme Logistics'));
ok('& and "and" read the same', nameKey('Shah & Sons') === nameKey('Shah and Sons'));

ok('protecting a client is admin only, in code and in the list', ADMIN_ONLY.has('CLIENT_PROTECTED') && !allows('contributor', 'CLIENT_PROTECTED'));
let refused = '';
try {
  protectEvent('C1', true, '', false);
} catch (e) {
  refused = (e as Error).message;
}
ok('a non-admin cannot protect a client', /Only an admin/.test(refused));
ok('a protect event carries the PAN when there is one', protectEvent('C1', true, '27AAPFU0939F1ZV', true).pan === 'AAPFU0939F' && !('pan' in protectEvent('C1', true, '', true)));
let bad = '';
try {
  protectEvent('C1', true, 'nonsense', true);
} catch (e) {
  bad = (e as Error).message;
}
ok('a bad PAN is refused', /not a PAN/.test(bad));

const ev = (e: object, at: number) => ({ ...e, recordedAt: at }) as { type: string; recordedAt: number };
const p = protectedClients([ev({ type: 'CLIENT_PROTECTED', clientId: 'C1', protected: true }, 1), ev({ type: 'CLIENT_PROTECTED', clientId: 'C1', protected: false }, 2), ev({ type: 'CLIENT_PROTECTED', clientId: 'C2', protected: true }, 3)]);
ok('the latest word on each client wins', p.get('C1')?.protected === false && p.get('C2')?.protected === true);
const b = blocksRecorded([ev({ type: 'MARKET_BLOCK_RECORDED', clientId: 'C1', match: 'pan' }, 5), ev({ type: 'MARKET_BLOCK_RECORDED', clientId: 'C2', match: 'name' }, 9), ev({ type: 'OTHER' }, 10)]);
ok('blocks recorded for a 4PL, newest first', b.length === 2 && b[0].clientId === 'C2');
ok('the shipper is told where its requests go, with no provider named', /client portal/.test(BLOCK_NOTE) && !/\bteam\b/i.test(BLOCK_NOTE));
ok('benchmarks will need at least 5 teams per figure', MIN_BENCHMARK_TEAMS === 5);
ok('no wall event reaches the client portal', !(PORTAL_EVENT_TYPES as readonly string[]).some((t) => t.startsWith('MARKET_') || t === 'CLIENT_PROTECTED'));

const sql = readFileSync(new URL('../../supabase/migrations/20261220110000_market_walls.sql', import.meta.url), 'utf8');
ok('the migration adds no table', !/create table/i.test(sql));
ok('the matching function is granted to nobody', /revoke all on function public\.market_managers\(uuid, text, text\) from public, anon, authenticated;/.test(sql) && !/grant execute on function public\.market_managers/.test(sql));
ok('the gate answers only open or blocked', /jsonb_build_object\('open', false, 'reason', 'managed'\)/.test(sql) && /jsonb_build_object\('open', true\)/.test(sql));
ok('the gate reads only the live workspace and other teams', /e ->> 'ws' = 'live'/.test(sql) && /d\.team_id <> asking/.test(sql));
const suffixSql = /w not in \(([^)]*)\)/.exec(sql)?.[1].match(/'([a-z]+)'/g)?.map((x) => x.slice(1, -1)).sort().join() ?? '';
const suffixTs = /const SUFFIX = new Set\(\[([^\]]*)\]\)/.exec(readFileSync(new URL('../../src/kernel/marketwall.ts', import.meta.url), 'utf8'))?.[1].match(/'([a-z]+)'/g)?.map((x) => x.slice(1, -1)).sort().join() ?? '';
ok('the database drops the same legal suffixes as the code', suffixSql !== '' && suffixSql === suffixTs, `${suffixSql} | ${suffixTs}`);
ok('the database reads a GSTIN the same way', sql.includes("'^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then substr(x, 3, 10)"));
ok('the block note is the same text in both', sql.includes(BLOCK_NOTE.replace(/'/g, "''")));

done();
