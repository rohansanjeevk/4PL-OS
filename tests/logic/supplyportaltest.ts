// The supplier commitment portal (#760): a supplier confirms or proposes the quantities asked of it from a link.
// What the link shows (its own asks only: SKU, site, period, units; no customer, demand or cost), which replies count
// (a portal reply only from that supplier), the team's form not offering 'portal', the link helpers, and the
// migration's guards.
import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import {
  commitLinkState, commitLinkUrl, commitmentErrors, portalActor, portalAsks, projectSupplyPlan, supplyPlan, COMMIT_VIA, NO_CAPACITY, TEAM_VIA,
  type SupplySource,
} from '../../src/kernel/supplyplan';
import type { Plan, PlanLine } from '../../src/kernel/demand';
import type { KernelEvent } from '../../src/kernel/types';
import { TABLES } from '../../src/kernel/securitypack';

const D = 864e5;
const P = ['2027-01-04', '2027-01-11'];
const line = (sku: string, customer: string, site: string, period: string, final: number): PlanLine => ({ key: `${sku}|${customer}|${site}`, sku, customer, site, period, method: 'average', stat: final, lo: final - 10, hi: final + 10, final, finalLo: final - 10, finalHi: final + 10 });
const lines: PlanLine[] = P.flatMap((p) => [line('A', 'Acme Retail', 'S1', p, 60), line('A', 'Big Mart', 'S1', p, 40), line('B', 'Acme Retail', 'S2', p, 30)]);
const plan: Plan = { cycle: '2027-01', grain: 'week', asOf: P[0], runId: 'r1', status: 'final', simulated: false, lines };
let n = 0;
const ev = (type: string, body: Record<string, unknown>, actor = 'u1'): KernelEvent => ({ id: `e${++n}`, type, aggregateId: '_supply', shipmentId: '_supply', occurredAt: n, recordedAt: n, source: 'manual', actor, ...body }) as unknown as KernelEvent;
const X: SupplySource = { sku: 'A', site: 'S1', supplier: 'Shree Castings', leadTimeD: 7, leadSpreadD: 0, moq: 0, perWeek: 500 };
const Y: SupplySource = { sku: 'B', site: 'S2', supplier: 'Coastal Polymers', leadTimeD: 7, leadSpreadD: 0, moq: 0, perWeek: 500 };
const base = [ev('SUPPLY_SOURCE_SET', { supplySource: X }), ev('SUPPLY_SOURCE_SET', { supplySource: Y })];
const now = Date.parse('2026-12-01T00:00:00Z');
const sp = supplyPlan(plan, projectSupplyPlan(base), NO_CAPACITY, { now });

// ---------- what the supplier is shown ----------
const asks = portalAsks(sp.commitments, 'Shree Castings');
ok('the link asks the supplier for its own quantities only', asks.length === 2 && asks.every((a) => a.sku === 'A' && a.site === 'S1'), JSON.stringify(asks));
ok('each ask is the plan’s units for the period, customers together', asks.map((a) => a.asked).join() === '100,100', JSON.stringify(asks));
ok('an ask holds SKU, site, period and units, nothing else', asks.every((a) => Object.keys(a).sort().join() === 'asked,period,site,sku'));
ok('no customer, demand, cost or other supplier in what is shown', !/Acme|Big Mart|Coastal|cost|margin|inr|demand|customer/i.test(JSON.stringify(asks)), JSON.stringify(asks));
ok('a supplier with no asks gets none', portalAsks(sp.commitments, 'Nobody').length === 0);

// ---------- which replies count ----------
const c = sp.commitments.find((x) => x.supplier === 'Shree Castings' && x.period === P[0])!;
const reply = (via: string, actor: string, supplier = 'Shree Castings') => ev('SUPPLY_COMMITMENT_SET', { cycle: '2027-01', grain: 'week', sku: 'A', site: 'S1', supplier, period: P[0], asked: c.asked, reply: 'proposed', qty: 70, via, note: 'Furnace relining' }, actor);
const key = c.key;
ok('portal is a way a reply can come', (COMMIT_VIA as readonly string[]).includes('portal') && commitmentErrors({ reply: 'confirmed', qty: 1, via: 'portal', note: '' }).length === 0);
ok('the team’s own form does not offer portal', !(TEAM_VIA as readonly string[]).includes('portal') && TEAM_VIA.length === COMMIT_VIA.length - 1);
const fromSupplier = projectSupplyPlan([...base, reply('portal', portalActor('Shree Castings'))]);
ok('a reply the supplier gave through its link counts', fromSupplier.commitments.get(key)?.qty === 70 && fromSupplier.commitments.get(key)?.via === 'portal');
const forged = projectSupplyPlan([...base, reply('portal', 'u1')]);
ok('a portal reply recorded by a team member does not count', !forged.commitments.has(key));
const other = projectSupplyPlan([...base, reply('portal', portalActor('Coastal Polymers'))]);
ok('another supplier cannot reply for this one', !other.commitments.has(key));
const team = projectSupplyPlan([...base, reply('email', 'u1')]);
ok('the team still records replies on the supplier’s behalf', team.commitments.get(key)?.via === 'email');
const latest = projectSupplyPlan([...base, reply('email', 'u1'), reply('portal', portalActor('Shree Castings'))]);
ok('the latest reply wins, whoever gave it', latest.commitments.get(key)?.via === 'portal');
const moved = supplyPlan(plan, fromSupplier, NO_CAPACITY, { now });
ok('the supplier’s proposal limits the plan in that period', moved.commitments.find((x) => x.key === key)?.reply?.qty === 70 && moved.gaps.some((g) => g.site === 'S1' && g.period === P[0]), JSON.stringify(moved.gaps.map((g) => [g.site, g.period, g.size])));

// ---------- link helpers ----------
ok('the link keeps the token after the #', commitLinkUrl('https://x.org/app', 'a b') === 'https://x.org/app/supplier-plan.html#t=a%20b');
const row = { supplier: 'Shree Castings', cycle: '2027-01', grain: 'week' as const, createdAt: now, expiresAt: now + 7 * D, answers: 0 };
ok('link state: open, answered, expired, withdrawn', commitLinkState(row, now) === 'open' && commitLinkState({ ...row, answers: 2 }, now) === 'answered' && commitLinkState(row, now + 8 * D) === 'expired' && commitLinkState({ ...row, revokedAt: now }, now) === 'revoked');

// ---------- the migration ----------
const sql = readFileSync(new URL('../../supabase/migrations/20261222110000_supplier_commitment_portal.sql', import.meta.url), 'utf8');
ok('the database keeps token hashes, not tokens', /token_hash/.test(sql) && /sha256/i.test(sql));
ok('the database refuses withdrawn and expired links', /revoked_at/.test(sql) && /expires_at/.test(sql));
ok('the link table has row-level security and no write policy', /alter table public\.supply_commit_links enable row level security/.test(sql) && !/on public\.supply_commit_links for (insert|update|delete)/.test(sql));
ok('only contributors and admins make or withdraw links', (sql.match(/if not public\.can_write\(team\)/g) ?? []).length === 2);
ok('the answer writes SUPPLY_COMMITMENT_SET only, via portal, as the link’s supplier', /'type', 'SUPPLY_COMMITMENT_SET'/.test(sql) && /'via', 'portal'/.test(sql) && /'actor', 'supplier:' \|\| l\.supplier/.test(sql) && /'supplier', l\.supplier/.test(sql) && !/SUPPLIER_UPDATE|SUPPLY_SOURCE_SET', 'type'/.test(sql.slice(sql.indexOf('supply_commit_link_answer'))));
const view = sql.slice(sql.indexOf("v := jsonb_build_object("), sql.indexOf("-- one live link per supplier"));
ok('the stored view has named fields and no customer, demand, cost or margin', /'sku'/.test(view) && /'asked'/.test(view) && !/customer|demand|cost|margin|price/i.test(view), view);
ok('each SKU and site asked must have a live supply source from that supplier', /'SUPPLY_SOURCE_SET'/.test(sql) && /'ws' = 'live'/.test(sql));
ok('the link table is in the security pack', 'public.supply_commit_links' in TABLES);

done();
