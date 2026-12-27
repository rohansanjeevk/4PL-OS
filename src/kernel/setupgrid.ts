// Price tables with a column per carrier (#1463): the lanes stand down the side, the carriers across the top, and each
// cell is a price. The table is turned into one row per price, so the rest of the crew reads it as any other rate sheet.
//
// What the top of the sheet says for every price (the truck, the dates it holds) is carried into each row in the sheet's
// own words. What it does not say stays empty, and the crew asks for it as it does for any sheet. A table whose columns
// may not be carriers (months, weight breaks, towns, old and new) is never turned.
import { fold, type Gazetteer } from './places';
import { readDate, plainNumber } from './sheetclean';
import { holds, PAIR, SIZE, sizeWords } from './setupsheet';

export { sizeWords };

export interface Grid {
  rows: string[][];
  /** the sheet's own row (1-based, in the rows given) that each row came from */
  from: number[];
  carriers: string[];
  /** false when nothing but their place says that the columns are carriers, so a person is asked */
  sure: boolean;
  /** cells that name a lane and a carrier and give no price */
  none: { row: number; what: string }[];
  /** the headings as the sheet has them: "POL" says these prices are by sea */
  heads: string;
}
const cell = (r: string[] | undefined, j: number) => (r?.[j] ?? '').replace(/\s+/g, ' ').trim();
const NO_PRICE = /^(?:[-–—./x]+|n[./\s]{0,2}[aq]\.?|nil|none|no (?:quote|rate|price|service|offer)\w*|not (?:quoted|offered|available|served|given)|on request|tbc|tba|declined|regret\w*)$/i;
const price = (v: string, least = 10) => { const n = plainNumber(v.replace(/^(?:rs\.?|inr|usd|eur|us\$|[₹$€])\s*/i, '').replace(/\s*(?:\/-|rs\.?|inr|usd|eur|[₹$€])$/i, '')); return Number.isFinite(n) && n >= least && (/^[\d,.]+$/.test(v.trim()) || !readDate(v, 'dmy').iso) ? n : NaN; };
/** Words over a column of figures that say it is something other than a carrier's price. */
const NOT_A_NAME = /\b(?:rates?|prices?|old|new|current|previous|last|proposed|target|budget|avg|average|min(?:imum)?|max(?:imum)?|lowest|best|total|diff\w*|change|km|kms|distance|days?|hours?|transit|time|weight|kgs?|cbm|volume|qty|quantity|boxes|cartons|pallets|trips|no\.? of|loads|gst|tax|toll|diesel|fuel|surcharge|thc|bl fee|detention|insurance|remarks?|valid\w*|from|to|date|month|jan\w*|feb\w*|mar(?:ch)?|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*|q[1-4]|zone|slab|per|sr|sl|s\.?no)\b|^\W*[+<>]?\s*\d|%/i;
const COMPANY = /\b(?:lines?|shipping|transports?|transporters?|roadlines|roadways|logistics|cargo|carriers?|movers|haulage|haul(?:i|)ers?|freight|express|couriers?|air(?:ways|lines|freight)?|ocean|seaways|maritime|containers?|trucking|wheels|overland|fracht|spedition|trasporti|transportes?|supply chain|forward(?:ers|ing)|agenc(?:y|ies)|services|brothers|bros|and sons|co|ltd|pvt|llp|gmbh|b\.?v|s\.?a|inc)\b/i;
/** The one size a text names; '' when it names none or several. */
export const oneSize = (s: string) => { const all = [...new Set([...s.matchAll(new RegExp(SIZE.source, 'gi'))].map((m) => m[0].trim().toLowerCase()))]; return all.length === 1 && !/^(?:one\s+)?(?:full|standard|open|closed)?\s*(?:trailer|truck|container)s?$/i.test(all[0]) ? sizeWords(s) : ''; };
/** "EUR / trip" under a carrier's name: what its prices are in, not a part of the name. */
const UNIT = /^\(?(?:(?:inr|rs\.?|usd|us\$|eur|euros?|[₹$€])\s*)?(?:(?:\/|per|a)\s*(?:trip|truck|load|vehicle|container|cntr|box|kg|kilo))?\)?$/i;
const LANE_HEAD = /\b(?:lane|route|sector|from\s*[-–>/]+\s*to|leg|stretch|corridor|trade|run|journey|od pair|o-d)\b/i;
const FROM_HEAD = /^(?:from|ex|origin|loading(?: point| port| at)?|load(?: at| port)?|port of loading|pol|pick[- ]?up(?: point)?|start(?: point)?|source|dispatch from|from (?:place|city|port|plant|site))$/i;
const TO_HEAD = /^(?:to|up ?to|destination|destn?|unloading(?: point| port| at)?|discharge(?: port)?|port of discharge|pod|delivery(?: point| place| at)?|drop(?: point)?|end(?: point)?|deliver to|consignee (?:city|town)|to (?:place|city|port|depot|site|town)|towards)$/i;
const SIZE_HEAD = /^(?:equipment(?: type)?|truck(?: type| size)?|vehicle(?: type| size)?|container(?: type| size)?|size|box|trailer(?: type)?|eqpt|unit|type|lorry(?: type)?|body(?: type)?|transport unit)$/i;
const FROM_DATE = /^(?:valid from|from date|start(?:s| date)?|effective(?: from| date)?|w\.?e\.?f\.?|applicable from)$/i;
const TO_DATE = /^(?:(?:valid |good )?(?:to|till|until|upto|up to)|to date|end(?:s| date)?|expir(?:y|es)(?: date)?)$/i;

const UNTIL = /\b(?:until|till|up ?to|ends? on|expires? on|not (?:after|beyond))\s+(?:the\s+)?(\d{1,2}(?:st|nd|rd|th)?[-\s./]?(?:[A-Za-z]{3,9}|\d{1,2})[-,\s./]{0,2}\d{4})/i;
/** The two dates between which the lines above a table say its prices hold, in the sheet's own words. */
export function heldIn(above: string): { from: string; to: string } | null {
  const D = String.raw`\d{1,2}(?:st|nd|rd|th)?[-\s./]?(?:[A-Za-z]{3,9}|\d{1,2})[-,\s./]{0,2}\d{4}|\d{1,2}-[A-Za-z]{3}-\d{2}|\d{4}-\d{2}-\d{2}|[A-Za-z]{3,9}\s\d{1,2}(?:st|nd|rd|th)?,?\s\d{4}|\d{1,2}[./-]\d{1,2}[./-]\d{2}`;
  const all = [...above.matchAll(new RegExp(D, 'g'))].map((m) => ({ raw: m[0], at: m.index! }));
  if (all.length !== 2) return null; // one date, or three: the sheet does not say it plainly
  const plain = (s: string) => s.replace(/(\d)(?:st|nd|rd|th)\b/g, '$1').trim();
  const between = above.slice(all[0].at + all[0].raw.length, all[1].at);
  if (!/\b(?:to|till|until|untill|through|thru|up ?to|and|ends?|ending|end(?:s)? on|bis|expir\w+)\b|[-–—]/i.test(between) || between.length > 60) return null;
  if (/\b(?:printed|prepared|updated|issued)\b/i.test(above.slice(0, all[0].at).slice(-24))) return null;
  return { from: plain(all[0].raw), to: plain(all[1].raw) };
}
/** "All runs start in Ludhiana", "Ex Chakan": the one end of every lane, when the table gives only the other. */
const startIn = (above: string, gaz: Gazetteer) => {
  const m = /\b(?:start(?:s|ing)?(?: in| from| at)|ex|from|loading (?:at|in|from)|origin\s*:?|all (?:from|ex))\s+([A-Z][A-Za-z]+(?:\s[A-Z][a-z]+)?)/.exec(above);
  if (!m) return '';
  for (const t of [m[1], m[1].split(' ')[0]]) if (holds([t], gaz) === 'place') return t;
  return '';
};

/** `title` is the file's own name, which often says the truck. */
export function gridOf(rows: string[][], gaz: Gazetteer, carriersSeen: string[] = [], title = ''): Grid | null {
  const filled = (r?: string[]) => (r ?? []).filter((c) => c.trim()).length;
  // a price for a kilo is a small number
  const kilo = /\b(?:per|a|each|for (?:one|each|every))\s+(?:kg|kilo\w*)\b|\/\s*kgs?\b/i.test(`${title} ${rows.slice(0, 6).map((r) => r.join(' ')).join(' ')}`);
  const least = kilo ? 0.2 : 10;
  const wide = Math.max(0, ...rows.slice(0, 40).map((r) => r.length));
  for (let h = 0; h < Math.min(rows.length - 1, 12); h++) {
    if (filled(rows[h]) < 2) continue;
    const body = rows.map((r, i) => ({ r, i })).filter((x) => x.i > h && filled(x.r) > 1);
    if (!body.length) continue;
    const down = (j: number) => body.map((x) => cell(x.r, j)).filter(Boolean);
    const priced: number[] = [];
    for (let j = 0; j < wide; j++) {
      const v = down(j).filter((c) => !NO_PRICE.test(c));
      // a word among the prices leaves that lane without one; it does not make the column something else
      if (v.length && !v.some((c) => sizeWords(c) || UNIT.test(c)) && v.filter((c) => price(c, least) >= least).length >= Math.max(1, v.length * 0.7)) priced.push(j);
    }
    if (priced.length < 2) continue;
    // names on the row above the sizes: a merged cell leaves the next ones empty
    // headings over two rows: "From, To" and the names above, the sizes or "EUR / trip" alone below
    const low = h > 0 && filled(rows[h - 1]) > 2 && rows[h].every((c, j) => !c.trim() || priced.includes(j)) && !rows[h - 1].some((c) => /\d{2,}/.test(c) && Number.isFinite(price(c)));
    const up = low ? rows[h - 1] : h > 0 && filled(rows[h - 1]) >= 1 && priced.some((j) => cell(rows[h - 1], j)) && !rows[h - 1].some((c, j) => c.trim() && !priced.includes(j) && !/^(?:lane|route|carriers?|sector|\W*)$/i.test(c.trim())) ? rows[h - 1] : null;
    let last = '';
    let unit = '';
    const cols = priced.map((j) => {
      const own = cell(rows[h], j);
      if (up && cell(up, j)) last = cell(up, j);
      const isUnit = !!up && UNIT.test(own);
      if (isUnit) unit ||= own;
      const full = isUnit ? last : up && last ? `${last} ${own}` : own;
      const size = sizeWords(full);
      const name = (size ? full.replace(size, ' ') : full).replace(/\((?:rs|inr|usd|eur|₹|\$|€|per|in)?[^A-Za-z]*\)/gi, ' ').replace(/[([][^)\]]*$|\(\s*\)/g, ' ').replace(/^[\s,:/|–—-]+|[\s,:/|–—-]+$/g, '').replace(/\s+/g, ' ');
      return { j, name, size };
    });
    // lanes across the top are not carriers, whatever stands down the side
    if (cols.some((c) => holds([c.name], gaz) === 'pair')) return null;
    const named = cols.filter((c) => c.name && !NOT_A_NAME.test(c.name) && /[A-Za-z]{3}/.test(c.name) && holds([c.name], gaz) !== 'place');
    // every column of figures has to be a carrier's: one that is not ("Distance", "Old rate") makes the rest uncertain too
    const names = [...new Set(named.map((c) => c.name))];
    if (names.length < 2) continue;
    const others = cols.filter((c) => !named.includes(c));
    if (others.some((c) => !/^(?:l1|lowest|best|cheapest|min\w*|max\w*|avg|average)\b/i.test(c.name) && /\b(?:rates?|prices?|old|new|freight|previous|budget|target|jan\w*|feb\w*|mar(?:ch)?|apr\w*|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*)\b/i.test(c.name))) return null;
    const rest = Array.from({ length: wide }, (_, j) => j).filter((j) => !priced.includes(j) && (cell(rows[h], j) || (low && cell(rows[h - 1], j))));
    const head = (j: number) => cell(rows[h], j) || (low ? cell(rows[h - 1], j) : '');
    const what = new Map(rest.map((j) => [j, holds(down(j), gaz)]));
    // a sheet that already names the carrier on each row is the ordinary kind
    if (rest.some((j) => /\b(?:carrier|transporter|haulier|vendor|shipping line|airline|supplier)\b/i.test(head(j)))) return null;
    const above = rows.slice(0, up ? h - 1 : h).map((r) => r.filter((c) => c.trim()).join(' ')).filter(Boolean).join(' · ');
    const pair = rest.find((j) => down(j).filter((c) => PAIR.test(c)).length >= down(j).length * 0.7 && (what.get(j) === 'pair' || LANE_HEAD.test(head(j))));
    let ends: ((r: string[]) => [string, string]) | undefined;
    if (pair != null) ends = (r) => { const m = PAIR.exec(cell(r, pair)); return m ? [m[1].trim(), m[2].trim()] : ['', '']; };
    else {
      const places = rest.filter((j) => what.get(j) === 'place');
      const f = rest.find((j) => FROM_HEAD.test(head(j)) && what.get(j) !== 'date') ?? places[0];
      const t = rest.find((j) => TO_HEAD.test(head(j)) && what.get(j) !== 'date' && j !== f) ?? places.find((j) => j !== f);
      const start = startIn(above, gaz);
      if (f != null && t != null) ends = (r) => [cell(r, f), cell(r, t)];
      else if (start && (f ?? t) != null) ends = (r) => [start, cell(r, (t ?? f)!)];
    }
    if (!ends) continue;
    const size = rest.find((j) => SIZE_HEAD.test(head(j)) || (j !== pair && down(j).length === body.length && down(j).every((c) => sizeWords(c))));
    const vf = rest.find((j) => FROM_DATE.test(head(j)) && what.get(j) === 'date'), vt = rest.find((j) => TO_DATE.test(head(j)) && what.get(j) === 'date');
    // "Qamar Feeder holds its prices only until 20 January 2027": one carrier's own end, beside the period of the sheet
    const notes = rows.slice(0, up ? h - 1 : h).map((r) => r.filter((c) => c.trim()).join(' ')).filter(Boolean);
    const own = new Map<string, string>();
    const rest1 = notes.filter((n) => {
      const who = names.filter((x) => ` ${fold(n)} `.includes(` ${fold(x)} `));
      const until = UNTIL.exec(n);
      if (who.length !== 1 || !until || (n.match(/\d{4}/g) ?? []).length !== 1) return true;
      own.set(who[0], until[1].replace(/(\d)(?:st|nd|rd|th)\b/, '$1'));
      return false;
    });
    const spread = vf == null && vt == null ? heldIn(rest1.join(' · ')) : null;
    const one = size == null && !named.some((c) => c.size) ? oneSize(above) || oneSize(title) : '';
    // columns the prices may hang on, kept so that the crew asks what they mean
    const keep = rest.filter((j) => j !== pair && j !== size && j !== vf && j !== vt && what.get(j) !== 'place' && !FROM_HEAD.test(head(j)) && !TO_HEAD.test(head(j)));
    const out: string[][] = [], from: number[] = [];
    const none: Grid['none'] = [];
    rows.forEach((r, i) => {
      if (i < (up ? h - 1 : h)) return void (out.push(r), from.push(i + 1));
      if (i < h) return void (out.push([]), from.push(i + 1));
      if (i === h) return void (out.push(['Carrier', 'Origin', 'Destination', 'Equipment', unit ? `Rate (${unit})` : 'Rate', 'Valid from', 'Valid to', ...keep.map(head)]), from.push(i + 1));
      if (filled(r) < 2) return;
      const [a, b] = ends!(r);
      if (!a && !b) return;
      // "this lane only up to 12 January 2027" in the last column: the row's own end
      const said = keep.map((j) => cell(r, j)).find((v) => UNTIL.test(v) && (v.match(/\d{4}/g) ?? []).length === 1) ?? '';
      const whose = names.filter((x) => ` ${fold(said)} `.includes(` ${fold(x)} `) || ` ${fold(said)} `.includes(` ${fold(x).split(' ')[0]} `));
      const till = UNTIL.exec(said)?.[1].replace(/(\d)(?:st|nd|rd|th)\b/, '$1');
      for (const c of named) {
        const v = cell(r, c.j);
        if (!v || NO_PRICE.test(v) || !(price(v, least) >= least)) { none.push({ row: i + 1, what: `${c.name}, ${a} to ${b}${v ? `: “${v}”` : ''}` }); continue; }
        out.push([c.name, a, b, c.size || (size != null ? cell(r, size) : '') || one, v, vf != null ? cell(r, vf) : (spread?.from ?? ''), vt != null ? cell(r, vt) : (spread ? ((till && (!whose.length || whose.includes(c.name)) ? till : own.get(c.name)) ?? spread.to) : ''), ...keep.map((j) => cell(r, j))]);
        from.push(i + 1);
      }
    });
    if (!from.length) continue;
    const seen = new Set(carriersSeen.map(fold));
    const sure = names.some((n) => seen.has(fold(n))) || names.filter((n) => COMPANY.test(n)).length >= names.length / 2;
    return { rows: out, from, carriers: names, sure, none, heads: rest.map(head).join(' · ') };
  }
  return null;
}
