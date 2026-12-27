// Data-sharing agreement (#545): consent per use, its history, the terms version, withdrawal from the moment it is
// recorded, admin only; the anonymiser shares no names, places, references or margins, regions not places, and
// drops groups too small to hide a single client; nothing is handed off in the sandbox or for a withdrawn use.
import { ok, done } from './_ok';
import { activeUses, cleanUses, consented, consentSpells, handOff, hidesClients, previewRows, projectSharing, regionOf, round2sf, sharingErrors, TERMS, TERMS_VERSION, USES, NEVER_SHARED, weightBand, type UseSwitches } from '../../src/kernel/datasharing';
import { roleFor, allows } from '../../src/kernel/roles';
import { LOC } from '../../src/kernel/ref';
import { sources } from '../../src/kernel/sources';
import { sharingAllowed } from '../../src/kernel/datasharing';

const D = 864e5;
const H = 36e5;
const t0 = Date.UTC(2026, 11, 1);
const ev = (at: number, uses: Partial<UseSwitches>, termsVersion = TERMS_VERSION, by = 'admin-1') => ({ id: `e${at}`, type: 'DATA_SHARING_SET', uses: cleanUses(uses), termsVersion, occurredAt: at, recordedAt: at, actor: by, aggregateId: '_sharing:x', shipmentId: '_sharing', source: 'manual' }) as any;

// ---- consent rules ----
ok('the four uses, each with terms', USES.length === 4 && USES.every((u) => TERMS[u].shared.length && TERMS[u].how.length && TERMS[u].label));
ok('names, contacts, documents and margins are listed as never shared', ['Names', 'Contacts', 'Documents', 'margin'].every((w) => NEVER_SHARED.some((x) => x.includes(w))));
ok('changing the agreement needs an admin', roleFor('DATA_SHARING_SET') === 'admin' && !allows('contributor', 'DATA_SHARING_SET') && allows('admin', 'DATA_SHARING_SET'));
ok('consent can only be given to the terms in force', sharingErrors({ uses: {}, termsVersion: TERMS_VERSION }).length === 0 && sharingErrors({ uses: {}, termsVersion: '0.9' }).length === 1 && sharingErrors({ termsVersion: TERMS_VERSION }).length === 1);
ok('unknown uses are dropped, missing ones are off', JSON.stringify(cleanUses({ benchmarks: true, spying: true, models: 'yes' })) === JSON.stringify({ benchmarks: true, marketplace: false, models: false, lessons: false }));

const empty = projectSharing([]);
ok('no consent: nothing is on', activeUses(empty, t0).length === 0 && !empty.stale && empty.termsVersion === null);

const log = [ev(t0 + 2 * D, { benchmarks: false, models: true }, TERMS_VERSION, 'admin-2'), ev(t0, { benchmarks: true, models: true }), ev(t0 + 5 * D, {})];
const a = projectSharing(log);
ok('history is every change, oldest first, with who and when', a.history.length === 3 && a.history[0].at === t0 && a.history[1].by === 'admin-2');
ok('history says what each change switched on and off', a.history[0].on.join() === 'benchmarks,models' && a.history[1].off.join() === 'benchmarks' && a.history[1].on.length === 0 && a.history[2].off.join() === 'models');
ok('nothing is consented before the first change', !consented(a, 'benchmarks', t0 - 1));
ok('a use is consented from the moment it is recorded', consented(a, 'benchmarks', t0) && consented(a, 'models', t0 + D));
ok('withdrawal stops it from that moment', consented(a, 'benchmarks', t0 + 2 * D - 1) && !consented(a, 'benchmarks', t0 + 2 * D) && !consented(a, 'models', t0 + 5 * D));
ok('other uses are untouched by a withdrawal', consented(a, 'models', t0 + 3 * D) && !consented(a, 'marketplace', t0 + 3 * D));
ok('spells of consent per use', JSON.stringify(consentSpells(a, 'benchmarks')) === JSON.stringify([{ from: t0, to: t0 + 2 * D }]) && JSON.stringify(consentSpells(a, 'models')) === JSON.stringify([{ from: t0, to: t0 + 5 * D }]));

const old = projectSharing([ev(t0, { benchmarks: true }, '0.9')]);
ok('consent to older terms counts for nothing and is flagged', old.stale && old.switches.benchmarks && !consented(old, 'benchmarks', t0 + D) && activeUses(old, t0 + D).length === 0);

// ---- regions ----
ok('a place becomes its region, never its name', regionOf(LOC.INNSA) === 'West and central India' && regionOf(LOC.DEL) === 'North India' && regionOf(LOC.MAA) === 'South India' && regionOf(LOC.NLRTM) === 'Netherlands' && regionOf(undefined) === 'Unknown region');
ok('rounding and bands', round2sf(64321) === 64000 && round2sf(7.34) === 7.3 && weightBand(500) === 'under 1 t' && weightBand(12000) === '10 to 50 t');
ok('a group hides its clients only with 3 records from 2 clients, none above 75%', !hidesClients(['A', 'B']) && !hidesClients(['A', 'A', 'A']) && hidesClients(['A', 'A', 'B']) && hidesClients(['A', 'A', 'A', 'B']) && !hidesClients(['A', 'A', 'A', 'A', 'B']));

// ---- anonymiser fixtures ----
const now = Date.UTC(2026, 11, 18);
const wk = Date.UTC(2026, 11, 14, 6); // Monday of 2026-W51
const CLIENTS = ['ACME_SECRET_CLIENT', 'BETA_SECRET_CLIENT', 'GAMMA_SECRET_CLIENT'];
let n = 0;
const ship = (client: string, from: string, to: string, mode: string, opts: { start?: number; delivered?: number; plannedEta?: number; kg?: number; party?: string } = {}) => {
  const id = `SHIP-REF-${++n}`;
  const start = opts.start ?? wk;
  return {
    id,
    createdAt: start - D,
    modes: [mode],
    plannedEta: opts.plannedEta ?? start + 10 * D,
    actualDelivery: opts.delivered,
    plan: { ref: `PO-REF-${n}`, clientId: client, origin: from, destination: to, weightKg: opts.kg ?? 4000, legs: [{ seq: 1, mode, partyId: opts.party ?? 'MSK', from, to, details: { equipment: '40HC' }, milestones: [{ code: 'DEP', plannedAt: start, locationId: from }] }] },
  } as any;
};
// ocean West India → Netherlands: 4 shipments from 3 clients (kept); road North → West: 3 from one client (dropped)
const ships = [
  ship(CLIENTS[0], 'INNSA', 'NLRTM', 'ocean', { delivered: wk + 12 * D - 7 * D, plannedEta: wk + 10 * D - 7 * D, start: wk - 7 * D }),
  ship(CLIENTS[1], 'INNSA', 'NLRTM', 'ocean'),
  ship(CLIENTS[2], 'INMUN', 'NLRTM', 'ocean'),
  ship(CLIENTS[0], 'INNSA', 'NLRTM', 'ocean'),
  ship(CLIENTS[0], 'INDEL', 'INNSA', 'road'),
  ship(CLIENTS[0], 'INDEL', 'INNSA', 'road'),
  ship(CLIENTS[0], 'INDEL', 'INNSA', 'road'),
  ship(CLIENTS[1], 'INNSA', 'NLRTM', 'ocean', { start: now - 400 * D }), // outside the window
];
// delivered for the models use: three on ocean, three clients, same delivery week
const dWeek = Date.UTC(2026, 11, 8, 6);
const delivered = [0, 1, 2].map((i) => ship(CLIENTS[i], 'INNSA', 'DEHAM', 'ocean', { start: dWeek - 20 * D, plannedEta: dWeek - 2 * D, delivered: dWeek + i * H }));
const allShips = [...ships, ...delivered];
const byId = new Map(allShips.map((s: any) => [s.id, s]));
// accepted load tenders: four on the ocean lane, three clients, with margins and revenue on the load that must not leak
const tender = (id: string, party: string, rate: number, at: number, status = 'accepted') => ({ id, loadId: 'L', legSeq: 1, partyId: party, rank: 1, rate, ccy: 'INR', rateInr: rate, expiresAt: at + D, sentAt: at, sentBy: 'u', status, respondedAt: at });
const load = (id: string, client: string, rate: number, party: string) =>
  ({ id, ref: `LOAD-REF-${id}`, clientId: client, orderIds: ['ORDER-REF-1'], laneId: 'x', equipment: { mode: 'ocean', type: '40HC', count: 1 }, startAt: 0, simulated: true, autopilot: false, createdAt: 0, createdBy: 'u', status: 'Booked', weightKg: 9000, volumeCbm: 60, plannedDelivery: 0, requiredAt: 0, costInr: 999111, marginInr: 777333, revenueInr: 555444, legs: [{ seq: 1, mode: 'ocean', from: 'INNSA', to: 'NLRTM', tenders: [tender(`T-${id}`, party, rate, wk + D), tender(`T-${id}-x`, party, 1, wk, 'rejected')] }] }) as any;
const loads = [load('1', CLIENTS[0], 181234, 'MSK'), load('2', CLIENTS[1], 192345, 'HLC'), load('3', CLIENTS[2], 203456, 'MSK'), load('4', CLIENTS[0], 201000, 'CMA'), load('5', CLIENTS[0], 50000, 'VRL')];
loads[4].legs[0].from = 'INDEL'; // a lane with a single client's price: dropped
const exc = (id: string, sid: string, opened: number, resolved: number, reason = 'CARRIER_CONFIRMED_NEW_ETA') => ({ id, shipmentId: sid, rule: 'ETA_DRIFT', title: 't', detail: 'secret detail', severity: 'high', legSeq: 1, openedAt: opened, ackDueAt: 0, resolveDueAt: 0, state: 'resolved', resolvedAt: resolved, resolvedBy: 'Priya Secretname', reason, comments: [{ at: opened, by: 'u', text: 'Called the SECRET CONTACT on +91 98765 43210' }] }) as any;
const exceptions = [exc('x1', ships[0].id, wk, wk + 4 * H), exc('x2', ships[1].id, wk, wk + 6 * H), exc('x3', ships[2].id, wk, wk + 8 * H), exc('x4', ships[4].id, wk, wk + 2 * H, 'REROUTED')];

const input = { shipments: allShips, loads, invoices: [], exceptions, place: (id: string) => LOC[id], now };
const p = previewRows(input);
const of = (u: string) => p.rows.filter((r) => r.use === u);
const text = JSON.stringify(p.rows);

ok('benchmarks: one row for the ocean lane, the middle price rounded, four records', of('benchmarks').length === 1 && of('benchmarks')[0].n === 4 && of('benchmarks')[0].values.priceInr === 200000 && of('benchmarks')[0].values.unit === '40ft container' && of('benchmarks')[0].values.series === 'Accepted load tender', JSON.stringify(of('benchmarks')));
ok('benchmarks: a lane priced for one client only is held back', p.dropped.find((d) => d.use === 'benchmarks')!.groups === 1);
ok('benchmarks: no single price is shared', ![181234, 192345, 203456, 201000].some((v) => text.includes(String(v))));
const m = of('marketplace').filter((r) => r.to === 'Netherlands');
ok('marketplace: the ocean lane by region, with a weight band', m.length === 1 && m[0].from === 'West and central India' && m[0].to === 'Netherlands' && m[0].values.shipments === 3 && m[0].values.weight === '10 to 50 t' && m[0].week === '2026-W51', JSON.stringify(m));
ok('marketplace: the delivered shipments count too, in the week they started', of('marketplace').some((r) => r.to === 'Germany' && r.n === 3));
ok('marketplace: a lane run for one client only is held back', p.dropped.find((d) => d.use === 'marketplace')!.records >= 3);
ok('records older than a year are not shared', !p.rows.some((r) => r.week < '2025-W51'));
const md = of('models');
ok('models: delivered shipments with planned transit and delay as rounded medians', md.length === 1 && md[0].n === 3 && md[0].values.plannedDays === 18 && md[0].values.delayDays === 2 && md[0].to === 'Germany', JSON.stringify(md));
const ls = of('lessons');
ok('lessons: rule, mode and reason code with median hours, no lane', ls.length === 1 && ls[0].values.rule === 'ETA_DRIFT' && ls[0].values.reason === 'CARRIER_CONFIRMED_NEW_ETA' && ls[0].values.resolveH === 6 && ls[0].from === undefined);

ok('no client names or ids anywhere', !CLIENTS.some((c) => text.includes(c)));
ok('no carriers anywhere', !['MSK', 'HLC', 'CMA', 'VRL'].some((c) => text.includes(`"${c}"`)));
ok('no places: region names only', !['INNSA', 'INMUN', 'NLRTM', 'INDEL', 'DEHAM', 'Nhava', 'Mundra', 'Rotterdam', 'Hamburg', 'Delhi'].some((c) => text.includes(c)));
ok('no references: shipments, orders, loads, tenders', !/SHIP-REF|PO-REF|LOAD-REF|ORDER-REF|T-\d/.test(text));
ok('no margins, revenue or cost of service', !/margin|revenue|cost/i.test(text) && ![999111, 777333, 555444].some((v) => text.includes(String(v))));
ok('no people, comments or free text', !/Priya|SECRET|98765|secret detail/.test(text));
ok('a row carries only use, mode, regions, week, count and its values', p.rows.every((r) => Object.keys(r).every((k) => ['use', 'mode', 'from', 'to', 'week', 'n', 'values'].includes(k))));
ok('only the uses asked for', previewRows(input, ['lessons']).rows.every((r) => r.use === 'lessons'));

// ---- hand-off ----
const on = projectSharing([ev(now - D, { benchmarks: true, lessons: true })]);
const live = handOff(on, p, { ws: 'live', now });
ok('live: only consented uses are handed off, each with its rows and terms', live.map((b) => b.use).join() === 'benchmarks,lessons' && live[0].rows.length === 1 && live[0].termsVersion === TERMS_VERSION && live[0].consentFrom === now - D);
ok('sandbox: nothing is ever handed off', handOff(on, p, { ws: 'sandbox', now }).length === 0);
const off = projectSharing([ev(now - D, { benchmarks: true, lessons: true }), ev(now - H, { lessons: true })]);
ok('withdrawn: a use switched off gives nothing from then', handOff(off, p, { ws: 'live', now }).map((b) => b.use).join() === 'lessons');
ok('old terms: nothing is handed off', handOff(projectSharing([ev(now - D, { benchmarks: true }, '0.9')]), p, { ws: 'live', now }).length === 0);
ok('the seam in the artifact is off and sends nothing', !sources.sharing.enabled);
// ---- know-how playbooks beyond the team (#547) ----
ok('playbooks: not shared without an agreement', !sharingAllowed([], now));
ok('playbooks: shared while lessons and playbooks is on', sharingAllowed([ev(now - D, { lessons: true })], now));
ok('playbooks: not shared when only other uses are on', !sharingAllowed([ev(now - D, { benchmarks: true, models: true })], now));
ok('playbooks: not shared before consent or after withdrawal', !sharingAllowed([ev(now + D, { lessons: true })], now) && !sharingAllowed([ev(now - D, { lessons: true }), ev(now - H, {})], now));
ok('playbooks: not shared under older terms', !sharingAllowed([ev(now - D, { lessons: true }, '0.9')], now));

const r = await sources.sharing.send(live[0]);
ok('the no-op provider accepts nothing', r.accepted === 0);
done();
