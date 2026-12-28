// The kind of team (#494): what a shipper team does not see (screens, tabs, measures, tours), the words, where the
// kind comes from, and that the hide list names tabs and measures that exist, so a renamed tab cannot slip through.
import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { SHIPPER_HIDDEN, clientWord, effectiveKind, isTeamKind, measureShown, shown, shownTabs } from '../../src/kernel/teamkind';
import { MEASURE } from '../../src/kernel/metrics';
import { APP_TOURS, toursFor } from '../../src/ui/apptours';

ok('a 4PL team sees every screen and tab', shown('4pl', 'clients') && shown('4pl', 'audit', 'billing') && shown('4pl', 'analytics', 'serve'));
ok('a shipper team has no client updates screen', !shown('shipper', 'clients'));
ok('a shipper team has no client billing, but checks its own invoices (#1624)', !shown('shipper', 'audit', 'billing') && shown('shipper', 'audit', 'prospect'));
ok('a shipper team has no cost to serve, value delivered or client report pack', ['serve', 'value', 'report'].every((t) => !shown('shipper', 'analytics', t)));
ok('a shipper team has no quotes or shared loads', !shown('shipper', 'orders', 'quotes') && !shown('shipper', 'orders', 'shared'));
ok('a shipper keeps freight audit, claims, recoveries, tenders, should-cost and emissions', ['invoices', 'claims', 'recoveries', 'shouldcost', 'cards'].every((t) => shown('shipper', 'audit', t)) && shown('shipper', 'orders', 'loads') && shown('shipper', 'analytics', 'co2') && shown('shipper', 'analytics', 'spend'));
ok('a shipper keeps the tower, shipments, exceptions, network and intake', ['tower', 'shipments', 'exceptions', 'network', 'intake', 'orders', 'audit', 'analytics'].every((r) => shown('shipper', r)));
const tabs: [string, string][] = [['invoices', 'Invoices'], ['billing', 'Client billing'], ['prospect', 'Check your invoices']];
ok('shownTabs keeps only the tabs a shipper has', shownTabs('shipper', 'audit', tabs).map((t) => t[0]).join() === 'invoices,prospect' && shownTabs('4pl', 'audit', tabs).length === 3);
ok('revenue and margin are hidden from a shipper, cost is not', !measureShown('shipper', 'revenue') && !measureShown('shipper', 'margin') && !measureShown('shipper', 'marginPct') && measureShown('shipper', 'onTime') && measureShown('4pl', 'margin'));
ok('every hidden measure is a real measure', SHIPPER_HIDDEN.measures.every((id) => !!MEASURE[id]));
for (const [route, ids] of Object.entries(SHIPPER_HIDDEN.tabs)) {
  const src = readFileSync(new URL(`../../src/ui/${route[0].toUpperCase()}${route.slice(1)}.tsx`, import.meta.url), 'utf8');
  ok(`every hidden ${route} tab is a tab of that screen`, ids.every((id) => src.includes(`['${id}',`)), ids.join());
  ok(`the ${route} screen filters its tabs by kind`, src.includes(`shown(k.teamKind, '${route}'`));
}
ok('"client" reads as business unit in a shipper team', clientWord('shipper') === 'business unit' && clientWord('shipper', { plural: true, capital: true }) === 'Business units' && clientWord('4pl', { plural: true }) === 'clients');
ok('live follows the team, 4PL when unknown; the sandbox follows the practice switch', effectiveKind('live', undefined, 'shipper') === '4pl' && effectiveKind('live', 'shipper', '4pl') === 'shipper' && effectiveKind('sandbox', '4pl', 'shipper') === 'shipper');
ok('only the two kinds are kinds', isTeamKind('4pl') && isTeamKind('shipper') && !isTeamKind('carrier'));
const shipperTours = toursFor('shipper', APP_TOURS);
ok('a shipper gets no tour of the client updates screen', !shipperTours.some((t) => t.app === 'clients') && toursFor('4pl', APP_TOURS).length === APP_TOURS.length);
ok('no shipper tour step goes to a hidden screen or tab', shipperTours.every((t) => t.steps.every((s) => shown('shipper', s.route) && !(s.click ?? []).some((c) => /Client billing|Quotes|Shared loads|Cost to serve|Value delivered|Client report pack|Plan in money/.test(c)))));
ok('a 4PL keeps every tour step', toursFor('4pl', APP_TOURS).reduce((n, t) => n + t.steps.length, 0) === APP_TOURS.reduce((n, t) => n + t.steps.length, 0));
const sql = readFileSync(new URL('../../supabase/migrations/20261222040000_team_kind.sql', import.meta.url), 'utf8');
ok('the database keeps the two kinds, 4PL by default', /kind text not null default '4pl' check \(kind in \('4pl', 'shipper'\)\)/.test(sql));
ok('create_team is made again, not overloaded', /drop function public\.create_team\(text\)/.test(sql));
const signin = readFileSync(new URL('../../src/kernel/providers/supabase.ts', import.meta.url), 'utf8');
ok('the memberships query does not ask for the kind (sign-in survives before the migration)', /select\('team_id, role, teams\(name\)'\)/.test(signin));

done();
