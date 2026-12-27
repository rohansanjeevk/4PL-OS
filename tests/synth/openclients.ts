// Eight made-up client packs with their answer keys (#1463). Every company, person, price, reference and date is invented.
// They were written by somebody who had not seen the setup crew's rules, and the second reading of the crew (setupleft.ts,
// setupgrid.ts) was then worked out on them. So they are a floor that must not be lost, not a measure of how the crew does
// on files it has never seen: that measure is in docs/SETUP_CREW.md. `said` gives the words each entry stands in, so that a
// question counts as asked only when it shows them. Key conventions: the header of heldoutclients.ts.
type Answer = { state: 'value'; value: string | number; source?: string } | { state: 'ask'; reason: string };
type PackFile = { name: string; kind: 'contract' | 'annex' | 'rates' | 'shipments' | 'orders' | 'sites' | 'mail'; content: string };
interface Key {
  client: Answer;
  terms: Record<string, Answer>;
  rates: Record<string, Answer>;
  orders: Record<string, Answer>;
  shipments: Record<string, Answer>;
  sites: Record<string, Answer>;
  handling: Record<string, Answer>;
  traps: { phrase: string; file: string; why: string }[];
}
export type Pack = {
  id: string; simulated: true; label: string; files: PackFile[]; key: Key;
  said: Record<string, { file: string; words: string }>;
};

// ---- small helpers: one line per key entry, so the answer and the words it rests on stand together ----
type Part = 'client' | 'term' | 'rate' | 'order' | 'shipment' | 'site' | 'handling';
type Entry = { part: Part; k: string; a: Answer; file: string; words: string };
const ask = (reason: string): Answer => ({ state: 'ask', reason });
const val = (x: string | number | Answer): Answer => (typeof x === 'object' ? x : { state: 'value', value: x });
const mk = (part: Part) => (file: string, k: string, x: string | number | Answer, words: string): Entry => ({ part, k, a: val(x), file, words });
const term = mk('term'), rate = mk('rate'), order = mk('order'), ship = mk('shipment'), hand = mk('handling');
const client = (file: string, x: string | Answer, words: string): Entry => ({ part: 'client', k: '', a: val(x), file, words });
const site = (file: string, name: string): Entry => ({ part: 'site', k: name, a: val(name), file, words: name });

function pack(id: string, label: string, files: PackFile[], entries: Entry[], traps: Key['traps']): Pack {
  const key: Key = { client: ask('not said'), terms: {}, rates: {}, orders: {}, shipments: {}, sites: {}, handling: {}, traps };
  const said: Pack['said'] = {};
  const into = { term: key.terms, rate: key.rates, order: key.orders, shipment: key.shipments, site: key.sites, handling: key.handling };
  for (const e of entries) {
    const name = e.part === 'client' ? 'client' : `${e.part} ${e.k}`;
    if (said[name]) throw new Error(`${id}: ${name} twice`);
    said[name] = { file: e.file, words: e.words };
    if (e.part === 'client') key.client = e.a; else into[e.part][e.k] = e.a;
  }
  return { id, simulated: true, label, files: files.map((f) => ({ ...f, content: f.content.trim() + '\n' })), key, said };
}

// =====================================================================================================
// 1. Spice exporter, Kochi. Tidy.
// =====================================================================================================
function spice(): Pack {
  const C = 'Freight coordination agreement.txt', B = 'Schedule B - when something goes wrong.txt', R = 'Ocean freight Dec to Mar.csv',
    S = 'Sailing list.csv', O = 'Export orders.csv', P = 'Our premises.csv', M = 'Mail from the dispatch desk.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `
FREIGHT COORDINATION AGREEMENT
(A made-up agreement of a made-up company, for practice only.)

Agreement number: KPE/FC/2026/07

between Kuttanadan Peppervine Exports Private Limited, Mattancherry, Kochi 682002 ("the Exporter")
and the freight coordinator named on the last page ("the Coordinator").

1. About the Exporter
The Exporter has cleaned, graded and shipped pepper, cardamom and nutmeg since 1974. It employs 212 people
and had a turnover of Rs 148 crore in the year to March 2026.

2. Period
This agreement takes effect on 1 October 2026 and remains in force until 30 September 2028.

3. Ending it early
Either side may end the agreement before that date by giving the other ninety days' written notice.

4. Money
The Coordinator's invoices are payable 45 days after the date on the invoice. Letter of credit charges,
usually about 0.15 per cent, are between the Exporter and its bank and do not concern the Coordinator.

5. Keeping to the plan
5.1 At least 94 of every hundred containers are to arrive on time.
5.2 A sea shipment is treated as late once it is more than 72 hours behind the planned arrival.
5.3 For each shipment that arrives late the Coordinator credits the Exporter with Rs 6,000.
5.4 These credits stop at Rs 1,50,000 in any calendar quarter.

6. Papers
The signed delivery note, or the terminal's gate-out slip, reaches the Exporter within 36 hours of the handover.

7. Insurance
The Exporter keeps its own marine cover of Rs 3 crore for any one vessel. The policy is renewed on 1 June each year.

8. Care of the cargo
Pepper takes up smell and damp faster than people think.
(a) Every container is swept, dry and free of odour before the first bag goes in.
(b) Hang four desiccant strips in each box, two on either wall.
(c) Bags are lifted by hand or on slings and are never dragged with hooks.

9. Law
Indian law applies. The courts at Ernakulam decide any dispute.

Signed at Kochi for the Exporter by Annamma Pothen, Director.` },
    { name: B, kind: 'annex', content: `
SCHEDULE B TO KPE/FC/2026/07 (made-up document)
When something goes wrong

The Exporter's desk gives each problem a level. The Coordinator then has this long:

Level       Example                                   First answer     Solved
Critical    box off the vessel, cargo wet             1 hour           8 hours
High        cut-off at risk                           4 hours          24 hours
Medium      wrong mark on a document                  8 hours          72 hours
Low         question on an old bill                   24 hours         5 working days

Hours are hours on the clock, by day and by night. The desk took 640 calls last season, of which 11 were critical.` },
    { name: R, kind: 'rates', content: `
"Ocean freight, made-up figures",,,,
"20 ft container, USD per container, all surcharges in",,,,
"For sailings from 1 December 2026 to 31 March 2027",,,,
,,,,
Port of loading,Port of discharge,Bluewake Lines,Corvanta Shipping,Nordhaven Ocean
Cochin,Rotterdam,1480,1525,1610
Cochin,Hamburg,1540,no quote,1635
Cochin,Jebel Ali,410,395,465` },
    { name: S, kind: 'shipments', content: `
Sailing list (made-up data),,,,,,
Shipment,Line,From,To,Boxes,Sails on,Planned arrival
KPE-S-1041,Bluewake Lines,Cochin,Rotterdam,1,12 Dec 2026,9 Jan 2027
KPE-S-1042,Nordhaven Ocean,Cochin,Hamburg,1,19 Dec 2026,18 Jan 2027
KPE-S-1043,Corvanta Shipping,Cochin,Jebel Ali,1,2 Jan 2027,8 Jan 2027
KPE-S-1044,Corvanta Shipping,Cochin,Rotterdam,1,9 Jan 2027,6 Feb 2027` },
    { name: O, kind: 'orders', content: `
Export orders open on 26 December 2026 (made-up data),,,,,
Order,Buyer,Goods,Bags,Gross weight kg,Goes with
EX-2201,Kruidhof Specerijen,Black pepper 550 g/l,320,"16,160",KPE-S-1041
EX-2202,Hansekontor Gewuerze,Cardamom 8 mm,90,"4,590",KPE-S-1042
EX-2202,Hansekontor Gewuerze,Nutmeg with shell,60,"3,060",KPE-S-1042
EX-2203,Bayt Al Bahar Foods,Black pepper cleaned,160,"8,080",KPE-S-1043
EX-2204,Kruidhof Specerijen,White pepper,240,"12,120",KPE-S-1044` },
    { name: P, kind: 'sites', content: `
Our premises (made-up addresses),,,,
Site,Address,Town,What happens there,Remarks
Mattancherry Godown 2,Jew Town Road 14,Kochi,Storage,Lorries are taken in up to 5.30 pm and not later
Aluva Grading Unit,Periyar Lane 3,Aluva,Cleaning and grading,
Vallarpadam Stuffing Yard,Container Road Plot 9,Kochi,Stuffing of boxes,` },
    { name: M, kind: 'mail', content: `
From: Biju Tharakan, dispatch, Kuttanadan Peppervine Exports (made-up person, made-up mail)
To: the coordination desk
Date: 26 December 2026
Subject: three small things

Good morning,

One. EX-2204: our order sheet shows 12,120 kg but yesterday's weighbridge slip reads 12,210 kg. I have not found out which is right.

Two. The Hamburg buyer has had flavour trouble before. Do not stuff nutmeg in the same box as cardamom, even if it means a half-empty box.

Three. On the phone we said that a lorry reaching the stuffing yard more than 6 hours behind its time should count as late. It is not in the
agreement, and Annamma has not said yes to it yet.

We were 38 people at the Onam lunch, by the way, and you were missed.

Biju` },
  ];
  const f = '2026-12-01', e = '20 ft container';
  return pack('spice-kochi', 'Spice exporter, Kochi (made up)', files, [
    client(C, 'Kuttanadan Peppervine Exports Private Limited', 'between Kuttanadan Peppervine Exports Private Limited, Mattancherry, Kochi 682002 ("the Exporter")'),
    term(C, 'ref', 'KPE/FC/2026/07', 'Agreement number: KPE/FC/2026/07'),
    term(C, 'startAt', '2026-10-01', 'This agreement takes effect on 1 October 2026 and remains in force until 30 September 2028.'),
    term(C, 'renewalAt', '2028-09-30', 'This agreement takes effect on 1 October 2026 and remains in force until 30 September 2028.'),
    term(C, 'noticeDays', 90, "Either side may end the agreement before that date by giving the other ninety days' written notice."),
    term(C, 'paymentDays', 45, "The Coordinator's invoices are payable 45 days after the date on the invoice."),
    term(C, 'onTimeTarget', 0.94, 'At least 94 of every hundred containers are to arrive on time.'),
    term(C, 'late.ocean', 72, 'A sea shipment is treated as late once it is more than 72 hours behind the planned arrival.'),
    term(C, 'penalty.perLate', 6000, 'For each shipment that arrives late the Coordinator credits the Exporter with Rs 6,000.'),
    term(C, 'penalty.cap', 150000, 'These credits stop at Rs 1,50,000 in any calendar quarter.'),
    term(C, 'podH', 36, "The signed delivery note, or the terminal's gate-out slip, reaches the Exporter within 36 hours of the handover."),
    term(M, 'late.road', ask('said only in a mail, not in the agreement, and not yet approved'), 'On the phone we said that a lorry reaching the stuffing yard more than 6 hours behind its time should count as late.'),
    term(B, 'ackH.critical', 1, 'Critical    box off the vessel, cargo wet             1 hour           8 hours'),
    term(B, 'resolveH.critical', 8, 'Critical    box off the vessel, cargo wet             1 hour           8 hours'),
    term(B, 'ackH.high', 4, 'High        cut-off at risk                           4 hours          24 hours'),
    term(B, 'resolveH.high', 24, 'High        cut-off at risk                           4 hours          24 hours'),
    term(B, 'ackH.medium', 8, 'Medium      wrong mark on a document                  8 hours          72 hours'),
    term(B, 'resolveH.medium', 72, 'Medium      wrong mark on a document                  8 hours          72 hours'),
    term(B, 'ackH.low', 24, 'Low         question on an old bill                   24 hours         5 working days'),
    term(B, 'resolveH.low', ask('counts working days, not hours'), 'Low         question on an old bill                   24 hours         5 working days'),
    rate(R, `Bluewake Lines|Cochin|Rotterdam|${e}|${f}`, 1480, '1480'),
    rate(R, `Corvanta Shipping|Cochin|Rotterdam|${e}|${f}`, 1525, '1525'),
    rate(R, `Nordhaven Ocean|Cochin|Rotterdam|${e}|${f}`, 1610, '1610'),
    rate(R, `Bluewake Lines|Cochin|Hamburg|${e}|${f}`, 1540, '1540'),
    rate(R, `Nordhaven Ocean|Cochin|Hamburg|${e}|${f}`, 1635, '1635'),
    rate(R, `Bluewake Lines|Cochin|Jebel Ali|${e}|${f}`, 410, '410'),
    rate(R, `Corvanta Shipping|Cochin|Jebel Ali|${e}|${f}`, 395, '395'),
    rate(R, `Nordhaven Ocean|Cochin|Jebel Ali|${e}|${f}`, 465, '465'),
    order(O, 'EX-2201', 16160, '16,160'),
    order(O, 'EX-2202', 7650, '4,590'),
    order(O, 'EX-2203', 8080, '8,080'),
    order(O, 'EX-2204', ask('the order sheet says 12,120 kg, the mail says the weighbridge read 12,210 kg'), '12,120'),
    ship(S, 'KPE-S-1041', '2027-01-09', '9 Jan 2027'),
    ship(S, 'KPE-S-1042', '2027-01-18', '18 Jan 2027'),
    ship(S, 'KPE-S-1043', '2027-01-08', '8 Jan 2027'),
    ship(S, 'KPE-S-1044', '2027-02-06', '6 Feb 2027'),
    site(P, 'Mattancherry Godown 2'), site(P, 'Aluva Grading Unit'), site(P, 'Vallarpadam Stuffing Yard'),
    hand(C, 'swept, dry and free of odour', 'text', 'Every container is swept, dry and free of odour before the first bag goes in.'),
    hand(C, 'four desiccant strips', 'text', 'Hang four desiccant strips in each box, two on either wall.'),
    hand(C, 'never dragged with hooks', 'text', 'Bags are lifted by hand or on slings and are never dragged with hooks.'),
    hand(P, 'taken in up to 5.30 pm', '17:30', 'Lorries are taken in up to 5.30 pm and not later'),
    hand(M, 'do not stuff nutmeg in the same box as cardamom', 'text', 'Do not stuff nutmeg in the same box as cardamom, even if it means a half-empty box.'),
  ], [
    { phrase: 'a turnover of Rs 148 crore', file: C, why: 'the size of the company, not a cap or a penalty' },
    { phrase: 'usually about 0.15 per cent', file: C, why: 'a bank charge between the client and its bank' },
    { phrase: 'marine cover of Rs 3 crore for any one vessel', file: C, why: 'insurance cover, not a penalty cap' },
    { phrase: 'renewed on 1 June each year', file: C, why: 'the insurance policy renews, not the agreement' },
    { phrase: '640 calls last season, of which 11 were critical', file: B, why: 'a count of calls, not a response time' },
    { phrase: 'no quote', file: R, why: 'the carrier gave no price for this lane' },
    { phrase: 'We were 38 people at the Onam lunch', file: M, why: 'small talk' },
  ]);
}

// =====================================================================================================
// 2. Bicycle parts, Tilburg. Tidy. The agreement is in questions and answers.
// =====================================================================================================
function bikes(): Pack {
  const C = 'How we work together - questions and answers.txt', R = 'Road prices winter.csv', S = 'Loads planned.csv', O = 'Orders week 53 and 1.csv',
    P = 'Addresses.csv', M = 'Mail Lyon and other news.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `
How we work together: questions and answers
Fietskrans Onderdelen B.V. and its transport coordinator
(Everything here is made up. No such company exists.)

Q. Who are you, exactly?
A. In the trade register we are Fietskrans Onderdelen B.V., Tilburg. On our boxes you will only see "Fietskrans".
   We make spokes, hubs and rims, with 34 people, and sold for EUR 11.2 million last year.

Q. What number do I put on my letters?
A. FO-LOG-118. That is our file number for this agreement.

Q. When does it begin and when is it over?
A. It begins on 1 January 2026. It is over on 31 December 2027, unless we both sign a new one.

Q. And if one of us wants to stop sooner?
A. Then he writes to the other at least 60 days ahead.

Q. When do I get my money?
A. Send the invoice once the goods are delivered. We pay it within 30 days of receiving it.

Q. How many deliveries have to be on time?
A. 97 per cent, counted over each quarter.

Q. When is a truck late?
A. After two hours. Turning up 40 minutes after the slot is a nuisance, but nobody will call it late.

Q. We also send samples by plane. When are those late?
A. Twelve hours after the planned landing.

Q. What does being late cost me?
A. EUR 75 for each late shipment. Over a whole month it never comes to more than EUR 1,500.

Q. How fast do you want the signed CMR?
A. A scan within 24 hours of unloading. The paper itself we do not need.

Q. Something has gone wrong. What now?
A. Critical means a customer's assembly line is standing still: ring us back within 30 minutes and have it solved within 6 hours.
   High means it will stand still tomorrow: ring us back within 2 hours and have it solved within 24 hours.
   Everything else can go by ordinary mail, we are not in a hurry.

Q. What do your drivers have to know?
A. Pallets with spokes are top-heavy, so strap each one at two heights.
   Cartons with carbon rims travel upright, never flat.
   The dock in Tilburg shuts at 16:00 and the doorman goes home with the key.

Q. Are you insured?
A. Yes, up to EUR 250,000 a truck, with our own insurer.` },
    { name: R, kind: 'rates', content: `
Road prices (fictional),,,,,,
"In euro, per full trailer, diesel and toll included",,,,,,
Haulier,From,To,Trailer,Price,Valid from,Valid until
Kadezicht Transport,Tilburg,Lyon,Mega trailer,1180,2026-12-01,2027-05-31
Kadezicht Transport,Tilburg,Milan,Mega trailer,1465,2026-12-01,2027-05-31
Kadezicht Transport,Tilburg,Poznan,Box trailer,990,2026-12-01,2027-05-31
Elzenbach Fracht,Tilburg,Lyon,Mega trailer,1145,2026-11-01,2027-04-30
Elzenbach Fracht,Tilburg,Milan,Mega trailer,1420,2026-06-15,2026-12-15
Brennernord Trasporti,Tilburg,Milan,Mega trailer,1510,2027-01-01,2027-06-30
Brennernord Trasporti,Milan,Tilburg,Box trailer,1275,2027-01-01,2027-06-30` },
    { name: S, kind: 'shipments', content: `
Loads planned (made-up data),,,,,,
Load no.,Haulier,From,To,Pick-up day,Planned delivery,Trailer
FO-7701,Kadezicht Transport,Tilburg,Lyon,2026-12-29,2026-12-31,Mega trailer
FO-7702,Elzenbach Fracht,Tilburg,Milan,2027-01-04,2027-01-07,Mega trailer
FO-7703,Kadezicht Transport,Tilburg,Poznan,2027-01-05,2027-01-08,Box trailer
FO-7704,Brennernord Trasporti,Milan,Tilburg,2027-01-11,2027-01-14,Box trailer` },
    { name: O, kind: 'orders', content: `
Orders for weeks 53 and 1 (made-up data),,,,
Order,Load no.,Article,Pallets,Gross kilos
P-55120,FO-7701,Spokes 2.0 mm black,14,9870
P-55121,FO-7702,Hubs rear 142 mm,10,5240
P-55121,FO-7702,Rims alu 28 inch,12,3360
P-55124,FO-7703,Spokes 1.8 mm silver,9,6345
P-55127,FO-7704,Returned rims,6,1590` },
    { name: P, kind: 'sites', content: `
Addresses (made up),,,,
Name,Street,Postcode and town,Country,Good to know
Tilburg Main Warehouse,Spaakweg 7,5015 TX Tilburg,NL,
Lyon Service Hub,Rue des Rayons 21,69007 Lyon,FR,
Milano Assembly,Via del Mozzo 4,20151 Milano,IT,Unloading from the side only
Poznan Returns Depot,ul. Szprychowa 12,61-001 Poznan,PL,Ring Agnieszka half an hour before you arrive` },
    { name: M, kind: 'mail', content: `
From: Joke Verspaak, Fietskrans (made-up person)
Date: 24 December 2026
Subject: Lyon, and other news

Dear all,

A small change at Lyon. From now on drivers wear safety shoes and a yellow vest there, or they stay in the cab.

The rest is only news. We sent out 18,400 wheel sets this year, 900 more than in 2025, and Piet leaves us after 31 years.
In March we move the office, the warehouse stays where it is.

Happy Christmas,
Joke` },
  ];
  return pack('bikes-tilburg', 'Bicycle parts maker, Tilburg (made up)', files, [
    client(C, 'Fietskrans Onderdelen B.V.', 'In the trade register we are Fietskrans Onderdelen B.V., Tilburg.'),
    term(C, 'ref', 'FO-LOG-118', 'FO-LOG-118. That is our file number for this agreement.'),
    term(C, 'startAt', '2026-01-01', 'It begins on 1 January 2026.'),
    term(C, 'renewalAt', '2027-12-31', 'It is over on 31 December 2027, unless we both sign a new one.'),
    term(C, 'noticeDays', 60, 'Then he writes to the other at least 60 days ahead.'),
    term(C, 'paymentDays', 30, 'We pay it within 30 days of receiving it.'),
    term(C, 'onTimeTarget', 0.97, '97 per cent, counted over each quarter.'),
    term(C, 'late.road', 2, 'Q. When is a truck late? A. After two hours.'),
    term(C, 'late.air', 12, 'When are those late? A. Twelve hours after the planned landing.'),
    term(C, 'penalty.perLate', ask('in euro, not in rupees'), 'EUR 75 for each late shipment.'),
    term(C, 'penalty.cap', ask('in euro, not in rupees'), 'Over a whole month it never comes to more than EUR 1,500.'),
    term(C, 'podH', 24, 'A scan within 24 hours of unloading.'),
    term(C, 'ackH.critical', 0.5, "Critical means a customer's assembly line is standing still: ring us back within 30 minutes and have it solved within 6 hours."),
    term(C, 'resolveH.critical', 6, "Critical means a customer's assembly line is standing still: ring us back within 30 minutes and have it solved within 6 hours."),
    term(C, 'ackH.high', 2, 'High means it will stand still tomorrow: ring us back within 2 hours and have it solved within 24 hours.'),
    term(C, 'resolveH.high', 24, 'High means it will stand still tomorrow: ring us back within 2 hours and have it solved within 24 hours.'),
    rate(R, 'Kadezicht Transport|Tilburg|Lyon|Mega trailer|2026-12-01', 1180, '1180'),
    rate(R, 'Kadezicht Transport|Tilburg|Milan|Mega trailer|2026-12-01', 1465, '1465'),
    rate(R, 'Kadezicht Transport|Tilburg|Poznan|Box trailer|2026-12-01', 990, '990'),
    rate(R, 'Elzenbach Fracht|Tilburg|Lyon|Mega trailer|2026-11-01', 1145, '1145'),
    rate(R, 'Elzenbach Fracht|Tilburg|Milan|Mega trailer|2026-06-15', ask('ran out on 15 December 2026; load FO-7702 leaves with this haulier on 4 January 2027'), '1420'),
    rate(R, 'Brennernord Trasporti|Tilburg|Milan|Mega trailer|2027-01-01', 1510, '1510'),
    rate(R, 'Brennernord Trasporti|Milan|Tilburg|Box trailer|2027-01-01', 1275, '1275'),
    order(O, 'P-55120', 9870, '9870'),
    order(O, 'P-55121', 8600, '5240'),
    order(O, 'P-55124', 6345, '6345'),
    order(O, 'P-55127', 1590, '1590'),
    ship(S, 'FO-7701', '2026-12-31', '2026-12-31'),
    ship(S, 'FO-7702', '2027-01-07', '2027-01-07'),
    ship(S, 'FO-7703', '2027-01-08', '2027-01-08'),
    ship(S, 'FO-7704', '2027-01-14', '2027-01-14'),
    site(P, 'Tilburg Main Warehouse'), site(P, 'Lyon Service Hub'), site(P, 'Milano Assembly'), site(P, 'Poznan Returns Depot'),
    hand(C, 'strap each one at two heights', 'text', 'Pallets with spokes are top-heavy, so strap each one at two heights.'),
    hand(C, 'travel upright, never flat', 'text', 'Cartons with carbon rims travel upright, never flat.'),
    hand(C, 'shuts at 16:00', '16:00', 'The dock in Tilburg shuts at 16:00 and the doorman goes home with the key.'),
    hand(P, 'from the side only', 'text', 'Unloading from the side only'),
    hand(P, 'half an hour before you arrive', 'text', 'Ring Agnieszka half an hour before you arrive'),
    hand(M, 'safety shoes and a yellow vest', 'text', 'From now on drivers wear safety shoes and a yellow vest there, or they stay in the cab.'),
  ], [
    { phrase: 'sold for EUR 11.2 million last year', file: C, why: 'sales, not a term' },
    { phrase: 'Turning up 40 minutes after the slot', file: C, why: 'named as an example of what is NOT late' },
    { phrase: 'up to EUR 250,000 a truck', file: C, why: 'insurance cover, not a penalty cap' },
    { phrase: '18,400 wheel sets this year', file: M, why: 'news on sales' },
    { phrase: 'Piet leaves us after 31 years', file: M, why: 'news on a person' },
  ]);
}

// =====================================================================================================
// 3. Gears for vehicles, Pune. Tidy. Terms in a table; one carrier has two truck sizes.
// =====================================================================================================
function gears(): Pack {
  const C = 'Transport contract BGW.txt', A = 'Annexure II - trouble calls.txt', R = 'FTL rates winter.csv', S = 'Despatch plan.csv', O = 'Schedule lines.csv',
    P = 'Plants and customers.csv', M = 'Mail from stores.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `
BHIMTHADI GEARWORKS PRIVATE LIMITED
Chakan Industrial Area, Pune
TRANSPORT CONTRACT  (MADE-UP SPECIMEN, NOT A REAL COMPANY)

PART A - PARTICULARS

Contract no.                    BGW-T-0093
Principal                       Bhimthadi Gearworks Private Limited
In force from                   1 April 2026
Runs out on                     31 March 2027
Notice to close                 30 days, in writing
Credit period                   60 days from receipt of bill
On-time delivery                96% of trips in the month
Trip counted late after         3 hours beyond the planned time
Deduction for delay             Rs 1,500 per day of delay
Ceiling on deduction            Rs 12,000 per trip
POD                             scanned copy within 48 hours of unloading
Bank guarantee held             Rs 10,00,000
Vendor code                     700318

PART B - GENERAL

The Principal is certified to IATF 16949 and has run three shifts at Chakan since 2011. About 1,400 gear sets leave the plant each day.
The transporter keeps his own goods-in-transit cover of at least Rs 50 lakh a vehicle.

PART C - ON THE ROAD

i.   Gear crates are lashed to the floor with ratchet belts; rope is not accepted.
ii.  A tarpaulin goes over the load even in a closed body, as rust is the first reason for rejection.
iii. Crates in blue paint are finished parts and are stacked two high at the most.` },
    { name: A, kind: 'annex', content: `
ANNEXURE II to BGW-T-0093 (made-up)
Trouble calls

A call is critical when the customer's line will stop. Such a call is acknowledged in 15 minutes and closed in 4 hours.
A call is high when stock at the customer is under one shift. It is acknowledged in 1 hour and closed in 12 hours.
A call is medium in all other cases. It is acknowledged in 4 hours and closed in 36 hours.

In the last audit the auditor listened to 25 calls and found 2 that had not been logged.` },
    { name: R, kind: 'rates', content: `
"FULL TRUCK RATES (made-up). Rs per trip, GST extra",,,,,
"Applicable 15-11-2026 to 15-02-2027",,,,,
From,To,Veerdhaval Roadlines 32 ft MXL,Veerdhaval Roadlines 22 ft,Krishnakath Carriers 32 ft MXL,Panchaganga Haulage 32 ft MXL
Chakan,Hosur,62500,47800,60900,64000
Chakan,Sanand,44200,33900,,43100
Chakan,Pithampur,41800,31500,40250,42600` },
    { name: S, kind: 'shipments', content: `
DESPATCH PLAN (made-up),,,,,,
Trip ID,Transporter,Truck,From,To,Leaves,Plan ETA
BGW-D-5510,Veerdhaval Roadlines,32 ft MXL,Chakan,Hosur,28-Dec-26,30-Dec-26
BGW-D-5511,Panchaganga Haulage,32 ft MXL,Chakan,Sanand,28-Dec-26,29-Dec-26
BGW-D-5512,Krishnakath Carriers,32 ft MXL,Chakan,Pithampur,02-Jan-27,03-Jan-27
BGW-D-5513,Veerdhaval Roadlines,22 ft,Chakan,Hosur,05-Jan-27,07-Jan-27` },
    { name: O, kind: 'orders', content: `
SCHEDULE LINES (made-up),,,,,
Schedule no.,Trip ID,Part,Crates,Weight (tonnes),Plant
SCH-90211,BGW-D-5510,Ring gear RG-14,28,8.4,Chakan
SCH-90211,BGW-D-5510,Pinion PN-14,12,3.1,Chakan
SCH-90214,BGW-D-5511,Shaft MS-02,30,9.75,Chakan
SCH-90215,BGW-D-5512,Ring gear RG-09,36,11.2,Chakan
SCH-90219,BGW-D-5513,Sun gear SG-07,15,4.05,Chakan` },
    { name: P, kind: 'sites', content: `
PLANTS AND CUSTOMERS (made-up),,,
Location,Address,City,Gate instruction
Chakan Plant A,Gat No. 211,Pune,
Hosur Line Store,SIPCOT Plot 88,Hosur,Report at the gate by 14:00 at the latest or wait for the next day
Sanand Cross Dock,GIDC Shed 5,Sanand,` },
    { name: M, kind: 'mail', content: `
From: Sunil Ghorpade, Stores, Bhimthadi Gearworks (this is a made-up mail)
Date: 23/12/2026
Subject: bills and one rate

Dear sir,

Accounts tell me that from now on bills are being cleared at 75 days. Your contract paper still says 60. Kindly take it up with them.

Second thing, Veerdhaval's own quotation for Hosur in the 22 ft reads Rs 48,700 while the rate sheet I sent you has Rs 47,800. I am asking them.

Our cricket match against Pithampur is on the 17th, 25 overs a side.

Regards,
Sunil` },
  ];
  const f = '2026-11-15';
  return pack('gears-pune', 'Gear maker, Pune (made up)', files, [
    client(C, 'Bhimthadi Gearworks Private Limited', 'Principal                       Bhimthadi Gearworks Private Limited'),
    term(C, 'ref', 'BGW-T-0093', 'Contract no.                    BGW-T-0093'),
    term(C, 'startAt', '2026-04-01', 'In force from                   1 April 2026'),
    term(C, 'renewalAt', '2027-03-31', 'Runs out on                     31 March 2027'),
    term(C, 'noticeDays', 30, 'Notice to close                 30 days, in writing'),
    term(C, 'paymentDays', ask('the contract says 60 days, the mail says bills are now cleared at 75 days'), 'Credit period                   60 days from receipt of bill'),
    term(C, 'onTimeTarget', 0.96, 'On-time delivery                96% of trips in the month'),
    term(C, 'late.road', 3, 'Trip counted late after         3 hours beyond the planned time'),
    term(C, 'penalty.perDay', 1500, 'Deduction for delay             Rs 1,500 per day of delay'),
    term(C, 'penalty.cap', 12000, 'Ceiling on deduction            Rs 12,000 per trip'),
    term(C, 'podH', 48, 'POD                             scanned copy within 48 hours of unloading'),
    term(A, 'ackH.critical', 0.25, "A call is critical when the customer's line will stop. Such a call is acknowledged in 15 minutes and closed in 4 hours."),
    term(A, 'resolveH.critical', 4, "A call is critical when the customer's line will stop. Such a call is acknowledged in 15 minutes and closed in 4 hours."),
    term(A, 'ackH.high', 1, 'A call is high when stock at the customer is under one shift. It is acknowledged in 1 hour and closed in 12 hours.'),
    term(A, 'resolveH.high', 12, 'A call is high when stock at the customer is under one shift. It is acknowledged in 1 hour and closed in 12 hours.'),
    term(A, 'ackH.medium', 4, 'A call is medium in all other cases. It is acknowledged in 4 hours and closed in 36 hours.'),
    term(A, 'resolveH.medium', 36, 'A call is medium in all other cases. It is acknowledged in 4 hours and closed in 36 hours.'),
    rate(R, `Veerdhaval Roadlines|Chakan|Hosur|32 ft MXL|${f}`, 62500, '62500'),
    rate(R, `Veerdhaval Roadlines|Chakan|Hosur|22 ft|${f}`, ask("the sheet says Rs 47,800, the mail says the carrier's own quotation reads Rs 48,700"), '47800'),
    rate(R, `Krishnakath Carriers|Chakan|Hosur|32 ft MXL|${f}`, 60900, '60900'),
    rate(R, `Panchaganga Haulage|Chakan|Hosur|32 ft MXL|${f}`, 64000, '64000'),
    rate(R, `Veerdhaval Roadlines|Chakan|Sanand|32 ft MXL|${f}`, 44200, '44200'),
    rate(R, `Veerdhaval Roadlines|Chakan|Sanand|22 ft|${f}`, 33900, '33900'),
    rate(R, `Panchaganga Haulage|Chakan|Sanand|32 ft MXL|${f}`, 43100, '43100'),
    rate(R, `Veerdhaval Roadlines|Chakan|Pithampur|32 ft MXL|${f}`, 41800, '41800'),
    rate(R, `Veerdhaval Roadlines|Chakan|Pithampur|22 ft|${f}`, 31500, '31500'),
    rate(R, `Krishnakath Carriers|Chakan|Pithampur|32 ft MXL|${f}`, 40250, '40250'),
    rate(R, `Panchaganga Haulage|Chakan|Pithampur|32 ft MXL|${f}`, 42600, '42600'),
    order(O, 'SCH-90211', 11500, '8.4'),
    order(O, 'SCH-90214', 9750, '9.75'),
    order(O, 'SCH-90215', 11200, '11.2'),
    order(O, 'SCH-90219', 4050, '4.05'),
    ship(S, 'BGW-D-5510', '2026-12-30', '30-Dec-26'),
    ship(S, 'BGW-D-5511', '2026-12-29', '29-Dec-26'),
    ship(S, 'BGW-D-5512', '2027-01-03', '03-Jan-27'),
    ship(S, 'BGW-D-5513', '2027-01-07', '07-Jan-27'),
    site(P, 'Chakan Plant A'), site(P, 'Hosur Line Store'), site(P, 'Sanand Cross Dock'),
    hand(C, 'lashed to the floor with ratchet belts', 'text', 'Gear crates are lashed to the floor with ratchet belts; rope is not accepted.'),
    hand(C, 'tarpaulin goes over the load', 'text', 'A tarpaulin goes over the load even in a closed body, as rust is the first reason for rejection.'),
    hand(C, 'stacked two high at the most', 'text', 'Crates in blue paint are finished parts and are stacked two high at the most.'),
    hand(P, 'by 14:00 at the latest', '14:00', 'Report at the gate by 14:00 at the latest or wait for the next day'),
  ], [
    { phrase: 'Bank guarantee held             Rs 10,00,000', file: C, why: 'a guarantee, not the ceiling on deductions' },
    { phrase: 'Vendor code                     700318', file: C, why: 'a vendor code, not the contract number' },
    { phrase: 'cover of at least Rs 50 lakh a vehicle', file: C, why: 'insurance cover, not a cap' },
    { phrase: 'About 1,400 gear sets leave the plant each day', file: C, why: 'output, not a term' },
    { phrase: 'listened to 25 calls and found 2', file: A, why: 'an audit result, not a response time' },
    { phrase: '25 overs a side', file: M, why: 'small talk' },
  ]);
}

// =====================================================================================================
// 4. Injectables, Hyderabad. Ordinary. Legal prose; air freight by the kilo.
// =====================================================================================================
function pharma(): Pack {
  const C = 'MSA logistics signed.txt', A = 'Annexure C cold chain.txt', R = 'Freight quotes Nov onwards.csv', S = 'Consignment tracker.csv', O = 'Sales orders pending.csv',
    P = 'Stock points.csv', M = 'FW excursion call and tracker.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `
MASTER SERVICES AGREEMENT
[SIMULATED DOCUMENT. All parties and facts are invented.]

This Agreement, bearing reference GVL/MSA/LOG/26-11, is entered into at Hyderabad by and between Golkonda Vialcare Laboratories Limited,
a company having its registered office at Shameerpet, Hyderabad (hereinafter "GVL"), and the Service Provider.

WHEREAS GVL fills about 40 million vials a year at a plant first licensed in 2009; and WHEREAS GVL wishes to entrust the movement of its
finished goods to the Service Provider;

NOW THIS AGREEMENT WITNESSETH:

1. TERM. The Agreement commences on the first day of June 2026 and, unless brought to an end sooner, expires on 31 May 2029.

2. TERMINATION. Either party may terminate for convenience upon three months' prior notice in writing.

3. FEES. The Service Provider shall raise its invoices fortnightly. GVL shall settle each invoice not later than fifty (50) days from the date on
which it was received. GVL shall deduct tax at source at 2% as the law requires.

4. SERVICE LEVEL. The Service Provider shall deliver not less than 98.5% of consignments on time in every calendar month.
For this purpose a consignment sent by air is late if it reaches the consignee's door more than 6 hours after the planned time, and a
consignment sent by road is late if it does so more than 4 hours after the planned time.

5. DEDUCTIONS. For every late consignment GVL may deduct Rs 10,000, save that where the consignment is temperature controlled the deduction
shall be Rs 25,000. The aggregate of all deductions in a calendar month shall not exceed Rs 4,00,000.

6. PROOF OF DELIVERY. The Service Provider shall upload the consignee's signed acknowledgement within twenty-four hours of delivery.

7. RECORDS. The Service Provider shall preserve all distribution records for seven years and shall produce them within 48 hours of a demand
by the drugs inspector.

8. INSURANCE. GVL maintains a transit policy with a limit of Rs 5 crore per conveyance.

IN WITNESS WHEREOF the parties have set their hands on 22 May 2026.` },
    { name: A, kind: 'annex', content: `
ANNEXURE C (simulated)
COLD CHAIN - NOTES FOR EVERYONE WHO TOUCHES A BOX

Our vials spoil quietly. Nobody can see that a vial was warm for an hour.

- Boxes with the blue band are kept between 2 and 8 degrees C from the cold room door to the consignee's fridge.
- A data logger rides inside every box, switched on. It comes back to us with the proof of delivery.
- At the airport a box may not be left standing on the tarmac. Not for ten minutes, not in winter.
- If the journey runs past 48 hours, dry ice has to be topped up on the way.

Background: the stability study ran for 36 months at 25 degrees C, and 0.4 per cent of the vials were set aside.` },
    { name: R, kind: 'rates', content: `
Freight quotes - simulated,,,,,,,,
Carrier,Origin,Destn,Equipment,Quote,Basis,Curr,Valid from,Valid till
Halcyra Air Cargo,Hyderabad,Frankfurt,,245,per kg,INR,1-Nov-26,31-Jan-27
Halcyra Air Cargo,Hyderabad,Johannesburg,,268,per kg,INR,1-Nov-26,31-Jan-27
Zephyrine Cargo,Hyderabad,Frankfurt,,238,per kg,INR,15-Nov-26,28-Feb-27
Zephyrine Cargo,Hyderabad,Nairobi,,205,,INR,15-Nov-26,28-Feb-27
Meridian Kite Airfreight,Hyderabad,Sao Paulo,,412,per kg,INR,1-Dec-26,28-Feb-27
Meridian Kite Airfreight,Hyderabad,Johannesburg,,259,per kg,INR,1-Sep-26,30-Nov-26
Himkavach Reefers,Hyderabad,Bhiwandi,Reefer 20 ft,"78,000",per trip,INR,1-Dec-26,31-Mar-27` },
    { name: S, kind: 'shipments', content: `
Consignment tracker - simulated,,,,,,,
GVL ref,Carrier,To,Mode,Flown / left on,Planned at door,Latest news,Boxes
GV/26/0912,Halcyra Air Cargo,Frankfurt,Air,28 Dec 2026,31 Dec 2026,booked,48
GV/26/0913,Meridian Kite Airfreight,Johannesburg,Air,2 Jan 2027,4 Jan 2027,awaiting permit,30
GV/26/0914,Himkavach Reefers,Bhiwandi,Road,29 Dec 2026,30 Dec 2026,truck named,110
GV/26/0915,Zephyrine Cargo,Nairobi,Air,3 Jan 2027,5 Jan 2027,booked,22
GV/26/0916,Meridian Kite Airfreight,Sao Paulo,Air,8 Jan 2027,12 Jan 2027,not booked,75` },
    { name: O, kind: 'orders', content: `
Sales orders pending - simulated,,,,
SO no,Goes in,Product,Pack,Weight
SO/7781,GV/26/0912,Ceftrivane inj 1 g,48 boxes,640 kg
SO/7782,GV/26/0913,Ceftrivane inj 1 g,30 boxes,410 kg
SO/7785,GV/26/0914,Mixed vials,110 boxes,1.2 t
SO/7786,GV/26/0915,Oxylenta inj 5 ml,22 boxes,385
SO/7790,GV/26/0916,Ceftrivane inj 500 mg,45 boxes,520 kg
SO/7790,GV/26/0916,Oxylenta inj 5 ml,30 boxes,365 kg` },
    { name: P, kind: 'sites', content: `
Stock points - simulated,,,
Stock point,Address,Licence no.,Note
Shameerpet Plant 1,"Survey 77, Shameerpet",TS/2009/114,
Shamshabad Cold Store,"Cargo Road 6, Shamshabad",TS/2018/402,"Vehicles that come later than 7 pm are turned back"
Bhiwandi Depot,"Gala 12, Purna Village",MH/2015/733,` },
    { name: M, kind: 'mail', content: `
---- Forwarded message (simulated) ----
From: Dr Lalitha Yerramilli, Quality, Golkonda Vialcare
Date: Fri, 25 Dec 2026
Subject: Excursion call, and tracker

Dear team,

After last week's scare I would like temperature excursions treated as critical, with an answer inside 1 hour and the matter solved inside 8 hours.
I know the agreement is silent on this. Legal will write it in some day.

GV/26/0915 is to be at the Nairobi door on 7 January, says our distributor. The tracker has 5 January. Which one do you have?

One request for Bhiwandi: the driver should hand the box to a pharmacist, not to the watchman.

We had 3 excursions in 2026 against 9 in 2025, so thank you.

Lalitha` },
  ];
  return pack('pharma-hyderabad', 'Injectables maker, Hyderabad (made up)', files, [
    client(C, 'Golkonda Vialcare Laboratories Limited', 'is entered into at Hyderabad by and between Golkonda Vialcare Laboratories Limited,'),
    term(C, 'ref', 'GVL/MSA/LOG/26-11', 'This Agreement, bearing reference GVL/MSA/LOG/26-11, is entered into at Hyderabad'),
    term(C, 'startAt', '2026-06-01', 'The Agreement commences on the first day of June 2026 and, unless brought to an end sooner, expires on 31 May 2029.'),
    term(C, 'renewalAt', '2029-05-31', 'The Agreement commences on the first day of June 2026 and, unless brought to an end sooner, expires on 31 May 2029.'),
    term(C, 'noticeDays', ask('the notice is given in months'), "Either party may terminate for convenience upon three months' prior notice in writing."),
    term(C, 'paymentDays', 50, 'GVL shall settle each invoice not later than fifty (50) days from the date on which it was received.'),
    term(C, 'onTimeTarget', 0.985, 'The Service Provider shall deliver not less than 98.5% of consignments on time in every calendar month.'),
    term(C, 'late.air', 6, "a consignment sent by air is late if it reaches the consignee's door more than 6 hours after the planned time"),
    term(C, 'late.road', 4, 'a consignment sent by road is late if it does so more than 4 hours after the planned time.'),
    term(C, 'penalty.perLate', ask('two amounts: Rs 10,000, or Rs 25,000 when the goods are temperature controlled'), 'For every late consignment GVL may deduct Rs 10,000, save that where the consignment is temperature controlled the deduction shall be Rs 25,000.'),
    term(C, 'penalty.cap', 400000, 'The aggregate of all deductions in a calendar month shall not exceed Rs 4,00,000.'),
    term(C, 'podH', 24, "The Service Provider shall upload the consignee's signed acknowledgement within twenty-four hours of delivery."),
    term(M, 'ackH.critical', ask('asked for in a mail only; the agreement does not have it'), 'I would like temperature excursions treated as critical, with an answer inside 1 hour and the matter solved inside 8 hours.'),
    term(M, 'resolveH.critical', ask('asked for in a mail only; the agreement does not have it'), 'I would like temperature excursions treated as critical, with an answer inside 1 hour and the matter solved inside 8 hours.'),
    rate(R, 'Halcyra Air Cargo|Hyderabad|Frankfurt|*|2026-11-01', 245, '245'),
    rate(R, 'Halcyra Air Cargo|Hyderabad|Johannesburg|*|2026-11-01', 268, '268'),
    rate(R, 'Zephyrine Cargo|Hyderabad|Frankfurt|*|2026-11-15', 238, '238'),
    rate(R, 'Zephyrine Cargo|Hyderabad|Nairobi|*|2026-11-15', ask('the sheet does not say per what'), '205'),
    rate(R, 'Meridian Kite Airfreight|Hyderabad|Sao Paulo|*|2026-12-01', 412, '412'),
    rate(R, 'Meridian Kite Airfreight|Hyderabad|Johannesburg|*|2026-09-01', ask('ran out on 30 November 2026; GV/26/0913 flies with this carrier on 2 January 2027'), '259'),
    rate(R, 'Himkavach Reefers|Hyderabad|Bhiwandi|Reefer 20 ft|2026-12-01', 78000, '78,000'),
    order(O, 'SO/7781', 640, '640 kg'),
    order(O, 'SO/7782', 410, '410 kg'),
    order(O, 'SO/7785', 1200, '1.2 t'),
    order(O, 'SO/7786', ask('no unit; the column has both kg and t'), '385'),
    order(O, 'SO/7790', 885, '520 kg'),
    ship(S, 'GV/26/0912', '2026-12-31', '31 Dec 2026'),
    ship(S, 'GV/26/0913', '2027-01-04', '4 Jan 2027'),
    ship(S, 'GV/26/0914', '2026-12-30', '30 Dec 2026'),
    ship(S, 'GV/26/0915', ask('the tracker says 5 January, the mail says 7 January'), '5 Jan 2027'),
    ship(S, 'GV/26/0916', '2027-01-12', '12 Jan 2027'),
    site(P, 'Shameerpet Plant 1'), site(P, 'Shamshabad Cold Store'), site(P, 'Bhiwandi Depot'),
    hand(A, 'between 2 and 8 degrees c', 'text', "Boxes with the blue band are kept between 2 and 8 degrees C from the cold room door to the consignee's fridge."),
    hand(A, 'data logger rides inside every box', 'text', 'A data logger rides inside every box, switched on. It comes back to us with the proof of delivery.'),
    hand(A, 'left standing on the tarmac', 'text', 'At the airport a box may not be left standing on the tarmac.'),
    hand(A, 'dry ice has to be topped up', 'text', 'If the journey runs past 48 hours, dry ice has to be topped up on the way.'),
    hand(P, 'later than 7 pm are turned back', '19:00', 'Vehicles that come later than 7 pm are turned back'),
    hand(M, 'hand the box to a pharmacist', 'text', 'One request for Bhiwandi: the driver should hand the box to a pharmacist, not to the watchman.'),
  ], [
    { phrase: 'deduct tax at source at 2%', file: C, why: 'income tax, not a penalty' },
    { phrase: 'within 48 hours of a demand', file: C, why: 'records for the inspector, not proof of delivery' },
    { phrase: 'distribution records for seven years', file: C, why: 'keeping of records, not the length of the agreement' },
    { phrase: 'a limit of Rs 5 crore per conveyance', file: C, why: 'insurance limit, not a cap on deductions' },
    { phrase: '36 months at 25 degrees C', file: A, why: 'a laboratory study, not a storage instruction' },
    { phrase: '3 excursions in 2026 against 9 in 2025', file: M, why: 'a count' },
  ]);
}

// =====================================================================================================
// 5. Pumps, Rajkot. Ordinary. The agreement is a letter.
// =====================================================================================================
function pumps(): Pack {
  const C = 'Letter of arrangement.txt', R = 'Bhada list.csv', S = 'Dispatch register.csv', O = 'Order book.csv', P = 'Godowns.csv', M = 'Mail Hardik - corrections.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `
JALSETU PUMPS & CASTINGS LLP
Shapar, Rajkot 360024
(a made-up firm and a made-up letter)

Letter no. JPC/L/441                                                  Rajkot, 8 August 2026

Dear Sirs,

It was good to have you at the foundry. As promised I put down what we agreed, so that nobody has to remember it. Please quote our letter
number on every bill.

We begin with you on 15 August 2026 and go on till 14 August 2027. If it does not work out, a word in writing 45 days before is enough; if
the quarrel is only about rates, 20 days will do.

You send your bills by the 5th. We clear them in 21 days from the day they reach us.

With the old transporter nine lorries out of ten came on time and we were not happy. From you we expect 92 out of every hundred.
We will not fight over a lorry that is up to 5 hours behind; after that it is late. With ships we are more patient, and there we start counting
at 96 hours.

For every day that a consignment is behind, we hold back Rs 800. We stop at Rs 8,000 for one consignment, however long it takes.

The LR copy with the receiver's stamp should come on WhatsApp the same evening.

Trouble is of two kinds for us. When it is critical, ring back in one hour and put it right in ten hours. When it is high, you have three hours to
ring back and 30 hours to put it right. For the rest use your good sense.

Now the loading, which my father would tell you himself. Casting crates go to the bottom and motors on top of them, not the other way round.
Wooden crates for Africa carry a fumigation stamp: load them with the stamp facing the door, the customs men there like to see it.

To give you an idea of our size, we send out some 1,900 pumps a month and the furnace pours 22 tonnes a day. My grandfather started with
one lathe in 1961.

Yours faithfully,
Hasmukh Vekariya
Partner, Jalsetu Pumps & Castings LLP` },
    { name: R, kind: 'rates', content: `
BHADA LIST - made-up figures,,,,,,,
Transporter / line,From,To,Vehicle,Bhada,Money,Lagu from,Lagu till
Saurikesh Motor Lines,Rajkot,Mundra,20 ft trailer,18500,Rs per trip,1 Dec 2026,28 Feb 2027
Bhadarvadi Transport,Rajkot,Mundra,20 ft trailer,17900,Rs per trip,1 Dec 2026,28 Feb 2027
Bhadarvadi Transport,Rajkot,Coimbatore,19 ft truck,71000,Rs per trip,1 Dec 2026,28 Feb 2027
Saurikesh Motor Lines,Rajkot,Indore,19 ft truck,26500,Rs per trip,1 Dec 2026,28 Feb 2027
Saurikesh Motor Lines,Rajkot,Indore,14 ft truck,15200,Rs per trip,1 Dec 2026,28 Feb 2027
Pelicarne Line,Mundra,Mombasa,20 ft container,1150,USD per box,10 Dec 2026,31 Mar 2027
Pelicarne Line,Mundra,Dar es Salaam,20 ft container,1240,,10 Dec 2026,31 Mar 2027` },
    { name: S, kind: 'shipments', content: `
DISPATCH REGISTER (made-up),,,,,,
Sr,Disp. no.,By,From,To,Left / will leave,To reach by
1,JD-618,Bhadarvadi Transport,Rajkot,Coimbatore,29/12/2026,03/01/2027
2,JD-619,Pelicarne Line,Mundra,Mombasa,30/12/2026,14/01/2027
3,JD-620,Saurikesh Motor Lines,Rajkot,Indore,31/12/2026,01/01/2027
4,JD-621,Pelicarne Line,Mundra,Dar es Salaam,12/01/2027,29/01/2027
5,JD-622,Saurikesh Motor Lines,Rajkot,Indore,18/01/2027,20/01/2027` },
    { name: O, kind: 'orders', content: `
ORDER BOOK (made-up),,,,,
Order,Party,Item,Nos,Kg each,Total kg
JO-3301,Kovai Agro Stores,Monoblock 5 HP,60,62,3720
JO-3301,Kovai Agro Stores,Submersible 3 HP,40,28,1120
JO-3304,Mwangaza Irrigation,Monoblock 7.5 HP,90,84,7560
JO-3307,Malwa Krishi Kendra,Submersible 3 HP,75,28,2100
JO-3309,Pwani Water Works,Volute casing,110,45,4950
JO-3310,Malwa Krishi Kendra,Monoblock 5 HP,35,62,2170` },
    { name: P, kind: 'sites', content: `
GODOWNS AND YARDS (made-up),,,
Place,Where,Person,Tip
Shapar Foundry,"Shapar, Rajkot",Hasmukhbhai,
Metoda Assembly Shed,"GIDC Metoda, Rajkot",Rekhaben,Loading goes on till 6 in the evening
Mundra Yard 4,"Port Road, Mundra",Imtiyaz,
Coimbatore Dealer Depot,"Avinashi Road, Coimbatore",Selvam,"There is no crane, so send a truck with a tail lift"` },
    { name: M, kind: 'mail', content: `
From: Hardik Vekariya <made-up address>
To: coordinators
Date: 26 December 2026
Subject: corrections

Hello,

Sorry, some corrections to what papa sent (all of this is made-up business, as you know).

Bhadarvadi says Coimbatore is 73,500 now. Our list says 71,000. I will argue with them but don't count on it.

JO-3310 is 2,170 kg in the order book. The boys who packed it wrote 2,710 on the crate. Somebody has to weigh it again.

JD-621: the agent in Dar es Salaam writes that the ship is planned for 2 February. The register has 29 January.

Until the rain cover is repaired, wrap the motors in plastic before they go on the lorry.

I am in Ahmedabad for 3 days for a wedding with 700 guests, so call Rekhaben.

Hardik` },
  ];
  const f = '2026-12-01', g = '2026-12-10';
  return pack('pumps-rajkot', 'Pump maker, Rajkot (made up)', files, [
    client(C, 'Jalsetu Pumps & Castings LLP', 'Partner, Jalsetu Pumps & Castings LLP'),
    term(C, 'ref', 'JPC/L/441', 'Letter no. JPC/L/441'),
    term(C, 'startAt', '2026-08-15', 'We begin with you on 15 August 2026 and go on till 14 August 2027.'),
    term(C, 'renewalAt', '2027-08-14', 'We begin with you on 15 August 2026 and go on till 14 August 2027.'),
    term(C, 'noticeDays', ask('two periods: 45 days, or 20 days when it is about rates'), 'If it does not work out, a word in writing 45 days before is enough; if the quarrel is only about rates, 20 days will do.'),
    term(C, 'paymentDays', 21, 'We clear them in 21 days from the day they reach us.'),
    term(C, 'onTimeTarget', 0.92, 'From you we expect 92 out of every hundred.'),
    term(C, 'late.road', 5, 'We will not fight over a lorry that is up to 5 hours behind; after that it is late.'),
    term(C, 'late.ocean', 96, 'With ships we are more patient, and there we start counting at 96 hours.'),
    term(C, 'penalty.perDay', 800, 'For every day that a consignment is behind, we hold back Rs 800.'),
    term(C, 'penalty.cap', 8000, 'We stop at Rs 8,000 for one consignment, however long it takes.'),
    term(C, 'podH', ask('"the same evening" is not a number of hours'), "The LR copy with the receiver's stamp should come on WhatsApp the same evening."),
    term(C, 'ackH.critical', 1, 'When it is critical, ring back in one hour and put it right in ten hours.'),
    term(C, 'resolveH.critical', 10, 'When it is critical, ring back in one hour and put it right in ten hours.'),
    term(C, 'ackH.high', 3, 'When it is high, you have three hours to ring back and 30 hours to put it right.'),
    term(C, 'resolveH.high', 30, 'When it is high, you have three hours to ring back and 30 hours to put it right.'),
    rate(R, `Saurikesh Motor Lines|Rajkot|Mundra|20 ft trailer|${f}`, 18500, '18500'),
    rate(R, `Bhadarvadi Transport|Rajkot|Mundra|20 ft trailer|${f}`, 17900, '17900'),
    rate(R, `Bhadarvadi Transport|Rajkot|Coimbatore|19 ft truck|${f}`, ask('the list says 71,000, the mail says the carrier now wants 73,500'), '71000'),
    rate(R, `Saurikesh Motor Lines|Rajkot|Indore|19 ft truck|${f}`, 26500, '26500'),
    rate(R, `Saurikesh Motor Lines|Rajkot|Indore|14 ft truck|${f}`, 15200, '15200'),
    rate(R, `Pelicarne Line|Mundra|Mombasa|20 ft container|${g}`, 1150, '1150'),
    rate(R, `Pelicarne Line|Mundra|Dar es Salaam|20 ft container|${g}`, ask('neither the currency nor the unit is said'), '1240'),
    order(O, 'JO-3301', 4840, '3720'),
    order(O, 'JO-3304', 7560, '7560'),
    order(O, 'JO-3307', 2100, '2100'),
    order(O, 'JO-3309', 4950, '4950'),
    order(O, 'JO-3310', ask('the order book says 2,170 kg, the mail says the crate is marked 2,710'), '2170'),
    ship(S, 'JD-618', '2027-01-03', '03/01/2027'),
    ship(S, 'JD-619', '2027-01-14', '14/01/2027'),
    ship(S, 'JD-620', '2027-01-01', '01/01/2027'),
    ship(S, 'JD-621', ask('the register says 29 January, the mail says 2 February'), '29/01/2027'),
    ship(S, 'JD-622', '2027-01-20', '20/01/2027'),
    site(P, 'Shapar Foundry'), site(P, 'Metoda Assembly Shed'), site(P, 'Mundra Yard 4'), site(P, 'Coimbatore Dealer Depot'),
    hand(C, 'casting crates go to the bottom', 'text', 'Casting crates go to the bottom and motors on top of them, not the other way round.'),
    hand(C, 'stamp facing the door', 'text', 'Wooden crates for Africa carry a fumigation stamp: load them with the stamp facing the door, the customs men there like to see it.'),
    hand(P, 'till 6 in the evening', '18:00', 'Loading goes on till 6 in the evening'),
    hand(P, 'send a truck with a tail lift', 'text', 'There is no crane, so send a truck with a tail lift'),
    hand(M, 'wrap the motors in plastic', 'text', 'Until the rain cover is repaired, wrap the motors in plastic before they go on the lorry.'),
  ], [
    { phrase: 'nine lorries out of ten came on time', file: C, why: 'how the old transporter did, not the target' },
    { phrase: 'some 1,900 pumps a month', file: C, why: 'the size of the firm' },
    { phrase: 'the furnace pours 22 tonnes a day', file: C, why: 'the size of the firm, not a weight to move' },
    { phrase: 'Please quote our letter number on every bill', file: C, why: 'an office duty about bills, not an instruction to those who load or deliver' },
    { phrase: 'You send your bills by the 5th', file: C, why: 'when bills are sent, not when they are paid' },
    { phrase: 'I am in Ahmedabad for 3 days', file: M, why: 'an absence, not a period of the arrangement' },
  ]);
}

// =====================================================================================================
// 6. Tiles, Dubai. Ordinary. Lane in one column, currency in the file name, truck in a column.
// =====================================================================================================
function tiles(): Pack {
  const C = 'Logistics terms RAS.txt', A = 'Appendix - unloading and KPI.txt', R = 'Trucking AED per trip.csv', S = 'Truck board.csv', O = 'Warehouse orders.csv',
    P = 'Sites list.csv', M = 'Mail from Farhana.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `
RIMAL AL SAFA TILES TRADING L.L.C, Dubai
Terms for our logistics partner                                     Our ref: RAS-LOG-2026-15
*** made-up company, made-up terms ***

How long
  From 1 September 2026. The last day is 31 August 2028. To leave earlier, 60 days' notice in writing, from either side.

Money
  You bill us once, at the end of the month. The money is with you 40 days after the date of that bill.
  VAT of 5% goes on top.

Being on time
  95% of trucks, month by month.
  Trucks: late when more than 6 hours past the slot. Vessels with our tiles from Mundra: late when more than 48 hours past the planned berthing.
  Late truck: AED 200 off the bill. We never take more than AED 4,000 off one bill.

Proof
  Stamped delivery note, photographed, in our inbox 12 hours after the truck is empty.

Problems                 You answer in        You fix in
  Critical               2 hours              12 hours
  High                   4 hours              24 hours
  Medium                 8 hours              48 hours

About us
  Two showrooms, 86 staff, 1.3 million square metres sold in 2025. Our trade licence was renewed on 14 February 2026.` },
    { name: A, kind: 'annex', content: `
APPENDIX: unloading, and what we measure (made-up)

What we measure
We look at one figure each month: trucks on time. The target is 93%. In November we stood at 91.6%.

Unloading
Tile pallets are never double-stacked, not even empty ones on full ones.
The forklift takes a pallet from the short side. From the long side the boxes crack.
On site, open the curtain only on the side away from the traffic.
Broken boxes are counted together with the storekeeper before anyone stamps the paper.` },
    { name: R, kind: 'rates', content: `
Trucking prices - made up - hold from 10 December 2026 to 10 March 2027,,,,
Lane,Truck,Nakhwa Desert Transport,Qafilat Overland,Sarabia Freight
Jebel Ali > Riyadh,Flatbed 40 ft,3950,4100,3875
Jebel Ali > Muscat,Flatbed 40 ft,2200,2150,
Jebel Ali > Doha,Curtainsider,4600,4725,4550` },
    { name: S, kind: 'shipments', content: `
Truck board (made up),,,,,
Trip,Transporter,Lane,Pallets,Arrival planned,State
RAS-T-301,Nakhwa Desert Transport,Jebel Ali > Riyadh,22,01/01/2027,loaded
RAS-T-302,Qafilat Overland,Jebel Ali > Muscat,20,02/01/2027,booked
RAS-T-303,Sarabia Freight,Jebel Ali > Doha,24,01/02/2027,booked
RAS-T-304,Sarabia Freight,Jebel Ali > Riyadh,22,02/02/2027,not booked` },
    { name: O, kind: 'orders', content: `
Warehouse orders (made up),,,,,
Order no,Trip,Tile,Boxes,MT,Customer
W-8841,RAS-T-301,Porcelain 60x60 grey,820,21.6,Riyadh showroom project
W-8842,RAS-T-302,Ceramic 30x60 white,410,7.4,Muscat dealer
W-8842,RAS-T-302,Ceramic 30x30 blue,350,5.25,Muscat dealer
W-8845,RAS-T-303,Porcelain 80x80 sand,760,23.8,Doha hotel project
W-8847,RAS-T-304,Mosaic sheets,300,3.9,Riyadh showroom project` },
    { name: P, kind: 'sites', content: `
Sites (made up),,,,
Site name,Area,Emirate / country,Phone holder,Access
Jebel Ali Tile Warehouse,JAFZA South,Dubai,Farhana,
Al Quoz Showroom,Street 17,Dubai,Joseph,Last truck 1 pm because of the lorry ban
Riyadh Project Yard,Al Sulay,Saudi Arabia,Majed,Apply for the gate pass the day before
Muscat Dealer Store,Ghala,Oman,Said,` },
    { name: M, kind: 'mail', content: `
From: Farhana Quader, Rimal Al Safa Tiles (made-up person)
Date: 27 December 2026
Subject: Doha price

Hi,

Quick one. Qafilat sent me a paper with 4,850 for Jebel Ali to Doha. The sheet you have from me says 4,725. I do not know which one they will honour.

Also the Muscat dealer opened his 7th shop and is asking for 12 more pallets in March. Nothing to do for now.

Thanks
Farhana` },
  ];
  const f = '2026-12-10';
  return pack('tiles-dubai', 'Tile trader, Dubai (made up)', files, [
    client(C, 'Rimal Al Safa Tiles Trading L.L.C', 'RIMAL AL SAFA TILES TRADING L.L.C, Dubai'),
    term(C, 'ref', 'RAS-LOG-2026-15', 'Our ref: RAS-LOG-2026-15'),
    term(C, 'startAt', '2026-09-01', 'From 1 September 2026.'),
    term(C, 'renewalAt', '2028-08-31', 'The last day is 31 August 2028.'),
    term(C, 'noticeDays', 60, "To leave earlier, 60 days' notice in writing, from either side."),
    term(C, 'paymentDays', 40, 'You bill us once, at the end of the month. The money is with you 40 days after the date of that bill.'),
    term(C, 'onTimeTarget', ask('the terms say 95%, the appendix says 93%'), '95% of trucks, month by month.'),
    term(C, 'late.road', 6, 'Trucks: late when more than 6 hours past the slot.'),
    term(C, 'late.ocean', 48, 'Vessels with our tiles from Mundra: late when more than 48 hours past the planned berthing.'),
    term(C, 'penalty.perLate', ask('in dirhams, not in rupees'), 'Late truck: AED 200 off the bill.'),
    term(C, 'penalty.cap', ask('in dirhams, not in rupees'), 'We never take more than AED 4,000 off one bill.'),
    term(C, 'podH', 12, 'Stamped delivery note, photographed, in our inbox 12 hours after the truck is empty.'),
    term(C, 'ackH.critical', 2, 'Critical               2 hours              12 hours'),
    term(C, 'resolveH.critical', 12, 'Critical               2 hours              12 hours'),
    term(C, 'ackH.high', 4, 'High                   4 hours              24 hours'),
    term(C, 'resolveH.high', 24, 'High                   4 hours              24 hours'),
    term(C, 'ackH.medium', 8, 'Medium                 8 hours              48 hours'),
    term(C, 'resolveH.medium', 48, 'Medium                 8 hours              48 hours'),
    rate(R, `Nakhwa Desert Transport|Jebel Ali|Riyadh|Flatbed 40 ft|${f}`, 3950, '3950'),
    rate(R, `Qafilat Overland|Jebel Ali|Riyadh|Flatbed 40 ft|${f}`, 4100, '4100'),
    rate(R, `Sarabia Freight|Jebel Ali|Riyadh|Flatbed 40 ft|${f}`, 3875, '3875'),
    rate(R, `Nakhwa Desert Transport|Jebel Ali|Muscat|Flatbed 40 ft|${f}`, 2200, '2200'),
    rate(R, `Qafilat Overland|Jebel Ali|Muscat|Flatbed 40 ft|${f}`, 2150, '2150'),
    rate(R, `Nakhwa Desert Transport|Jebel Ali|Doha|Curtainsider|${f}`, 4600, '4600'),
    rate(R, `Qafilat Overland|Jebel Ali|Doha|Curtainsider|${f}`, ask("the sheet says 4,725, the mail says the carrier's own paper has 4,850"), '4725'),
    rate(R, `Sarabia Freight|Jebel Ali|Doha|Curtainsider|${f}`, 4550, '4550'),
    order(O, 'W-8841', 21600, '21.6'),
    order(O, 'W-8842', 12650, '7.4'),
    order(O, 'W-8845', 23800, '23.8'),
    order(O, 'W-8847', 3900, '3.9'),
    ship(S, 'RAS-T-301', '2027-01-01', '01/01/2027'),
    ship(S, 'RAS-T-302', ask('2 January or 1 February: nothing in the sheet shows whether day or month comes first'), '02/01/2027'),
    ship(S, 'RAS-T-303', ask('1 February or 2 January: nothing in the sheet shows whether day or month comes first'), '01/02/2027'),
    ship(S, 'RAS-T-304', '2027-02-02', '02/02/2027'),
    site(P, 'Jebel Ali Tile Warehouse'), site(P, 'Al Quoz Showroom'), site(P, 'Riyadh Project Yard'), site(P, 'Muscat Dealer Store'),
    hand(A, 'never double-stacked', 'text', 'Tile pallets are never double-stacked, not even empty ones on full ones.'),
    hand(A, 'takes a pallet from the short side', 'text', 'The forklift takes a pallet from the short side.'),
    hand(A, 'on the side away from the traffic', 'text', 'On site, open the curtain only on the side away from the traffic.'),
    hand(A, 'counted together with the storekeeper', 'text', 'Broken boxes are counted together with the storekeeper before anyone stamps the paper.'),
    hand(P, 'last truck 1 pm', '13:00', 'Last truck 1 pm because of the lorry ban'),
    hand(P, 'gate pass the day before', 'text', 'Apply for the gate pass the day before'),
  ], [
    { phrase: 'VAT of 5% goes on top', file: C, why: 'tax, not a penalty' },
    { phrase: '1.3 million square metres sold in 2025', file: C, why: 'sales, not a term' },
    { phrase: 'trade licence was renewed on 14 February 2026', file: C, why: 'the trade licence, not the agreement' },
    { phrase: 'In November we stood at 91.6%', file: A, why: 'a past result, not the target' },
    { phrase: 'asking for 12 more pallets in March', file: M, why: 'news; the mail says there is nothing to do' },
  ]);
}

// =====================================================================================================
// 7. Knitwear, Tiruppur. Hard. Open points in the agreement, two names, a rate sheet with two heading rows.
// =====================================================================================================
function knits(): Pack {
  const C = 'Agreement transport & shipping (signed, few points open).txt', A = 'Annexure alarms + packing.txt', R = 'Lorry quote comparison.csv',
    S = 'Shipment status sheet.csv', O = 'PO list with weights.csv', P = 'Units.csv', M = 'Re Re Fwd urgent pls see.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `
NOYYAL THREADLIGHT APPARELS PRIVATE LIMITED
Avinashi Road, Tiruppur 641603
(made-up concern; made-up paper)

Our number for this paper: NTA-A/26/019. Please do not mix it up with NTA-A/26/016, which is the canteen contract.

1) This is between Noyyal Threadlight Apparels Private Limited and yourselves, for lorries inside India and for boxes going by sea.

2) Work opened on 3 July 2026 and this paper closes on 2 July 2027. Whoever wants to come out of it before tells the other two months
earlier.

3) Bills. If all delivery papers are attached we pay in 30 days. If anything is missing it becomes 45 days, and our accounts will not listen
to me on this.

4) Time. [On-time percentage: we said 97, you said 95. To be settled in the next meeting.] A lorry which is 3 hours past its time is a
late lorry. A box by sea gets more room, 60 hours past the planned date.

5) What late costs. Any consignment that comes late, we cut Rs 2,500. In one season the cuts together will not go above Rs 75,000.
There are two seasons in our year.

6) After delivery the stamped challan has to be with us in 72 hours.

7) About us, as your credit people asked: season turnover Rs 62 crore, 1,150 tailors and helpers, 9 tonnes of fabric knitted in a day,
building and machines insured for Rs 12 crore. Two inspections by foreign buyers in 2026, both passed.

Signed on 3 July 2026
R. Senthamarai, Managing Director` },
    { name: A, kind: 'annex', content: `
ANNEXURE to the transport paper (made-up)
Noyyal Threadlight Apparels LLP, Tiruppur

ALARMS
Critical (red slip): somebody picks up in 30 minutes, matter is over in 5 hours.
High (orange slip): somebody picks up in 2 hours, matter is over in 20 hours.
Medium (yellow slip): somebody picks up the same working day, matter is over in 3 working days.

PACKING AND LOADING
Cartons are loaded barcode outwards, else the buyer's scanner misses them.
No walking on cartons. Lay a plank if you must reach the back.
The lorry floor is lined with polythene in the monsoon and also in December.
White garments get sealed in the box the same day they are packed.` },
    { name: R, kind: 'rates', content: `
"Lorry quote comparison, made-up. Rupees for one trip. w.e.f. 1st December 2026, good till 28th February 2027",,,,,
,,Kongu Velocity Cargo,,Amaravathi Wheels,Nilgiri Star Movers
From,To,32 ft SXL,20 ft,32 ft SXL,32 ft SXL
Tiruppur,Thoothukudi,21500,16800,20900,22000
Tiruppur,Chennai,29500,22400,28750,N.Q.
Tiruppur,Bengaluru,24000,18200,,23650` },
    { name: S, kind: 'shipments', content: `
Shipment status sheet - made-up,,,,,,,
Shpt,Carrier,Mode,From,To,Date out,ETA as planned,ETA as of today
NTA/S/311,Kongu Velocity Cargo,Road,Tiruppur,Chennai,28-Dec-26,29-Dec-26,29-Dec-26
NTA/S/312,Amaravathi Wheels,Road,Tiruppur,Thoothukudi,30-Dec-26,31-Dec-26,31-Dec-26
NTA/S/313,(line not fixed),Sea,Thoothukudi,Antwerp,4-Jan-27,30-Jan-27,2-Feb-27
NTA/S/314,(line not fixed),Sea,Thoothukudi,Felixstowe,after Pongal,mid February,mid February` },
    { name: O, kind: 'orders', content: `
PO list with weights - made-up,,,,,
PO,Shpt,Style,Colour,Cartons,Gross Kgs
40071,NTA/S/311,Polo pique,Navy,60,780
40071,NTA/S/311,Polo pique,White,45,585
40071,NTA/S/311,Polo pique,Bottle green,20,260
40075,NTA/S/312,Kids leggings,Assorted,130,1430
40082,NTA/S/313,Hooded sweat,Grey melange,210,3570
40082,NTA/S/313,Hooded sweat,Black,150,
40090,NTA/S/314,Round neck tee,White,300,3900` },
    { name: P, kind: 'sites', content: `
Units - made-up,,,
Unit,Address,In charge,Lorry note
Unit 1 Avinashi Road,"14/2 Avinashi Road, Tiruppur",Senthamarai,
Unit 2 Kangeyam Road,"SF 210 Kangeyam Road, Tiruppur",Murugavel,"Goods for the night lorry have to be collected before 8.30 pm, then the gate is locked"
Palladam Finishing,"Mill Street, Palladam",Jothimani,` },
    { name: M, kind: 'mail', content: `
From: Murugavel (Unit 2), made-up sender
Date: 26 Dec 2026, 21:14
Subject: Re: Re: Fwd: urgent pls see

sir,

Amaravathi Wheels man came. he says Thoothukudi is 21,900 from this month, in our sheet it is 20,900. he has a printed card, i have only the sheet.

NTA/S/312 he will reach on 1st January only, not 31st December, he told. not confirmed in writing.

pls tell drivers not to put the jute bags of buttons on top of cartons.

today we finished 14,200 pieces, record for this unit!! 2 machines are down.

murugavel` },
  ];
  const f = '2026-12-01';
  return pack('knits-tiruppur', 'Knitwear maker, Tiruppur (made up)', files, [
    client(C, ask('the agreement says Private Limited, the annexure says LLP'), 'This is between Noyyal Threadlight Apparels Private Limited and yourselves'),
    term(C, 'ref', 'NTA-A/26/019', 'Our number for this paper: NTA-A/26/019.'),
    term(C, 'startAt', '2026-07-03', 'Work opened on 3 July 2026 and this paper closes on 2 July 2027.'),
    term(C, 'renewalAt', '2027-07-02', 'Work opened on 3 July 2026 and this paper closes on 2 July 2027.'),
    term(C, 'noticeDays', ask('the notice is given in months'), 'Whoever wants to come out of it before tells the other two months earlier.'),
    term(C, 'paymentDays', ask('30 days with all delivery papers, 45 days if any is missing'), 'If all delivery papers are attached we pay in 30 days. If anything is missing it becomes 45 days'),
    term(C, 'onTimeTarget', ask('not settled: 97 and 95 are both on the table'), 'On-time percentage: we said 97, you said 95. To be settled in the next meeting.'),
    term(C, 'late.road', 3, 'A lorry which is 3 hours past its time is a late lorry.'),
    term(C, 'late.ocean', 60, 'A box by sea gets more room, 60 hours past the planned date.'),
    term(C, 'penalty.perLate', 2500, 'Any consignment that comes late, we cut Rs 2,500.'),
    term(C, 'penalty.cap', 75000, 'In one season the cuts together will not go above Rs 75,000.'),
    term(C, 'podH', 72, 'After delivery the stamped challan has to be with us in 72 hours.'),
    term(A, 'ackH.critical', 0.5, 'Critical (red slip): somebody picks up in 30 minutes, matter is over in 5 hours.'),
    term(A, 'resolveH.critical', 5, 'Critical (red slip): somebody picks up in 30 minutes, matter is over in 5 hours.'),
    term(A, 'ackH.high', 2, 'High (orange slip): somebody picks up in 2 hours, matter is over in 20 hours.'),
    term(A, 'resolveH.high', 20, 'High (orange slip): somebody picks up in 2 hours, matter is over in 20 hours.'),
    term(A, 'ackH.medium', ask('"the same working day" is not a number of hours'), 'Medium (yellow slip): somebody picks up the same working day, matter is over in 3 working days.'),
    term(A, 'resolveH.medium', ask('counts working days, not hours'), 'Medium (yellow slip): somebody picks up the same working day, matter is over in 3 working days.'),
    rate(R, `Kongu Velocity Cargo|Tiruppur|Thoothukudi|32 ft SXL|${f}`, 21500, '21500'),
    rate(R, `Kongu Velocity Cargo|Tiruppur|Thoothukudi|20 ft|${f}`, 16800, '16800'),
    rate(R, `Amaravathi Wheels|Tiruppur|Thoothukudi|32 ft SXL|${f}`, ask("the sheet says 20,900, the mail says the carrier's card has 21,900"), '20900'),
    rate(R, `Nilgiri Star Movers|Tiruppur|Thoothukudi|32 ft SXL|${f}`, 22000, '22000'),
    rate(R, `Kongu Velocity Cargo|Tiruppur|Chennai|32 ft SXL|${f}`, 29500, '29500'),
    rate(R, `Kongu Velocity Cargo|Tiruppur|Chennai|20 ft|${f}`, 22400, '22400'),
    rate(R, `Amaravathi Wheels|Tiruppur|Chennai|32 ft SXL|${f}`, 28750, '28750'),
    rate(R, `Kongu Velocity Cargo|Tiruppur|Bengaluru|32 ft SXL|${f}`, 24000, '24000'),
    rate(R, `Kongu Velocity Cargo|Tiruppur|Bengaluru|20 ft|${f}`, 18200, '18200'),
    rate(R, `Nilgiri Star Movers|Tiruppur|Bengaluru|32 ft SXL|${f}`, 23650, '23650'),
    order(O, '40071', 1625, '780'),
    order(O, '40075', 1430, '1430'),
    order(O, '40082', ask('one of its two lines has no weight, so the total is not known'), '3570'),
    order(O, '40090', 3900, '3900'),
    ship(S, 'NTA/S/311', '2026-12-29', '29-Dec-26'),
    ship(S, 'NTA/S/312', ask('the sheet says 31 December, the mail says 1 January'), '31-Dec-26'),
    ship(S, 'NTA/S/313', '2027-01-30', '30-Jan-27'),
    ship(S, 'NTA/S/314', ask('"mid February" is not a date'), 'mid February'),
    site(P, 'Unit 1 Avinashi Road'), site(P, 'Unit 2 Kangeyam Road'), site(P, 'Palladam Finishing'),
    hand(A, 'loaded barcode outwards', 'text', "Cartons are loaded barcode outwards, else the buyer's scanner misses them."),
    hand(A, 'no walking on cartons', 'text', 'No walking on cartons. Lay a plank if you must reach the back.'),
    hand(A, 'lined with polythene', 'text', 'The lorry floor is lined with polythene in the monsoon and also in December.'),
    hand(A, 'sealed in the box the same day', 'text', 'White garments get sealed in the box the same day they are packed.'),
    hand(P, 'collected before 8.30 pm', '20:30', 'Goods for the night lorry have to be collected before 8.30 pm, then the gate is locked'),
    hand(M, 'not to put the jute bags of buttons on top of cartons', 'text', 'pls tell drivers not to put the jute bags of buttons on top of cartons.'),
  ], [
    { phrase: 'NTA-A/26/016, which is the canteen contract', file: C, why: 'the number of another contract' },
    { phrase: 'season turnover Rs 62 crore', file: C, why: 'the size of the company, not the cap for a season' },
    { phrase: 'insured for Rs 12 crore', file: C, why: 'insurance, not a cap' },
    { phrase: '9 tonnes of fabric knitted in a day', file: C, why: 'output, not a weight to move' },
    { phrase: 'N.Q.', file: R, why: 'the carrier did not quote for this lane' },
    { phrase: 'today we finished 14,200 pieces', file: M, why: 'news on output' },
  ]);
}

// =====================================================================================================
// 8. Rattan furniture, Binh Duong. Hard. Written in a second language; terms in two papers.
// =====================================================================================================
function rattan(): Pack {
  const C = 'Memorandum on forwarding work.txt', A = 'Paper 2 - packing, loading, documents.txt', R = 'Freight table Q1.csv', S = 'Container follow up.csv',
    O = 'PI weights.csv', P = 'Company places.csv', M = 'Email Ms Thuy 25 Dec.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `
MEMORANDUM ON FORWARDING WORK
Number SL-FW-08/2026
(The company, the people and the numbers in this paper are fictional.)

Side A: Song Lua Rattan and Timber Joint Stock Company, Tan Uyen, Binh Duong, Viet Nam.
Side B: the forwarding coordinator.

First, the introduction. Side A weaves and joins furniture since 2003. We are 520 workers. In 2025 we exported 1,040 containers, with
value USD 23 million. One container holds normally 68 cubic metres.

Second, the time. The paper has effect from 1 August 2026. It has effect to the last day of July 2028. If a side is not satisfied, it informs
the other side and waits 75 days, after that the paper is finished.

Third, the payment. Side B makes the bill when the vessel has departed. Thirty-five days after we receive the bill, the money leaves our bank.

Fourth, the punctuality.
Between 90 and 95 containers of 100 shall come on the planned day.
For the sea we are tolerant with four days, it means 96 hours by the clock. More than this is late.
For the truck from factory to port the tolerance is 2 hours only, because the port gate closes.
When a container is late, Side B gives us USD 40 for each day. The sum of it is maximum 10% of the freight of this container.

Fifth, the difficulty. We make three classes.
Critical class: Side B replies in 2 hours and finishes in 24 hours.
High class: Side B replies in 6 hours and finishes in 48 hours.
Medium class: Side B replies in 1 working day and finishes within the week.

Sixth, the delivery proof. The receipt signed by the buyer is sent to us in 48 hours after the unloading.

Made in two copies on 25 July 2026. For Side A: Le Quoc Bao, General Director.` },
    { name: A, kind: 'annex', content: `
PAPER 2 (fictional, belongs to the memorandum)
Packing, loading, documents

Packing and loading
1. Rattan chairs are put seat to seat. Leg on seat makes holes.
2. Please to check the wooden floor of the container for oil before loading. If there is oil, refuse the container.
3. Humidity bags: 8 pieces for one 40 feet, hang them, do not throw them on the floor.
4. Glass table tops stand on the edge in the A-frame. Lying glass will break.

Documents
The signed delivery receipt comes to us in 72 hours after the unloading, with company chop.
Our kiln certificate has the number VN-074 and is good for 24 months.` },
    { name: R, kind: 'rates', content: `
FREIGHT TABLE Q1 (fictional prices),,,,,,,,
Carrier,Loading,Discharge,Box,Price,Currency,For,Start,End
Luminary Seaways,Ho Chi Minh City,Hamburg,40 ft HC,"2,350",USD,1 box,01-Dec-26,31-Mar-27
Luminary Seaways,Ho Chi Minh City,Nhava Sheva,40 ft HC,780,USD,1 box,01-Dec-26,31-Mar-27
Luminary Seaways,Cai Mep,Los Angeles,40 ft HC,"2,890",USD,1 box,01-Dec-26,31-Mar-27
Ostrel Blue Line,Ho Chi Minh City,Hamburg,40 ft HC,"2,275",USD,1 box,01-Oct-26,31-Dec-26
Ostrel Blue Line,Cai Mep,Los Angeles,40 ft HC,"2,960",USD,1 box,15-Dec-26,14-Mar-27
Tern and Gull Container,Ho Chi Minh City,Nhava Sheva,20 ft,510,USD,1 box,01-Jan-27,30-Jun-27
Tern and Gull Container,Ho Chi Minh City,Rotterdam,40 ft HC,"2,310",,1 box,01-Jan-27,30-Jun-27
Hoa Sim Trucking,Tan Uyen,Cat Lai,40 ft HC,"3,200,000",VND,1 trip,01-Jan-27,30-Jun-27` },
    { name: S, kind: 'shipments', content: `
CONTAINER FOLLOW UP (fictional),,,,,,
Our code,Carrier,From,To,ETD,ETA plan,Remark
SL-C-2701,Luminary Seaways,Ho Chi Minh City,Nhava Sheva,2027.01.04,2027.01.19,
SL-C-2702,Ostrel Blue Line,Ho Chi Minh City,Hamburg,2027.01.09,2027.02.13,
SL-C-2703,Luminary Seaways,Cai Mep,Los Angeles,2027.01.12,2027.02.03,
SL-C-2704,Tern and Gull Container,Ho Chi Minh City,Rotterdam,2027.01.28,02.03.2027,typed by the new colleague` },
    { name: O, kind: 'orders', content: `
PI WEIGHTS (fictional),,,,,
PI no.,Container,Goods,Pieces,CBM,G.W.
PI-6118,SL-C-2701,Rattan lounge chair,420,64,"5,880 kgs"
PI-6120,SL-C-2702,Garden bench acacia,300,52,"7,200 kgs"
PI-6120,SL-C-2702,Glass table top,120,9,"2,640 kgs"
PI-6123,SL-C-2703,Rattan lounge chair,440,66,"6,160 kgs"
PI-6125,SL-C-2704,Bookshelf rubberwood,260,61,9.1` },
    { name: P, kind: 'sites', content: `
COMPANY PLACES (fictional),,,
Place name,Address,Person,Rule for trucks
Tan Uyen Factory,"Road DT 746, Tan Uyen",Mr Khoa,Truck must come in before 15:30 for loading in the same day
Thu Dau Mot Store,"30/4 Street, Thu Dau Mot",Ms Hanh,
Di An Drying Yard,"Lane 9, Di An",Mr Phuc,` },
    { name: M, kind: 'mail', content: `
From: Nguyen Thi Thuy, export office, Song Lua (fictional)
Date: 25 December 2026
Subject: some points

Dear partner,

Merry Christmas from Binh Duong.

About SL-C-2703, Luminary told us ETA Los Angeles is 8 February. In our follow up file it is 3 February. Please help to verify.

For the samples by air to Milan fair, we hope you can agree: more than 10 hours after the plan is late. Our memorandum does not write about air.

Please ask the driver to photograph the seal before he goes out of the factory gate.

The Tet holiday is from 5 to 12 February, 520 workers go home. This year each worker gets 1.5 months bonus.

Best regards,
Thuy` },
  ];
  return pack('rattan-binhduong', 'Furniture maker, Binh Duong (made up)', files, [
    client(C, 'Song Lua Rattan and Timber Joint Stock Company', 'Side A: Song Lua Rattan and Timber Joint Stock Company, Tan Uyen, Binh Duong, Viet Nam.'),
    term(C, 'ref', 'SL-FW-08/2026', 'Number SL-FW-08/2026'),
    term(C, 'startAt', '2026-08-01', 'The paper has effect from 1 August 2026.'),
    term(C, 'renewalAt', '2028-07-31', 'It has effect to the last day of July 2028.'),
    term(C, 'noticeDays', 75, 'If a side is not satisfied, it informs the other side and waits 75 days, after that the paper is finished.'),
    term(C, 'paymentDays', 35, 'Thirty-five days after we receive the bill, the money leaves our bank.'),
    term(C, 'onTimeTarget', ask('a range, 90 to 95 of 100, not one target'), 'Between 90 and 95 containers of 100 shall come on the planned day.'),
    term(C, 'late.ocean', 96, 'For the sea we are tolerant with four days, it means 96 hours by the clock. More than this is late.'),
    term(C, 'late.road', 2, 'For the truck from factory to port the tolerance is 2 hours only, because the port gate closes.'),
    term(M, 'late.air', ask('hoped for in a mail only; the memorandum does not speak of air'), 'For the samples by air to Milan fair, we hope you can agree: more than 10 hours after the plan is late.'),
    term(C, 'penalty.perDay', ask('in dollars, not in rupees'), 'When a container is late, Side B gives us USD 40 for each day.'),
    term(C, 'penalty.cap', ask('a share of the freight, not an amount'), 'The sum of it is maximum 10% of the freight of this container.'),
    term(C, 'podH', ask('the memorandum says 48 hours, paper 2 says 72 hours'), 'The receipt signed by the buyer is sent to us in 48 hours after the unloading.'),
    term(C, 'ackH.critical', 2, 'Critical class: Side B replies in 2 hours and finishes in 24 hours.'),
    term(C, 'resolveH.critical', 24, 'Critical class: Side B replies in 2 hours and finishes in 24 hours.'),
    term(C, 'ackH.high', 6, 'High class: Side B replies in 6 hours and finishes in 48 hours.'),
    term(C, 'resolveH.high', 48, 'High class: Side B replies in 6 hours and finishes in 48 hours.'),
    term(C, 'ackH.medium', ask('counts a working day, not hours'), 'Medium class: Side B replies in 1 working day and finishes within the week.'),
    term(C, 'resolveH.medium', ask('"within the week" is not a number of hours'), 'Medium class: Side B replies in 1 working day and finishes within the week.'),
    rate(R, 'Luminary Seaways|Ho Chi Minh City|Hamburg|40 ft HC|2026-12-01', 2350, '2,350'),
    rate(R, 'Luminary Seaways|Ho Chi Minh City|Nhava Sheva|40 ft HC|2026-12-01', 780, '780'),
    rate(R, 'Luminary Seaways|Cai Mep|Los Angeles|40 ft HC|2026-12-01', 2890, '2,890'),
    rate(R, 'Ostrel Blue Line|Ho Chi Minh City|Hamburg|40 ft HC|2026-10-01', ask('ends on 31 December 2026; SL-C-2702 sails with this line on 9 January 2027'), '2,275'),
    rate(R, 'Ostrel Blue Line|Cai Mep|Los Angeles|40 ft HC|2026-12-15', 2960, '2,960'),
    rate(R, 'Tern and Gull Container|Ho Chi Minh City|Nhava Sheva|20 ft|2027-01-01', 510, '510'),
    rate(R, 'Tern and Gull Container|Ho Chi Minh City|Rotterdam|40 ft HC|2027-01-01', ask('the currency is not said, and the table has both USD and VND'), '2,310'),
    rate(R, 'Hoa Sim Trucking|Tan Uyen|Cat Lai|40 ft HC|2027-01-01', 3200000, '3,200,000'),
    order(O, 'PI-6118', 5880, '5,880 kgs'),
    order(O, 'PI-6120', 9840, '7,200 kgs'),
    order(O, 'PI-6123', 6160, '6,160 kgs'),
    order(O, 'PI-6125', ask('no unit: 9.1 is perhaps tonnes'), '9.1'),
    ship(S, 'SL-C-2701', '2027-01-19', '2027.01.19'),
    ship(S, 'SL-C-2702', '2027-02-13', '2027.02.13'),
    ship(S, 'SL-C-2703', ask('the follow-up file says 3 February, the mail says 8 February'), '2027.02.03'),
    ship(S, 'SL-C-2704', ask('2 March or 3 February: this date is typed in another order than the rest'), '02.03.2027'),
    site(P, 'Tan Uyen Factory'), site(P, 'Thu Dau Mot Store'), site(P, 'Di An Drying Yard'),
    hand(A, 'put seat to seat', 'text', 'Rattan chairs are put seat to seat. Leg on seat makes holes.'),
    hand(A, 'check the wooden floor of the container for oil', 'text', 'Please to check the wooden floor of the container for oil before loading. If there is oil, refuse the container.'),
    hand(A, '8 pieces for one 40 feet', 'text', 'Humidity bags: 8 pieces for one 40 feet, hang them, do not throw them on the floor.'),
    hand(A, 'stand on the edge in the a-frame', 'text', 'Glass table tops stand on the edge in the A-frame.'),
    hand(P, 'before 15:30', '15:30', 'Truck must come in before 15:30 for loading in the same day'),
    hand(M, 'photograph the seal', 'text', 'Please ask the driver to photograph the seal before he goes out of the factory gate.'),
  ], [
    { phrase: 'value USD 23 million', file: C, why: 'exports of a year, not a term' },
    { phrase: 'holds normally 68 cubic metres', file: C, why: 'the size of a container' },
    { phrase: 'is good for 24 months', file: A, why: 'a kiln certificate, not the length of the agreement' },
    { phrase: 'The Tet holiday is from 5 to 12 February', file: M, why: 'a holiday, not a period of the agreement' },
    { phrase: 'each worker gets 1.5 months bonus', file: M, why: 'wages' },
  ]);
}

export function openPacks(): Pack[] {
  return [spice(), bikes(), gears(), pharma(), pumps(), tiles(), knits(), rattan()];
}
