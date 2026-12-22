// Plans (#495): the limits are defined once, the plan comes from the live log only, no plan means no limits, each
// limit is refused with a plain message, a self-serve team's admin cannot move its plan, and the migration's numbers
// and event agree with kernel/plans.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { PLANS, PLAN_IDS, monthStart, planEvent, planRefusal, planUsage, projectPlan } from '../../src/kernel/plans';
import { ADMIN_ONLY } from '../../src/kernel/roles';
import { EVENT_FAMILY } from '../../src/kernel/securitypack';

const now = Date.UTC(2026, 11, 22, 10);
const ev = (plan: string, at: number, ws = 'live', via?: string) => ({ type: 'TEAM_PLAN_SET', plan, recordedAt: at, ws, actor: 'u1', ...(via ? { via } : {}) });

ok('the issue’s numbers: Free 25, Starter 150 and 3 people, Growth 1,000 and 10 people', PLANS.free.shipmentsPerMonth === 25 && PLANS.free.auditImports === 1 && PLANS.starter.shipmentsPerMonth === 150 && PLANS.starter.people === 3 && PLANS.growth.shipmentsPerMonth === 1000 && PLANS.growth.people === 10);
ok('Free includes market rates and marketplace requests', PLANS.free.includes.some((x) => /market rates/i.test(x)) && PLANS.free.includes.some((x) => /marketplace/i.test(x)));
ok('no plan event, no plan', projectPlan([]) === null);
ok('no plan, nothing refused', planRefusal(null, { shipmentsThisMonth: 10_000, auditImports: 9 }, 'shipment') === null && planRefusal(null, { shipmentsThisMonth: 0, auditImports: 9 }, 'auditImport') === null && planRefusal(null, { shipmentsThisMonth: 0, auditImports: 0 }, 'person', { people: 50 }) === null);
ok('a sandbox plan event is ignored', projectPlan([ev('starter', 1, 'sandbox')]) === null);
ok('an unknown plan is ignored', projectPlan([ev('platinum', 1)]) === null);
const st = projectPlan([ev('free', 1, 'live', 'signup'), ev('growth', 3), ev('starter', 2)]);
ok('the latest live plan wins, whatever the order', st?.plan === 'growth' && st.at === 3);
ok('a team that signed up stays self-serve after a move', st?.selfServe === true);
ok('a team set up by hand is not self-serve', projectPlan([ev('starter', 1)])?.selfServe === false);

const ships = [{ createdAt: Date.UTC(2026, 10, 30, 23) }, { createdAt: Date.UTC(2026, 11, 1) }, { createdAt: now - 1000 }, { createdAt: now - 500, plan: { sim: { seed: 1 } } }];
const u = planUsage([{ type: 'INVOICE_RECEIVED', ws: 'live', source: 'sim' }, { type: 'INVOICE_RECEIVED', ws: 'sandbox', source: 'csv' }], ships, now);
ok('shipments count from the first of the month (UTC), simulated ones not', u.shipmentsThisMonth === 2, String(u.shipmentsThisMonth));
ok('the month starts at midnight UTC on the first', monthStart(now) === Date.UTC(2026, 11, 1));
ok('a simulated or practice invoice is not an import', u.auditImports === 0);
ok('a live csv invoice is an import', planUsage([{ type: 'INVOICE_RECEIVED', ws: 'live', source: 'csv' }], [], now).auditImports === 1);

const free = projectPlan([ev('free', 1, 'live', 'signup')]);
ok('Free: the 25th shipment fits', planRefusal(free, { shipmentsThisMonth: 24, auditImports: 0 }, 'shipment') === null);
const m = planRefusal(free, { shipmentsThisMonth: 25, auditImports: 0 }, 'shipment') ?? '';
ok('Free: the 26th is refused with a plain message', /Free plan tracks 25 shipments a month/.test(m) && /25 are used this month/.test(m), m);
ok('a self-serve team is told to write to the 4PL OS team', /Write to the 4PL OS team/.test(m));
ok('Free: the second audit import is refused', /one invoice audit import/.test(planRefusal(free, { shipmentsThisMonth: 0, auditImports: 1 }, 'auditImport') ?? ''));
ok('Free: the first audit import fits', planRefusal(free, { shipmentsThisMonth: 0, auditImports: 0 }, 'auditImport') === null);
ok('Free: a second person is refused', /room for one person/.test(planRefusal(free, { shipmentsThisMonth: 0, auditImports: 0 }, 'person', { people: 1 }) ?? ''));
const starter = projectPlan([ev('starter', 1)]);
ok('Starter: audit imports have no limit', planRefusal(starter, { shipmentsThisMonth: 0, auditImports: 1 }, 'auditImport') === null);
ok('Starter: a third person fits, a fourth does not', planRefusal(starter, { shipmentsThisMonth: 0, auditImports: 0 }, 'person', { people: 2 }) === null && planRefusal(starter, { shipmentsThisMonth: 0, auditImports: 0 }, 'person', { people: 3 }) !== null);
ok('a team set up by hand is pointed to its admin', /An admin can move the team/.test(planRefusal(starter, { shipmentsThisMonth: 150, auditImports: 0 }, 'shipment') ?? ''));
ok('Growth: 1,000 shipments a month', planRefusal(projectPlan([ev('growth', 1)]), { shipmentsThisMonth: 999, auditImports: 0 }, 'shipment') === null && planRefusal(projectPlan([ev('growth', 1)]), { shipmentsThisMonth: 1000, auditImports: 0 }, 'shipment') !== null);

let threw = '';
try {
  planEvent(free, 'starter');
} catch (e) {
  threw = (e as Error).message;
}
ok('a self-serve team’s admin cannot move its plan', /signed up on its own/.test(threw));
const e1 = planEvent(starter, 'growth');
ok('a hand-set team moves, naming the plan before', e1.type === 'TEAM_PLAN_SET' && e1.plan === 'growth' && e1.previous === 'starter' && e1.via === 'admin');
ok('the first plan names none before', planEvent(null, 'free').previous === undefined);

ok('TEAM_PLAN_SET is admin-only', ADMIN_ONLY.has('TEAM_PLAN_SET'));
ok('TEAM_PLAN_SET is in the security pack', EVENT_FAMILY.TEAM_PLAN_SET === 'people');
const sql = readFileSync(join(import.meta.dirname, '../../supabase/migrations/20261222120000_shipper_signup_plans.sql'), 'utf8');
ok('the migration adds TEAM_PLAN_SET to admin_event_types', /insert into public\.admin_event_types[^;]*'TEAM_PLAN_SET'/.test(sql));
const people = sql.match(/when 'free' then (\d+) when 'starter' then (\d+) when 'growth' then (\d+)/);
ok('the database has the same people limits', !!people && +people[1] === PLANS.free.people && +people[2] === PLANS.starter.people && +people[3] === PLANS.growth.people);
ok('the database knows the same plans', PLAN_IDS.every((p) => sql.includes(`'${p}'`)));
ok('sign-up makes a shipper team and writes the Free plan with via signup', /kind\) values \(nm, 'shipper'\)/.test(sql) && /'TEAM_PLAN_SET', 'plan', jsonb_build_object\('plan', 'free', 'via', 'signup'\)/.test(sql));
ok('sign-up needs a verified email', /email_confirmed_at/.test(sql));
ok('sign-up is closed until the owner opens it', /open boolean not null default false/.test(sql) && /values \(true, false\)/.test(sql) && /signup_settings o where o\.id/.test(sql));
ok('no limit is built on a header the client can set', !/x-forwarded-for|request\.headers/i.test(sql));
done();
