// Supplier risk beyond tier 1 (#419): a map of each client's suppliers and theirs, the disruptions a person
// records against a supplier or a region, and the order lines and shipments a disruption puts at risk.
//
//   tier 1        a client's direct supplier is the place its orders ship from (onboarding.ts): the key
//                 `client|origin`, named on the Partners tab or after its site. It needs no entry of its own
//   sub-tier      a supplier further up the chain, entered by a person for one client: name, country, region
//                 and what it makes. A link says that one supplier supplies another (or a tier 1 site), and
//                 which of the client's items depend on it; no items listed means all of them. The map is the
//                 client's own data and internal
//   loops         a link that would make a supplier depend on itself is refused when it is written, and a
//                 loop written anyway (the database lets any contributor write any event) is ignored by the
//                 projection, which reads links in the order they were recorded
//   disruptions   a strike, fire, closure, flood, sanctions or weather at one supplier, or across a country or
//                 a region, with dates and a source. A weather warning for an area (#418) counts the same way
//                 when one is passed in. Ended (its last day passed) or withdrawn, it puts nothing at risk
//   the walk      from each supplier a disruption touches, down the links to the tier 1 sites, narrowing the
//                 items along the way. At risk: order lines from that client and site not yet handed over,
//                 on shipments not yet picked up and on open orders not yet on a shipment, whose planned
//                 hand-over falls on or after the disruption starts and no later than 14 days after it ends
//                 (an assumption: the time a supplier takes to catch up). Each line shows the days of cover
//                 from stock at its receiving site, read from the inventory positions (inventory.ts)
//   exception     each shipment with a line at risk gets one exception for a person to act on (rule
//                 SUPPLIER_RISK); high when any line has under 14 days of cover from stock, or none on record.
//                 Open orders not yet on a shipment are listed but carry no exception: exceptions belong to
//                 shipments
//   concentration items that depend on one tier 1 supplier, on one sub-tier supplier behind all of their tier
//                 1 suppliers, or on tier 1 suppliers all in one country
import { hash, rng } from './ids';
import type { InventoryEvent, Position } from './inventory';
import type { OrderState } from './orders';
import { LOC } from './ref';
import { isTier1, linkErrors, linkId, nodeErrors, norm, stakes, tier1Site, walkDown, type Recorded, type Stake, type SubSupplier, type SupplierEvent, type SupplyLink, type SupplyMap } from './supplyseam';
import type { ShipmentState } from './types';

export * from './supplyseam';

const D = 864e5;

// ---------- concentration ----------
export interface Concentration {
  clientId: string;
  sku: string;
  description: string;
  tier1: string[];
  /** sub-tier suppliers that stand behind every tier 1 supplier of the item */
  chokepoints: string[];
  /** the one country all its tier 1 suppliers are in, when it has more than one */
  oneCountry?: string;
}
/** Items that depend on one supplier or one country, from what is not yet handed over and on open orders. */
export function concentration(map: SupplyMap, ships: Iterable<ShipmentState>, orders: Iterable<OrderState>, byShip?: Map<string, OrderState[]>): Concentration[] {
  const items = new Map<string, { clientId: string; sku: string; description: string; tier1: Set<string> }>();
  for (const [k, ss] of stakes(ships, orders, byShip))
    for (const s of ss)
      for (const l of s.lines) {
        const key = `${s.clientId}|${l.sku}`;
        const it = items.get(key) ?? { clientId: s.clientId, sku: l.sku, description: l.description, tier1: new Set<string>() };
        it.tier1.add(k);
        items.set(key, it);
      }
  const reach = new Map([...map.nodes.keys()].map((n) => [n, walkDown(map, n)]));
  const out: Concentration[] = [];
  for (const it of items.values()) {
    const t1 = [...it.tier1].sort();
    const chokepoints = [...reach]
      .filter(([n, rs]) => map.nodes.get(n)!.clientId === it.clientId && t1.every((k) => rs.some((r) => r.tier1 === k && (!r.skus || r.skus.has(it.sku)))))
      .map(([n]) => n);
    const countries = new Set(t1.map((k) => LOC[tier1Site(k)]?.country ?? '?'));
    const oneCountry = t1.length > 1 && countries.size === 1 && !countries.has('?') ? [...countries][0] : undefined;
    if (t1.length === 1 || chokepoints.length || oneCountry) out.push({ clientId: it.clientId, sku: it.sku, description: it.description, tier1: t1, chokepoints, ...(oneCountry ? { oneCountry } : {}) });
  }
  return out.sort((a, b) => a.clientId.localeCompare(b.clientId) || a.sku.localeCompare(b.sku));
}

export type ConcentrationQueue = 'all' | 'one-tier1' | 'chokepoint' | 'one-country';
/** The Supplier risk concentration list by queue (#1906): one tier 1 supplier, a chokepoint behind
 *  every tier 1 supplier, or tier 1 suppliers all in one country. The same meanings the row states
 *  in its Depends on column, so filter and rows never disagree. An item can be in more than one. */
export function filterConcentration<T extends { tier1: readonly unknown[]; chokepoints: readonly unknown[]; oneCountry?: string }>(list: readonly T[], queue: ConcentrationQueue): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'one-tier1') return list.filter((c) => c.tier1.length === 1);
  if (queue === 'chokepoint') return list.filter((c) => c.chokepoints.length > 0);
  return list.filter((c) => !!c.oneCountry);
}

// ---------- sample map, for the sandbox only ----------
/** A sample map behind the busiest tier 1 site with lines not yet handed over, and up to two more of the same client's
 *  sites that ship somewhere else, so a loss reaches more than one receiving site; and a closure at its tier 2 supplier. Nothing outside the sandbox: returns no events when `canSimulate` is false. */
export function sampleSupply(canSimulate: boolean, ships: Iterable<ShipmentState>, orders: Iterable<OrderState>, now: number, byShip?: Map<string, OrderState[]>): SupplierEvent[] {
  if (!canSimulate) return [];
  const st = [...stakes(ships, orders, byShip)].map(([k, ss]) => ({ k, ss: ss.filter((s) => s.kind === 'shipment' && s.handover >= now - D) })).filter((x) => x.ss.length);
  if (!st.length) return [];
  // a client with more than one receiving site first, so a loss can leave some sites standing (#1153); then the busiest
  const clientOf = (k: string) => k.slice(0, k.indexOf('|'));
  const wide = (k: string) => (new Set(st.filter((x) => clientOf(x.k) === clientOf(k)).flatMap((x) => x.ss.flatMap((s) => s.lines.map((l) => l.site)))).size > 1 ? 1 : 0);
  const rank = new Map(st.map((x) => [x.k, wide(x.k)]));
  st.sort((a, b) => rank.get(b.k)! - rank.get(a.k)! || b.ss.length - a.ss.length || a.k.localeCompare(b.k));
  const { k, ss } = st[0];
  const clientId = k.slice(0, k.indexOf('|'));
  const country = LOC[tier1Site(k)]?.country ?? 'IN';
  const skusOf = (list: Stake[]) => [...new Set(list.flatMap((s) => s.lines.map((l) => l.sku)))].slice(0, 3);
  const goesTo = (list: Stake[]) => list.flatMap((s) => s.lines.map((l) => l.site ?? ''));
  const reached = new Set(goesTo(ss));
  const linked = [{ k, skus: skusOf(ss) }];
  for (const x of st.slice(1)) {
    if (linked.length === 3 || !x.k.startsWith(`${clientId}|`) || !goesTo(x.ss).some((site) => !reached.has(site))) continue;
    for (const site of goesTo(x.ss)) reached.add(site);
    linked.push({ k: x.k, skus: skusOf(x.ss) });
  }
  const t2 = `smp-t2-${clientId}`.slice(0, 40);
  const t3 = `smp-t3-${clientId}`.slice(0, 40);
  return [
    { type: 'SUPPLIER_NODE_SET', node: { id: t2, clientId, name: 'Sample component maker (tier 2)', country, region: 'Sample region', supplies: 'Components' }, sample: true },
    { type: 'SUPPLIER_NODE_SET', node: { id: t3, clientId, name: 'Sample raw material mill (tier 3)', country, region: 'Sample region', supplies: 'Raw material' }, sample: true },
    ...linked.map((l): SupplierEvent => ({ type: 'SUPPLIER_LINK_SET', link: { clientId, from: t2, to: l.k, skus: l.skus, supplies: 'Components' }, sample: true })),
    { type: 'SUPPLIER_LINK_SET', link: { clientId, from: t3, to: t2, skus: [], supplies: 'Raw material' }, sample: true },
    { type: 'SUPPLY_DISRUPTION_SET', disruption: { id: `smp-closure-${clientId}`, kind: 'closure', supplier: t2, from: now - D, until: now + 10 * D, source: 'Sample record for practice', note: 'Plant closed after an inspection (sample)' }, sample: true },
  ];
}

/** Simulated stock behind the sample map (#1153): a count and five weeks of dispatches for the items the sample suppliers
 *  feed, at the sites that receive them and the tier 1 sites that ship them. Every other receiving site runs low, so in
 *  the risk cascade some run out before the supplier is back and some do not. Cover already on record is left alone. */
export function sampleSupplyStock(canSimulate: boolean, map: Pick<SupplyMap, 'links'>, held: Map<string, Stake[]>, positions: readonly Position[], now: number): InventoryEvent[] {
  if (!canSimulate) return [];
  const known = new Set(positions.filter((p) => p.coverD != null).map((p) => `${p.site}|${p.sku}`));
  const items = new Map<string, { site: string; sku: string; description: string; qty: number; receives: boolean }>();
  for (const l of map.links.values()) {
    if (!(l as Partial<Recorded>).sample || !isTier1(l.to)) continue;
    for (const s of held.get(l.to) ?? [])
      for (const x of s.lines) {
        if (l.skus.length && !l.skus.includes(x.sku)) continue;
        for (const [site, receives] of [[x.site, true], [tier1Site(l.to), false]] as const) {
          if (!site) continue;
          const k = `${site}|${x.sku}`;
          const cur = items.get(k);
          items.set(k, { site, sku: x.sku, description: x.description, qty: Math.max(cur?.qty ?? 0, x.qty), receives: receives || !!cur?.receives });
        }
      }
  }
  const all = [...items.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
  // sites in the order their next line is due, so the first two, one low and one covered, are always in the picture
  const due = new Map<string, number>();
  for (const l of map.links.values())
    for (const s of isTier1(l.to) ? (held.get(l.to) ?? []) : [])
      for (const x of s.lines) if (x.site && (!l.skus.length || l.skus.includes(x.sku))) due.set(x.site, Math.min(due.get(x.site) ?? Infinity, s.handover));
  const receiving = [...new Set(all.filter(([, x]) => x.receives).map(([, x]) => x.site))].sort((a, b) => (due.get(a) ?? Infinity) - (due.get(b) ?? Infinity) || (a < b ? -1 : 1));
  const counts: Extract<InventoryEvent, { type: 'STOCK_COUNTED' }>['counts'] = [];
  const moves: Extract<InventoryEvent, { type: 'STOCK_MOVED' }>['moves'] = [];
  for (const [k, x] of all) {
    if (known.has(k)) continue;
    const r = rng(parseInt(hash(`supply-stock|${k}`).slice(0, 6), 36));
    const base = Math.max(3, Math.round(x.qty / 20));
    let used = 0;
    for (let d = 0; d < 35; d++) {
      const qty = Math.max(1, Math.round(base * (0.75 + r() * 0.5)));
      if (d < 28) used += qty;
      moves.push({ site: x.site, sku: x.sku, qty, at: now - 2 * 36e5 - d * D });
    }
    const n = receiving.indexOf(x.site);
    const coverD = x.receives && n % 2 === 0 ? 4 + (n % 4) * 2 + r() * 3 : 34 + r() * 20;
    counts.push({ site: x.site, sku: x.sku, qty: Math.round((used / 28) * coverD), description: x.description });
  }
  if (!counts.length) return [];
  return [
    { type: 'STOCK_COUNTED', at: now - 36e5, counts, note: 'Sample count behind the sample supplier map (simulated)', sample: true },
    { type: 'STOCK_MOVED', kind: 'dispatch', moves, note: 'Sample dispatches behind the sample supplier map (simulated)', sample: true },
  ];
}

// ---------- rows pasted from a sheet ----------
export const SUPPLIER_ROWS_HEADER = ['Supplier', 'Country', 'Region', 'Makes', 'Supplies to', 'Items'];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'supplier';
/** Rows copied from a sheet, one per supplier: name, country, region, what it makes, who it supplies (a supplier on
 *  the map or in the same rows, or a tier 1 site by its name or code) and the items that depend on it (separated by
 *  ; or spaces; none means all). Every row is checked, loops included; any error refuses the whole paste. */
export function readSupplierRows(text: string, clientId: string, map: Pick<SupplyMap, 'nodes' | 'links'>, tier1: string[], named?: Map<string, string>): { events: SupplierEvent[]; errors: string[] } {
  const rows = text
    .split(/\r?\n/)
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => (r.includes('\t') ? r.split('\t') : r.split(',')).map((c) => c.trim()));
  if (rows.length && /^supplier/i.test(rows[0][0] ?? '')) rows.shift();
  const work = { nodes: new Map([...map.nodes].filter(([, n]) => n.clientId === clientId)), links: new Map(map.links) } as Pick<SupplyMap, 'nodes' | 'links'>;
  const byName = new Map([...work.nodes.values()].map((n) => [norm(n.name), n.id]));
  const errors: string[] = [];
  const events: SupplierEvent[] = [];
  const ids = new Set(map.nodes.keys());
  // first every supplier, so a row may supply one further down the paste
  rows.forEach(([name = '', country = '', region = '', supplies = ''], i) => {
    const id = byName.get(norm(name)) ?? (() => {
      let x = slug(name),
        n = 2;
      while (ids.has(x)) x = `${slug(name).slice(0, 28)}-${n++}`;
      ids.add(x);
      return x;
    })();
    const node: SubSupplier = { id, clientId, name, country: country.toUpperCase(), ...(region ? { region } : {}), ...(supplies ? { supplies } : {}) };
    const e = nodeErrors(node);
    if (e.length) return errors.push(`Row ${i + 1}: ${e.join(' ')}`);
    byName.set(norm(name), id);
    work.nodes.set(id, { ...node, at: 0, by: '', sample: false });
    events.push({ type: 'SUPPLIER_NODE_SET', node });
  });
  const site = (s: string) => tier1.find((k) => [tier1Site(k), LOC[tier1Site(k)]?.name, LOC[tier1Site(k)]?.code, named?.get(k)].some((v) => v && norm(v) === norm(s)));
  rows.forEach(([name = '', , , supplies = '', to = '', items = ''], i) => {
    if (!to) return;
    const from = byName.get(norm(name));
    if (!from) return;
    const target = byName.get(norm(to)) ?? site(to);
    if (!target) return errors.push(`Row ${i + 1}: “${to}” is neither a supplier on the map nor one of this client’s tier 1 sites.`);
    const link: SupplyLink = { clientId, from, to: target, skus: items.split(/[;\s]+/).filter(Boolean), ...(supplies ? { supplies } : {}) };
    const e = linkErrors(work, link);
    if (e.length) return errors.push(`Row ${i + 1}: ${e.join(' ')}`);
    work.links.set(linkId(link), { ...link, at: 0, by: '', sample: false });
    events.push({ type: 'SUPPLIER_LINK_SET', link });
  });
  if (!rows.length) errors.push('Nothing to read: paste rows with a supplier, country, region, what it makes, who it supplies and the items.');
  return errors.length ? { events: [], errors } : { events, errors };
}
