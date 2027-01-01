// The practice shipper and the shipper sweep (#494, part 2): the practice data set only in the sandbox, its plants
// as business units and only its own carriers; revenue and margin out of every analytics view a shipper team opens
// (rows, workbench columns, peers, targets, digests); and Academy lessons that suit the kind of team.
import { readFileSync, readdirSync } from 'node:fs';
import { ok, done } from './_ok';
import { makePlan } from '../../src/kernel/sim';
import { CLIENT, CLIENTS, PARTY, applyReference, isBuiltin } from '../../src/kernel/ref';
import { PRACTICE_CARRIERS, PRACTICE_PLANT_IDS, PRACTICE_PLANTS, PRACTICE_SKUS, practiceScope, practiceShipperNote, practiceShipperPlanning } from '../../src/kernel/practiceshipper';
import { clientByText, sampleOrders } from '../../src/kernel/orders';
import { simErpOrders } from '../../src/kernel/connectors';
import type { KernelEvent } from '../../src/kernel/types';
import { PACKAGING } from '../../src/kernel/loading';
import { SHIPPER_HIDDEN, lessonShown, measureShown, revenueOfFor, tracksFor } from '../../src/kernel/teamkind';
import { buildTables, visibleTables } from '../../src/kernel/sqltables';
import { buildDigest } from '../../src/kernel/digest';
import type { Finding } from '../../src/kernel/changes';
import { RANKABLE } from '../../src/kernel/peers';
import { SCAN_MEASURES } from '../../src/kernel/changes';
import { COMPARE_MEASURES } from '../../src/kernel/providercompare';
import { TRACKS } from '../../src/kernel/lessons';
import { SHIPPER_TRACK } from '../../src/kernel/lessons/shipper';
import { lessonErrors } from '../../src/kernel/academycheck';

const NOW = Date.UTC(2026, 11, 22, 6);

// ---- the gate (rule 6)
ok('no practice shipper planning in a live workspace', practiceShipperPlanning({ canSimulate: false, kind: 'shipper' }) === undefined);
ok('no practice shipper planning when practising as a 4PL', practiceShipperPlanning({ canSimulate: true, kind: '4pl' }) === undefined);
const planning = practiceShipperPlanning({ canSimulate: true, kind: 'shipper' })!;
ok('the sandbox practising as a shipper plans for the practice shipper', !!planning && planning.refPrefix === 'HAL');

// ---- the data set
ok('one company, three plants as business units', PRACTICE_PLANTS.length === 3 && PRACTICE_PLANTS.every((p) => p.id.startsWith('BU-') && /plant$/.test(p.short)));
ok('its carriers are carriers on record', PRACTICE_CARRIERS.every((id) => !!PARTY[id]));
ok('every plant has items, and every item a package on file', PRACTICE_PLANT_IDS.every((id) => (PRACTICE_SKUS[id] ?? []).length > 0) && Object.values(PRACTICE_SKUS).flat().every(([sku]) => !!PACKAGING[sku]));
const plain = Array.from({ length: 80 }, (_, i) => makePlan(i, 4242, NOW, 0));
const shipper = Array.from({ length: 80 }, (_, i) => makePlan(i, 4242, NOW, 0, undefined, planning));
ok('every practice shipment belongs to one of the three plants', shipper.every((x) => PRACTICE_PLANT_IDS.includes(x.plan.clientId)));
ok('all three plants get shipments', PRACTICE_PLANT_IDS.every((id) => shipper.some((x) => x.plan.clientId === id)));
ok('every leg is booked with one of its own carriers', shipper.every((x) => x.plan.legs.every((l) => PRACTICE_CARRIERS.includes(l.partyId))), shipper.flatMap((x) => x.plan.legs.map((l) => l.partyId)).filter((p) => !PRACTICE_CARRIERS.includes(p)).join());
ok('its lines are its own items', shipper.every((x) => (x.plan.lines ?? []).every((l) => l.sku.startsWith('HAL-'))));
ok('same lanes and times as the 4PL plan (the same random numbers)', shipper.every((x, i) => x.id === plain[i].id && x.plan.sim?.profile === plain[i].plan.sim?.profile && x.createdAt === plain[i].createdAt && x.plan.legs.length === plain[i].plan.legs.length));
ok('the 4PL plan is unchanged: sample clients only', plain.every((x) => ['KES', 'AUR', 'NWA', 'VEL'].includes(x.plan.clientId)));
ok('deterministic', JSON.stringify(makePlan(3, 99, NOW, 0, undefined, planning)) === JSON.stringify(makePlan(3, 99, NOW, 0, undefined, planning)));
ok('the sandbox line names the company and says it is simulated', /simulated data/.test(practiceShipperNote) && /Halden/.test(practiceShipperNote) && /Manesar plant/.test(practiceShipperNote));

// ---- the reference lists
const none = { clients: [], parties: [], locations: [], lanes: [] };
applyReference(none, 'shipper');
ok('practising as a shipper lists only the three plants', CLIENTS.length === 3 && CLIENTS.every((c) => PRACTICE_PLANT_IDS.includes(c.id)));
ok('…and the sample clients still resolve, so old shipments keep their names', CLIENT.KES?.name === 'Kestrel Home Appliances');
applyReference(none, true);
ok('a 4PL sandbox lists the four sample clients, not the plants', CLIENTS.length === 4 && !CLIENTS.some((c) => PRACTICE_PLANT_IDS.includes(c.id)) && CLIENT['BU-PNQ']?.short === 'Pune plant');
applyReference(none, false);
ok('a live workspace lists neither', CLIENTS.length === 0);
applyReference(none, true);
ok('the plants are built in, so Setup does not offer to remove them', isBuiltin.client('BU-MSR') && !isBuiltin.client('ACME'));

// ---- revenue and margin, swept
const billRow = () => ({ revenueInr: 1000 });
ok('rows get no revenue in a shipper team, so revenue and margin read as no data', revenueOfFor('shipper', billRow)({}) === null && revenueOfFor('4pl', billRow)({}) === 1000);
const shipperCols = visibleTables('admin', 'shipper').find((t) => t.name === 'shipments')!.columns.map((c) => c.name);
ok('workbench: no revenue or margin columns for a shipper, cost stays', !shipperCols.includes('revenue_inr') && !shipperCols.includes('margin_inr') && shipperCols.includes('cost_inr'));
ok('workbench: a 4PL admin keeps them', visibleTables('admin').find((t) => t.name === 'shipments')!.columns.some((c) => c.name === 'margin_inr'));
const tables = buildTables({ ships: new Map(), rows: [], exceptions: [], invoices: [], events: [] }, 'admin', 'shipper');
ok('workbench: the shipper tables carry no revenue or margin column at all', !tables.shipments.columns.some((c) => SHIPPER_HIDDEN.columns.includes(c)));
ok('peers: margin rate is rankable, so the screen must filter it', RANKABLE.includes('marginPct') && RANKABLE.filter((id) => measureShown('shipper', id)).every((id) => !SHIPPER_HIDDEN.measures.includes(id)));
ok('KPI tree, what changed and compare providers measure no revenue or margin', [...SCAN_MEASURES, ...COMPARE_MEASURES].every((id) => !SHIPPER_HIDDEN.measures.includes(id)));
const finding = (measure: string): Finding => ({ measure, dim: null, key: '', label: 'All shipments', now: { value: 0.3, n: 40 }, before: { value: 0.2, n: 40 }, delta: 0.1, verdict: 'better', p: 0.01, impact: 1, effect: '', internal: true, estimate: false, sids: [], all: [] });
const digestFor = (kind: '4pl' | 'shipper') => buildDigest({ role: 'leadership', now: NOW, simulated: true, findings: [finding('marginPct'), finding('onTime')], targets: [], carriers: [], clients: [], tree: [], label: { client: (x) => x, carrier: (x) => x }, kind });
const lines = (kind: '4pl' | 'shipper') => digestFor(kind).sections.find((s) => s.tab === 'changes')!.items.map((x) => x.key);
ok('digest: a shipper leadership digest has no margin line', !lines('shipper').some((k) => k.includes('marginPct')) && lines('shipper').some((k) => k.includes('onTime')));
ok('digest: a 4PL leadership digest keeps it', lines('4pl').some((k) => k.includes('marginPct')));

// every screen that builds metric rows with a revenue goes through revenueOfFor, so a new screen cannot slip through
const ui = readdirSync(new URL('../../src/ui/', import.meta.url)).filter((f) => f.endsWith('.tsx'));
const direct = ui.filter((f) => !['Billing.tsx', 'CostServe.tsx'].includes(f) && /billRow\(\w+\)\.revenueInr/.test(readFileSync(new URL(`../../src/ui/${f}`, import.meta.url), 'utf8')));
ok('no analytics screen reads revenue around the team kind', direct.length === 0, direct.join());
const src = (f: string) => readFileSync(new URL(`../../src/ui/${f}`, import.meta.url), 'utf8');
ok('peers, targets and explain ask measureShown', ['Peers.tsx', 'Targets.tsx', 'Explain.tsx'].every((f) => src(f).includes('measureShown(k.teamKind')));
ok('the workbench passes the team kind', src('Workbench.tsx').includes('k.role, k.teamKind)'));

// ---- Academy
ok('the shipper track passes the lesson checks', lessonErrors([SHIPPER_TRACK]).length === 0, lessonErrors([SHIPPER_TRACK]).join('; '));
ok('the shipper track is listed', TRACKS.some((t) => t.id === 'shipper-practice'));
ok('a shipper team keeps every shipper lesson', tracksFor('shipper', [SHIPPER_TRACK])[0]?.lessons.length === SHIPPER_TRACK.lessons.length);
const all = TRACKS.flatMap((t) => t.lessons);
const shipperLessons = tracksFor('shipper', TRACKS).flatMap((t) => t.lessons);
ok('a 4PL keeps every lesson', tracksFor('4pl', TRACKS).flatMap((t) => t.lessons).length === all.length);
ok('a shipper loses the lessons on client billing', !shipperLessons.some((l) => l.id === 'money-tax-markets') && all.some((l) => l.id === 'money-tax-markets'));
ok('a shipper keeps most lessons', shipperLessons.length > all.length * 0.7, `${shipperLessons.length} of ${all.length}`);
ok('no shipper lesson step goes to a hidden screen', shipperLessons.every((l) => lessonShown('shipper', l) && l.steps.every((s) => !s.show?.route || s.show.route !== 'clients')));

// ---- part 3: sample orders are the practice shipper's (sandbox only)
const SAMPLE_CLIENTS = ['KES', 'AUR', 'NWA', 'VEL'];
const plainOrders = sampleOrders(40, NOW, 777);
const plantOrders = sampleOrders(40, NOW, 777, planning);
ok('sample orders without the practice shipper stay with the sample clients', plainOrders.every((o) => SAMPLE_CLIENTS.includes(o.clientId)));
ok('practising as a shipper, every sample order belongs to a plant', plantOrders.every((o) => PRACTICE_PLANT_IDS.includes(o.clientId)), plantOrders.map((o) => o.clientId).join());
ok('…with its own items and an HAL reference', plantOrders.every((o) => o.lines.every((l) => l.sku.startsWith('HAL-')) && /^PO-HAL-(PNQ|CHN|MSR)-\d{6}$/.test(o.ref)), plantOrders[0]?.ref);
ok('…on the same lanes and times as the 4PL orders', plantOrders.every((o, i) => o.id === plainOrders[i].id && o.origin === plainOrders[i].origin && o.destination === plainOrders[i].destination && o.readyAt === plainOrders[i].readyAt));
ok('sample orders for the practice shipper are deterministic', JSON.stringify(sampleOrders(6, NOW, 5, planning)) === JSON.stringify(sampleOrders(6, NOW, 5, planning)));
const erp = simErpOrders(NOW, planning).map((r) => r['Sold-to party']).filter((x) => x !== 'Nobody Ltd');
applyReference(none, 'shipper');
ok('the simulated ERP sells to the plants, and each name reads back as a plant', erp.length > 0 && erp.every((x) => PRACTICE_PLANT_IDS.includes(clientByText(x) ?? '')), erp.join());
applyReference(none, true);
ok('the simulated ERP without the practice shipper keeps the sample clients', simErpOrders(NOW).every((r) => r['Sold-to party'] === 'Nobody Ltd' || SAMPLE_CLIENTS.includes(clientByText(r['Sold-to party']) ?? '')));

// ---- part 3: the 4PL sample records are hidden while practising as a shipper, never deleted
const ev = (type: string, shipmentId: string, extra: Record<string, unknown> = {}) => ({ id: `${type}:${shipmentId}`, aggregateId: shipmentId, shipmentId, type, occurredAt: NOW, recordedAt: NOW, source: 'sim', actor: 'sim', ...extra }) as unknown as KernelEvent;
const log: KernelEvent[] = [
  ev('SHIPMENT_CREATED', 'S-KES', { plan: { clientId: 'KES' } }),
  ev('MILESTONE', 'S-KES'),
  ev('SHIPMENT_CREATED', 'S-HAL', { plan: { clientId: 'BU-PNQ' } }),
  ev('MILESTONE', 'S-HAL'),
  ev('ORDER_CREATED', 'O-AUR', { order: { clientId: 'AUR' } }),
  ev('ORDER_CREATED', 'O-HAL', { order: { clientId: 'BU-MSR' } }),
  ev('LOAD_PLANNED', 'L-VEL', { load: { clientId: 'VEL' } }),
  ev('TENDER_SENT', 'L-VEL'),
  ev('WORLD_EVENT', 'world'),
];
const scoped = practiceScope(log, { canSimulate: true, kind: 'shipper' });
ok('practising as a shipper, the sample clients’ shipments, orders and loads are left out with all their events', scoped.map((e) => e.shipmentId).join() === 'S-HAL,S-HAL,O-HAL,world', scoped.map((e) => e.shipmentId).join());
ok('the log itself is untouched', log.length === 9);
ok('practising as a 4PL, everything shows', practiceScope(log, { canSimulate: true, kind: '4pl' }) === log);
ok('a live workspace is never scoped', practiceScope(log, { canSimulate: false, kind: 'shipper' }) === log);
ok('the sandbox line says the 4PL records are hidden, not gone', /hidden here and come back/.test(practiceShipperNote));
const kernelSrc = readFileSync(new URL('../../src/kernel/kernel.tsx', import.meta.url), 'utf8');
ok('the kernel scopes both the log and the archive', (kernelSrc.match(/practiceScope\(/g) ?? []).length >= 2);
const calls = (f: string, re: RegExp) => (src(f).match(re) ?? []).length;
ok('every sample order the screens make is asked for with the practice shipper', ['Orders.tsx', 'SheetImport.tsx', 'Connectors.tsx'].every((f) => calls(f, /sampleOrders\(|\.fetch\(|fetchWithRetry\(/g) > 0 && calls(f, /sampleOrders\(|\.fetch\(|fetchWithRetry\(/g) === calls(f, /practiceShipperPlanning\(/g)));

done();
