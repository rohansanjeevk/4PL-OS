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
import type { KernelEvent, ShipmentState, Severity } from './types';
import type { OrderState } from './orders';
import type { InventoryEvent, Position } from './inventory';
import type { RuleHit } from './rules';
import { linesOf, type PlanLine } from './stock';
import { LOC } from './ref';
import { hash, rng } from './ids';
import type { FamilyId } from './eventfamily';

const D = 864e5;
export const RECOVERY_D = 14;
export const LOW_COVER_D = 14; // the same line as MIN_COVER_D in inventory.ts
export const SUPPLY_RULE = 'SUPPLIER_RISK';

export type SupplyKind = 'strike' | 'fire' | 'closure' | 'flood' | 'sanctions' | 'weather' | 'other';
export const SUPPLY_KIND_LABEL: Record<SupplyKind, string> = { strike: 'Strike', fire: 'Fire', closure: 'Closure', flood: 'Flood', sanctions: 'Sanctions', weather: 'Weather', other: 'Disruption' };
export interface SubSupplier {
  id: string; // never contains '|', which marks a tier 1 key
  clientId: string;
  name: string;
  country: string; // ISO two letters
  region?: string; // state, province or area, as people write it
  supplies?: string; // what it makes
}
export interface SupplyLink {
  clientId: string;
  from: string; // a sub-tier supplier id
  to: string; // a sub-tier supplier id, or a tier 1 key `client|origin`
  skus: string[]; // the client's items that depend on this link; empty means all
  supplies?: string;
}
export interface SupplyDisruption {
  id: string;
  kind: SupplyKind;
  /** a sub-tier supplier id or a tier 1 key; or else a country (and a region) */
  supplier?: string;
  country?: string;
  region?: string;
  clientId?: string; // limits a country or region to one client's map
  from: number;
  until?: number; // last day; open-ended when absent
  source: string;
  note?: string;
}
export type SupplierEvent =
  | { type: 'SUPPLIER_NODE_SET'; node: SubSupplier; removed?: boolean; sample?: boolean }
  | { type: 'SUPPLIER_LINK_SET'; link: SupplyLink; removed?: boolean; sample?: boolean }
  | { type: 'SUPPLY_DISRUPTION_SET'; disruption: SupplyDisruption; removed?: boolean; sample?: boolean };

/** Security-pack family of each SupplierEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const SUPPLIER_EVENT_FAMILY: Record<SupplierEvent['type'], FamilyId> = {
  SUPPLIER_NODE_SET: 'reference',
  SUPPLIER_LINK_SET: 'reference',
  SUPPLY_DISRUPTION_SET: 'reference',
};

/** A weather warning for an area (#418), passed in by whoever holds them. */
export interface AreaWarning {
  id: string;
  label: string;
  country: string;
  region?: string;
  from: number;
  until?: number;
}

export interface Recorded {
  at: number;
  by: string;
  sample: boolean;
}
export interface SupplyMap {
  nodes: Map<string, SubSupplier & Recorded>;
  links: Map<string, SupplyLink & Recorded>;
  disruptions: Map<string, SupplyDisruption & Recorded>;
  /** links ignored because they would have made a loop */
  loops: number;
  hasSample: boolean;
}

export const isTier1 = (ref: string) => ref.includes('|');
export const tier1Key = (clientId: string, origin: string) => `${clientId}|${origin}`;
export const tier1Site = (key: string) => key.slice(key.indexOf('|') + 1);
export const linkId = (l: { clientId: string; from: string; to: string }) => `${l.clientId}:${l.from}>${l.to}`;
const clean = (s: unknown, n: number) => (typeof s === 'string' ? s.trim().slice(0, n) : '');
const norm = (s?: string) => (s ?? '').trim().toLowerCase();
const KINDS = Object.keys(SUPPLY_KIND_LABEL) as SupplyKind[];

// ---------- checks, used when writing and again when projecting ----------
export function nodeErrors(n: SubSupplier): string[] {
  const e: string[] = [];
  if (!n || typeof n !== 'object') return ['No supplier given.'];
  if (typeof n.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(n.id)) e.push('The supplier needs an id of letters, numbers, - or _.');
  if (!clean(n.clientId, 40)) e.push('Choose the client whose supplier this is.');
  if (!clean(n.name, 120)) e.push('Give the supplier a name.');
  if (typeof n.country !== 'string' || !/^[A-Za-z]{2}$/.test(n.country.trim())) e.push('Give the country as two letters, such as IN or CN.');
  return e;
}
/** Is `target` reachable from `start` going down the links? */
function reaches(links: Iterable<SupplyLink>, start: string, target: string): boolean {
  const down = new Map<string, string[]>();
  for (const l of links) down.set(l.from, [...(down.get(l.from) ?? []), l.to]);
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length) {
    const x = stack.pop()!;
    if (x === target) return true;
    if (seen.has(x)) continue;
    seen.add(x);
    stack.push(...(down.get(x) ?? []));
  }
  return false;
}
export function linkErrors(map: Pick<SupplyMap, 'nodes' | 'links'>, l: SupplyLink): string[] {
  const e: string[] = [];
  if (!l || typeof l !== 'object') return ['No link given.'];
  const from = map.nodes.get(l.from);
  if (!from || from.clientId !== l.clientId) e.push('The supplying side must be a sub-tier supplier on this client’s map.');
  if (isTier1(l.to)) {
    if (l.to.slice(0, l.to.indexOf('|')) !== l.clientId || !tier1Site(l.to)) e.push('The tier 1 supplier must be one of this client’s.');
  } else {
    const to = map.nodes.get(l.to);
    if (!to || to.clientId !== l.clientId) e.push('The supplied side must be a supplier on this client’s map.');
  }
  if (!Array.isArray(l.skus) || l.skus.some((s) => typeof s !== 'string' || !s.trim())) e.push('Items must be item codes.');
  if (l.from === l.to) e.push('A supplier cannot supply itself.');
  else if (!e.length && reaches([...map.links.values()].filter((x) => x.clientId === l.clientId && linkId(x) !== linkId(l)), l.to, l.from))
    e.push(`This link would make a loop: ${map.nodes.get(l.to)?.name ?? l.to} already supplies ${from?.name ?? l.from}, directly or further down.`);
  return e;
}
export function disruptionErrors(map: Pick<SupplyMap, 'nodes'>, d: SupplyDisruption): string[] {
  const e: string[] = [];
  if (!d || typeof d !== 'object') return ['No disruption given.'];
  if (!clean(d.id, 60)) e.push('The disruption needs an id.');
  if (!KINDS.includes(d.kind)) e.push('Choose what happened.');
  if (!Number.isFinite(d.from) || d.from <= 0) e.push('Give the date it starts.');
  if (d.until != null && (!Number.isFinite(d.until) || d.until < d.from)) e.push('The last day cannot be before the first.');
  if (!clean(d.source, 200)) e.push('Say where this comes from (a news report, the supplier, a client call).');
  if (d.supplier) {
    if (!isTier1(d.supplier) && !map.nodes.has(d.supplier)) e.push('That supplier is not on the map.');
  } else if (typeof d.country !== 'string' || !/^[A-Za-z]{2}$/.test(d.country.trim())) e.push('Choose a supplier, or give a country (and a region).');
  return e;
}

// ---------- the projection ----------
type Ev<T extends SupplierEvent['type']> = Extract<KernelEvent, { type: T }>;
// Events written in the same millisecond (the sample map, a pasted sheet) sort by id, which is a hash, so a link could
// come before the supplier it names, or a closure before its supplier, and be dropped. Within one millisecond,
// suppliers come first, then links, then disruptions; otherwise the log's order stands.
const SUPPLY_RANK: Record<string, number> = { SUPPLIER_NODE_SET: 0, SUPPLIER_LINK_SET: 1, SUPPLY_DISRUPTION_SET: 2 };
export function projectSupply(events: KernelEvent[]): SupplyMap {
  const m: SupplyMap = { nodes: new Map(), links: new Map(), disruptions: new Map(), loops: 0, hasSample: false };
  const own = events
    .map((e, i) => ({ e, i, r: SUPPLY_RANK[e.type] }))
    .filter((x) => x.r != null)
    .sort((a, b) => a.e.recordedAt - b.e.recordedAt || a.r - b.r || a.i - b.i)
    .map((x) => x.e);
  for (const raw of own) {
    if (raw.type === 'SUPPLIER_NODE_SET') {
      const e = raw as Ev<'SUPPLIER_NODE_SET'>;
      if (!e.node || typeof e.node.id !== 'string') continue;
      if (e.removed) {
        m.nodes.delete(e.node.id);
        for (const [k, l] of m.links) if (l.from === e.node.id || l.to === e.node.id) m.links.delete(k);
        continue;
      }
      if (nodeErrors(e.node).length) continue;
      const old = m.nodes.get(e.node.id);
      if (old && old.clientId !== e.node.clientId) continue; // a supplier stays on the map it was entered on
      const n = e.node;
      m.nodes.set(n.id, { id: n.id, clientId: n.clientId.trim(), name: clean(n.name, 120), country: n.country.trim().toUpperCase(), ...(clean(n.region, 80) ? { region: clean(n.region, 80) } : {}), ...(clean(n.supplies, 200) ? { supplies: clean(n.supplies, 200) } : {}), at: e.recordedAt, by: e.actor, sample: !!e.sample });
      if (e.sample) m.hasSample = true;
    } else if (raw.type === 'SUPPLIER_LINK_SET') {
      const e = raw as Ev<'SUPPLIER_LINK_SET'>;
      if (!e.link) continue;
      const id = linkId(e.link);
      if (e.removed) {
        m.links.delete(id);
        continue;
      }
      const errs = linkErrors(m, e.link);
      if (errs.length) {
        if (errs.some((x) => x.startsWith('This link would make a loop'))) m.loops++;
        continue;
      }
      const skus = [...new Set(e.link.skus.map((s) => s.trim()))];
      m.links.set(id, { clientId: e.link.clientId, from: e.link.from, to: e.link.to, skus, ...(clean(e.link.supplies, 200) ? { supplies: clean(e.link.supplies, 200) } : {}), at: e.recordedAt, by: e.actor, sample: !!e.sample });
      if (e.sample) m.hasSample = true;
    } else if (raw.type === 'SUPPLY_DISRUPTION_SET') {
      const e = raw as Ev<'SUPPLY_DISRUPTION_SET'>;
      if (!e.disruption || typeof e.disruption.id !== 'string') continue;
      if (e.removed) {
        m.disruptions.delete(e.disruption.id);
        continue;
      }
      if (disruptionErrors(m, e.disruption).length) continue;
      const d = e.disruption;
      m.disruptions.set(d.id, {
        id: d.id,
        kind: d.kind,
        ...(d.supplier ? { supplier: d.supplier } : { country: d.country!.trim().toUpperCase(), ...(clean(d.region, 80) ? { region: clean(d.region, 80) } : {}) }),
        ...(d.clientId ? { clientId: d.clientId } : {}),
        from: d.from,
        ...(d.until != null ? { until: d.until } : {}),
        source: clean(d.source, 200),
        ...(clean(d.note, 500) ? { note: clean(d.note, 500) } : {}),
        at: e.recordedAt,
        by: e.actor,
        sample: !!e.sample,
      });
      if (e.sample) m.hasSample = true;
    }
  }
  return m;
}

// ---------- the walk ----------
export interface Reach {
  tier1: string;
  /** the shortest chain of suppliers from the start to the tier 1 key, both included */
  path: string[];
  /** the client's items that depend on the start through this tier 1; null means all of them */
  skus: Set<string> | null;
}
/** From one supplier down the links to every tier 1 site it reaches, with the items that depend on it. */
export function walkDown(map: Pick<SupplyMap, 'links'>, start: string): Reach[] {
  if (isTier1(start)) return [{ tier1: start, path: [start], skus: null }];
  const down = new Map<string, SupplyLink[]>();
  for (const l of map.links.values()) down.set(l.from, [...(down.get(l.from) ?? []), l]);
  const out = new Map<string, Reach>();
  const go = (at: string, path: string[], skus: Set<string> | null) => {
    for (const l of down.get(at) ?? []) {
      if (path.includes(l.to)) continue; // a guard: loops are refused before they reach the map
      let next = skus;
      if (l.skus.length) next = skus ? new Set(l.skus.filter((s) => skus.has(s))) : new Set(l.skus);
      if (next && !next.size) continue;
      const p = [...path, l.to];
      if (isTier1(l.to)) {
        const r = out.get(l.to);
        if (!r) out.set(l.to, { tier1: l.to, path: p, skus: next });
        else {
          if (p.length < r.path.length) r.path = p;
          r.skus = r.skus && next ? new Set([...r.skus, ...next]) : null;
        }
      } else go(l.to, p, next);
    }
  };
  go(start, [start], null);
  return [...out.values()];
}
/** How far up the chain a supplier sits: 1 for a tier 1 site, 2 for its suppliers, and so on (the shortest way down). */
export function tierOf(map: Pick<SupplyMap, 'links'>, ref: string): number | undefined {
  const r = walkDown(map, ref);
  return r.length ? Math.min(...r.map((x) => x.path.length)) : undefined;
}

export interface Stake {
  kind: 'shipment' | 'order';
  id: string;
  ref: string;
  clientId: string;
  origin: string;
  handover: number; // planned hand-over at origin
  lines: PlanLine[];
}
/** What has not left its supplier yet, by tier 1 key: shipments not yet picked up, and open orders not yet on a shipment. */
export function stakes(ships: Iterable<ShipmentState>, orders: Iterable<OrderState>, byShip?: Map<string, OrderState[]>): Map<string, Stake[]> {
  const m = new Map<string, Stake[]>();
  const add = (s: Stake) => {
    if (!s.lines.length) return;
    const k = tier1Key(s.clientId, s.origin);
    m.set(k, [...(m.get(k) ?? []), s]);
  };
  for (const s of ships) {
    if (s.actualDelivery) continue;
    const first = s.legs[0]?.milestones[0];
    if (!first || first.act != null) continue;
    add({ kind: 'shipment', id: s.id, ref: s.plan.ref, clientId: s.plan.clientId, origin: s.plan.origin, handover: first.plannedAt, lines: linesOf(s, byShip).map((l) => ({ ...l, site: l.site ?? s.plan.destination })) });
  }
  for (const o of orders) {
    if (o.shipmentId || o.status === 'Cancelled' || o.status === 'Delivered') continue;
    add({ kind: 'order', id: o.id, ref: o.ref, clientId: o.clientId, origin: o.origin, handover: o.readyAt, lines: o.lines.map((l) => ({ sku: l.sku, description: l.description, qty: l.qty, needBy: o.requiredAt, site: o.destination, po: o.ref })) });
  }
  return m;
}

export interface LineAtRisk {
  disruption: string;
  clientId: string;
  tier1: string;
  /** suppliers from the one disrupted down to the tier 1 key */
  path: string[];
  kind: 'shipment' | 'order';
  id: string; // shipment or order id
  ref: string;
  handover: number;
  sku: string;
  description: string;
  qty: number;
  po?: string;
  needBy: number;
  site: string; // receiving site
  /** days of cover from stock at the receiving site, with its range (inventory.ts); absent when no rate is on record */
  coverD?: number;
  coverLoD?: number;
  coverHiD?: number;
  onHand?: number;
  /** under LOW_COVER_D days of cover from stock, or none on record */
  low: boolean;
}
export interface DisruptionRisk {
  d: SupplyDisruption & Partial<Recorded>;
  /** the suppliers it touches */
  hit: string[];
  tier1: Reach[];
  lines: LineAtRisk[];
  clients: string[];
}
export interface SupplyRisk {
  risks: DisruptionRisk[];
  lines: LineAtRisk[];
}
export const activeDisruption = (d: { until?: number }, now: number) => d.until == null || d.until + D > now;
/** The disruptions still running or still to come, with any weather warnings for an area counted as disruptions. */
export function activeDisruptions(map: SupplyMap, now: number, warnings: AreaWarning[] = []): (SupplyDisruption & Partial<Recorded>)[] {
  return [
    ...[...map.disruptions.values()].filter((d) => activeDisruption(d, now)),
    ...warnings.filter((w) => w?.country && activeDisruption(w, now)).map((w) => ({ id: `weather:${w.id}`, kind: 'weather' as const, country: w.country.toUpperCase(), ...(w.region ? { region: w.region } : {}), from: w.from, ...(w.until != null ? { until: w.until } : {}), source: w.label })),
  ];
}
const clientOf = (map: SupplyMap, ref: string) => (isTier1(ref) ? ref.slice(0, ref.indexOf('|')) : map.nodes.get(ref)?.clientId);
/** The suppliers a disruption touches: the one named, or every one in its country (and region). */
export function touched(map: SupplyMap, d: SupplyDisruption, tier1Keys: Iterable<string>): string[] {
  if (d.supplier) return clientOf(map, d.supplier) ? [d.supplier] : [];
  const out: string[] = [];
  for (const n of map.nodes.values()) if ((!d.clientId || n.clientId === d.clientId) && n.country === d.country && (!d.region || norm(n.region) === norm(d.region))) out.push(n.id);
  // a tier 1 site has a country but no region on record, so only a disruption across a whole country reaches it
  if (!d.region) for (const k of tier1Keys) if ((!d.clientId || clientOf(map, k) === d.clientId) && LOC[tier1Site(k)]?.country === d.country) out.push(k);
  return out;
}
export function supplyRisk(map: SupplyMap, ships: Iterable<ShipmentState>, orders: Iterable<OrderState>, now: number, opts: { byShip?: Map<string, OrderState[]>; positions?: readonly Position[]; warnings?: AreaWarning[] } = {}): SupplyRisk {
  const ds = activeDisruptions(map, now, opts.warnings);
  if (!ds.length) return { risks: [], lines: [] };
  const st = stakes(ships, orders, opts.byShip);
  const pos = new Map((opts.positions ?? []).map((p) => [`${p.site}|${p.sku}`, p]));
  const risks: DisruptionRisk[] = [];
  for (const d of ds) {
    const hit = touched(map, d, st.keys());
    const reach = new Map<string, Reach>();
    for (const h of hit)
      for (const r of walkDown(map, h)) {
        const o = reach.get(r.tier1);
        if (!o) reach.set(r.tier1, { ...r, skus: r.skus && new Set(r.skus) });
        else {
          if (r.path.length < o.path.length) o.path = r.path;
          o.skus = o.skus && r.skus ? new Set([...o.skus, ...r.skus]) : null;
        }
      }
    const lines: LineAtRisk[] = [];
    for (const r of reach.values())
      for (const s of st.get(r.tier1) ?? []) {
        if (s.handover < d.from || (d.until != null && s.handover > d.until + D + RECOVERY_D * D)) continue;
        for (const l of s.lines) {
          if (r.skus && !r.skus.has(l.sku)) continue;
          const site = l.site ?? '';
          const p = pos.get(`${site}|${l.sku}`);
          lines.push({
            disruption: d.id,
            clientId: s.clientId,
            tier1: r.tier1,
            path: r.path,
            kind: s.kind,
            id: s.id,
            ref: s.ref,
            handover: s.handover,
            sku: l.sku,
            description: l.description,
            qty: l.qty,
            ...(l.po ? { po: l.po } : {}),
            needBy: l.needBy,
            site,
            ...(p?.coverD != null ? { coverD: p.coverD, coverLoD: p.coverLoD, coverHiD: p.coverHiD } : {}),
            ...(p ? { onHand: p.onHand } : {}),
            low: p?.coverD == null || p.coverD < LOW_COVER_D,
          });
        }
      }
    lines.sort((a, b) => a.needBy - b.needBy);
    risks.push({ d, hit, tier1: [...reach.values()], lines, clients: [...new Set(lines.map((l) => l.clientId))] });
  }
  return { risks, lines: risks.flatMap((r) => r.lines) };
}

/** A supplier's name: a sub-tier supplier's own, a tier 1 site's from `named` (the Partners tab) or its site. */
export function supplierName(map: Pick<SupplyMap, 'nodes'>, ref: string, named?: Map<string, string>): string {
  if (isTier1(ref)) return named?.get(ref) ?? LOC[tier1Site(ref)]?.name ?? tier1Site(ref);
  return map.nodes.get(ref)?.name ?? ref;
}
const days = (v: number) => `${v < 10 ? v.toFixed(1) : Math.round(v)} d`;
/** One exception per shipment with a line at risk. */
export function supplierHits(map: SupplyMap, risk: SupplyRisk, now: number, named?: Map<string, string>): { shipmentId: string; rule: string; hit: RuleHit }[] {
  const by = new Map<string, LineAtRisk[]>();
  for (const l of risk.lines) if (l.kind === 'shipment') by.set(l.id, [...(by.get(l.id) ?? []), l]);
  const dOf = new Map(risk.risks.map((r) => [r.d.id, r.d]));
  const out: { shipmentId: string; rule: string; hit: RuleHit }[] = [];
  for (const [sid, ls] of by) {
    const first = ls[0];
    const d = dOf.get(first.disruption)!;
    const name = (r: string) => supplierName(map, r, named);
    const chain = first.path.map(name).join(' → ');
    const items = [...new Map(ls.map((l) => [`${l.po ?? ''}|${l.sku}`, l])).values()];
    const cover = items.map((l) => `${l.sku} ×${l.qty}${l.po ? ` (PO ${l.po})` : ''}: ${l.coverD != null ? `${days(l.coverD)} of cover from stock at ${LOC[l.site]?.name ?? l.site}` : `no stock rate on record at ${LOC[l.site]?.name ?? l.site}`}`);
    const severity: Severity = ls.some((l) => l.low) ? 'high' : 'medium';
    const where = d.supplier ? name(d.supplier) : `${d.region ? `${d.region}, ` : ''}${d.country}`;
    out.push({
      shipmentId: sid,
      rule: SUPPLY_RULE,
      hit: {
        legSeq: 0,
        openedAt: Math.min(now, Math.max(d.from, d.at ?? d.from)),
        severity,
        title: `${SUPPLY_KIND_LABEL[d.kind]} at ${where} puts ${items.length} order line${items.length === 1 ? '' : 's'} at risk`.slice(0, 90),
        detail: `${chain}. ${cover.join('; ')}. Source: ${d.source}.`.slice(0, 600),
      },
    });
  }
  return out;
}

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
