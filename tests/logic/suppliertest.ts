// Supplier risk beyond tier 1 (#419): the supplier map as events, a loop refused when written and ignored when
// projected, the walk from a disrupted supplier down to the order lines and shipments at risk with cover from
// stock, region disruptions and area weather warnings, the exception for a person, concentration, and the sample
// map that only the sandbox may write. The map is internal: the client-safe copy names none of its events.
import { readdirSync, readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { projectSupply, readSupplierRows, linkErrors, nodeErrors, disruptionErrors, walkDown, tierOf, supplyRisk, supplierHits, concentration, sampleSupply, stakes, tier1Key, SUPPLY_RULE, type SupplierEvent } from '../../src/kernel/suppliers';
import { projectInventory } from '../../src/kernel/inventory';
import { deriveExceptions, ruleName } from '../../src/kernel/rules';
import { allows } from '../../src/kernel/roles';

const D = 864e5;
const now = Date.UTC(2026, 11, 19, 6);
let t = 1;
const E = (x: SupplierEvent | Record<string, unknown>) => ({ id: 'e' + t, aggregateId: '_suppliers:x', shipmentId: '_suppliers', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u1', ...x }) as any;
const node = (id: string, name: string, country = 'IN', region?: string, clientId = 'KES') => E({ type: 'SUPPLIER_NODE_SET', node: { id, clientId, name, country, ...(region ? { region } : {}) } });
const link = (from: string, to: string, skus: string[] = [], clientId = 'KES') => E({ type: 'SUPPLIER_LINK_SET', link: { clientId, from, to, skus } });
const disrupt = (d: Record<string, unknown>) => E({ type: 'SUPPLY_DISRUPTION_SET', disruption: { id: 'd1', kind: 'closure', from: now - D, until: now + 10 * D, source: 'Supplier call', ...d } });

// tier 1 sites: the client's orders ship from Pune plant (PNQ) and Sriperumbudur plant (CHN)
const T1 = tier1Key('KES', 'PNQ');
const T1b = tier1Key('KES', 'CHN');
const ship = (id: string, origin: string, lines: { sku: string; qty: number; po?: string }[], o: { handover?: number; picked?: boolean; delivered?: boolean; dest?: string; client?: string } = {}): any => ({
  id,
  plan: { ref: id.toUpperCase(), clientId: o.client ?? 'KES', origin, destination: o.dest ?? 'BHW', lines: lines.map((l) => ({ ...l, description: 'Item ' + l.sku, needBy: now + 12 * D })) },
  createdAt: now - 3 * D,
  legs: [{ seq: 1, mode: 'road', partyId: 'P', from: origin, to: o.dest ?? 'BHW', details: {}, status: 'planned', milestones: [{ code: 'PICKED_UP', plannedAt: o.handover ?? now + 2 * D, locationId: origin, ...(o.picked ? { act: now - D } : {}) }] }],
  plannedEta: now + 5 * D,
  predictedEta: now + 5 * D,
  ...(o.delivered ? { actualDelivery: now - D } : {}),
  lastEventAt: now - D,
  modes: ['road'],
  events: [],
  disruptions: [],
  status: 'Planned',
  currentLeg: 1,
  driftH: 0,
  podUploaded: false,
});
const order = (id: string, origin: string, sku: string, extra: Record<string, unknown> = {}): any => ({ id, ref: 'PO-' + id, clientId: 'KES', origin, destination: 'GGN', readyAt: now + 3 * D, requiredAt: now + 15 * D, incoterm: 'FCA', lines: [{ sku, description: 'Item ' + sku, qty: 50, weightKg: 1, volumeCbm: 1 }], weightKg: 1, volumeCbm: 1, status: 'Open', ...extra });

// ---- checks on what is written ----
ok('a sub-tier supplier needs a name and a two-letter country', nodeErrors({ id: 'a', clientId: 'KES', name: '', country: 'India' }).length === 2 && nodeErrors({ id: 'a', clientId: 'KES', name: 'Castings', country: 'IN' }).length === 0);
ok('an id may not contain the tier 1 mark', nodeErrors({ id: 'a|b', clientId: 'KES', name: 'X', country: 'IN' }).length === 1);

// ---- the map: a tier 3 mill supplies a tier 2 caster, which supplies the Pune tier 1 site for items A and B ----
const base = [node('mill', 'Steel mill', 'IN', 'Jharkhand'), node('cast', 'Precision castings', 'IN', 'Gujarat'), node('paint', 'Paint shop', 'CN', 'Jiangsu'), link('cast', T1, ['A', 'B']), link('mill', 'cast', ['A', 'C']), link('paint', T1b)];
let map = projectSupply(base);
ok('the map projects suppliers and links', map.nodes.size === 3 && map.links.size === 3 && map.loops === 0);
let r = walkDown(map, 'mill');
ok('the walk goes from tier 3 through tier 2 to the tier 1 site', r.length === 1 && r[0].tier1 === T1 && r[0].path.join('>') === `mill>cast>${T1}`);
ok('and narrows the items along the way: A only (B is not from the mill, C not used by tier 1)', !!r[0].skus && [...r[0].skus].join() === 'A');
ok('a link with no items listed passes all of them', walkDown(map, 'paint')[0].skus === null);
ok('tiers count from the tier 1 site', tierOf(map, T1) === 1 && tierOf(map, 'cast') === 2 && tierOf(map, 'mill') === 3);

// ---- loops ----
const loopy = { type: 'SUPPLIER_LINK_SET' as const, link: { clientId: 'KES', from: 'cast', to: 'mill', skus: [] as string[] } };
const errs = linkErrors(map, loopy.link);
ok('a link that would make a supplier depend on itself is refused when written', errs.some((e) => e.startsWith('This link would make a loop')), errs.join(' '));
ok('and a supplier cannot supply itself', linkErrors(map, { clientId: 'KES', from: 'cast', to: 'cast', skus: [] }).length > 0);
const looped = projectSupply([...base, E(loopy)]);
ok('a loop written anyway is ignored by the projection and counted', looped.links.size === 3 && looped.loops === 1 && !looped.links.has('KES:cast>mill'));
ok('the walk still ends', walkDown(looped, 'mill').length === 1);
ok('a link to another client’s tier 1 site is refused', linkErrors(map, { clientId: 'KES', from: 'cast', to: tier1Key('OTH', 'PNQ'), skus: [] }).length > 0);
ok('removing a supplier removes its links', projectSupply([...base, E({ type: 'SUPPLIER_NODE_SET', node: { id: 'cast', clientId: 'KES', name: 'x', country: 'IN' }, removed: true })]).links.size === 1);

// ---- what is at stake: not yet handed over ----
const ships = [
  ship('s1', 'PNQ', [{ sku: 'A', qty: 40, po: 'P1' }, { sku: 'B', qty: 10, po: 'P1' }, { sku: 'Z', qty: 5, po: 'P1' }]),
  ship('s2', 'PNQ', [{ sku: 'A', qty: 7 }], { picked: true }), // already left the supplier
  ship('s3', 'PNQ', [{ sku: 'A', qty: 9 }], { delivered: true }),
  ship('s4', 'PNQ', [{ sku: 'B', qty: 3 }], { handover: now - 5 * D }), // due before the closure started
  ship('s5', 'CHN', [{ sku: 'A', qty: 1 }]),
];
const orders = [order('o1', 'PNQ', 'A'), order('o2', 'PNQ', 'A', { shipmentId: 's1' }), order('o3', 'PNQ', 'B', { status: 'Cancelled' })];
const st = stakes(ships, orders);
ok('at stake: shipments not yet picked up and open orders not yet on a shipment', (st.get(T1) ?? []).map((s) => s.id).sort().join() === 'o1,s1,s4' && (st.get(T1b) ?? []).length === 1);

// cover from stock at Bhiwandi for A: 600 on hand at 20 a day = 30 days; nothing on record for B
const inv = [
  { type: 'STOCK_COUNTED', at: now - 40 * D, counts: [{ site: 'BHW', sku: 'A', qty: 99999 }] },
  ...[0, 1, 2, 3].map((i) => ({ type: 'STOCK_MOVED', kind: 'dispatch', moves: [{ site: 'BHW', sku: 'A', qty: 140, at: now - (i * 7 + 3) * D }] })),
  { type: 'STOCK_COUNTED', at: now - D / 2, counts: [{ site: 'BHW', sku: 'A', qty: 600 }] },
].map(E);
const positions = projectInventory(inv, [], now).positions;

// ---- a closure at the tier 2 caster ----
map = projectSupply([...base, disrupt({ supplier: 'cast' })]);
let risk = supplyRisk(map, ships, orders, now, { positions });
const lines = risk.lines;
ok('a closure at tier 2 reaches the tier 1 site it supplies', risk.risks.length === 1 && risk.risks[0].tier1.map((x) => x.tier1).join() === T1 && risk.risks[0].clients.join() === 'KES');
ok('it lists the items that depend on it: A and B on the shipment, A on the open order; not Z', lines.map((l) => `${l.id}:${l.sku}`).sort().join() === 'o1:A,s1:A,s1:B', lines.map((l) => `${l.id}:${l.sku}`).join());
ok('with the order line, its need-by date and the tier 1 supplier', lines.some((l) => l.id === 's1' && l.po === 'P1' && l.needBy === now + 12 * D && l.tier1 === T1 && l.path.join('>') === `cast>${T1}`));
const a1 = lines.find((l) => l.id === 's1' && l.sku === 'A')!;
const b1 = lines.find((l) => l.id === 's1' && l.sku === 'B')!;
ok('with days of cover from stock at the receiving site, and its range', Math.abs(a1.coverD! - 30) < 1e-6 && a1.coverLoD === 30 && a1.coverHiD === 30 && a1.onHand === 600 && !a1.low, JSON.stringify(a1));
ok('an item with no stock rate on record counts as low cover', b1.coverD === undefined && b1.low);
ok('already picked up, delivered, or due before it started: not at risk', !lines.some((l) => ['s2', 's3', 's4'].includes(l.id)));
ok('another tier 1 site is untouched', !lines.some((l) => l.id === 's5'));

// ---- the exception ----
const hits = supplierHits(map, risk, now);
ok('one exception per shipment at risk, none for an open order', hits.length === 1 && hits[0].shipmentId === 's1' && hits[0].rule === SUPPLY_RULE);
ok('high when a line has under 14 days of cover or none on record', hits[0].hit.severity === 'high');
ok('it names the chain, the items and the cover', /Precision castings → Pune plant/.test(hits[0].hit.detail) && /A ×40 \(PO P1\): 30 d of cover from stock at Bhiwandi DC/.test(hits[0].hit.detail) && /Closure at Precision castings/.test(hits[0].hit.title), hits[0].hit.title + ' | ' + hits[0].hit.detail);
const shipMap = new Map(ships.map((s) => [s.id, s]));
const excs = deriveExceptions(shipMap, [], now, Infinity, hits);
const exc = excs.find((x) => x.rule === SUPPLY_RULE);
ok('it becomes an open exception for a person on that shipment', !!exc && exc.shipmentId === 's1' && exc.state === 'open' && ruleName(SUPPLY_RULE) === 'Disruption at a supplier up the chain');
ok('medium when every line is covered for 14 days or more', supplierHits(map, supplyRisk(projectSupply([...base, link('cast', T1, ['A']), disrupt({ supplier: 'cast' })]), ships, [], now, { positions }), now)[0].hit.severity === 'medium');

// ---- ended, withdrawn, region, weather, tier 1 ----
ok('a disruption whose last day has passed puts nothing at risk', supplyRisk(projectSupply([...base, disrupt({ supplier: 'cast', from: now - 30 * D, until: now - 3 * D })]), ships, orders, now).lines.length === 0);
ok('nor one withdrawn', supplyRisk(projectSupply([...base, disrupt({ supplier: 'cast' }), E({ type: 'SUPPLY_DISRUPTION_SET', disruption: { id: 'd1' }, removed: true })]), ships, orders, now).lines.length === 0);
const region = supplyRisk(projectSupply([...base, disrupt({ country: 'IN', region: 'jharkhand' })]), ships, orders, now);
ok('a flood across a region touches every supplier there and walks down from each', region.risks[0].hit.join() === 'mill' && region.lines.map((l) => `${l.id}:${l.sku}`).sort().join() === 'o1:A,s1:A');
const wx = supplyRisk(projectSupply(base), ships, orders, now, { warnings: [{ id: 'w1', label: 'Cyclone warning, Jiangsu', country: 'CN', region: 'Jiangsu', from: now, until: now + 3 * D }] });
ok('a weather warning for an area counts as a disruption there', wx.risks.length === 1 && wx.risks[0].d.kind === 'weather' && wx.lines.map((l) => l.id).join() === 's5');
ok('a disruption at a tier 1 site lists its own lines', supplyRisk(projectSupply([...base, disrupt({ supplier: T1 })]), ships, orders, now).lines.map((l) => `${l.id}:${l.sku}`).sort().join() === 'o1:A,s1:A,s1:B,s1:Z');
ok('a country-wide strike reaches tier 1 sites in that country', supplyRisk(projectSupply([...base, disrupt({ country: 'IN', kind: 'strike' })]), ships, orders, now).risks[0].hit.includes(T1));
ok('a disruption needs a source, and a supplier or a country', disruptionErrors(map, { id: 'x', kind: 'fire', from: now, source: '' }).length === 2 && disruptionErrors(map, { id: 'x', kind: 'fire', from: now, source: 'News', supplier: 'nobody' }).length === 1);
ok('no disruption running: nothing at risk and no exception', supplyRisk(projectSupply(base), ships, orders, now).lines.length === 0);

// ---- concentration ----
const conc = concentration(projectSupply(base), ships, orders);
const cA = conc.find((c) => c.sku === 'A');
ok('an item from two tier 1 sites in one country is flagged as one country', !!cA && cA.tier1.length === 2 && cA.oneCountry === 'IN', JSON.stringify(cA));
const cB = conc.find((c) => c.sku === 'B');
ok('an item from one tier 1 site is flagged, with the sub-tier supplier behind it', !!cB && cB.tier1.join() === T1 && cB.chokepoints.join() === 'cast', JSON.stringify(cB));
ok('a sub-tier supplier behind every tier 1 site of an item is a choke point', concentration(projectSupply([...base, link('cast', T1b, ['A'])]), ships, orders).find((c) => c.sku === 'A')!.chokepoints.includes('cast'));

// ---- sample map: sandbox only, marked as sample ----
ok('the sample map is refused outside the sandbox', sampleSupply(false, ships, orders, now).length === 0);
const smp = sampleSupply(true, ships, orders, now);
const sm = projectSupply(smp.map(E));
ok('in the sandbox it builds a tier 2 and a tier 3 behind a real tier 1 site, with a closure at tier 2', sm.nodes.size === 2 && sm.links.size === 2 && sm.disruptions.size === 1 && sm.hasSample && [...sm.nodes.values()].every((n) => /sample/i.test(n.name)));
const sr = supplyRisk(sm, ships, orders, now);
ok('and the sample closure lists lines at risk and raises an exception', sr.lines.length > 0 && supplierHits(sm, sr, now).length > 0);

// ---- who may write, and what a client sees ----
ok('contributors record the map and disruptions; viewers do not', ['SUPPLIER_NODE_SET', 'SUPPLIER_LINK_SET', 'SUPPLY_DISRUPTION_SET'].every((x) => allows('contributor', x) && !allows('viewer', x)));
const dir = 'supabase/migrations';
const sql = readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(`${dir}/${f}`, 'utf8'));
const lastDef = (name: string) => {
  const s = sql.filter((x) => new RegExp(`function public\\.${name}\\(`).test(x)).pop() ?? '';
  return s.slice(s.search(new RegExp(`function public\\.${name}\\(`)));
};
const safe = lastDef('client_safe');
ok('the client-safe copy is an allowlist and names no supplier map event', safe.length > 100 && /else null/.test(safe) && !/SUPPLIER_|SUPPLY_/.test(safe.slice(0, safe.indexOf('$$;'))));
const copy = lastDef('copy_client_events');
ok('nor does the copy into client events', copy.length > 0 && !/SUPPLIER_|SUPPLY_/.test(copy.slice(0, copy.indexOf('end $$;'))));

// ---- rows pasted from a sheet ----
const pasted = 'Supplier\tCountry\tRegion\tMakes\tSupplies to\tItems\nForge works\tIN\tMaharashtra\tForgings\tPrecision castings\tA\nNew caster\tin\tGujarat\tCastings\tPune plant\tA;B\nOre co\tIN\t\tOre\tForge works\t';
const rd = readSupplierRows(pasted, 'KES', projectSupply(base), [T1, T1b]);
const rm = projectSupply([...base, ...rd.events.map(E)]);
ok('rows from a sheet add suppliers and links, to a supplier on the map, one in the same rows or a tier 1 site by name', rd.errors.length === 0 && rm.nodes.size === 6 && rm.links.size === 6 && walkDown(rm, 'ore-co')[0]?.path.length === 4, rd.errors.join(' '));
const bad = readSupplierRows('Steel mill,IN,Jharkhand,Steel,Precision castings,\nPrecision castings,IN,Gujarat,Castings,Steel mill,', 'KES', projectSupply(base), [T1]);
ok('a pasted row that would make a loop refuses the whole paste', bad.events.length === 0 && bad.errors.some((e) => /Row 2: This link would make a loop/.test(e)), bad.errors.join(' '));
ok('and a row supplying someone unknown says so', readSupplierRows('X,IN,,,Nowhere,', 'KES', projectSupply(base), [T1]).errors[0]?.includes('Nowhere') === true);

// written in one millisecond, in any order (the sample map is five writes in a row): the map comes out whole
{
  const same = (x: Record<string, unknown>, id: string) => ({ id, aggregateId: '_suppliers:x', shipmentId: '_suppliers', occurredAt: 5, recordedAt: 5, source: 'manual', actor: 'u1', ...x }) as any;
  const evs = [
    same({ type: 'SUPPLY_DISRUPTION_SET', disruption: { id: 'dz', kind: 'closure', supplier: 'z2', from: now - D, until: now + 10 * D, source: 'Sample' } }, 'a1'),
    same({ type: 'SUPPLIER_LINK_SET', link: { clientId: 'KES', from: 'z3', to: 'z2', skus: [] } }, 'a2'),
    same({ type: 'SUPPLIER_LINK_SET', link: { clientId: 'KES', from: 'z2', to: T1, skus: [] } }, 'a3'),
    same({ type: 'SUPPLIER_NODE_SET', node: { id: 'z3', clientId: 'KES', name: 'Mill', country: 'IN' } }, 'a4'),
    same({ type: 'SUPPLIER_NODE_SET', node: { id: 'z2', clientId: 'KES', name: 'Maker', country: 'IN' } }, 'a5'),
  ];
  const m = projectSupply(evs);
  ok('events of one millisecond in any order: suppliers, then links, then the closure all kept', m.nodes.size === 2 && m.links.size === 2 && m.disruptions.has('dz'), `${m.nodes.size} ${m.links.size} ${m.disruptions.size}`);
  ok('and a loop against that map is still refused', linkErrors(m, { clientId: 'KES', from: 'z2', to: 'z3', skus: [] }).some((x) => x.startsWith('This link would make a loop')));
}

done();
