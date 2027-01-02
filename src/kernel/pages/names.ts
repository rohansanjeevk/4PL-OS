// Ask for a screen (#1411): a name in the question that is not on record. A page must never drop it and answer for everybody,
// so the question stops here and the nearest names are offered instead. It would rather ask once too often than be wrong.
import { CLIENTS, LOCATIONS, PARTIES } from '../ref';
import { REF_RE } from '../ask';

export interface Unknown {
  /** as it was written */
  name: string;
  /** names on record to put in its place, nearest first; a city with several places lists those */
  near: string[];
}

const bare = (s: string) => s.toLowerCase().replace(/\s*\(.*\)/, '').trim();
const KIND = /\s+(dc|plant|port|airport|consignee|hub|warehouse|jfk)$/;
export const cityOf = (name: string) => bare(name).replace(KIND, '');
const plain = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Letters changed, added, dropped or swapped with the one beside. */
export function apart(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + Number(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** Words of a question that are never a name, however they are written. */
const COMMON = new Set(
  `a about above accounts refused declining declined rejecting rejected overnight critical threatening leave recovered recoveries pending active after again against agent agents air aircraft airfreight airline airlines all am an and any anything approval approvals april are arrival arrivals arrive arriving as at august average awb back be been before behind being below best better between bill bills book booked booking bookings both brief but by call can carbon cargo carrier carriers charge claim claims claude clearance client clients co2 co2e cold compare damage damaged excursion excursions compared container containers contract control cost costs could critical current currently customer customers customs daily day days december decide decision decisions delay delayed delays delivered deliver deliveries delivers delivery demurrage detail did diesel do does doing domestic done due each emission emissions eta everybody everyone everything exception exceptions expected export exports fcl february few finance first flight flights for freight friday from fuel full get getting good group gst had has have haulier hauliers health held help here high highest how i if import imports in inbound incoming inr intake international invoice invoices is issue issues it its january july june just kpi kpis lane lanes last late latest lcl least left less like live load loads long lorries lorry low lowest ltl ftl main major march margin me mode modes monday month monthly months more morning missing loss losses lost stolen shortage shortages theft pilferage goods cartons pallets boxes most my need needs network new newest next no not november now october ocean of on on-time open operations orders order os other our out outbound over overall overdue parcel parcels past people performance plan planned plans pod port ports price prices proof priority problem problems profit progress quarter quarterly quick rail rate rates recent red reefer reefers remaining reported report return returns revenue review right risk risks risky road route routes sales saturday sea september service shipment shipments shipper shipping ships show sla slowest some spend stock stuck sunday supplier suppliers team temperature that the their them there these they things this those thursday time times to today tomorrow total track trade transit transport trend truck trucks tuesday two under up urgent us value vessel vessels volume volumes waiting warehouse we wednesday week weekly weeks weight were what when where which who whom why will with work worst year yesterday you your`.split(/\s+/),
);

/** Where a name stands even when it is written small. */
const SLOTS: RegExp[] = [
  /\bwhy (?:is|are|was|were) ([\w&'-]+) (?:so |always |still |very )?(?:unhappy|upset|angry|furious|annoyed|complaining|escalating|frustrated|disappointed|leaving)\b/i,
  /^([\w&'-]+) (?:is|are|was|keeps?) (?:\w+ )?(?:unhappy|upset|angry|furious|annoyed|complaining|escalating|frustrated|disappointed|leaving)\b/i,
  /\b(?:for|about|with|from|to|through|via|against|near|using|than|vs|versus) ([\w&'-]+)(?= (?:last|this|next|today|tomorrow|yesterday|in|on|at|and|or|vs|versus|shipments?|loads?|orders?|by|per|is|are|late)\b|[?.!,]|$)/gi,
  /\b(?:how|where|what) (?:is|are|has|have|does|do|did) ([\w&'-]+) (?:doing|performing|going|been|shipments?|loads?|orders?)\b/gi,
  /(?:^|\b(?:show|list|find|all|any|see|on|of|for|the|are|open|late) )([\w&'-]+) (?:shipments?|loads?|orders?|deliveries|containers?|freight|exceptions?|problems?|margin|emissions|review)\b/gi,
];

/** The first name in the question that nothing on record answers to, or undefined. */
export function unknownName(q: string): Unknown | undefined {
  const t = q.toLowerCase();
  // what is on record, taken out of the question first, longest name first, so "Ocean Network Express" leaves no "Network"
  const cities = new Map<string, string[]>();
  for (const l of LOCATIONS) cities.set(cityOf(l.name), [...(cities.get(cityOf(l.name)) ?? []), l.name]);
  const names = [...new Set([...CLIENTS.flatMap((c) => [bare(c.name), bare(c.short), bare(c.id), bare(c.name).split(' ')[0]]), ...PARTIES.flatMap((p) => [bare(p.name), p.code.toLowerCase(), bare(p.name).split(' ')[0]]), ...LOCATIONS.flatMap((l) => [bare(l.name), l.code.toLowerCase()]), ...cities.keys()])].filter((n) => n.length > 1).sort((a, b) => b.length - a.length);
  let rest = q.replace(REF_RE, ' · ');
  // a city by itself that several places share says no more than an unknown one, unless the words settle which
  for (const [city, at] of cities) {
    if (at.length < 2 || !new RegExp(`\\b${plain(city)}\\b`).test(t) || at.some((n) => t.includes(bare(n)))) continue;
    const kinds = LOCATIONS.filter((l) => cityOf(l.name) === city).map((l) => l.kind);
    const settles = (kind: string, re: RegExp) => re.test(t) && kinds.filter((x) => x === kind).length === 1;
    if (!settles('port', /\b(ocean|sea|vessels?|ships?|containers?|fcl|lcl|water)\b/) && !settles('airport', /\b(air|air ?freight|flights?|airlines?|planes?)\b/)) return { name: q.slice(t.indexOf(city), t.indexOf(city) + city.length), near: at };
  }
  for (const n of names) rest = rest.replace(new RegExp(`(?<![\\w-])${plain(n)}(?:['’]?s)?(?![\\w-])`, 'gi'), ' · ');
  const known: string[] = [...CLIENTS.map((c) => c.short), ...PARTIES.map((p) => p.name), ...LOCATIONS.map((l) => l.name)];
  const keys = (name: string) => [bare(name), cityOf(name), bare(name).split(' ')[0]];
  const far = (w: string, name: string) => Math.min(...keys(name).map((k) => apart(w, k)));
  const close = (w: string) => (w.length >= 7 ? 2 : w.length >= 4 ? 1 : 0);
  const word = (x: string) => x.replace(/['’]s$/i, '').replace(/^[^\w]+|[^\w]+$/g, '');
  const ordinary = (w: string) => COMMON.has(w) || /^\d/.test(w) || w.length < 2;
  const found = (raw: string): Unknown => {
    const w = word(raw).toLowerCase();
    const near = known.map((name) => ({ name, d: bare(name).split(/[\s-]+/).includes(w) ? 0 : far(w, name) })).filter((x) => x.d <= Math.max(close(w), Math.floor(w.length / 3))).sort((a, b) => a.d - b.d).map((x) => x.name);
    return { name: word(raw), near: [...new Set(near)].slice(0, 4) };
  };
  const words = [...rest.matchAll(/[\w&'’-]+/g)].map((m) => ({ raw: m[0], w: word(m[0]).toLowerCase(), first: !/[\w·]/.test(rest.slice(0, m.index)) }));
  // nearly a name on record
  for (const x of words) if (!ordinary(x.w) && close(x.w) && known.some((n) => far(x.w, n) <= close(x.w))) return found(x.raw);
  // written as a name. A question typed all in capitals, or As A Title, says nothing by them
  const caps = words.filter((x) => /^[A-Z]/.test(x.raw));
  if (caps.length <= Math.max(2, words.length / 2)) for (const x of caps) if (!x.first && !ordinary(x.w)) return found(x.raw);
  // standing where a name stands
  for (const re of SLOTS) for (const m of re.global ? rest.matchAll(re) : [re.exec(rest)]) if (m && !ordinary(word(m[1]).toLowerCase()) && !SLOT_WORDS.test(word(m[1]))) return found(m[1]);
  return undefined;
}
/** Ordinary words that do turn up in those places. */
const SLOT_WORDS = /^(moving|coming|running|delivering|slipping|slow\w*|fast\w*|cheap\w*|expensive|reliable|different|same|own|every|them|carbon|money|worse|yes|checking|sign|decide|know|see|say|look|start|finish|\w+ing|\w+ly)$/i;
