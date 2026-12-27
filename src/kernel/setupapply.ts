// What one approval of a new client's setup writes (#1384). It uses the records that exist today (clients, carriers,
// places, lanes, rate cards, the client's agreement, handling instructions), so each can be corrected later on its own
// screen. A value that is still a question is never written: it is listed in `left`, and so is what hangs on it.
import { cleanTerms, type ClientTerms, type TermKey } from './clientcontract';
import { termLabel, termsFrom } from './clientcontractread';
import type { RateCard, RateCharge } from './audit';
import { hash } from './ids';
import type { Instruction } from './instructions';
import type { Lane } from './lanes';
import { fold } from './places';
import { CLIENTS, LOC, PARTY, type Client, type Location, type Party } from './ref';
import type { ClientRate } from './billing';
import { carrierOf, chargeOf, placeKey, sameName, settled, type Crew, type Item, type MoveMode, type SectionId } from './setupcrew';
import { refId } from './work';

export interface SetupPlan {
  /** absent while the client's name is a question: then nothing can be written */
  client?: Client;
  /** the client is already on record and is not written again */
  clientHere: boolean;
  parties: Party[];
  locations: Location[];
  lanes: Lane[];
  cards: RateCard[];
  /** what the client is billed: the carrier's price with a percentage on top, an amount for each shipment, or both */
  clientRates: ClientRate[];
  contract?: { terms: ClientTerms; evidence: Record<string, string> };
  instructions: Instruction[];
  /** what is not written, and why */
  left: { section: SectionId; label: string; why: string }[];
  /** the record a name in the files stands for, once it is settled; the first orders are run with it (firstorders.ts) */
  ids: { place: (text: string, mode?: MoveMode) => string | undefined; party: (carrier: string) => string | undefined };
}
/** The sections a person approves one by one. The questions about the files have no record of their own. */
export const APPROVED: SectionId[] = ['client', 'sites', 'carriers', 'lanes', 'rates', 'service', 'deadlines', 'handling', 'billing'];
const ASKED = 'still a question';

export function planSetup(c: Crew, sections: Set<SectionId>, ctx: { now: number; versions: { get: (id: string) => { version: number } | undefined }; /** used while the client's name is a question, to see what else would stop; such a plan is never written */ standIn?: string }): SetupPlan {
  const plan: SetupPlan = { clientHere: false, parties: [], locations: [], lanes: [], cards: [], clientRates: [], instructions: [], left: [], ids: { place: () => undefined, party: () => undefined } };
  const leave = (i: Pick<Item, 'section' | 'label'>, why: string) => void plan.left.push({ section: i.section, label: i.label, why });
  const inSection = (s: SectionId) => (sections.has(s) ? c.items.filter((i) => i.section === s) : []);

  // ---- the client: everything else hangs on it
  const named = c.items.find((i) => i.id === 'client:name');
  const name = settled(named)?.value ?? ctx.standIn;
  if (!name || !sections.has('client')) {
    plan.left.push({ section: 'client', label: 'Name', why: name ? 'the client section is not approved' : named ? ASKED : 'no file gives it' });
    return plan;
  }
  const here = CLIENTS.find((x) => sameName(x.name, String(name)) === 'same');
  const words = String(name).split(/\s+/);
  plan.clientHere = !!here;
  plan.client = here ?? { id: refId(String(name), (x) => CLIENTS.some((y) => y.id === x)), name: String(name), short: (words.length > 2 ? words.slice(0, 2).join(' ') : words[0]).slice(0, 18), sla: 'standard' };

  // ---- places and sites: written once, whoever needs them
  const placed = new Map<string, string>();
  const taken = new Set<string>();
  const put = (key: string): string | undefined => {
    if (placed.has(key)) return placed.get(key);
    const i = c.items.find((x) => x.id === key);
    const o = settled(i);
    const pick = o && c.places.get(`${key.replace(/^place:/, '')}|${o.id}`);
    if (!pick) return undefined;
    if ('use' in pick) {
      placed.set(key, pick.use);
      return pick.use;
    }
    const add = pick.add as Location;
    // "PEN" on one sheet and "Penang" on another are one airport
    const twin = (add.kind === 'airport' || add.kind === 'port') && add.code ? plan.locations.find((l) => l.kind === add.kind && l.code === add.code && Math.abs(l.lat - add.lat) < 0.01 && Math.abs(l.lon - add.lon) < 0.01) : undefined;
    if (twin) {
      placed.set(key, twin.id);
      return twin.id;
    }
    let id = add.id;
    for (let n = 2; LOC[id] || taken.has(id); n++) id = `${add.id.slice(0, 20)}-${n}`;
    taken.add(id);
    plan.locations.push({ ...add, id });
    placed.set(key, id);
    return id;
  };
  const placeId = (text: string, mode?: MoveMode) => put(`place:${placeKey(text, mode)}`);
  for (const i of inSection('sites')) {
    if (i.id.startsWith('site:') && !put(i.id)) leave(i, i.ask && !settled(i) ? ASKED : 'it could not be placed');
    if (i.id.startsWith('place:') && !settled(i)) leave(i, ASKED);
  }

  // ---- carriers
  const parties = new Map<string, string>();
  const party = (carrier: string): string | undefined => {
    const k = carrierOf(c, carrier);
    if (parties.has(k)) return parties.get(k);
    const i = c.items.find((x) => x.id === `carrier:${k}`);
    const o = settled(i);
    if (!o) return undefined;
    if (o.id.startsWith('use:')) {
      parties.set(k, String(o.value));
      return String(o.value);
    }
    const id = refId(String(o.value), (x) => !!PARTY[x] || plan.parties.some((p) => p.id === x));
    plan.parties.push({ id, name: String(o.value), kind: o.id.slice(4) as MoveMode, code: id, feed: 'Manual / email' });
    parties.set(k, id);
    return id;
  };
  for (const i of inSection('carriers')) {
    if (i.id.startsWith('carrier:')) party(i.label);
    if (!settled(i)) leave(i, ASKED);
  }

  plan.ids = { place: placeId, party };

  // ---- lanes
  for (const i of inSection('lanes')) {
    const o = settled(i);
    const [from, to, mode] = i.id.slice(5).split('|') as [string, string, MoveMode];
    const [a, b] = [placeId(from, mode), placeId(to, mode)];
    if (!o || !a || !b) {
      leave(i, !o ? ASKED : 'one of its ends is still a question');
      continue;
    }
    const id = `${a.slice(0, 9)}-${b.slice(0, 9)}-${mode[0].toUpperCase()}`.replace(/[^A-Z0-9_-]/g, '');
    if (plan.lanes.some((l) => l.id === id)) continue;
    plan.lanes.push({ id, label: `${i.label}, ${mode === 'ocean' ? 'sea' : mode}`.slice(0, 60), legs: [{ mode, from: a, to: b, transitH: Number(o.value), ...(mode !== 'road' && country(a, plan) !== country(b, plan) ? { customs: true } : {}) }], clients: [plan.client.id] });
  }

  // ---- rates, one card per carrier and lane, one version per period
  const cards = new Map<string, { items: { data: import('./setupcrew').RateData; src: string; file: string }[]; partyId: string; from: string; to: string; mode: MoveMode; key: string }>();
  for (const i of inSection('rates')) {
    // a price that has run out still holds for the days it was good for; the question about a newer one stays open
    const o = settled(i) ?? (i.sure ? i.options[0] : undefined);
    if (!i.id.startsWith('rate:')) {
      if (!o) leave(i, ASKED);
      continue;
    }
    const data = o && c.rates.get(`${i.id}|${o.id}`);
    if (!data) {
      leave(i, ASKED);
      continue;
    }
    const partyId = party(data.carrier);
    const [from, to] = data.mode ? [placeId(data.from, data.mode), placeId(data.to, data.mode)] : [];
    if (!partyId || !data.mode || !from || !to) {
      leave(i, !partyId || !data.mode ? 'its carrier is still a question' : 'one of its places is still a question');
      continue;
    }
    const id = `rc:${partyId}:${from}:${to}`;
    const card = cards.get(id) ?? { items: [], partyId, from, to, mode: data.mode, key: carrierOf(c, data.carrier) };
    card.items.push({ data, src: o!.src.find((s) => s.by === 'rules')?.passage ?? '', file: o!.src[0]?.file ?? '' });
    cards.set(id, card);
  }
  for (const [id, x] of cards) {
    const periods = new Map<string, typeof x.items>();
    for (const r of x.items) {
      const k = `${r.data.validFrom}|${r.data.validTo}|${r.data.ccy}|${r.data.basis}`;
      periods.set(k, [...(periods.get(k) ?? []), r]);
    }
    let version = ctx.versions.get(id)?.version ?? 0;
    for (const list of [...periods.values()].sort((a, b) => a[0].data.validFrom - b[0].data.validFrom)) {
      const first = list[0].data;
      plan.cards.push({
        id,
        version: ++version,
        partyId: x.partyId,
        from: x.from,
        to: x.to,
        mode: x.mode,
        ccy: first.ccy,
        basis: first.basis,
        base: Object.fromEntries(list.map((r) => [r.data.equipment, r.data.amount])),
        ...extrasOf(c, x.key, x.mode, x.from, x.to),
        validFrom: first.validFrom,
        validTo: first.validTo,
        source: `Client setup: ${[...new Set(list.map((r) => r.file))].join(', ')}`,
        ...(plan.client ? { clientId: plan.client.id } : {}), // the client's own rates, never offered on another client's loads (#1499)
        passages: list.filter((r) => r.src).map((r) => ({ code: 'BASE' as const, text: r.src.slice(0, 1000) })).slice(0, 1),
      });
    }
  }

  // ---- the agreement: service levels, deadlines and billing terms are one record
  const read = (['service', 'deadlines', 'billing'] as const).flatMap((s) => inSection(s)).filter((i) => i.id.startsWith('term:'));
  const terms = read.flatMap((i) => {
    const o = settled(i);
    if (!o) {
      leave(i, ASKED);
      return [];
    }
    const key = i.id.slice(5) as TermKey;
    const src = o.src[0];
    return [{ key, value: o.value, label: termLabel(key, o.value), evidence: src?.passage ? src.passage : 'Entered by the person who approved the setup', at: 0 }];
  });
  if (terms.length) {
    const t = termsFrom(terms);
    plan.contract = { terms: cleanTerms(t.terms), evidence: t.evidence };
  }

  // ---- what the client is billed. A fixed amount alone still bills the carrier's price on, unless the files say otherwise
  if (sections.has('billing')) {
    const c1 = chargeOf(c);
    for (const i of 'waits' in c1 ? c1.waits : []) leave(i, ASKED);
    if ('charge' in c1) {
      const start = c.items.find((i) => i.id === 'term:startAt');
      const from = Number(settled(start)?.value);
      const one = { clientId: plan.client.id, mode: 'any' as const, validFrom: Number.isFinite(from) && start ? from : 0 };
      const { pct, fee, ccy, passOn } = c1.charge;
      if (passOn) plan.clientRates.push({ ...one, id: `CR-${plan.client.id}-1`, basis: 'markup', value: pct ?? 0, ccy: 'INR' });
      if (fee != null) plan.clientRates.push({ ...one, id: `CR-${plan.client.id}-2`, basis: 'perShipment', value: fee, ccy: ccy ?? 'INR' });
    }
  }

  // ---- handling
  for (const i of inSection('handling')) {
    const o = settled(i);
    if (!o) {
      leave(i, ASKED);
      continue;
    }
    // the site it names, if that site is on record or being written; otherwise the instruction is for every shipment
    const site = i.at ? (put(`site:${fold(i.at)}`) ?? (['road', 'ocean', 'air'] as const).map((m) => placeId(i.at!, m)).find(Boolean)) : undefined;
    plan.instructions.push({ id: `HI${hash(`${plan.client.id}|${i.id}`).slice(0, 8).toUpperCase()}`, scope: site ? 'site' : 'client', value: site ?? plan.client.id, step: i.step ?? 'PICKED_UP', text: o.text.slice(0, 240), from: ctx.now });
  }
  return plan;
}
const country = (id: string, p: SetupPlan) => LOC[id]?.country ?? p.locations.find((l) => l.id === id)?.country;
/** The surcharges and free time of a carrier's contract that its mode takes, as contract.ts puts them on a card. */
function extrasOf(c: Crew, key: string, mode: MoveMode, from: string, to: string): Pick<RateCard, 'charges' | 'demurrage' | 'detention' | 'storage' | 'containerTerms'> {
  const terms = c.items.flatMap((i) => {
    const o = i.id.startsWith(`extra:${key}:`) ? settled(i) : undefined;
    const x = o && c.extras.get(`${i.id}|${o.id}`);
    return x ? [x.term] : [];
  });
  const charges = terms.filter((t) => t.kind === 'charge' && t.code && t.amount != null && t.ccy && t.per && (mode === 'ocean' ? t.per !== 'kg' : mode === 'air' ? t.per !== 'container' : t.per === 'shipment')).map((t): RateCharge => ({ code: t.code!, amount: t.amount!, ccy: t.ccy!, per: t.per! }));
  const flat = (kind: 'demurrage' | 'detention') => terms.find((t) => !t.schedule && t.kind === kind && t.ccy);
  const [dem, det] = [flat('demurrage'), flat('detention')];
  const sto = terms.find((t) => t.kind === 'storage' && t.ccy);
  const timed = terms.filter((t) => t.schedule && t.schedule.port === (t.schedule.direction === 'import' ? to : from)).map((t) => t.schedule!);
  return {
    charges,
    ...(mode === 'ocean' && dem ? { demurrage: { freeDays: dem.freeDays!, perDay: dem.perDay!, ccy: dem.ccy! } } : {}),
    ...(mode === 'ocean' && det ? { detention: { freeDays: det.freeDays!, perDay: det.perDay!, ccy: det.ccy! } } : {}),
    ...(mode === 'air' && sto ? { storage: { freeHours: sto.freeHours!, perKgDay: sto.perDay!, ccy: sto.ccy! } } : {}),
    ...(mode === 'ocean' && timed.length ? { containerTerms: timed } : {}),
  };
}
/** What an approval would write, one line a section, for the button's side. */
export const planText = (p: SetupPlan): string[] =>
  [
    p.client && !p.clientHere ? `client ${p.client.name}` : '',
    p.locations.length ? `${p.locations.length} place${p.locations.length === 1 ? '' : 's'}` : '',
    p.parties.length ? `${p.parties.length} carrier${p.parties.length === 1 ? '' : 's'}` : '',
    p.clientRates.length ? 'what the client is billed' : '',
    p.lanes.length ? `${p.lanes.length} lane${p.lanes.length === 1 ? '' : 's'}` : '',
    p.cards.length ? `${p.cards.length} rate card${p.cards.length === 1 ? '' : 's'}` : '',
    p.contract ? `${Object.keys(p.contract.evidence).length} agreement terms` : '',
    p.instructions.length ? `${p.instructions.length} instruction${p.instructions.length === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
