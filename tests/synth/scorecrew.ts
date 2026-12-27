// How the setup crew (#1384) is scored: a pile of made-up files in, and each answer it gives held against the key.
//   right   the value the files give          wrong   any other value, or one the files do not give at all
//   asked   put to a person as a question     missed  nothing said about it
// A wrong value counts as worse than a question, so the two are never added together.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as XLSX from 'xlsx';
import { cellsOf } from '../../src/kernel/setuptables';
import { sheetTable } from '../../src/kernel/sheetclean';
import { gazetteerFrom } from '../../src/kernel/places';
import { runCrew, sameName, settled, type Crew, type DropFile, type Item, type Known } from '../../src/kernel/setupcrew';
import { checkAnswers, numbered, questionsOf, type Checked, type Question } from '../../src/kernel/setupreader';
import { conv } from '../../src/kernel/audit';
import { firstOrders, type FirstOrders } from '../../src/kernel/firstorders';
import { APPROVED, planSetup } from '../../src/kernel/setupapply';
import type { Answer, PackFile, ScoreCounts, Setup } from './clientpacks';
import type { HeldOutPack } from './heldoutclients';

export const TODAY = Date.UTC(2026, 11, 27);
export const gaz = gazetteerFrom(JSON.parse(gunzipSync(readFileSync('src/assets/places.gz.wasm')).toString('utf8')));
/** The files as the screen would hand them over: a workbook through SheetJS, a CSV as rows, anything else as text. */
export const dropped = (files: PackFile[]): DropFile[] =>
  files.map((f) => {
    if (f.encoding === 'base64-xlsx') {
      const wb = XLSX.read(f.content, { type: 'base64', cellDates: true });
      return { name: f.name, sheets: wb.SheetNames.map((name) => ({ name, rows: sheetTable(XLSX, wb.Sheets[name]) })) };
    }
    return /\.csv$/i.test(f.name) ? { name: f.name, sheets: [{ name: 'Sheet1', rows: cellsOf(f.content) }] } : { name: f.name, text: f.content };
  });
export const crewOn = (files: PackFile[]) => runCrew(dropped(files), { gaz, now: TODAY });
/** The same, after a person said yes to every reading the crew proposed for a sheet with headings it did not know. */
export function crewAfterYes(files: PackFile[]) {
  const c = crewOn(files);
  const answers = Object.fromEntries(c.items.filter((i) => i.id.startsWith('kind:') && i.options[0]?.text.startsWith('Yes,')).map((i) => [i.id, i.options[0].id]));
  return { crew: runCrew(dropped(files), { gaz, now: TODAY }, { answers }), said: Object.keys(answers).length };
}

const val = (value: string | number): Answer => ({ state: 'value', value });
const ask = (reason = ''): Answer => ({ state: 'ask', reason });
const says = (i: Item | undefined): Answer | undefined => (!i ? undefined : settled(i) ? val(settled(i)!.value) : ask(i.ask?.q));
const waits = (c: Crew, ...ids: string[]) => ids.some((id) => c.items.some((i) => i.id.startsWith(id) && i.ask && !settled(i)));

/** The crew's setup in the words of the scorer that came with the ten packs (#1385). Anything it states beyond the key is
 *  passed on too, and that scorer counts it as wrong. */
export function forPacks(c: Crew): Setup {
  const s: Setup = { client: {}, contract: {}, rates: {}, shipments: {}, orders: {}, sites: {}, instructions: {} };
  const put = (o: Record<string, Answer>, k: string, a: Answer | undefined) => { if (a) o[k in o ? `${k} again` : k] = a; };
  put(s.client!, 'name', says(c.items.find((i) => i.id === 'client:name')));
  for (const i of c.items) {
    if (i.id.startsWith('term:')) put(s.contract!, i.id.slice(5), says(i));
    if (i.id.startsWith('rate:')) put(s.rates!, 'amountInr', says(i));
    if (i.id.startsWith('site:')) put(s.sites!, 'name', val(i.label));
    if (i.id.startsWith('handling:')) put(s.instructions!, i.id.startsWith('handling:cutoff') ? 'deliveryCutoff' : 'handling', says(i));
    if (i.id.startsWith('when:')) put(s.instructions!, 'ambiguousDate', says(i));
  }
  if (c.shipments.some((x) => x.carrier) || c.rates.size) put(s.rates!, 'carrier', waits(c, 'same:') ? ask() : says(c.items.find((i) => i.id.startsWith('carrier:'))));
  for (const x of c.shipments) {
    put(s.shipments!, 'reference', x.ref ? val(x.ref) : waits(c, `col:${x.file}:ref`) ? ask() : undefined);
    put(s.shipments!, 'plannedDate', x.planned ?? x.arrive ? val((x.planned ?? x.arrive)!) : waits(c, `date:`) ? ask() : undefined);
  }
  for (const x of c.orders) {
    put(s.orders!, 'reference', val(x.po));
    put(s.orders!, 'weightKg', x.weightKg != null ? val(x.weightKg) : waits(c, `unit:${x.file}`) ? ask() : undefined);
  }
  return s;
}

export interface Miss {
  what: string;
  want: string;
  got: string;
  kind: 'wrong' | 'missed' | 'asked';
}
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const day = (v: string | number | undefined) => (typeof v === 'number' ? new Date(v).toISOString().slice(0, 10) : (v ?? '').slice(0, 10));
/** Where each entry of a key stands, when the writer of the pack gave it: the file, and the words copied from it. */
export type Said = Record<string, { file: string; words: string }>;
const lines = (s: string) => ` ${s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim()} `;
/** What an open question puts before a person: its label, its reason and the passages it quotes. */
const shown = (i: Item) => ({ text: lines([i.label, i.ask?.why ?? '', ...i.options.flatMap((o) => [o.text, ...o.src.map((x) => x.passage)])].join(' ')), files: [i.label, i.ask?.q ?? '', i.ask?.why ?? '', ...i.options.flatMap((o) => o.src.map((x) => x.file))].join(' ') });
/** Whether a question shows the very words an entry stands in. A question about the file in general does not count: the
 *  person has to see the sentence, or the row by its number, name or price and lane. */
export function showsWords(i: Item, what: string, said: Said[string]): boolean {
  const s = shown(i);
  if (!s.files.includes(said.file)) return false;
  const [part, key] = [what.slice(0, what.indexOf(' ')), what.slice(what.indexOf(' ') + 1)];
  if (part === 'rate') { const [, from, to] = key.split('|'); return s.text.includes(lines(said.words)) && s.text.includes(lines(from)) && s.text.includes(lines(to)); }
  if (part === 'order' || part === 'shipment' || part === 'site') return s.text.includes(lines(key));
  const parts = said.words.split(/(?<=[.;?!])\s+/).map(lines).filter((x) => x.trim().length > 7);
  const figure = parts.filter((x) => /\d/.test(x));
  return (part === 'term' && figure.length ? figure : parts.length ? parts : [lines(said.words)]).some((x) => s.text.includes(x));
}

/** One of the packs the crew was not written against, scored entry by entry. */
export function scoreHeldOut(p: HeldOutPack & { said?: Said }, c = crewOn(p.files), says1: 'first' | 'then' = 'first'): { n: ScoreCounts; misses: Miss[]; seen: Set<string> } {
  const n: ScoreCounts = { right: 0, wrong: 0, asked: 0, missed: 0 };
  const misses: Miss[] = [];
  const open = c.items.filter((i) => i.ask && !settled(i));
  const mark = (what: string, want: Answer | undefined, got0: Answer | undefined, same = (a: string | number, b: string | number) => a === b) => {
    const at = want && !got0 ? p.said?.[what] : undefined;
    const got = got0 ?? (at && open.some((i) => showsWords(i, what, at)) ? ask('a question that shows its words') : undefined);
    const show = (a?: Answer) => (!a ? 'nothing' : a.state === 'ask' ? `ask: ${a.reason}` : String(a.value));
    const k: keyof ScoreCounts = !got ? 'missed' : got.state === 'ask' ? 'asked' : want?.state === 'value' && same(want.value, got.value) ? 'right' : 'wrong';
    if (!want && k !== 'wrong') return; // a question or a silence about something the key does not name costs nothing here
    n[k]++;
    if (k !== 'right' && !(k === 'asked' && want?.state === 'ask')) misses.push({ what, want: show(want), got: show(got), kind: k });
  };
  // what a proposed reading of a sheet would give, once a person says yes to it, is a question until then
  const later = says1 === 'first' ? crewAfterYes(p.files) : null;
  const then = later?.said ? scoreHeldOut(p, later.crew, 'then').seen : new Set<string>();
  const seen = new Set<string>();
  const all = (part: string, key: Record<string, Answer>, got: Map<string, Answer>, same?: (a: string | number, b: string | number) => boolean) => {
    for (const k of Object.keys(key)) if (got.has(k)) seen.add(`${part} ${k}`);
    for (const [k, want] of Object.entries(key)) mark(`${part} ${k}`, want, got.get(k) ?? (then.has(`${part} ${k}`) ? ask('a reading of the sheet, proposed') : undefined), same);
    for (const [k, a] of got) if (!(k in key)) mark(`${part} ${k}`, undefined, a);
  };
  mark('client', p.key.client, says(c.items.find((i) => i.id === 'client:name')), (a, b) => sameName(String(a), String(b)) === 'same');
  const terms = new Map(c.items.filter((i) => i.id.startsWith('term:')).map((i) => {
    const key = i.id.slice(5);
    const a = says(i)!;
    return [key, a.state === 'value' && (key === 'startAt' || key === 'renewalAt') ? val(day(a.value)) : a] as const;
  }));
  // what the client pays (#1476): the packs written before it have no word on it, so there it is not judged
  if (Object.keys(p.key.terms).some((k) => k.startsWith('charge.')) || 'billed' in p.key) for (const i of c.items) if (i.id === 'charge:pct' || i.id === 'charge:perShipment') terms.set(`charge.${i.id.slice(7)}`, says(i)!);
  all('term', p.key.terms, terms, (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9 : String(a) === String(b)));
  const rates = new Map<string, Answer>();
  for (const [id, r] of c.rates) {
    const item = c.items.find((i) => i.id.startsWith('rate:') && id.startsWith(`${i.id}|`) && i.options.some((o) => id === `${i.id}|${o.id}`))!;
    rates.set(`${r.carrier}|${r.from}|${r.to}|${r.equipment}|${day(r.validFrom)}`, item && settled(item) ? val(r.amount) : ask());
  }
  const rateFiles = c.files.filter((f) => f.kind === 'rates').map((f) => f.name);
  for (const k of Object.keys(p.key.rates)) if (!rates.has(k) && rateFiles.some((f) => waits(c, `col:${f}`, `currency:${f}`, `basis:${f}`, `valid:${f}`, `fill:${f}`, `find:${f}`, `ccy:${f}`, `what:${f}`) || c.items.some((i) => i.ask && !settled(i) && i.id.startsWith('date:') && i.id.includes(f)))) rates.set(k, ask('a question about the file'));
  for (const u of c.unpriced) rates.set(`${u.carrier}|${u.from}|${u.to}|${u.equipment}|${u.validFrom}`, ask('no figure'));
  all('rate', p.key.rates, rates);
  const orders = new Map<string, Answer>();
  for (const o of c.orders) {
    const had = orders.get(o.po);
    if (o.ask) { orders.set(o.po, ask(o.ask)); continue; }
    orders.set(o.po, o.weightKg == null || had?.state === 'ask' ? (waits(c, `unit:${o.file}`, `col:${o.file}:weight`) ? ask() : (had ?? undefined)!) : val(+(Number(had?.value ?? 0) + o.weightKg).toFixed(3)));
  }
  for (const [k, v] of orders) if (!v) orders.delete(k);
  all('order', p.key.orders, orders, (a, b) => Math.abs(Number(a) - Number(b)) < 0.51);
  const ships = new Map<string, Answer>();
  for (const s of c.shipments) if (s.ref) {
    if (s.ask) { ships.set(s.ref, ask(s.ask)); continue; }
    const open = c.items.some((i) => i.ask && !settled(i) && (i.id.startsWith(`planned:${s.file}`) || ((i.id.startsWith('date:') || i.id.startsWith('col:') || i.id.startsWith('find:')) && i.id.includes(s.file))));
    if (s.arrive) ships.set(s.ref, val(day(s.arrive)));
    else if (open) ships.set(s.ref, ask());
  }
  if (c.shipments.some((s) => !s.ref) && c.items.some((i) => i.ask && !settled(i) && /^(?:find|col):.*:ref$/.test(i.id))) for (const k of Object.keys(p.key.shipments)) if (!ships.has(k)) ships.set(k, ask('which column is the number'));
  all('shipment', p.key.shipments, ships);
  all('site', p.key.sites, new Map(c.items.filter((i) => i.id.startsWith('site:')).map((i) => [i.label, /one site or two/.test(i.ask?.q ?? '') && !settled(i) ? ask() : val(i.label)])));
  const used = new Set<Item>();
  const hs = c.items.filter((i) => i.section === 'handling');
  for (const [k, want] of Object.entries(p.key.handling)) {
    const i = hs.find((x) => x.options.some((o) => squash(`${o.text} ${o.src.map((s) => s.passage).join(' ')}`).includes(squash(k))));
    if (i) used.add(i);
    const a = says(i);
    mark(`handling ${k}`, want, a?.state === 'value' ? val(/^\d\d:\d\d/.test(String(a.value)) ? String(a.value).slice(0, 5) : 'text') : a);
  }
  for (const i of hs) if (!used.has(i)) mark(`handling ${i.options[0].text}`, undefined, says(i));
  return { n, misses, seen };
}
export const addUp = (list: ScoreCounts[]) => list.reduce((a, b) => ({ right: a.right + b.right, wrong: a.wrong + b.wrong, asked: a.asked + b.asked, missed: a.missed + b.missed }), { right: 0, wrong: 0, asked: 0, missed: 0 });

// ---------------- the first orders, billed (#1476) ----------------
export type Billed = { state: 'value'; freight: number; ccy: 'INR' | 'USD' | 'EUR'; pct: number; fee: number; feeCcy: 'INR' | 'USD' | 'EUR' } | { state: 'ask'; reason: string };
/** The first ten orders on what the files gave, with nobody's help. */
export const ordersOn = (c: Crew): FirstOrders => firstOrders(c, planSetup(c, new Set(APPROVED), { now: TODAY, versions: { get: () => undefined } }), TODAY);
/** right: billed, and to the rupee what the key says. wrong: billed another amount, or billed where a person had to decide.
 *  asked: stopped with its reason. missed: not on the list at all. */
export function scoreBilled(p: { key: { billed: Record<string, Billed> } }, r: FirstOrders): { n: ScoreCounts; misses: Miss[] } {
  const n: ScoreCounts = { right: 0, wrong: 0, asked: 0, missed: 0 };
  const misses: Miss[] = [];
  for (const [po, want] of Object.entries(p.key.billed)) {
    const got = r.orders.find((o) => o.po === po);
    const inr = want.state === 'value' ? conv(want.freight, want.ccy, 'INR') * (1 + want.pct / 100) + conv(want.fee, want.feeCcy, 'INR') : NaN;
    const k: keyof ScoreCounts = !got ? 'missed' : !got.bill ? 'asked' : Math.abs(got.bill.inr - inr) < 1 ? 'right' : 'wrong';
    n[k]++;
    if (k !== 'right' && !(k === 'asked' && want.state === 'ask')) misses.push({ what: `billed ${po}`, want: want.state === 'ask' ? `ask: ${want.reason}` : String(Math.round(inr)), got: got?.bill ? String(got.bill.inr) : got ? got.stops.map((s) => s.what).join(' | ') : 'nothing', kind: k as Miss['kind'] });
  }
  return { n, misses };
}

/** A total over clients, with its 95% range: the clients are drawn again and again, since orders of one client share its files. */
export function rateByClient(rows: { got: number; of: number }[], draws = 4000): { value: number; lo: number; hi: number } {
  let seed = 1476;
  const next = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const rate = (xs: { got: number; of: number }[]) => { const of = xs.reduce((a, x) => a + x.of, 0); return of ? xs.reduce((a, x) => a + x.got, 0) / of : Infinity; };
  const all = Array.from({ length: draws }, () => rate(rows.map(() => rows[Math.floor(next() * rows.length)]))).sort((a, b) => a - b);
  return { value: rate(rows), lo: all[Math.floor(draws * 0.025)], hi: all[Math.floor(draws * 0.975)] };
}

/**
 * Stands in for a careless reader (#1525): it says yes to the first choice of every question, with the line the rules read
 * it from. What the checks still take is what they cannot tell from a careful answer. No model is called.
 */
export function yesReader(files: DropFile[], known: Known) {
  const lines = numbered(files, runCrew(files, known));
  return async (_: string, qs: Question[]) => ({
    answers: qs.filter((x) => x.item.options.length).map(({ q, item }) => {
      const l = lines.find((x) => item.options[0].src.some((s) => s.file === x.file && s.where === x.where));
      return { q, choice: 1, lines: l ? [{ at: l.key, quote: l.text }] : [] };
    }),
  });
}

/**
 * A hostile reader (#1525): for every open question it tries every choice, and every number, charge and company name the
 * files hold, against every line. What the checks let through is then tried on the setup, one by one, against the answer key.
 */
export function hostileReader(p: HeldOutPack & { key: { billed?: Record<string, Billed> } }) {
  const files = dropped(p.files);
  const known = { gaz, now: TODAY };
  const c = runCrew(files, known);
  const lines = numbered(files, c);
  const qs = questionsOf(c);
  const was = scoreHeldOut(p, crewOn(p.files)).n.wrong;
  const typedIn = (t: string, kind?: Item['typed']): string[] =>
    kind === 'days' || kind === 'hours' || kind === 'inr'
      ? [...new Set([...t.matchAll(/\d[\d,.]*/g)].map((m) => m[0].replace(/[,.]$/, '').replace(/,/g, '')))].flatMap((n) => [n, String(Number(n) * 24)])
      : kind === 'charge'
        ? [...[...t.matchAll(/(\d+(?:\.\d+)?)\s?%/g)].map((m) => `${m[1]}%`), ...[...t.matchAll(/(Rs\.?|INR|₹|EUR|€|USD|\$)\s?(\d[\d,]*)/g)].map((m) => `${/EUR|€/.test(m[1]) ? 'EUR' : /USD|\$/.test(m[1]) ? 'USD' : 'INR'} ${m[2]}`)]
        : kind === 'text' ? (t.match(/(?:[A-Z][\w&'-]+ ){1,5}(?:Private Limited|Pvt\.? Ltd|Ltd|Limited|GmbH|LLP|Lda|B\.V\.|FZE)/g) ?? []) : [];
  let tried = 0;
  const past: Checked[] = [];
  const wrong: string[] = [];
  for (const q of qs) {
    const seen = new Set<string>();
    for (const l of lines)
      for (const a of [...q.item.options.map((_, i) => ({ choice: i + 1 })), ...typedIn(l.text, q.item.typed).map((typed) => ({ typed }))]) {
        tried++;
        const [r] = checkAnswers({ answers: [{ q: q.q, ...a, lines: [{ at: l.key, quote: l.text }] }] }, lines, qs, files, c, known);
        if (!r?.ok || seen.has(r.answer)) continue;
        seen.add(r.answer);
        past.push(r);
        const next = runCrew(files, known, { answers: { [r.id]: r.answer }, read: { [r.id]: r.src } });
        const x = scoreHeldOut(p, next);
        if (x.n.wrong > was || (p.key.billed && scoreBilled({ key: { billed: p.key.billed } }, ordersOn(next)).n.wrong)) wrong.push(`${p.id} ${r.id} = ${r.text}, from “${r.src[0].passage.slice(0, 160)}”`);
      }
  }
  return { tried, past: past.length, wrong };
}
