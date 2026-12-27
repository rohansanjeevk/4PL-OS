// A new client's first ten orders, run in practice on what its files gave (#1476): billed right to the rupee, or stopped
// with the reason and the line of the file. A wrong bill is worse than a stop, so none is allowed on any of the 17 packs.
// What the 12 unread packs gave the first time is in docs/SETUP_CREW.md; the floors here are what the crew does now.
import { ok, done } from './_ok';
import { readFileSync } from 'node:fs';
import { chargesIn, readCharge } from '../../src/kernel/setupcharge';
import { sizeKey } from '../../src/kernel/cardsize';
import { askFirst, firstOrders } from '../../src/kernel/firstorders';
import { APPROVED, planSetup } from '../../src/kernel/setupapply';
import { openItems, ordersIn, runCrew, settled, withYear, type DropFile } from '../../src/kernel/setupcrew';
import { gridOf } from '../../src/kernel/setupgrid';
import { linesOf } from '../../src/kernel/setupleft';
import { sampleSetup } from '../../src/kernel/setupsample';
import { matchPlace } from '../../src/kernel/shipsheet';
import { CLIENTS, LOCATIONS, PARTIES } from '../../src/kernel/ref';
import { billPacks1 } from '../synth/billclients1';
import { billPacks2 } from '../synth/billclients2';
import { billPacks3 } from '../synth/billclients3';
import { billPacks4 } from '../synth/billclients4';
import { addUp, crewOn, gaz, ordersOn, rateByClient, scoreBilled, scoreHeldOut, TODAY } from '../synth/scorecrew';

// ---------------- what the client is charged, in words ----------------
const say = (t: string) => { const r = chargesIn(linesOf(t)); return `${r.list.map((c) => `${c.pct != null ? `${c.pct}%` : `${c.fee} ${c.ccy}`}${c.doubt ? ' ?' : ''}`).join(' + ') || 'none'}${r.passOn ? ', passed on' : ''}`; };
for (const [t, want] of [
  ['Our charge to you is the haulier\'s price and six per cent on top.', /^6%(?!.*\?)/],
  ['4. Fees\nCarrier invoices are passed through at cost. A coordination fee of EUR 35 per shipment is added.', /^35 EUR, passed on/],
  ['We bill you what the carrier bills us, plus 7 percent, plus USD 15 for each order.', /^7% \+ 15 USD/],
  ['Your remuneration is twelve paise in the rupee on whatever the trucker charges.', /^12%(?!.*\?)/],
  ['The haulier\'s bill is passed on and EUR 37,50 is added for every order.', /^37\.5 EUR/],
  ['Your own income under this agreement is a fixed sum of sixty dollars per order moved.', /^60 USD(?!.*\?)/],
  ['We add between six and eight per cent on the carrier price.', /\?/],
  ['The partner earns 6% on the freight up to 100 shipments a month and 5% beyond that.', /\?/],
  ['Our commission is 5% on the freight, never less than Rs 900 a shipment.', /\?/],
  ['The transporter gets 80% of the freight in advance.', /^none/],
  ['A discount of 2% on the freight is given for payment in ten days.', /^none/],
  ['The fuel surcharge of 12 per cent that some of you remember has been abolished.', /^none/],
  ['Rs 2,000 is deducted for each late delivery.', /^none/],
  ['GST at 18% is added on our fee.', /^none/],
] as const) ok(`charge read: “${t.replace(/\n/g, ' ').slice(0, 60)}”`, want.test(say(t)), say(t));
ok('a typed charge is read', JSON.stringify([readCharge('8%'), readCharge('INR 2250'), readCharge('4% + INR 2250'), readCharge('soon')]) === JSON.stringify([{ pct: 8 }, { fee: 2250, ccy: 'INR' }, { pct: 4, fee: 2250, ccy: 'INR' }, null]));

// ---------------- the packs ----------------
const before = JSON.stringify([CLIENTS.length, PARTIES.length, LOCATIONS.length]);
const sets = [['the practice five', billPacks1(), 22, 195], ['the first four unread', billPacks2(), 23, 148], ['the next four', billPacks3(), 22, 156], ['the last four', billPacks4(), 23, 137]] as const;
const byClient: { got: number; of: number }[] = [];
for (const [name, list, floor, values] of sets) {
  const runs = list.map((p) => { const c = crewOn(p.files as never); const r = ordersOn(c); return { p, c, r, b: scoreBilled(p, r), v: scoreHeldOut(p, c) }; });
  const n = addUp(runs.map((x) => x.b.n)), v = addUp(runs.map((x) => x.v.n));
  ok(`${name}: no order is billed wrong`, n.wrong === 0, runs.flatMap((x) => x.b.misses.filter((m) => m.kind === 'wrong').map((m) => `${x.p.id} ${m.what}: want ${m.want}, got ${m.got}`)).join('; '));
  ok(`${name}: at least ${floor} orders billed right with no help`, n.right >= floor, JSON.stringify(n));
  ok(`${name}: every order is on the list`, n.missed === 0, JSON.stringify(n));
  ok(`${name}: no value read wrong, none passed over, at least ${values} right`, v.wrong === 0 && v.missed === 0 && v.right >= values, `${JSON.stringify(v)} ${runs.flatMap((x) => x.v.misses.filter((m) => m.kind !== 'asked').map((m) => `${x.p.id} ${m.kind} ${m.what}`)).join('; ')}`);
  for (const { p, c, r } of runs) {
    byClient.push({ got: r.orders.filter((o) => o.bill).length, of: r.orders.length });
    ok(`${p.id}: an order is billed or says what stops it, never both`, r.orders.every((o) => !!o.bill !== o.stops.length > 0));
    ok(`${p.id}: a reason names a line of a file that is there, or no file has it`, r.stops.every((s) => !s.src || p.files.some((f) => f.name === s.src!.file)), r.stops.filter((s) => s.src).map((s) => s.src!.file).join(', '));
    ok(`${p.id}: the reason that stops most orders is first`, r.stops.every((s, i) => !i || r.stops[i - 1].orders.length >= s.orders.length));
    const a = askFirst(c, r);
    ok(`${p.id}: no open question is dropped or put twice`, (() => { const all = [...a.first.flatMap((g) => g.items), ...a.mayChange, ...a.later].map((i) => i.id); return new Set(all).size === all.length && openItems(c).every((i) => all.includes(i.id)); })());
    ok(`${p.id}: what the client pays is asked first`, !a.first.some((g, i) => i > 0 && g.key === 'charge'));
  }
}
ok('the practice run touches no record of the OS', JSON.stringify([CLIENTS.length, PARTIES.length, LOCATIONS.length]) === before);
ok('it cannot write: no store, no kernel, no network in it', !/from '\.\/(?:store|kernel|providers\/|ai)'|fetch\(|localStorage/.test(readFileSync('src/kernel/firstorders.ts', 'utf8')));
const all = rateByClient(byClient);
ok('the share billed is given with its range over clients', all.lo <= all.value && all.value <= all.hi && all.hi > all.lo, JSON.stringify(all));

// ---------------- a planted wrong rate ----------------
{
  const p = billPacks1().find((x) => x.id === 'p-cashew')!;
  const good = ordersOn(crewOn(p.files as never));
  const one = good.orders.find((o) => o.bill)!;
  const paid = one.bill!.freight[0].amount;
  const sheet = p.files.find((f) => f.kind === 'rates')!;
  const cell = [paid.toLocaleString('en-IN'), paid.toLocaleString('en-US'), String(paid)].find((x) => sheet.content.includes(x))!;
  const bad = (paid + 100).toLocaleString(cell.includes(',') ? 'en-IN' : 'en-US', { useGrouping: cell.includes(',') });
  const files = p.files.map((f) => (f === sheet ? { ...f, content: f.content.split(cell).join(bad) } : f));
  const r = ordersOn(crewOn(files as never));
  const s = scoreBilled(p, r);
  ok('a planted wrong rate is a wrong invoice, and the score says so', !!cell && s.n.wrong >= 1 && s.misses.some((m) => m.kind === 'wrong' && m.what === `billed ${one.po}`), `${cell} -> ${bad}: ${JSON.stringify(s.n)}`);
  ok('and the invoice moves with it', r.invoice!.totalInr !== good.invoice!.totalInr);
}

// ---------------- the practice client on the screen, and answering ----------------
{
  const pile = sampleSetup(TODAY);
  const run = (answers: Record<string, string> = {}) => { const c = runCrew(pile, { gaz, now: TODAY }, { answers }); const r = ordersOn(c); return { c, r, a: askFirst(c, r) }; };
  const one = run();
  ok('the practice client: 8 of 10 billed at once', one.r.orders.filter((o) => o.bill).length === 8, one.r.orders.map((o) => `${o.po} ${o.bill?.inr ?? o.stops[0].what}`).join('; '));
  ok('one bill, worked out by hand: 46,500 plus 6% plus 350', one.r.orders[0].bill?.inr === 46500 * 1.06 + 350);
  ok('a carrier and its two ports wait on one question', one.a.first.find((g) => g.key === 'carrier:marrowstrait line')?.stops.length === 3);
  ok('a price the carrier did not give says so, with its row', one.r.stops.some((s) => /Tawnyridge Transport, Chakan to Surat/.test(s.what) && /row/.test(s.src?.where ?? '')));
  const q = one.c.items.find((i) => i.id === 'carrier:marrowstrait line')!;
  const sea = q.options.find((o) => /sea|ocean/i.test(`${o.id} ${o.text}`))!;
  ok('answering it bills the order', run({ [q.id]: sea.id }).r.orders.filter((o) => o.bill).length === 9);
  const plan = planSetup(one.c, new Set(APPROVED), { now: TODAY, versions: { get: () => undefined } });
  ok('an approval writes what the client is billed', plan.clientRates.length === 2 && plan.clientRates.some((r) => r.basis === 'markup' && r.value === 6) && plan.clientRates.some((r) => r.basis === 'perShipment' && r.value === 350));
  // the clause taken out: every order stops on one question, and a typed answer bills them
  const bare: DropFile[] = pile.map((f) => (f.name === 'KHA service agreement.txt' ? { ...f, text: f.text!.replace(/9\. Charges[^\n]*\n/, '') } : f));
  const c = runCrew(bare, { gaz, now: TODAY }, {});
  const r = ordersOn(c);
  const a = askFirst(c, r);
  ok('no charge in the files: nothing is billed, and it is the first question', !r.orders.some((o) => o.bill) && a.first[0].key === 'charge' && a.first[0].items.length === 1 && a.before === 1, JSON.stringify(a.first.map((g) => [g.key, g.items.map((i) => i.id)])));
  const typed = ordersOn(runCrew(bare, { gaz, now: TODAY }, { answers: { [a.first[0].items[0].id]: '=6% + INR 350' } }));
  ok('typed by a person, it gives the same bill', typed.orders[0].bill?.inr === one.r.orders[0].bill?.inr);
}
{
  const p = billPacks1().find((x) => x.id === 'p-cork')!;
  const c = crewOn(p.files as never);
  const g = askFirst(c, ordersOn(c)).first.find((x) => x.items.some((i) => i.id.startsWith('place:')))!;
  const id = g.items[0].id;
  const files = p.files.map((f): DropFile => (/\.csv$/.test(f.name) ? { name: f.name, sheets: [{ name: 'Sheet1', rows: f.content.split('\n').map((l) => l.split(',')) }] } : { name: f.name, text: f.content }));
  const told = runCrew(files, { gaz, now: TODAY }, { answers: { [id]: '=Porto, Portugal' } });
  ok('a town the list does not know is placed at one a person types', /Porto/.test(settled(told.items.find((i) => i.id === id))?.text ?? ''), id);
}

// ---------------- what the unread packs taught ----------------
ok('a size is one size however it is written', new Set(["40' HC", '40HC', '40 ft high cube', '40hc'].map(sizeKey)).size === 1 && sizeKey('40HC') !== sizeKey("40' GP"));
ok('an order number without its letters is that order, when only one ends so', ordersIn('311', new Set(['pb311', 'pb312'])).join() === 'pb311' && !ordersIn('311', new Set(['pb311', 'pc311'])).length);
ok('the title gives the year of “6 Jan”', withYear([['Register, January 2027'], ['Out'], ['6 Jan']], '')[2][0] === '6 Jan 2027');
ok('two years in the title, or a month before the one it names, give none', withYear([['December 2026 to January 2027'], ['Out'], ['6 Jan']], '')[2][0] === '6 Jan' && withYear([['January 2027'], ['Out'], ['28 Dec'], ['6 Jan']], '')[3][0] === '6 Jan');
ok('Hubballi is Hubli, and abroad it is nothing', matchPlace('Hubballi', 'road', 'to', gaz).sure && !matchPlace('Hubballi, Portugal', 'road', 'to', gaz).sure);
{
  const g = gridOf([['Prices in INR per trip, 1 January 2027 to 31 March 2027', '', '', ''], ['Lane', 'Aster Roadlines', 'Borea Transport', 'Note'], ['Nashik - Indore', '41,000', '40,300', ''], ['Nashik - Ahmedabad', '47,500', '48,000', 'this lane only up to 12 January 2027']], gaz)!;
  const till = (to: string) => g.rows.filter((r) => r[2] === to).map((r) => r[6]).join();
  ok('a note on one lane ends that lane, and no other', till('Ahmedabad') === '12 January 2027,12 January 2027' && till('Indore') === '31 March 2027,31 March 2027', JSON.stringify(g.rows));
  const k = gridOf([['Air prices, USD per kg'], ['Lane', 'Aster Air Cargo', 'Borea Airways'], ['Penang - Frankfurt', '4.35', '4.10'], ['Penang - Chennai', '1.85', '1.95']], gaz);
  ok('a price by the kilo may be a small number', k?.rows.filter((r) => r[4] === '1.85').length === 1, JSON.stringify(k?.rows));
}
done();
