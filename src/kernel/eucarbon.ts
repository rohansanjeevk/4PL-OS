// EU carbon surcharges on ocean freight (#1034): what a carrier may be passing on for the EU Emissions Trading System
// (ETS) and FuelEU Maritime, set against the contract first and an estimate second.
//
//   rules      EU_CARBON_RULES: dated rows, each with its source and the day it was read. A rule change is a new row
//   price      EU allowance prices a person enters or imports (EUA_PRICE_SET), each with a date and a source. None is
//              shipped with the app; the sandbox's practice prices are made up and marked
//   estimate   always a range, never a figure to pay: the leg's well-to-wheel emissions (carbon.ts), the part emitted
//              on board, the share the voyage and year put in scope, and the prices on record before departure
//   check      the freight audit's match against the contract (audit.ts) decides what can be claimed. The estimate only
//              raises a question to the carrier. A line on a leg between two ports outside the EU and EEA is flagged
//
// Pure: reads state, writes nothing. An estimate, not legal advice.
import type { LegState, ShipmentState } from './types';
import { exactMoney } from './intl';
import { conv, money, type InvoiceState, type LegContract, type LineMatch } from './audit';
import { legCo2 } from './carbon';
import type { FamilyId } from './eventfamily';
import type { Finding } from './findings';
import { hash } from './ids';
import { LOC, PARTY } from './ref';

const D = 864e5;
const r2 = (v: number) => Math.round(v * 100) / 100;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
/** Up to three decimals in Indian grouping (last three digits, then pairs), exactly as
 * `toLocaleString('en-IN', { maximumFractionDigits: 3 })` writes it, without Intl: an
 * estimate formats tonnes several times per leg and Intl is slow per call (#1472). Intl
 * rounds the shortest decimal form half up (4.0515 becomes 4.052, where toFixed gives
 * 4.051), so the rounding here works on String(v)'s digits the same way. */
const t3 = (v: number): string => {
  const s = String(v);
  if (!Number.isFinite(v) || v < 0 || v >= 1e15 || s.includes('e')) return v.toLocaleString('en-IN', { maximumFractionDigits: 3 });
  const dot = s.indexOf('.');
  let head = dot < 0 ? s : s.slice(0, dot);
  let frac = dot < 0 ? '' : s.slice(dot + 1);
  if (frac.length > 3) {
    const up = frac[3] >= '5';
    frac = frac.slice(0, 3);
    if (up) {
      const digits = (head + frac).split('');
      let i = digits.length - 1;
      while (i >= 0 && digits[i] === '9') digits[i--] = '0';
      if (i < 0) digits.unshift('1');
      else digits[i] = String(Number(digits[i]) + 1);
      const all = digits.join('');
      head = all.slice(0, -3);
      frac = all.slice(-3);
    }
  }
  frac = frac.replace(/0+$/, '');
  if (head.length > 3) {
    const tail = head.slice(-3);
    head = head.slice(0, -3);
    const pairs: string[] = [];
    while (head.length > 2) {
      pairs.unshift(head.slice(-2));
      head = head.slice(0, -2);
    }
    head = [head, ...pairs, tail].join(',');
  }
  return frac ? `${head}.${frac}` : head;
};
const eur = (v: number) => money(v, 'EUR');
const lname = (id: string) => LOC[id]?.name ?? id;
const pname = (id: string) => PARTY[id]?.name ?? id;

export type Scheme = 'ETS' | 'FUELEU';
export const SCHEME_LABEL: Record<Scheme, string> = { ETS: 'EU ETS', FUELEU: 'FuelEU Maritime' };
export const isCarbonCode = (c: string): c is Scheme => c === 'ETS' || c === 'FUELEU';

// ---------- the rules, as dated rows ----------
export type RuleKind = 'phase' | 'voyage-one-end' | 'voyage-both-ends' | 'gases' | 'intensity-cut' | 'intensity-reference' | 'penalty-per-tonne' | 'fuel-energy' | 'transhipment-ports';
export interface CarbonRule {
  scheme: Scheme;
  kind: RuleKind;
  /** first and last day it applies to, yyyy-mm-dd; no `to` when nothing later is in force */
  from: string;
  to?: string;
  /** a share is 0 to 1 */
  value?: number;
  list?: string[];
  says: string;
  source: string;
  url: string;
  read: string;
}
const READ = '2026-12-22';
const COMMISSION = { source: 'European Commission, Reducing emissions from the shipping sector', url: 'https://climate.ec.europa.eu/areas-action/transport-decarbonisation/reducing-emissions-shipping-sector_en', read: READ };
const FAQ = { source: 'European Commission, FAQ: maritime transport in the EU ETS', url: 'https://climate.ec.europa.eu/areas-action/transport-decarbonisation/reducing-emissions-shipping-sector/faq-maritime-transport-eu-emissions-trading-system-ets_en', read: READ };
const FUELEU = { source: 'Regulation (EU) 2023/1805, EUR-Lex', url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32023R1805', read: READ };
export const EU_CARBON_RULES: readonly CarbonRule[] = [
  { scheme: 'ETS', kind: 'phase', from: '2024-01-01', to: '2024-12-31', value: 0.4, says: 'Allowances are due for 40% of 2024 emissions', ...COMMISSION },
  { scheme: 'ETS', kind: 'phase', from: '2025-01-01', to: '2025-12-31', value: 0.7, says: 'Allowances are due for 70% of 2025 emissions', ...COMMISSION },
  { scheme: 'ETS', kind: 'phase', from: '2026-01-01', value: 1, says: 'Allowances are due for all emissions from 2026 on', source: 'Directive (EU) 2023/959, recital 20, EUR-Lex', url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32023L0959', read: READ },
  { scheme: 'ETS', kind: 'voyage-one-end', from: '2024-01-01', value: 0.5, says: 'Half the emissions of a voyage between an EU or EEA port and a port elsewhere', ...FAQ },
  { scheme: 'ETS', kind: 'voyage-both-ends', from: '2024-01-01', value: 1, says: 'All emissions of a voyage between two EU or EEA ports, and in port', ...FAQ },
  { scheme: 'ETS', kind: 'gases', from: '2024-01-01', to: '2025-12-31', list: ['CO2'], says: 'Carbon dioxide only', ...COMMISSION },
  { scheme: 'ETS', kind: 'gases', from: '2026-01-01', list: ['CO2', 'CH4', 'N2O'], says: 'Methane and nitrous oxide are added from 2026', ...COMMISSION },
  { scheme: 'ETS', kind: 'transhipment-ports', from: '2024-01-01', to: '2026-12-09', list: ['East Port Said', 'Tanger Med'], says: 'A container ship’s stop here does not start or end a voyage', ...FAQ },
  { scheme: 'ETS', kind: 'transhipment-ports', from: '2026-12-10', list: ['Abu Qir', 'Damietta', 'East Port Said', 'Tanger Med'], says: 'A container ship’s stop here does not start or end a voyage (in force 20 days after publication on 20 November 2026)', source: 'Implementing Regulation (EU) 2026/2562, EUR-Lex', url: 'https://eur-lex.europa.eu/eli/reg_impl/2026/2562', read: READ },
  { scheme: 'FUELEU', kind: 'voyage-one-end', from: '2025-01-01', value: 0.5, says: 'Half the energy used on a voyage between an EU or EEA port and a port elsewhere', ...FUELEU },
  { scheme: 'FUELEU', kind: 'voyage-both-ends', from: '2025-01-01', value: 1, says: 'All the energy used on a voyage between two EU or EEA ports, and in port', ...FUELEU },
  { scheme: 'FUELEU', kind: 'gases', from: '2025-01-01', list: ['CO2', 'CH4', 'N2O'], says: 'All three gases, from producing the fuel to burning it', ...FUELEU },
  { scheme: 'FUELEU', kind: 'intensity-reference', from: '2025-01-01', value: 91.16, says: 'The reference is 91.16 g CO2e per MJ', ...FUELEU },
  ...([[2025, 0.02], [2030, 0.06], [2035, 0.145], [2040, 0.31], [2045, 0.62], [2050, 0.8]] as const).map(([y, v], i, a): CarbonRule => ({
    scheme: 'FUELEU', kind: 'intensity-cut', from: `${y}-01-01`, ...(a[i + 1] ? { to: `${a[i + 1][0] - 1}-12-31` } : {}), value: v, says: `The limit is ${+(v * 100).toFixed(1)}% below the reference`, ...FUELEU,
  })),
  { scheme: 'FUELEU', kind: 'penalty-per-tonne', from: '2025-01-01', value: 2400, says: 'The penalty is €2,400 per tonne of fuel oil equivalent to the shortfall', ...FUELEU },
  { scheme: 'FUELEU', kind: 'fuel-energy', from: '2025-01-01', value: 41000, says: 'One tonne of that fuel oil holds 41,000 MJ', ...FUELEU },
];
/** The row in force on a day; undefined when the scheme did not apply yet. */
export function ruleAt(scheme: Scheme, kind: RuleKind, at: number, rules: readonly CarbonRule[] = EU_CARBON_RULES): CarbonRule | undefined {
  const d = iso(at);
  return rules.filter((r) => r.scheme === scheme && r.kind === kind && r.from <= d && (!r.to || d <= r.to)).sort((a, b) => b.from.localeCompare(a.from))[0];
}
/** The 27 member states plus Norway and Iceland, where the Commission's FAQ says the shipping rules also apply. */
export const EU_EEA: ReadonlySet<string> = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE NO IS'.split(' '));
/** How many ends of a leg are in the EU or EEA, by its loading and discharge ports. */
export const euEnds = (from: string, to: string) => [from, to].filter((x) => EU_EEA.has(LOC[x]?.country ?? '')).length as 0 | 1 | 2;

// ---------- allowance prices ----------
export interface EuaPrice {
  /** the day it was quoted, yyyy-mm-dd */
  date: string;
  /** € per allowance (one tonne CO2e) */
  eur: number;
}
export interface EuaEntry extends EuaPrice {
  via: string;
  by: string;
  sample: boolean;
}
export type EuCarbonEvent = { type: 'EUA_PRICE_SET'; prices: EuaPrice[]; /** where the price was read */ via: string; sample?: boolean };
/** Security-pack family of each EuCarbonEvent event (#487). */
export const EU_CARBON_EVENT_FAMILY: Record<EuCarbonEvent['type'], FamilyId> = {
  EUA_PRICE_SET: 'audit',
};
export function euaErrors(prices: EuaPrice[], via: string, now: number): string[] {
  const e: string[] = [];
  if (!prices.length) e.push('Give at least one price.');
  if (prices.length > 1000) e.push('At most 1,000 prices at a time.');
  if (via.trim().length < 3) e.push('Say where the price was read.');
  for (const p of prices) {
    const t = Date.parse(p.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date) || !Number.isFinite(t) || iso(t) !== p.date) e.push(`“${p.date}” is not a date.`);
    else if (t > now) e.push(`${p.date} is in the future: enter prices already quoted.`);
    if (!(p.eur > 0 && p.eur <= 1000)) e.push(`${p.date}: the price is € per tonne, above 0 and at most 1,000.`);
  }
  return e.slice(0, 5);
}
/** The price per day: the latest entry for a day wins, except that a practice price never replaces a real one. */
export function projectEua(events: Iterable<{ type: string; actor: string; recordedAt: number }>): EuaEntry[] {
  const m = new Map<string, EuaEntry>();
  for (const e of events) {
    if (e.type !== 'EUA_PRICE_SET') continue;
    const x = e as typeof e & EuCarbonEvent;
    for (const p of x.prices ?? []) {
      if (euaErrors([p], 'on record', e.recordedAt + D).length) continue;
      if (x.sample && m.get(p.date)?.sample === false) continue;
      m.set(p.date, { date: p.date, eur: p.eur, via: String(x.via ?? '').slice(0, 120), by: e.actor, sample: !!x.sample });
    }
  }
  return [...m.values()].sort((a, b) => b.date.localeCompare(a.date));
}

// ---------- the estimate ----------
/** Our assumptions, not rules. Shown with every estimate. */
export const CARBON_ASSUMPTIONS = {
  /** carriers set surcharges from past prices, often a quarter's: prices this many days before departure count */
  priceDays: 120,
  /** of well-to-wheel emissions, the part released on board, which is what the ETS counts */
  onBoardShare: 0.85,
  low: 0.5,
  high: 1.4,
};
export const ASSUMPTION_TEXT = {
  onBoard: 'About 85% of well-to-wheel emissions are released on board, which is the part the ETS counts: from the heavy fuel oil defaults in Regulation (EU) 2023/1805 Annex II (13.5 g per MJ to make the fuel, 3.114 g CO2 per g at 0.0405 MJ per g burned). The small methane and nitrous oxide part is left inside the range. Our calculation',
  spread: 'The range runs from half to 1.4 times the emissions on record: a ship may be fuller or cleaner than average, and a stop at a port outside the EU cuts the part in scope. Our assumption, not a rule',
  prices: `Every allowance price on record in the ${CARBON_ASSUMPTIONS.priceDays} days before departure counts, lowest to highest. Our assumption`,
  fuelEu: 'The top of the FuelEU range is the penalty for a ship at the regulation’s reference intensity; the bottom is zero, because a ship may meet the limit or pool with others. Our assumption',
  ports: 'By the leg’s loading and discharge ports only. Stops on the way (including at the listed transhipment ports), and the exceptions for some islands and outermost regions, are not known here',
} as const;
export type Estimate =
  | { ok: false; why: string }
  | { ok: true; lowEur: number; highEur: number; scope: number; working: string[]; assumptions: string[]; practice: boolean };

/** The allowance prices in the window before one departure day, summarised once. */
interface PriceWindow {
  lo: number;
  hi: number;
  n: number;
  vias: string;
  practice: boolean;
}
/** What one pass over many legs shares (#1472): each departure day's price window, rules
 * and day text are worked out once, not once per leg. Nothing outlives the pass, so a
 * changed price or rule list is never read stale. */
interface EstimateCtx {
  day: (at: number) => string;
  rule: (scheme: Scheme, kind: RuleKind, at: number) => CarbonRule | undefined;
  window: (departedAt: number) => PriceWindow | null;
}
function estimateCtx(prices: readonly EuaEntry[], rules: readonly CarbonRule[]): EstimateCtx {
  const days = new Map<number, string>();
  const day = (at: number) => {
    const k = Math.floor(at / D);
    let v = days.get(k);
    if (v == null) days.set(k, (v = iso(at)));
    return v;
  };
  const ruleCache = new Map<string, CarbonRule | undefined>();
  const windows = new Map<string, PriceWindow | null>();
  return {
    day,
    rule: (scheme, kind, at) => {
      const key = `${scheme}|${kind}|${day(at)}`;
      if (!ruleCache.has(key)) ruleCache.set(key, ruleAt(scheme, kind, at, rules));
      return ruleCache.get(key);
    },
    window: (departedAt) => {
      const last = day(departedAt);
      let w = windows.get(last);
      if (w === undefined) {
        const first = day(departedAt - CARBON_ASSUMPTIONS.priceDays * D);
        const used = prices.filter((p) => p.date >= first && p.date <= last);
        w = used.length
          ? { lo: Math.min(...used.map((p) => p.eur)), hi: Math.max(...used.map((p) => p.eur)), n: used.length, vias: [...new Set(used.map((p) => p.via))].slice(0, 3).join('; '), practice: used.some((p) => p.sample) }
          : null;
        windows.set(last, w);
      }
      return w;
    },
  };
}

/** What one leg's cargo could carry under a scheme. `wtwKg` is the leg's well-to-wheel transport emissions. */
export function estimateCarbon(scheme: Scheme, leg: { from: string; to: string }, wtwKg: number, departedAt: number, prices: readonly EuaEntry[], rules: readonly CarbonRule[] = EU_CARBON_RULES): Estimate {
  return estimateWith(estimateCtx(prices, rules), scheme, leg, wtwKg, departedAt);
}
function estimateWith(ctx: EstimateCtx, scheme: Scheme, leg: { from: string; to: string }, wtwKg: number, departedAt: number): Estimate {
  const ends = euEnds(leg.from, leg.to);
  if (!ends) return { ok: false, why: 'Neither port is in the EU or EEA, so the rules do not cover this leg' };
  if (!(wtwKg > 0)) return { ok: false, why: 'No emissions figure for this leg' };
  const voyage = ctx.rule(scheme, ends === 2 ? 'voyage-both-ends' : 'voyage-one-end', departedAt);
  if (voyage?.value == null) return { ok: false, why: `${SCHEME_LABEL[scheme]} did not apply on ${ctx.day(departedAt)}` };
  const t = wtwKg / 1000;
  const A = CARBON_ASSUMPTIONS;
  const head = [`${t3(t)} t CO2e well-to-wheel for this cargo on the leg, from the emissions figures`, `${voyage.value * 100}% in scope: ${voyage.says}`];
  if (scheme === 'ETS') {
    const phase = ctx.rule('ETS', 'phase', departedAt);
    if (phase?.value == null) return { ok: false, why: `EU ETS did not apply on ${ctx.day(departedAt)}` };
    const w = ctx.window(departedAt);
    if (!w) return { ok: false, why: `No allowance price on record between ${ctx.day(departedAt - A.priceDays * D)} and ${ctx.day(departedAt)}` };
    const due = t * A.onBoardShare * voyage.value * phase.value;
    return {
      ok: true,
      lowEur: r2(due * A.low * w.lo),
      highEur: r2(due * A.high * w.hi),
      scope: voyage.value * phase.value,
      working: [
        ...head,
        `${phase.value * 100}% phased in: ${phase.says}`,
        `${t3(t)} t × 85% on board × ${voyage.value * 100}% × ${phase.value * 100}% = ${t3(due)} t to cover`,
        `Allowance ${w.lo === w.hi ? eur(w.lo) : `${eur(w.lo)} to ${eur(w.hi)}`} per tonne, ${w.n} price${w.n === 1 ? '' : 's'} (${w.vias})`,
      ],
      assumptions: [ASSUMPTION_TEXT.onBoard, ASSUMPTION_TEXT.spread, ASSUMPTION_TEXT.prices, ASSUMPTION_TEXT.ports],
      practice: w.practice,
    };
  }
  const v = (k: RuleKind) => ctx.rule('FUELEU', k, departedAt)?.value;
  const ref = v('intensity-reference'), cut = v('intensity-cut'), pen = v('penalty-per-tonne'), mj = v('fuel-energy');
  if (ref == null || cut == null || pen == null || mj == null) return { ok: false, why: `No FuelEU rule on record for ${ctx.day(departedAt)}` };
  // Annex IV: the shortfall in g, over the ship's intensity (here the reference) and the energy of a tonne of fuel oil
  const energyMj = (t * 1e6 * voyage.value) / ref;
  const shortfallG = energyMj * ref * cut;
  const eurMid = (shortfallG / (ref * mj)) * pen;
  return {
    ok: true,
    lowEur: 0,
    highEur: r2(eurMid * A.high),
    scope: voyage.value,
    working: [...head, `The limit is ${+(cut * 100).toFixed(1)}% below ${ref} g CO2e per MJ`, `Penalty at ${eur(pen)} per tonne of fuel oil equivalent (${t3(mj)} MJ) on that shortfall: ${eur(eurMid)}`],
    assumptions: [ASSUMPTION_TEXT.fuelEu, ASSUMPTION_TEXT.spread, ASSUMPTION_TEXT.ports],
    practice: false,
  };
}

// ---------- the check of each billed line ----------
/** finding: outside the contract, can be claimed. question: ask the carrier, claim nothing. audit: the invoice screen
 *  already deals with it (a duplicate, or a line with no shipment). */
export type Verdict = 'finding' | 'question' | 'ok' | 'accepted' | 'audit';
export const VERDICT_LABEL: Record<Verdict, string> = { finding: 'Outside the contract', question: 'Ask the carrier', ok: 'Matches the contract', accepted: 'Accepted by a person', audit: 'See the invoice' };
export interface CarbonLine {
  key: string;
  invoiceId: string;
  number: string;
  date: number;
  ccy: InvoiceState['ccy'];
  partyId: string;
  clientId?: string;
  shipmentId?: string;
  ref?: string;
  lane?: string;
  departedAt?: number;
  n: number;
  scheme: Scheme;
  billed: number;
  billedInr: number;
  contract?: number;
  /** what could be asked back, in the invoice's currency; 0 unless a finding */
  ask: number;
  verdict: Verdict;
  outsideEu: boolean;
  why: string;
  contractWhy: string;
  estimate: Estimate;
}
/** The billed-lines queues (#2082): attention is a line outside the contract or one to ask the carrier
 *  about, finding and question are those two on their own, outside is a leg with neither port in the EU
 *  or EEA, settled is a line with nothing to claim here (it matches, a person accepted it, or the invoice
 *  screen already deals with it), and all is every line. Attention and settled partition the list, by the
 *  same verdict and outside-EU facts each line states, so filter and rows never disagree. Filtering
 *  changes only what is shown; the header counts and totals stay the whole list. */
export type CarbonQueue = 'attention' | 'finding' | 'question' | 'outside' | 'settled' | 'all';
export function filterCarbonLines<T extends Pick<CarbonLine, 'verdict' | 'outsideEu'>>(list: readonly T[], queue: CarbonQueue): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'outside') return list.filter((x) => x.outsideEu);
  if (queue === 'attention') return list.filter((x) => x.verdict === 'finding' || x.verdict === 'question');
  if (queue === 'settled') return list.filter((x) => x.verdict !== 'finding' && x.verdict !== 'question');
  return list.filter((x) => x.verdict === queue);
}
export interface CarbonInput {
  ships: Map<string, ShipmentState>;
  invoices: InvoiceState[];
  contractFor: (sid: string, seq: number) => LegContract;
  prices: readonly EuaEntry[];
}
const departed = (l: LegState) => l.milestones[0]?.act ?? l.milestones[0]?.plannedAt ?? NaN;
export const laneOf = (l: { from: string; to: string }) => `${lname(l.from)} to ${lname(l.to)}`;

function judge(m: LineMatch, inv: InvoiceState, outsideEu: boolean, est: Estimate): Pick<CarbonLine, 'verdict' | 'why' | 'ask'> {
  if (m.status === 'accepted') return { verdict: 'accepted', ask: 0, why: `Accepted: ${m.override}` };
  if (m.status === 'duplicate' || m.status === 'unmatched' || m.legSeq == null) return { verdict: 'audit', ask: 0, why: m.why };
  const outside = outsideEu ? 'Neither port is in the EU or EEA. ' : '';
  if (m.status === 'over' || m.status === 'included' || m.status === 'unexpected') return { verdict: 'finding', ask: r2(Math.max(0, m.variance)), why: `${outside}${m.status === 'over' ? `Billed ${money(m.variance, inv.ccy)} above the contract` : m.status === 'included' ? 'The agreed all-in rate already includes it' : 'The contract does not allow this charge'}` };
  if (outsideEu) return { verdict: 'question', ask: 0, why: `${outside}${m.status === 'no-evidence' ? 'There is no contract on record either' : 'The contract allows the charge'}: ask the carrier which EU call it is for` };
  if (m.status === 'no-evidence') return { verdict: 'question', ask: 0, why: 'No contract on record for this carrier and lane: ask for the published tariff it was billed from' };
  if (est.ok) {
    const high = conv(est.highEur, 'EUR', inv.ccy);
    if (m.amount > high) return { verdict: 'question', ask: 0, why: `As the contract allows, but above the estimate’s range (up to ${money(high, inv.ccy)}): ask how it was worked out` };
  }
  return { verdict: 'ok', ask: 0, why: est.ok ? 'As the contract allows, and not above the estimate’s range' : `As the contract allows. No estimate: ${est.why.charAt(0).toLowerCase()}${est.why.slice(1)}` };
}
/** Every ETS and FuelEU line on a carrier invoice, judged. Newest invoice first. */
export function carbonLines(inp: CarbonInput): CarbonLine[] {
  const ctx = estimateCtx(inp.prices, EU_CARBON_RULES);
  const out: CarbonLine[] = [];
  for (const inv of inp.invoices)
    for (const m of inv.matches) {
      if (!isCarbonCode(m.code) || !(m.amount > 0)) continue;
      const s = m.shipmentId ? inp.ships.get(m.shipmentId) : undefined;
      const l = s?.legs.find((x) => x.seq === m.legSeq);
      const at = l ? departed(l) : NaN;
      const ocean = l?.mode === 'ocean' && Number.isFinite(at);
      const estimate: Estimate = !s || !l || !ocean ? { ok: false, why: 'No ocean leg on record for this line' } : estimateWith(ctx, m.code, l, legCo2(s, l).transportKg, at);
      const outsideEu = !!l && euEnds(l.from, l.to) === 0;
      const c = s && l ? inp.contractFor(s.id, l.seq).expected.find((x) => x.code === m.code) : undefined;
      out.push({
        key: `${inv.id}:${m.n}`, invoiceId: inv.id, number: inv.number, date: inv.date, ccy: inv.ccy, partyId: inv.partyId,
        ...(s ? { clientId: s.plan.clientId, shipmentId: s.id, ref: s.plan.ref } : {}),
        ...(l ? { lane: laneOf(l), departedAt: at } : {}),
        n: m.n, scheme: m.code, billed: m.amount, billedInr: conv(m.amount, inv.ccy, 'INR'),
        ...(m.expected != null && m.status !== 'unexpected' && m.status !== 'included' ? { contract: m.expected } : {}),
        outsideEu, estimate, contractWhy: c?.why ?? m.why, ...judge(m, inv, outsideEu, estimate),
      });
    }
  return out.sort((a, b) => b.date - a.date || a.key.localeCompare(b.key));
}
export interface CarbonQuestion {
  invoiceId: string;
  n: number;
  why: string;
}
/** Only the lines that are a question to the carrier, in the order `carbonLines` gives them (#1472).
 *  The Before paying board needs nothing else from a carbon line, so this builds no line, asks for
 *  no contract, and works out an estimate only where the verdict rests on it. Same judge, same words. */
export function carbonQuestions(inp: { ships: Map<string, ShipmentState>; invoices: InvoiceState[]; prices: readonly EuaEntry[] }): CarbonQuestion[] {
  const ctx = estimateCtx(inp.prices, EU_CARBON_RULES);
  const out: (CarbonQuestion & { date: number; key: string })[] = [];
  for (const inv of inp.invoices)
    for (const m of inv.matches) {
      if (!isCarbonCode(m.code) || !(m.amount > 0)) continue;
      // accepted, a duplicate, unmatched and the finding statuses are never a question (see judge)
      if (m.legSeq == null || m.status === 'accepted' || m.status === 'duplicate' || m.status === 'unmatched' || m.status === 'over' || m.status === 'included' || m.status === 'unexpected') continue;
      const s = m.shipmentId ? inp.ships.get(m.shipmentId) : undefined;
      const l = s?.legs.find((x) => x.seq === m.legSeq);
      const at = l ? departed(l) : NaN;
      const outsideEu = !!l && euEnds(l.from, l.to) === 0;
      // outside the EU, or with no contract on record, the question stands without an estimate
      const estimate: Estimate =
        outsideEu || m.status === 'no-evidence' ? { ok: false, why: '' } : !s || !l || l.mode !== 'ocean' || !Number.isFinite(at) ? { ok: false, why: 'No ocean leg on record for this line' } : estimateWith(ctx, m.code, l, legCo2(s, l).transportKg, at);
      const j = judge(m, inv, outsideEu, estimate);
      if (j.verdict === 'question') out.push({ invoiceId: inv.id, n: m.n, why: j.why, date: inv.date, key: `${inv.id}:${m.n}` });
    }
  return out.sort((a, b) => b.date - a.date || a.key.localeCompare(b.key)).map(({ invoiceId, n, why }) => ({ invoiceId, n, why }));
}
const rangeText = (e: Estimate) => (e.ok ? `${eur(e.lowEur)} to ${eur(e.highEur)}` : 'none');

/** The lines outside the contract, as recovery findings (findings.ts `findAll` takes them as `extra`). */
export function carbonFindings(lines: readonly CarbonLine[], sandbox: boolean): Finding[] {
  return lines
    .filter((x) => x.verdict === 'finding' && x.ask > 0)
    .map((x) => ({
      id: `F${hash(`carbon:${x.key}`).slice(0, 10).toUpperCase()}`,
      type: 'eu-carbon',
      rule: 'carbon-contract',
      title: `${SCHEME_LABEL[x.scheme]} surcharge ${x.outsideEu ? 'on a leg outside the EU' : 'outside the contract'}, invoice ${x.number}, line ${x.n}${x.ref ? ` (${x.ref})` : ''}`,
      partyId: x.partyId,
      ...(x.clientId ? { clientId: x.clientId } : {}),
      ...(x.shipmentId ? { shipmentId: x.shipmentId } : {}),
      ...(x.ref ? { ref: x.ref } : {}),
      ccy: x.ccy,
      amount: x.ask,
      amountInr: r2(conv(x.ask, x.ccy, 'INR')),
      evidence: [
        `Line ${x.n} billed ${exactMoney(x.billed, x.ccy)} for ${SCHEME_LABEL[x.scheme]}${x.lane ? `, ${x.lane}` : ''}${x.departedAt ? `, departed ${iso(x.departedAt)}` : ''}`,
        ...(x.outsideEu ? ['Neither the loading nor the discharge port is in the EU or EEA'] : []),
        `Contract: ${x.contract ? `${exactMoney(x.contract, x.ccy)}. ` : ''}${x.contractWhy}`,
        `${exactMoney(x.billed, x.ccy)} billed less ${exactMoney(x.billed - x.ask, x.ccy)} allowed = ${exactMoney(x.ask, x.ccy)}`,
      ],
      at: x.date,
      lines: [{ invoiceId: x.invoiceId, invoiceNumber: x.number, n: x.n }],
      alsoAudit: true,
      note: 'The amount rests on the contract. The estimate is not part of the claim.',
      simulated: sandbox,
    }));
}

/** A question for the carrier, for a person to read, copy and send. It claims nothing. */
export function questionDraft(x: CarbonLine, practice: boolean): string {
  return [
    ...(practice ? ['Practice data: do not send this to a carrier.', ''] : []),
    `Subject: ${SCHEME_LABEL[x.scheme]} surcharge on invoice ${x.number}, line ${x.n}`,
    '',
    `Dear ${pname(x.partyId)} team,`,
    '',
    `Invoice ${x.number} carries ${exactMoney(x.billed, x.ccy)} for ${SCHEME_LABEL[x.scheme]}${x.ref ? ` on shipment ${x.ref}` : ''}${x.lane ? `, ${x.lane}` : ''}.`,
    x.outsideEu ? 'Neither the loading nor the discharge port is in the EU or EEA. Which EU or EEA port call is the charge for?' : 'Please share the published tariff it was billed from, with its dates, and how the amount was worked out: the emissions, the share in scope and the allowance or penalty rate used.',
    '',
    'This is a question, not a dispute.',
  ].join('\n');
}

// ---------- every leg the rules touch ----------
export interface CarbonLeg {
  key: string;
  partyId: string;
  clientId: string;
  lane: string;
  ref: string;
  departedAt: number;
  estimates: Record<Scheme, Estimate>;
}
/** Ocean legs that departed in the period and touch the EU or EEA, each with its estimates. */
export function carbonLegs(ships: Iterable<ShipmentState>, prices: readonly EuaEntry[], from: number, to: number): CarbonLeg[] {
  const ctx = estimateCtx(prices, EU_CARBON_RULES);
  const out: CarbonLeg[] = [];
  for (const s of ships)
    for (const l of s.legs) {
      const at = l.milestones[0]?.act;
      if (l.mode !== 'ocean' || at == null || at < from || at >= to || !euEnds(l.from, l.to)) continue;
      const kg = legCo2(s, l).transportKg;
      out.push({ key: `${s.id}:${l.seq}`, partyId: l.partyId, clientId: s.plan.clientId, lane: laneOf(l), ref: s.plan.ref, departedAt: at, estimates: { ETS: estimateWith(ctx, 'ETS', l, kg, at), FUELEU: estimateWith(ctx, 'FUELEU', l, kg, at) } });
    }
  return out.sort((a, b) => b.departedAt - a.departedAt || a.key.localeCompare(b.key));
}
export { rangeText as estimateText };
