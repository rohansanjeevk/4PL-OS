// Direct tests for two modules no check imported: providers/backendconfig (the first screen asks it whether this
// build carries a Supabase config, #1165) and connectpractice (the sandbox practice files for connect your
// data, #1204). Stable properties only: shapes, seeded refs, and that partial config reads as no config.
import { ok, done } from './_ok';
import { supabaseConfig } from '../../src/kernel/providers/backendconfig';
import { practice4pl, practiceShipper } from '../../src/kernel/connectpractice';
import type { Client } from '../../src/kernel/ref';

// --- backendconfig: only a full config counts ---
const g = globalThis as { window?: unknown };
const originalWindow = g.window;
delete g.window;
ok('no window reads as no config', supabaseConfig() === null);
g.window = {};
ok('a window with no backend reads as no config', supabaseConfig() === null);
g.window = { __BACKEND: {} };
ok('an empty backend reads as no config', supabaseConfig() === null);
g.window = { __BACKEND: { supabaseUrl: 'https://example.supabase.co' } };
ok('a url without a key reads as no config', supabaseConfig() === null);
g.window = { __BACKEND: { supabaseKey: 'publishable-key' } };
ok('a key without a url reads as no config', supabaseConfig() === null);
g.window = { __BACKEND: { supabaseUrl: '', supabaseKey: 'publishable-key' } };
ok('an empty url reads as no config', supabaseConfig() === null);
g.window = { __BACKEND: { supabaseUrl: 'https://example.supabase.co', supabaseKey: 'publishable-key' } };
const cfg = supabaseConfig();
ok('a full config is returned as-is', cfg?.url === 'https://example.supabase.co' && cfg?.key === 'publishable-key');
g.window = originalWindow;

// --- connectpractice: made-up files, untidy on purpose ---
const now = Date.UTC(2026, 11, 23, 12);
const tracker = practice4pl(now, [], 7);
ok('the tracker says it is a practice file, made up', tracker[0][0].includes('practice file') && tracker[0][0].includes('made up'));
ok('the tracker keeps its title rows above the header', tracker[2].length === 0 && tracker[3][0] === 'Job No.');
const jobs = tracker.slice(4, 11);
ok('the tracker has seven practice jobs and a total row', jobs.length === 7 && tracker[11][0] === 'Total');
ok('every tracker row is as wide as the header', jobs.every((r) => r.length === tracker[3].length));
ok('tracker refs carry the seed and do not repeat', jobs.every((r, i) => r[0] === `PX-7-${i + 1}`) && new Set(jobs.map((r) => r[0])).size === 7);
ok('with no clients the tracker falls back to a practice client', jobs.every((r) => r[1] === 'Practice client'));
ok('a job that has left carries its actual departure, one that has not does not', jobs[0][7] !== '' && jobs[3][7] === '');
ok('the untakeable tracker row arrives before it leaves', jobs[6][5] !== jobs[6][6]);
const named = practice4pl(now, [{ name: 'Acme' } as unknown as Client], 7);
ok('named clients cycle through the tracker rows', named[4][1] === 'Acme' && named[8][1] === 'Acme');

const register = practiceShipper(now, 7);
ok('the register says it is a practice file, made up', register[0][0].includes('practice file') && register[0][0].includes('made up'));
ok('the register has no client column', !register[1].some((h) => /client|customer/i.test(h)));
const consignments = register.slice(2);
ok('the register has four practice consignments', consignments.length === 4);
ok('every register row is as wide as the header', consignments.every((r) => r.length === register[1].length));
ok('register refs carry the seed and do not repeat', consignments.every((r, i) => r[0] === `DS-7-${i + 1}`) && new Set(consignments.map((r) => r[0])).size === 4);
ok('the untakeable register row has nowhere to deliver to', consignments[3][2] === '');
ok('practice dates move with now', practiceShipper(now + 864e5, 7)[2][4] !== register[2][4]);

done();
