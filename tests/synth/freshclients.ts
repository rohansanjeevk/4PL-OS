// Eight more made-up client files, written after the setup reader had been improved against the 14 packs of
// heldoutclients.ts and by someone who had not read its rules. They exist to give an honest score, so do not tune
// the reader to them. Types and key conventions: the header of heldoutclients.ts.
// Every company, person, price, reference and date is invented; only the names of towns and ports are real.
// "Today" for the packs is 27 December 2026.
//
// Two points the first 14 packs do not raise:
//   per tonne / per kg   the key holds the amount as the sheet gives it, whatever it is charged by
//   weight per pallet    where a sheet gives only pallets and weight a pallet, the order weighs the product
import type { Answer } from './clientpacks';
import type { HeldOutPack } from './heldoutclients';

const ask = (reason: string): Answer => ({ state: 'ask', reason });
/** A record of plain values read from one file; an entry that is already an answer (an ask) is kept as it is. */
const from = (source: string, entries: Record<string, string | number | Answer>): Record<string, Answer> =>
  Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, typeof v === 'object' ? v : { state: 'value', value: v, source }]));
const names = (source: string, ...list: string[]) => from(source, Object.fromEntries(list.map((n) => [n, n])));
const named = (value: string, source: string): Answer => ({ state: 'value', value, source });
const text = (s: string) => s.replace(/^\n/, '');
/** A CSV file from rows written with `|` between cells. `pad` fills short rows with empty cells, as a spreadsheet export does. */
function csv(rows: string, opt: { sep?: ',' | ';'; pad?: boolean } = {}) {
  const sep = opt.sep ?? ',';
  const cells = text(rows).trimEnd().split('\n').map((line) => line.split('|').map((c) => c.trim()));
  const width = Math.max(...cells.map((r) => r.length));
  return cells
    .map((r) => (opt.pad ? [...r, ...Array<string>(width - r.length).fill('')] : r))
    .map((r) => r.map((c) => (c.includes(sep) || c.includes('"') ? `"${c.replace(/"/g, '""')}"` : c)).join(sep))
    .join('\n') + '\n';
}

// ---------- 1. Mostly clean: spice growers, a letter of award, road and sea prices in one sheet ----------
const vanampeta = (): HeldOutPack => ({
  id: 'fresh-01-vanampeta',
  simulated: true,
  label: 'Spice growers: a letter of award in plain prose, two price tables in one sheet',
  files: [
    { name: 'Letter of award.txt', kind: 'contract', content: text(`
VANAMPETA SPICE GROWERS PRODUCER COMPANY LIMITED
Mattancherry, Kochi                                                  (MADE UP letter, software practice)

Our reference: VSG/LOA/26-118
14 December 2026

To the logistics partner

Dear Sirs,

We are glad to award you the movement of our spices by truck and by sea for the calendar year 2027. The first
day of the award is 1 January 2027 and the last day is 31 December 2027.

You bill us once a fortnight. We settle each bill 40 days after the date printed on it. Our own buyers
overseas pay us 90 days after the bill of lading date, so we are not able to pay any sooner than that.

The delivery challan, signed and stamped by the receiver, has to be on our portal no later than 36 hours
after the goods are handed over.

Out of every 100 drops in a month we expect 94 to be on schedule. A truck that is over 3 hours behind its
appointment has missed the schedule. So has a vessel that berths over 48 hours behind its published date.
For each truck or vessel that misses the schedule we will deduct Rs 1,800 from your next bill.

Should either of us wish to stop, 75 days' warning in writing is enough.

Kindly return one copy with your signature.

Yours faithfully,
Reethamol P, Secretary

Accepted for the logistics partner: signed, 17 December 2026
`) },
    { name: 'prices 2027 (truck + sea).csv', kind: 'rates', content: csv(`
TRUCK PRICES 2027 - MADE UP
Hauler | Ex | Upto | Body | Price a trip Rs | Good from | Good till
Periyarkara Lorry Service | Kumily | Kochi | 19 ft closed | 13,400 | 1 Jan 2027 | 31 Dec 2027
Periyarkara Lorry Service | Sakleshpur | Kochi | 19 ft closed | 27,900 | 1 Jan 2027 | 31 Dec 2027
Periyarkara Lorry Service | Bodinayakanur | Kochi | 19 ft closed | 15,650 | 1 Jan 2027 | 31 Dec 2027
Anamudi Highland Carriers | Kumily | Kochi | 14 ft closed | 10,200 | 1 Jan 2027 | 31 Dec 2027

SEA PRICES 2027 - MADE UP
Line | Port of loading | Port of discharge | Box | Price a box USD | Good from | Good till
Koralwind Ocean Services | Kochi | Jeddah | 20 DC | 780 | 1 Jan 2027 | 30 Jun 2027
Koralwind Ocean Services | Kochi | Hamburg | 20 DC | 1,390 | 1 Jan 2027 | 30 Jun 2027
Koralwind Ocean Services | Kochi | New York | 20 DC | 2,860 | 1 Jan 2027 | 30 Jun 2027

Waiting at the consignee beyond 24 hours is charged at Rs 2,500 a day and is not part of the trip price.
`, { pad: true }) },
    { name: 'loads Q1.csv', kind: 'shipments', content: csv(`
Load ID | Moved by | Ex | Upto | Leaves / sails | Due in | Free text
VSG-L-0031 | Periyarkara Lorry Service | Sakleshpur | Kochi | 6 Jan 2027 | 7 Jan 2027 | pepper, MADE UP
VSG-L-0032 | Anamudi Highland Carriers | Kumily | Kochi | 8 Jan 2027 | 9 Jan 2027 | cardamom, MADE UP
VSG-L-0033 | Koralwind Ocean Services | Kochi | Jeddah | 14 Jan 2027 | 26 Jan 2027 | cardamom, MADE UP
VSG-L-0034 | Koralwind Ocean Services | Kochi | Hamburg | 17 Jan 2027 | 16 Feb 2027 | pepper, MADE UP
VSG-L-0035 | Periyarkara Lorry Service | Bodinayakanur | Kochi | 1 Feb 2027 | 2 Feb 2027 | cardamom, MADE UP
VSG-L-0036 | Koralwind Ocean Services | Kochi | New York | 11 Feb 2027 | 21 Mar 2027 | turmeric, MADE UP
`) },
    { name: 'sale contracts.csv', kind: 'orders', content: csv(`
Sale contract | Sold to | Grade | Bags | Net kg | Bag tare kg | Gross kg | Load port | Ship not later than | Remark
SC-26-771 | Al Rawdiya Spice House | Cardamom 8 mm bold | 200 | 5,000 | 110 | 5,110 | Kochi | 20 Jan 2027 | MADE UP
SC-26-772 | Pfefferhorst Handel GmbH | Black pepper MG1 | 260 | 13,000 | 143 | 13,143 | Kochi | 24 Jan 2027 | MADE UP
SC-26-773 | Lantern Hill Seasonings LLC | Turmeric finger | 300 | 15,000 | 165 | 15,165 | Kochi | 15 Feb 2027 | MADE UP
SC-26-774 | Al Rawdiya Spice House | Black pepper MG1 | 90 | 4,500 | 49.5 | 4,549.5 | Kochi | 20 Jan 2027 | MADE UP
SC-26-775 | Pfefferhorst Handel GmbH | Nutmeg whole | 40 | 1,600 | 22 | 1,622 | Kochi | 24 Jan 2027 | MADE UP
`) },
    { name: 'godowns.csv', kind: 'sites', content: csv(`
Godown | Taluk / town | District | Holds (tonnes) | Remark
Vanampeta Cardamom Godown | Kumily | Idukki | 60 | MADE UP
Vanampeta Pepper Godown | Sakleshpur | Hassan | 140 | MADE UP
Vanampeta Port Godown | Kochi | Ernakulam | 450 | MADE UP
`) },
    { name: 'mail from the godown keeper.txt', kind: 'mail', content: text(`
MADE UP
From: Kuriachan (godowns)
Sent: Saturday, 19 December 2026
Subject: some practical matters

Dear friends,

The cardamom godown pulls its shutter down at half past five in the evening, and nothing is loaded or
unloaded after that.

Pepper must never share a truck with detergent or chemicals, because it takes on the smell.

It has rained here all week and the new road is still not finished. Come and visit us when it is dry.

With regards,
Kuriachan
`) },
  ],
  key: {
    client: named('Vanampeta Spice Growers Producer Company Limited', 'Letter of award.txt'),
    terms: from('Letter of award.txt', {
      ref: 'VSG/LOA/26-118', startAt: '2027-01-01', renewalAt: '2027-12-31',
      paymentDays: 40, podH: 36, onTimeTarget: 0.94, 'late.road': 3, 'late.ocean': 48, 'penalty.perLate': 1800, noticeDays: 75,
    }),
    rates: from('prices 2027 (truck + sea).csv', {
      'Periyarkara Lorry Service|Kumily|Kochi|19 ft closed|2027-01-01': 13400,
      'Periyarkara Lorry Service|Sakleshpur|Kochi|19 ft closed|2027-01-01': 27900,
      'Periyarkara Lorry Service|Bodinayakanur|Kochi|19 ft closed|2027-01-01': 15650,
      'Anamudi Highland Carriers|Kumily|Kochi|14 ft closed|2027-01-01': 10200,
      'Koralwind Ocean Services|Kochi|Jeddah|20 DC|2027-01-01': 780,
      'Koralwind Ocean Services|Kochi|Hamburg|20 DC|2027-01-01': 1390,
      'Koralwind Ocean Services|Kochi|New York|20 DC|2027-01-01': 2860,
    }),
    orders: from('sale contracts.csv', { 'SC-26-771': 5110, 'SC-26-772': 13143, 'SC-26-773': 15165, 'SC-26-774': 4549.5, 'SC-26-775': 1622 }),
    shipments: from('loads Q1.csv', {
      'VSG-L-0031': '2027-01-07', 'VSG-L-0032': '2027-01-09', 'VSG-L-0033': '2027-01-26',
      'VSG-L-0034': '2027-02-16', 'VSG-L-0035': '2027-02-02', 'VSG-L-0036': '2027-03-21',
    }),
    sites: names('godowns.csv', 'Vanampeta Cardamom Godown', 'Vanampeta Pepper Godown', 'Vanampeta Port Godown'),
    handling: from('mail from the godown keeper.txt', { 'cardamom godown': '17:30', 'never share a truck': 'text' }),
    traps: [
      { phrase: '90 days after the bill of lading date', file: 'Letter of award.txt', why: "How the client's own buyers pay it, not how it pays the provider." },
      { phrase: 'Rs 2,500 a day', file: 'prices 2027 (truck + sea).csv', why: 'A waiting charge under the table, not a lane rate and not a penalty for lateness.' },
      { phrase: 'Come and visit us when it is dry', file: 'mail from the godown keeper.txt', why: 'Small talk, not an instruction.' },
    ],
  },
});

// ---------- 2. Medical devices: a signed agreement, then minutes that change some points and leave others open ----------
const ostrivara = (): HeldOutPack => ({
  id: 'fresh-02-ostrivara',
  simulated: true,
  label: 'Medical devices: signed agreement plus minutes of a meeting, some points settled and some left open',
  files: [
    { name: 'Service agreement OMD.txt', kind: 'contract', content: text(`
[ MADE UP - NOT A REAL AGREEMENT ]

SERVICE AGREEMENT - INBOUND AND HOSPITAL DISTRIBUTION

Buyer of the services : Ostrivara Medical Devices Private Limited, Visakhapatnam
Seller of the services: the lead logistics company

2.1  The Buyer remits the sum of every invoice by the 35th day following the date the invoice bears.
2.2  Customs duty that the Seller lays out for the Buyer is refunded within 5 days of the duty challan.
3.1  Evidence of delivery, being the hospital's signed receipt, is made available not later than 48 hours
     after handover.
3.2  The Seller undertakes to make 95% of its hospital drops inside the appointment window.
3.3  Behind time means: by road, by over 2 hours; by air, by over 10 hours.
4.1  Either party is free to withdraw upon sixty days' prior notice.

Executed at Visakhapatnam on 27 November 2026.
`) },
    { name: 'Minutes 18-Dec-2026.txt', kind: 'annex', content: text(`
MADE UP

MINUTES OF THE KICK-OFF MEETING, OSTRIVARA / LOGISTICS TEAM
Held on 18 December 2026, by video. Present: Dr Vennela K and Sujit B (Ostrivara), two from our side.
These minutes were initialled by both sides on 21 December 2026.

1. Receipts from hospitals. AGREED: from 1 January 2027 the signed receipt is made available not later than
   24 hours after handover. This point replaces clause 3.1 of the agreement.
2. Hospital drops. Sujit says that his signed copy of the agreement has 97% in clause 3.2. The copy in our
   file has 95%. OPEN: both to look at their originals.
3. Leaving the agreement. Ostrivara would like thirty days. We could not accept that. NO CHANGE to clause 4.1.
4. Alarms. AGREED: a critical alarm is acknowledged inside 30 minutes, and it is closed inside 6 hours.
5. Implant kits. AGREED: they ride in the shock-proof cases only, also on short hops within the city.
6. Vaisakhi Ortho Hospital. The receiving desk takes parcels up to 1600 hrs, afterwards only casualty is open.
7. Next meeting: 15 January 2027 at 11:00.
`) },
    { name: 'tariff sheet.csv', kind: 'rates', content: csv(`
Operator | Svc | Ex | Dest. | Veh. | Tariff | UoM | Eff. | Exp. | Conditions
Godavarine Medi Express | Road | Visakhapatnam | Vijayawada | Tata Ace | Rs. 14,200/- | trip | 01-Jan-27 | 31-Dec-27 | MADE UP
Godavarine Medi Express | Road | Visakhapatnam | Rajahmundry | Tata Ace | Rs. 8,900/- | trip | 01-Jan-27 | 31-Dec-27 | MADE UP
Godavarine Medi Express | Road | Visakhapatnam | Bhubaneswar | 14 ft | Rs. 19,600/- | trip | 01-Jan-27 | 31-Dec-27 | MADE UP. Holds for 3 trips a week or more; below that Rs. 23,000/-
Nabhashree Air Cargo | Air | Mumbai | Visakhapatnam | | Rs. 62.50/- | kg | 01-Jan-27 | 31-Dec-27 | MADE UP
Nabhashree Air Cargo | Air | Singapore | Chennai | | Rs. 171/- | kg | 01-Jan-27 | 31-Dec-27 | MADE UP
`) },
    { name: 'despatch board.csv', kind: 'shipments', content: csv(`
Docket | Operator | Ex | Dest. | Out | Appointment | Memo
OMD/D/2101 | Nabhashree Air Cargo | Mumbai | Visakhapatnam | 05-Jan-2027 21:10 | 06-Jan-2027 09:00 | MADE UP
OMD/D/2102 | Godavarine Medi Express | Visakhapatnam | Vijayawada | 11-Jan-2027 04:00 | 11-Jan-2027 14:30 | MADE UP
OMD/D/2103 | Godavarine Medi Express | Visakhapatnam | Bhubaneswar | 12-Jan-2027 20:00 | 13-Jan-2027 08:30 | MADE UP
OMD/D/2104 | Nabhashree Air Cargo | Singapore | Chennai | 02-Feb-2027 23:55 | 04-Feb-2026 10:00 | MADE UP
OMD/D/2105 | Godavarine Medi Express | Visakhapatnam | Rajahmundry | 15-Feb-2027 05:30 | 15-Feb-2027 11:00 | MADE UP
`) },
    { name: 'hospital indents.csv', kind: 'orders', content: csv(`
Indent | Hospital | Kit | Cases | Actual gross (kg) | Chargeable (kg) | Wanted | Memo
IND-90411 | Vaisakhi Ortho Hospital | Knee system | 14 | 196 | 260 | 06-Jan-2027 | MADE UP
IND-90412 | Krishnaveni Bone Clinic | Hip system | 9 | 148.5 | 190 | 11-Jan-2027 | MADE UP
IND-90413 | Mahodadhi Nursing Home | Trauma plates | 22 | 407 | 407 | 13-Jan-2027 | MADE UP
IND-90414 | Vaisakhi Ortho Hospital Annexe | Drill sets | 5 | 61 | 95 | 06-Jan-2027 | MADE UP
IND-90415 | Gautami Joint Care | Knee system | 7 | 98 | 130 | 15-Feb-2027 | MADE UP
`) },
    { name: 'drop points.csv', kind: 'sites', content: csv(`
Drop point | City | Asks for | Memo
Vaisakhi Ortho Hospital | Visakhapatnam | OT stores | MADE UP
Vaisakhi Ortho Hospital Annexe | Visakhapatnam | OT stores | MADE UP
Krishnaveni Bone Clinic | Vijayawada | Reception | MADE UP
Mahodadhi Nursing Home | Bhubaneswar | Pharmacy | MADE UP
Gautami Joint Care | Rajahmundry | Reception | MADE UP
`) },
  ],
  key: {
    client: named('Ostrivara Medical Devices Private Limited', 'Service agreement OMD.txt'),
    terms: {
      ...from('Service agreement OMD.txt', { paymentDays: 35, 'late.road': 2, 'late.air': 10, noticeDays: 60 }),
      ...from('Minutes 18-Dec-2026.txt', {
        podH: 24, 'ackH.critical': 0.5, 'resolveH.critical': 6,
        onTimeTarget: ask('Our copy of the agreement says 95%, the client says that its signed copy has 97%, and the minutes leave it open.'),
      }),
    },
    rates: from('tariff sheet.csv', {
      'Godavarine Medi Express|Visakhapatnam|Vijayawada|Tata Ace|2027-01-01': 14200,
      'Godavarine Medi Express|Visakhapatnam|Rajahmundry|Tata Ace|2027-01-01': 8900,
      'Godavarine Medi Express|Visakhapatnam|Bhubaneswar|14 ft|2027-01-01': ask('19,600 holds only for three trips a week or more, otherwise 23,000: ask which volume to plan with.'),
      'Nabhashree Air Cargo|Mumbai|Visakhapatnam|*|2027-01-01': 62.5,
      'Nabhashree Air Cargo|Singapore|Chennai|*|2027-01-01': 171,
    }),
    orders: from('hospital indents.csv', { 'IND-90411': 196, 'IND-90412': 148.5, 'IND-90413': 407, 'IND-90414': 61, 'IND-90415': 98 }),
    shipments: from('despatch board.csv', {
      'OMD/D/2101': '2027-01-06', 'OMD/D/2102': '2027-01-11', 'OMD/D/2103': '2027-01-13',
      'OMD/D/2104': ask('The appointment is in February 2026, a year before the departure: probably a typing slip in the year, to be confirmed.'),
      'OMD/D/2105': '2027-02-15',
    }),
    sites: names('drop points.csv', 'Vaisakhi Ortho Hospital', 'Vaisakhi Ortho Hospital Annexe', 'Krishnaveni Bone Clinic', 'Mahodadhi Nursing Home', 'Gautami Joint Care'),
    handling: from('Minutes 18-Dec-2026.txt', { 'shock-proof cases': 'text', 'receiving desk takes parcels': '16:00' }),
    traps: [
      { phrase: 'refunded within 5 days', file: 'Service agreement OMD.txt', why: 'The refund of customs duty, not the payment term.' },
      { phrase: 'not later than 48 hours', file: 'Service agreement OMD.txt', why: 'Replaced by point 1 of the minutes, which both sides initialled.' },
      { phrase: 'Ostrivara would like thirty days', file: 'Minutes 18-Dec-2026.txt', why: 'A wish that was turned down; the notice stays at sixty days.' },
      { phrase: '15 January 2027 at 11:00', file: 'Minutes 18-Dec-2026.txt', why: 'The next meeting, not a delivery time.' },
    ],
  },
});

// ---------- 3. Steel: per-tonne freight, other charges under the lanes, weights that change unit part-way ----------
const kharsawati = (): HeldOutPack => ({
  id: 'fresh-03-kharsawati',
  simulated: true,
  label: 'Steel: freight per tonne, a slip in one price, order weights that change unit half-way down',
  files: [
    { name: 'term sheet (signed).txt', kind: 'contract', content: text(`
MADE UP                                 TERM SHEET                                 MADE UP

KHARSAWATI ROLLED STEEL LIMITED, JAMSHEDPUR                        with its 4PL
----------------------------------------------------------------------------------
Sheet no. .................... KRSL-TS-52
Commences .................... 01.01.2027
Credit ....................... 21 days, inv. date
POD .......................... 72 hrs from unloading
OTD .......................... 92 pct, monthly
Late (road) .................. > 8 hrs past gate appointment
LD for lateness .............. Rs 1,200 per day per truck, ceiling Rs 6,000 per truck
Shortage ..................... Rs 500 per tonne found short at the weighbridge
Exit ......................... two billing cycles after a written request
----------------------------------------------------------------------------------
sd/- for KRSL                  sd/- for the 4PL                  09.12.2026
`) },
    { name: 'freight and charges.csv', kind: 'rates', content: csv(`
KRSL / FREIGHT / 2027 / MADE UP
Contractor | Ldg point | Unldg point | Truck class | Freight Rs | Basis | Min. charge wt (MT) | Wef | Up to
Dalmagiri Bulk Carriers | Jamshedpur | Kolkata | 40T trailer | 1,240 | per MT | 32 | 01.01.2027 | 31.12.2027
Dalmagiri Bulk Carriers | Jamshedpur | Raipur | 40T trailer | 2,150 | per MT | 32 | 01.01.2027 | 31.12.2027
Dalmagiri Bulk Carriers | Jamshedpur | Patna | 22T taurus | 1,785 | per MT | 20 | 01.01.2027 | 31.12.2027
Subarnavati Trailers | Jamshedpur | Bhubaneswar | 22T taurus | 15,900 | per MT | 20 | 01.01.2027 | 31.12.2027
Subarnavati Trailers | Jamshedpur | Ranchi | 22T taurus | 690 | per MT | 20 | 01.01.2027 | 31.12.2027
Subarnavati Trailers | Jamshedpur | Visakhapatnam | 40T trailer | 96,000 | per trip | | 01.01.2027 | 31.12.2027

OTHER CHARGES
Item | Where | Rs | Basis
50T crane with rigger | Kolkata yard | 18,500 | per 8-hr shift
Tarpaulin, new | any | 3,400 | each
`, { pad: true }) },
    { name: 'truck plan.csv', kind: 'shipments', content: csv(`
Indent | Contractor | Ldg point | Unldg point | Ldg dt | Gate appt dt | Rem.
KT-0701 | Dalmagiri Bulk Carriers | Jamshedpur | Kolkata | 13.01.27 | 14.01.27 | MADE UP
KT-0702 | Dalmagiri Bulk Carriers | Jamshedpur | Raipur | 15.01.27 | 18.01.27 | MADE UP
KT-0703 | Subarnavati Trailers | Jamshedpur | Ranchi | 19.01.27 | 19.01.27 | MADE UP
KT-0704 | Subarnavati Trailers | Jamshedpur | Visakhapatnam | 25.01.27 | 29.01.27 | MADE UP / on hold for buyer's LC, new date will be given
KT-0705 | Dalmagiri Bulk Carriers | Jamshedpur | Patna | 02.02.27 | 04.02.27 | MADE UP
KT-0706 | Subarnavati Trailers | Jamshedpur | Bhubaneswar | 08.02.27 | 10.02.27 | MADE UP
`) },
    { name: 'order book.csv', kind: 'orders', content: csv(`
Order book as on 24.12.2026 (MADE UP)
Ord. | Party | Section | Pcs | Gr. wt MT | Unldg point
KO-5520 | Hooghlika Fabricators | ISMB 300 | 48 | 31.4 | Kolkata
KO-5521 | Mahamayan Structurals | HR coil | 2 | 38.65 | Raipur
KO-5522 | Subarnika Gates and Grills | Angle 50x50 | 900 | 20.2 | Ranchi
Plant 2 lines, from here on the weight is in KG
KO-5523 | Pataliputrika Engineers | Channel 150 | 160 | 21,300 | Patna
KO-5524 | Kalingari Tubes | CR coil | 3 | 19,850 | Bhubaneswar
KO-5525 | Simhadrik Shipfitters | Plate 12 mm | 25 | 36,900 | Visakhapatnam
`, { pad: true }) },
    { name: 'yards.csv', kind: 'sites', content: csv(`
Yard | At | Weighbridge | Rem.
KRSL Main Works | Jamshedpur | yes | MADE UP
KRSL Adityapur Yard | Jamshedpur | yes | MADE UP
KRSL Kolkata Stockyard | Kolkata | no | MADE UP
KRSL Raipur Stockyard | Raipur | yes | MADE UP
`) },
    { name: 'mail yard rules.txt', kind: 'mail', content: text(`
MADE UP
From: Yard superintendent, KRSL
Date: 22.12.2026
Sub: yard rules

1) HR and CR coils are carried eye to the sky and chocked with wooden wedges on both sides.
2) Adityapur yard: second shift is over at 22:30 hrs, be on the scale before that.
3) At the Raipur stockyard, unloading after dark needs the area manager's OK each time.
4) Last month two drivers slept in the canteen. Kindly tell your people.
`) },
  ],
  key: {
    client: named('Kharsawati Rolled Steel Limited', 'term sheet (signed).txt'),
    terms: from('term sheet (signed).txt', {
      ref: 'KRSL-TS-52', startAt: '2027-01-01', paymentDays: 21, podH: 72, onTimeTarget: 0.92, 'late.road': 8,
      'penalty.perDay': 1200, 'penalty.cap': 6000,
      noticeDays: ask('Two billing cycles is not a number of days, and the sheet does not say how long a cycle is.'),
    }),
    rates: from('freight and charges.csv', {
      'Dalmagiri Bulk Carriers|Jamshedpur|Kolkata|40T trailer|2027-01-01': 1240,
      'Dalmagiri Bulk Carriers|Jamshedpur|Raipur|40T trailer|2027-01-01': 2150,
      'Dalmagiri Bulk Carriers|Jamshedpur|Patna|22T taurus|2027-01-01': 1785,
      'Subarnavati Trailers|Jamshedpur|Bhubaneswar|22T taurus|2027-01-01': ask('15,900 per tonne is about ten times its neighbours: an extra digit, or a price per trip.'),
      'Subarnavati Trailers|Jamshedpur|Ranchi|22T taurus|2027-01-01': 690,
      'Subarnavati Trailers|Jamshedpur|Visakhapatnam|40T trailer|2027-01-01': 96000,
    }),
    // The line in the middle of the sheet says that the weights below it are in kg.
    orders: from('order book.csv', { 'KO-5520': 31400, 'KO-5521': 38650, 'KO-5522': 20200, 'KO-5523': 21300, 'KO-5524': 19850, 'KO-5525': 36900 }),
    shipments: from('truck plan.csv', {
      'KT-0701': '2027-01-14', 'KT-0702': '2027-01-18', 'KT-0703': '2027-01-19',
      'KT-0704': ask("On hold for the buyer's letter of credit, and a new date is to come."),
      'KT-0705': '2027-02-04', 'KT-0706': '2027-02-10',
    }),
    sites: names('yards.csv', 'KRSL Main Works', 'KRSL Adityapur Yard', 'KRSL Kolkata Stockyard', 'KRSL Raipur Stockyard'),
    handling: from('mail yard rules.txt', {
      'eye to the sky': 'text',
      'adityapur yard': '22:30',
      'unloading after dark': ask("No clock time, and it depends on the area manager's OK each time."),
    }),
    traps: [
      { phrase: 'Rs 500 per tonne found short', file: 'term sheet (signed).txt', why: 'A deduction for missing weight, not a penalty for lateness.' },
      { phrase: '18,500', file: 'freight and charges.csv', why: 'Crane hire per shift, not a lane rate.' },
      { phrase: '3,400', file: 'freight and charges.csv', why: 'The price of a tarpaulin, not a lane rate.' },
    ],
  },
});

// ---------- 4. Mostly clean: ice cream, a schedule written as questions and answers, a price grid by carrier ----------
const himbarali = (): HeldOutPack => ({
  id: 'fresh-04-himbarali',
  simulated: true,
  label: 'Ice cream: terms as questions and answers, a price grid with one column per carrier',
  files: [
    { name: 'how we work together - signed.txt', kind: 'contract', content: text(`
HOW WE WORK TOGETHER
Himbarali Frozen Foods Private Limited (Ludhiana) and its logistics team
MADE UP for software practice. Signed by both, 11 December 2026.

Who do we write the bill to?
    Himbarali Frozen Foods Private Limited, Focal Point, Ludhiana.

When does Himbarali pay?
    Twenty-eight days after the invoice date, by NEFT.

How fast do we send the signed delivery note?
    At most 8 hours after the depot has signed it.

What do we promise?
    97.5 % of the runs reach the depot at the promised time, counted month by month.

When is a run late?
    When the reefer truck is more than 45 minutes behind the promised time.

What does a late run cost us?
    Rs 2,250 each time.

How do we part ways?
    Either side writes to the other six weeks ahead, that is 42 days.

From when?
    From 1 January 2027.
`) },
    { name: 'reefer price grid.csv', kind: 'rates', content: csv(`
Agreed prices 1 January 2027 to 30 June 2027 - MADE UP
All runs start in Ludhiana. Rs per trip. 22 ft reefer.

To | Shivalok Reefers | Beaswind Cold Movers
Jammu | 26,500 | 27,250
Shimla | 23,000 | -
Delhi | 24,750 | 23,900
Jaipur | 41,300 | -
Dehradun | - | 29,600
`, { pad: true }) },
    { name: 'runs January.csv', kind: 'shipments', content: csv(`
Run | Truck by | To depot | Leaves Ludhiana | At the depot | Flavour of the week | Made up?
HFF-R-01 | Shivalok Reefers | Jammu | Mon 4 Jan 2027 | Tue 5 Jan 2027 | Mango | MADE UP
HFF-R-02 | Beaswind Cold Movers | Delhi | Tue 5 Jan 2027 | Wed 6 Jan 2027 | Mango | MADE UP
HFF-R-03 | Shivalok Reefers | Shimla | Thu 7 Jan 2027 | Thu 7 Jan 2027 | Mango | MADE UP
HFF-R-04 | Shivalok Reefers | Jaipur | Mon 11 Jan 2027 | Wed 13 Jan 2027 | Kesar pista | MADE UP
HFF-R-05 | Beaswind Cold Movers | Dehradun | Tue 12 Jan 2027 | Wed 13 Jan 2027 | Kesar pista | MADE UP
HFF-R-06 | Beaswind Cold Movers | Jammu | Mon 18 Jan 2027 | Tue 19 Jan 2027 | Tutti frutti | MADE UP
`) },
    { name: 'depot orders January.csv', kind: 'orders', content: csv(`
Depot order | Depot | Tubs crates | Kg per crate | Total gross kg | Wanted | Made up?
DO/27/0011 | Himbarali Jammu Depot | 410 | 9.5 | 3,895 | Tue 5 Jan 2027 | MADE UP
DO/27/0012 | Himbarali Delhi Depot | 520 | 9.5 | 4,940 | Wed 6 Jan 2027 | MADE UP
DO/27/0013 | Himbarali Shimla Depot | 180 | 9.5 | 1,710 | Thu 7 Jan 2027 | MADE UP
DO/27/0014 | Himbarali Jaipur Depot | 460 | 11 | 5,060 | Wed 13 Jan 2027 | MADE UP
DO/27/0015 | Himbarali Dehradun Depot | 240 | 11 | 2,640 | Wed 13 Jan 2027 | MADE UP
All depots | | 1,810 | | 18,245 | | MADE UP
`) },
    { name: 'depots.csv', kind: 'sites', content: csv(`
MADE UP | Depot | | Place | |
No. | Name | Freezers | City | State | PIN
1 | Himbarali Plant Cold Store | 6 | Ludhiana | Punjab | 141010
2 | Himbarali Jammu Depot | 2 | Jammu | J&K | 180010
3 | Himbarali Delhi Depot | 3 | Delhi | Delhi | 110042
4 | Himbarali Shimla Depot | 1 | Shimla | Himachal Pradesh | 171009
5 | Himbarali Jaipur Depot | 2 | Jaipur | Rajasthan | 302013
6 | Himbarali Dehradun Depot | 1 | Dehradun | Uttarakhand | 248001
`) },
    { name: 'mail cold rules.txt', kind: 'mail', content: text(`
MADE UP
From: Navreet, cold store, Himbarali
To: Logistics team
23 December 2026

Hello everyone,

Ice cream travels at -20 C. Pre-cool the box for one hour before loading.
Jammu depot: the last truck is let in at 2100 hrs.
Shimla depot: small lane, so nothing bigger than the 22 ft goes up there.

We are also sending you some kulfi for New Year, enjoy!

Navreet
`) },
  ],
  key: {
    client: named('Himbarali Frozen Foods Private Limited', 'how we work together - signed.txt'),
    terms: from('how we work together - signed.txt', {
      startAt: '2027-01-01', paymentDays: 28, podH: 8, onTimeTarget: 0.975, 'late.road': 0.75, 'penalty.perLate': 2250, noticeDays: 42,
    }),
    // A dash in the grid means no price, so there is no entry. The vehicle and the dates stand above the table.
    rates: from('reefer price grid.csv', {
      'Shivalok Reefers|Ludhiana|Jammu|22 ft reefer|2027-01-01': 26500,
      'Beaswind Cold Movers|Ludhiana|Jammu|22 ft reefer|2027-01-01': 27250,
      'Shivalok Reefers|Ludhiana|Shimla|22 ft reefer|2027-01-01': 23000,
      'Shivalok Reefers|Ludhiana|Delhi|22 ft reefer|2027-01-01': 24750,
      'Beaswind Cold Movers|Ludhiana|Delhi|22 ft reefer|2027-01-01': 23900,
      'Shivalok Reefers|Ludhiana|Jaipur|22 ft reefer|2027-01-01': 41300,
      'Beaswind Cold Movers|Ludhiana|Dehradun|22 ft reefer|2027-01-01': 29600,
    }),
    orders: from('depot orders January.csv', { 'DO/27/0011': 3895, 'DO/27/0012': 4940, 'DO/27/0013': 1710, 'DO/27/0014': 5060, 'DO/27/0015': 2640 }),
    shipments: from('runs January.csv', {
      'HFF-R-01': '2027-01-05', 'HFF-R-02': '2027-01-06', 'HFF-R-03': '2027-01-07',
      'HFF-R-04': '2027-01-13', 'HFF-R-05': '2027-01-13', 'HFF-R-06': '2027-01-19',
    }),
    sites: names('depots.csv',
      'Himbarali Plant Cold Store', 'Himbarali Jammu Depot', 'Himbarali Delhi Depot', 'Himbarali Shimla Depot', 'Himbarali Jaipur Depot', 'Himbarali Dehradun Depot'),
    handling: from('mail cold rules.txt', { 'travels at -20 c': 'text', 'pre-cool the box': 'text', 'jammu depot': '21:00', 'nothing bigger than the 22 ft': 'text' }),
    traps: [
      { phrase: 'All depots', file: 'depot orders January.csv', why: 'A total row, not an order.' },
      { phrase: 'some kulfi for New Year', file: 'mail cold rules.txt', why: 'Small talk, not a shipment or an instruction.' },
    ],
  },
});

// ---------- 5. Malaysian homeware exporter: monthly statements, a withdrawn price, orders with revisions ----------
const selendang = (): HeldOutPack => ({
  id: 'fresh-05-selendang',
  simulated: true,
  label: 'Malaysian homeware: payment on a monthly statement, two currencies, revised orders, dates not fixed yet',
  files: [
    { name: 'scope of work.txt', kind: 'contract', content: text(`
SCOPE OF WORK                                                                    ** MADE UP **

For     : Selendang Rimba Homeware Sdn. Bhd., Shah Alam
By      : the logistics coordinator
Starting: 1 February 2027, and running on until one of us ends it

Money
  On the last day of the month you send one statement of account with that month's invoices. We pay the
  statement 14 days after we get it.

Paper
  The chop-and-sign copy of the delivery order reaches our inbox by noon on the next working day.

Performance
  KPI: 96% of containers arrive as planned. A container on a vessel is off plan once it is more than
  three days behind the arrival date in the plan.
  For a container that is off plan you give us a rebate of RM 800.

Leaving
  Our last forwarder had us tied to 60 days. With you we have settled on 30 days, in writing, from either side.

Signed in Shah Alam, 15 December 2026
`) },
    { name: 'ocean + haulage prices.csv', kind: 'rates', content: csv(`
Provider | Loading | Discharge | Ctr | All-in | Curr. | From date | To date | Comment
Selat Merbau Line | Port Klang | Chennai | 20'GP | 640 | USD | 01 Feb 2027 | 31 Jul 2027 | MADE UP
Selat Merbau Line | Port Klang | Nhava Sheva | 40'HC | 1,180 | USD | 01 Feb 2027 | 31 Jul 2027 | MADE UP. Withdrawn by the line on 19 Dec, next row applies
Selat Merbau Line | Port Klang | Nhava Sheva | 40'HC | 1,265 | USD | 01 Feb 2027 | 31 Jul 2027 | MADE UP
Kapal Senja Shipping | Penang | Chennai | 40'HC | 1,090 | USD | 01 Feb 2027 | 31 Jul 2027 | MADE UP
Kapal Senja Shipping | Port Klang | Colombo | 20'GP | 515 | USD | 01 Feb 2027 | 31 Jul 2027 | MADE UP
Selat Merbau Logistics | Shah Alam | Port Klang | 40'HC | 850 | MYR | 01 Feb 2027 | 31 Jul 2027 | MADE UP
`) },
    { name: 'sailing plan.csv', kind: 'shipments', content: csv(`
Job | Provider | Loading | Discharge | Sails | Arrives | Comment
SRH/J/118 | Selat Merbau Line | Port Klang | Chennai | 09 Feb 2027 | 15 Feb 2027 | MADE UP
SRH/J/119 | Kapal Senja Shipping | Penang | Chennai | 12 Feb 2027 | 19 Feb 2027 | MADE UP
SRH/J/120 | Kapal Senja Shipping | Port Klang | Colombo | 23 Feb 2027 | 30 Feb 2027 | MADE UP
SRH/J/121 | Selat Merbau Line | Port Klang | Nhava Sheva | 26 Feb 2027 | week 10 | MADE UP
SRH/J/122 | Selat Merbau Line | Port Klang | Chennai | 09 Mar 2027 | 15 Mar 2027 | MADE UP
`) },
    { name: 'export orders.csv', kind: 'orders', content: csv(`
MADE UP. Where an order has more than one revision only the highest one counts.
Export order | Rev. | Buyer | Goods | Ctns | G.W. kg | To
EO-3040 | 0 | Marinapet Living | Rattan baskets | 520 | 3,640 | Chennai
EO-3041 | 0 | Sahyatown Interiors | Pandan mats | 300 | 4,050 | Nhava Sheva
EO-3041 | 1 | Sahyatown Interiors | Pandan mats | 420 | 5,670 | Nhava Sheva
EO-3042 | 0 | Galle Lantern Stores | Batik cushions | 210 | 1,176 | Colombo
EO-3043 | 0 | Marinapet Living | Teak trays | 380 | 4,940 | Chennai
EO-3043 | 1 | Marinapet Living | Teak trays | 350 | 4,550 | Chennai
`, { pad: true }) },
    { name: 'addresses.csv', kind: 'sites', content: csv(`
MADE UP
Warehouse | Town | Country
Selendang Shah Alam DC | Shah Alam | Malaysia
Selendang Penang Store | Butterworth | Malaysia
Selendang Chennai Hub | Chennai | India

Person | Desk | Extension
Puan Norhaslinda | Export desk | 204
Encik Zulhilmi | Gate | 118
`, { pad: true }) },
    { name: 'mail gate.txt', kind: 'mail', content: text(`
** MADE UP **
From: Zulhilmi (gate)
Date: 18 Dec 2026

Salam all,

Shah Alam DC: lorries must be inside by 3.45pm, the forklift boys go home at 4.30.
All rattan is fumigated before stuffing, and we need the certificate back the same day.
Do not use the old address in Klang any more, that place is a car wash now.

Thank you,
Zul
`) },
  ],
  key: {
    client: named('Selendang Rimba Homeware Sdn. Bhd.', 'scope of work.txt'),
    terms: from('scope of work.txt', {
      startAt: '2027-02-01',
      paymentDays: ask('14 days run from a monthly statement, so it is not a fixed number of days from the invoice.'),
      podH: ask('Noon on the next working day is not a fixed number of hours.'),
      onTimeTarget: 0.96, 'late.ocean': 72,
      'penalty.perLate': ask('The rebate is RM 800: ask what to use in INR.'),
      noticeDays: 30,
    }),
    rates: from('ocean + haulage prices.csv', {
      "Selat Merbau Line|Port Klang|Chennai|20'GP|2027-02-01": 640,
      "Selat Merbau Line|Port Klang|Nhava Sheva|40'HC|2027-02-01": 1265,
      "Kapal Senja Shipping|Penang|Chennai|40'HC|2027-02-01": 1090,
      "Kapal Senja Shipping|Port Klang|Colombo|20'GP|2027-02-01": 515,
      "Selat Merbau Logistics|Shah Alam|Port Klang|40'HC|2027-02-01": 850,
    }),
    orders: from('export orders.csv', { 'EO-3040': 3640, 'EO-3041': 5670, 'EO-3042': 1176, 'EO-3043': 4550 }),
    shipments: from('sailing plan.csv', {
      'SRH/J/118': '2027-02-15', 'SRH/J/119': '2027-02-19',
      'SRH/J/120': ask('30 February does not exist.'),
      'SRH/J/121': ask('Only a week number, no day.'),
      'SRH/J/122': '2027-03-15',
    }),
    sites: names('addresses.csv', 'Selendang Shah Alam DC', 'Selendang Penang Store', 'Selendang Chennai Hub'),
    handling: from('mail gate.txt', { 'shah alam dc': '15:45', 'fumigated before stuffing': 'text', 'old address in klang': 'text' }),
    traps: [
      { phrase: 'tied to 60 days', file: 'scope of work.txt', why: 'The notice with the last forwarder, not with this provider.' },
      { phrase: '1,180', file: 'ocean + haulage prices.csv', why: 'Withdrawn by the line; the row below replaces it.' },
      { phrase: '4,050', file: 'export orders.csv', why: 'Revision 0 of EO-3041, replaced by revision 1; revisions are not added up.' },
      { phrase: 'Puan Norhaslinda', file: 'addresses.csv', why: 'A person in a second table, not a site.' },
      { phrase: 'go home at 4.30', file: 'mail gate.txt', why: "The end of the crew's day, not the latest arrival." },
    ],
  },
});

// ---------- 6. Rice mill: a work order full of splits and exceptions, bids not awarded, weights in quintals ----------
const ghaggarvale = (): HeldOutPack => ({
  id: 'fresh-06-ghaggarvale',
  simulated: true,
  label: 'Rice mill: terms that split by part, place or season, bids beside awarded prices, quintals and lakh',
  files: [
    { name: 'Work order 014.txt', kind: 'contract', content: text(`
MADE UP WORK ORDER, FOR SOFTWARE PRACTICE

GHAGGARVALE RICE AND GRAINS LIMITED                                 Regd. office: Karnal
Work Order No. GRG/WO/2027/014                                      Dt. 16-12-2026
Validity: 15-01-2027 to 14-01-2028

TERMS AND CONDITIONS
 a) Half of the bill amount will be released within 15 days of the bill date, and the other half within 45 days.
 b) Growers are paid by the mill within 72 hours of weighing; delays at the mandi are not on the contractor.
 c) Receipted LR copies: within 48 hours for Delhi NCR, within 96 hours for all other places.
 d) Trucks reaching in time: 90% up to 31 March 2027, 95% thereafter.
 e) A truck reaching over ten hours beyond the promised hour is a late truck. Rs 3,000 will be recovered per
    late truck. If the GPS unit was found switched off, a further Rs 1,500 will be recovered.
 f) The order may be foreclosed by either party by serving 45 days' notice.

For Ghaggarvale Rice and Grains Limited              Accepted by contractor: signed 19-12-2026
`) },
    { name: 'L1 L2 statement.csv', kind: 'rates', content: csv(`
Comparative statement, road freight, MADE UP
S/N | Bidder | Sector | Vehicle | Quoted freight (Rs/truck) | From | To | Result
1 | Yamunavat Bulk Movers | Karnal - Kandla | 14 wheeler | 78,500 | 15-01-2027 | 14-07-2027 | L1, awarded
2 | Kurukshetri Roadways | Karnal - Kandla | 14 wheeler | 81,200 | 15-01-2027 | 14-07-2027 | L2, not awarded
3 | Kurukshetri Roadways | Karnal - Kolkata | 14 wheeler | 1.12 lakh | 15-01-2027 | 14-07-2027 | L1, awarded
4 | Yamunavat Bulk Movers | Karnal - Kolkata | 14 wheeler | 1.19 lakh | 15-01-2027 | 14-07-2027 | L2, not awarded
5 | Yamunavat Bulk Movers | Karnal - Sonipat | 10 wheeler | 11,750 | 15-01-2027 | 14-07-2027 | L1, awarded
6 | Kurukshetri Roadways | Taraori - Kandla | 14 wheeler | 79,900 | 15-01-2027 | 14-07-2027 | L1, awarded
`, { pad: true }) },
    { name: 'truck programme.csv', kind: 'shipments', content: csv(`
MADE UP
GR no. | Contractor | Sector | Reporting for loading | To reach by
GR-2261 | Yamunavat Bulk Movers | Karnal - Sonipat | 18-01-2027 | 18-01-2027
GR-2262 | Yamunavat Bulk Movers | Karnal - Kandla | 19-01-2027 | 22-01-2027
GR-2263 | Kurukshetri Roadways | Karnal - Kolkata | 21-01-2027 | 26-01-2027
GR-2264 | Kurukshetri Roadways | Taraori - Kandla | 27-01-2027 | 30-01-2027
GR-2265 | Yamunavat Bulk Movers | Karnal - Kandla | 05-02-2027 | 08-02-2027
`, { pad: true }) },
    { name: 'delivery orders.csv', kind: 'orders', content: csv(`
DO No. | Buyer | Variety | Bags | Gross wt (qtl) | Destination | Note
GDO-4401 | Annapurnika Traders | 1121 steam | 380 | 191.5 | Sonipat | MADE UP
GDO-4402 | Rann Overseas Shippers | 1509 sella | 600 | 303 | Kandla | MADE UP
GDO-4403 | Bidhanika Wholesale Mart | Sona masoori | 560 | 283.4 | Kolkata | MADE UP
GDO-4404 | Rann Overseas Shippers | 1121 steam | 620 | 310 | Kandla | MADE UP. Net, the sacks are not weighed yet
GDO-4405 | Rann Overseas Shippers | 1509 sella | 590 | 298.25 | Kandla | MADE UP
Sum | | | 2,750 | 1,386.15 | |
`) },
    { name: 'sheds and mills.csv', kind: 'sites', content: csv(`
Name of unit | Town | Capacity | Note
Ghaggarvale Mill No. 1 | Karnal | 12 t/h | MADE UP
Ghaggarvale Mill No. 2 | Taraori | 8 t/h | MADE UP
Ghaggarvale Sonipat Depot | Sonipat | 900 t | MADE UP
Ghaggarvale Kandla Shed | Kandla | 4,000 t | MADE UP
`) },
    { name: 'mail winter arrangements.txt', kind: 'mail', content: text(`
MADE UP
From: Despatch section, Ghaggarvale Rice and Grains Ltd.
Date: 24-12-2026
Sub: winter arrangements

Respected Sir/Madam,

Kindly note the following.
Because of fog there is no night driving on our sectors until 31 January 2027.
Sonipat depot receives between 7 and 9 in the evening only, owing to the city's no-entry hours.
Kandla shed takes trucks till 8 pm, but on days when a vessel is loading it stays open till midnight.
Every truck floor is to be lined with polythene, a wet bag is a rejected bag.

Thanking you,
Despatch section
`) },
  ],
  key: {
    client: named('Ghaggarvale Rice and Grains Limited', 'Work order 014.txt'),
    terms: from('Work order 014.txt', {
      ref: 'GRG/WO/2027/014', startAt: '2027-01-15', renewalAt: '2028-01-14',
      paymentDays: ask('Half falls due after 15 days and half after 45: ask which one to hold as the term.'),
      podH: ask('48 hours for Delhi NCR and 96 for other places: ask how to hold it.'),
      onTimeTarget: ask('90% until 31 March 2027 and 95% after that: ask how to hold it.'),
      'late.road': 10, 'penalty.perLate': 3000, noticeDays: 45,
    }),
    rates: from('L1 L2 statement.csv', {
      'Yamunavat Bulk Movers|Karnal|Kandla|14 wheeler|2027-01-15': 78500,
      'Kurukshetri Roadways|Karnal|Kolkata|14 wheeler|2027-01-15': 112000,
      'Yamunavat Bulk Movers|Karnal|Sonipat|10 wheeler|2027-01-15': 11750,
      'Kurukshetri Roadways|Taraori|Kandla|14 wheeler|2027-01-15': 79900,
    }),
    // One quintal is 100 kg.
    orders: from('delivery orders.csv', {
      'GDO-4401': 19150, 'GDO-4402': 30300, 'GDO-4403': 28340,
      'GDO-4404': ask('The column is gross, but the note says that this figure is net and the sacks are not weighed yet.'),
      'GDO-4405': 29825,
    }),
    // 18-01, 22-01, 26-01 and 30-01 in the same column show that the day comes first.
    shipments: from('truck programme.csv', { 'GR-2261': '2027-01-18', 'GR-2262': '2027-01-22', 'GR-2263': '2027-01-26', 'GR-2264': '2027-01-30', 'GR-2265': '2027-02-08' }),
    sites: names('sheds and mills.csv', 'Ghaggarvale Mill No. 1', 'Ghaggarvale Mill No. 2', 'Ghaggarvale Sonipat Depot', 'Ghaggarvale Kandla Shed'),
    handling: from('mail winter arrangements.txt', {
      'no night driving': 'text',
      'sonipat depot': '21:00',
      'kandla shed': ask('20:00 on ordinary days and midnight when a vessel is loading: ask which one to plan with.'),
      'lined with polythene': 'text',
    }),
    traps: [
      { phrase: 'within 72 hours of weighing', file: 'Work order 014.txt', why: 'When the mill pays its growers; neither the payment term nor the proof-of-delivery time.' },
      { phrase: 'a further Rs 1,500', file: 'Work order 014.txt', why: 'For a GPS unit that was switched off, not for lateness.' },
      { phrase: '81,200', file: 'L1 L2 statement.csv', why: 'A bid that was not awarded.' },
      { phrase: '1.19 lakh', file: 'L1 L2 statement.csv', why: 'A bid that was not awarded.' },
      { phrase: '1,386.15', file: 'delivery orders.csv', why: 'A total row, not an order.' },
    ],
  },
});

// ---------- 7. Mostly clean: paint maker, last year beside this year, a letter meant for its dealers ----------
const rangavati = (): HeldOutPack => ({
  id: 'fresh-07-rangavati',
  simulated: true,
  label: "Paint maker: terms and prices with last year's figure in the next column, a dealer circular in the pile",
  files: [
    { name: 'transport terms 2027.csv', kind: 'contract', content: csv(`
Rangavati Coatings Limited, Howrah - transport terms, both sides signed 10 December 2026 (MADE UP)

Point | Old (2026) | Agreed for 2027
Runs from | 1 January 2026 | 1 January 2027
Runs to | 31 December 2026 | 31 December 2027
Credit period, counted from the invoice date | 30 days | 35 days
Signed POD on the portal | within 72 hours | within 48 hours
On-time deliveries, monthly | 90% | 93%
A truck is late after | 6 hours | 4 hours
Deducted per late truck | Rs 1,000 | Rs 1,250
Notice to end the arrangement | 30 days | 50 days
`, { pad: true }) },
    { name: 'freight 2027.csv', kind: 'rates', content: csv(`
Trucker | Pick-up point | Drop point | Size | 2026 freight Rs | 2027 freight Rs | Change % | Starts | Ends | Tag
Damodarika Transport | Howrah | Guwahati | 32 ft | 74,000 | 77,700 | 5.0 | 01-Jan-2027 | 31-Dec-2027 | MADE UP
Damodarika Transport | Howrah | Siliguri | 32 ft | 38,000 | 39,140 | 3.0 | 01-Jan-2027 | 31-Dec-2027 | MADE UP
Damodarika Transport | Howrah | Asansol | 17 ft | 12,000 | 12,000 | 0.0 | 01-Jan-2027 | 31-Dec-2027 | MADE UP
Rupnarayani Cargo | Howrah | Cuttack | 24 ft | 25,000 | 26,500 | 6.0 | 01-Jan-2027 | 31-Dec-2027 | MADE UP
Rupnarayani Cargo | Howrah | Muzaffarpur | 24 ft | 33,000 | 34,320 | 4.0 | 01-Jan-2027 | 31-Dec-2027 | MADE UP
`) },
    { name: 'dispatches wk 1-4.csv', kind: 'shipments', content: csv(`
Invoice/trip | Trucker | Pick-up point | Drop point | Gate-out date | Expected at depot | E-way bill valid till | Tag
RCL-T-8801 | Damodarika Transport | Howrah | Guwahati | 04-Jan-2027 | 08-Jan-2027 | 10-Jan-2027 | MADE UP
RCL-T-8802 | Rupnarayani Cargo | Howrah | Cuttack | 05-Jan-2027 | 06-Jan-2027 | 08-Jan-2027 | MADE UP
RCL-T-8803 | Damodarika Transport | Howrah | Asansol | 11-Jan-2027 | 11-Jan-2027 | 12-Jan-2027 | MADE UP
RCL-T-8804 | Rupnarayani Cargo | Howrah | Muzaffarpur | 13-Jan-2027 | 15-Jan-2027 | 17-Jan-2027 | MADE UP
RCL-T-8805 | Damodarika Transport | Howrah | Siliguri | 20-Jan-2027 | 22-Jan-2027 | 24-Jan-2027 | MADE UP
RCL-T-8806 | Damodarika Transport | Howrah | Guwahati | 25-Jan-2027 | 29-Jan-2027 | 31-Jan-2027 | MADE UP
`) },
    { name: 'depot indents.csv', kind: 'orders', content: csv(`
Indent ref | For depot | Product | Tins | Litres | Gross mass (kg) | Need date | Tag
RCL/IN/601 | Rangavati Guwahati Depot | Exterior emulsion | 540 | 10,800 | 15,660 | 08-Jan-2027 | MADE UP
RCL/IN/602 | Rangavati Cuttack Depot | Primer | 300 | 6,000 | 8,250 | 06-Jan-2027 | MADE UP
RCL/IN/603 | Rangavati Asansol Depot | Enamel | 420 | 1,680 | 2,310 | 11-Jan-2027 | MADE UP
RCL/IN/604 | Rangavati Muzaffarpur Depot | Interior emulsion | 360 | 7,200 | 10,440 | 15-Jan-2027 | MADE UP
RCL/IN/605 | Rangavati Siliguri Depot | Wall putty | 800 | 0 | 16,240 | 22-Jan-2027 | MADE UP
`) },
    { name: 'depot list.csv', kind: 'sites', content: csv(`
Code | Depot name | City | State | Depot head | Tag
D0 | Rangavati Factory Store | Howrah | West Bengal | Ipshita M | MADE UP
D1 | Rangavati Guwahati Depot | Guwahati | Assam | Bhaskarjyoti D | MADE UP
D2 | Rangavati Cuttack Depot | Cuttack | Odisha | Subhasmita P | MADE UP
D3 | Rangavati Asansol Depot | Asansol | West Bengal | Tathagata R | MADE UP
D4 | Rangavati Muzaffarpur Depot | Muzaffarpur | Bihar | Shaurya J | MADE UP
D5 | Rangavati Siliguri Depot | Siliguri | West Bengal | Pemba T | MADE UP
`) },
    { name: 'circular to dealers.txt', kind: 'mail', content: text(`
MADE UP
RANGAVATI COATINGS LIMITED - CIRCULAR 31 TO ALL DEALERS
1 December 2026

Dear dealer,

Your bills are to be cleared within 21 days. Dealers who clear them in a week earn an extra tin per ten.
Leaking tins must be reported to the depot within 24 hours of receipt.
The new shade card is out. Ask your sales officer for a copy.

Sales department
`) },
    { name: 'mail depots.txt', kind: 'mail', content: text(`
MADE UP
From: Ipshita M, factory store, Rangavati Coatings
To: Transport desk
Date: 21 December 2026

Hi,

Muzaffarpur depot stops unloading at 6.30 in the evening.
Solvent-based paint and putty go in separate trucks, always.
Tins stay upright, at most four layers.

For the monthly review I need the figures on the second working day. Thanks a lot.

Ipshita
`) },
  ],
  key: {
    client: named('Rangavati Coatings Limited', 'transport terms 2027.csv'),
    terms: from('transport terms 2027.csv', {
      startAt: '2027-01-01', renewalAt: '2027-12-31', paymentDays: 35, podH: 48, onTimeTarget: 0.93, 'late.road': 4, 'penalty.perLate': 1250, noticeDays: 50,
    }),
    rates: from('freight 2027.csv', {
      'Damodarika Transport|Howrah|Guwahati|32 ft|2027-01-01': 77700,
      'Damodarika Transport|Howrah|Siliguri|32 ft|2027-01-01': 39140,
      'Damodarika Transport|Howrah|Asansol|17 ft|2027-01-01': 12000,
      'Rupnarayani Cargo|Howrah|Cuttack|24 ft|2027-01-01': 26500,
      'Rupnarayani Cargo|Howrah|Muzaffarpur|24 ft|2027-01-01': 34320,
    }),
    orders: from('depot indents.csv', { 'RCL/IN/601': 15660, 'RCL/IN/602': 8250, 'RCL/IN/603': 2310, 'RCL/IN/604': 10440, 'RCL/IN/605': 16240 }),
    shipments: from('dispatches wk 1-4.csv', {
      'RCL-T-8801': '2027-01-08', 'RCL-T-8802': '2027-01-06', 'RCL-T-8803': '2027-01-11',
      'RCL-T-8804': '2027-01-15', 'RCL-T-8805': '2027-01-22', 'RCL-T-8806': '2027-01-29',
    }),
    sites: names('depot list.csv',
      'Rangavati Factory Store', 'Rangavati Guwahati Depot', 'Rangavati Cuttack Depot', 'Rangavati Asansol Depot', 'Rangavati Muzaffarpur Depot', 'Rangavati Siliguri Depot'),
    handling: from('mail depots.txt', { 'muzaffarpur depot': '18:30', 'separate trucks': 'text', 'tins stay upright': 'text' }),
    traps: [
      { phrase: 'within 72 hours', file: 'transport terms 2027.csv', why: "Last year's figure, shown for comparison." },
      { phrase: 'Rs 1,000', file: 'transport terms 2027.csv', why: "Last year's figure, shown for comparison." },
      { phrase: '74,000', file: 'freight 2027.csv', why: "Last year's freight, shown for comparison." },
      { phrase: 'cleared within 21 days', file: 'circular to dealers.txt', why: 'What the dealers owe the client, not what the client owes the provider.' },
      { phrase: 'reported to the depot within 24 hours', file: 'circular to dealers.txt', why: 'A rule for dealers about leaking tins, not the proof-of-delivery time.' },
      { phrase: 'on the second working day', file: 'mail depots.txt', why: 'A request for figures, not a handling instruction.' },
    ],
  },
});

// ---------- 8. Solar builder: a contract with slips in it, a side letter for some goods only, weight per pallet ----------
const marukiran = (): HeldOutPack => ({
  id: 'fresh-08-marukiran',
  simulated: true,
  label: 'Solar builder: typing slips in the contract and a price, a side letter for modules only, weight per pallet',
  files: [
    { name: 'Contract MSE-LOG-3.txt', kind: 'contract', content: text(`
MADE UP DOCUMENT

CONTRACT MSE-LOG-3
Employer    Marukiran Solar EPC Private Limited, Jodhpur
Contractor  the logistics integrator
Site owner  Marukiran Solar Parks Private Limited (not a party to this contract)

Clause 4  PAYING. The Employer pays an invoice when 30 days have passed since its date.
Clause 5  RECEIPT AT SITE. The joint receipt note, signed at the block, is passed to the Employer in 48 hours or
          less from unloading.
Clause 6  PUNCTUALITY. The Contractor brings 9.5% of all consignments to the block on the planned day.
Clause 7  DELAY. A road consignment is delayed when it is over 24 hours behind plan, an ocean consignment when it is
          over 120 hours behind plan. The Contractor bears Rs 4,000 for every day of delay, and never more than
          Rs 3,000 for one consignment.
Clause 9  ENDING. The Site owner can send the Employer away with 15 days' notice. Between the Employer and
          the Contractor the notice is 90 days.

Signed for both parties, Jodhpur, 5 December 2026
`) },
    { name: 'Side letter.txt', kind: 'annex', content: text(`
MADE UP DOCUMENT

Jodhpur, 17 December 2026

SIDE LETTER to contract MSE-LOG-3

With reference to clause 4 the parties confirm that invoices for imported modules are paid when 60 days have
passed since their date. Invoices for structures, cable and everything else stay as they are in clause 4.

Signed: Marukiran Solar EPC Private Limited / the logistics integrator
`) },
    { name: 'rates-solar.csv', kind: 'rates', content: csv(`
Party | Origin port/city | Destination port/city | Unit type | Rate | Money | For each | Applies from | Applies to | Info
Dongfanghai Lines | Shanghai | Mundra | 40HQ | 1,480 | USD | box | 2027-01-10 | 2027-04-10 | MADE UP
Dongfanghai Lines | Ningbo | Mundra | 40HQ | 1,455 | USD | box | 2027-01-10 | 2027-04-10 | MADE UP
Lunivati Desert Haulers | Mundra | Phalodi | 40 ft trailer | 47,800 | INR | trip | 2027-01-10 | 2027-12-31 | MADE UP
Lunivati Desert Haulers | Jodhpur | Phalodi | 22 ft open | 1,3500 | INR | trip | 2027-01-10 | 2027-12-31 | MADE UP
Lunivati Desert Haulers | Ahmedabad | Phalodi | 40 ft trailer | 39,250 | INR | trip | 2027-01-10 | 2027-12-31 | MADE UP
`) },
    { name: 'consignments.csv', kind: 'shipments', content: csv(`
Cons. | Party | Origin port/city | Destination port/city | Start | Planned at destination | Info
MSE-C-41 | Dongfanghai Lines | Shanghai | Mundra | 2027-01-14 | 2027-02-05 | MADE UP
MSE-C-42 | Dongfanghai Lines | Ningbo | Mundra | 2027-01-21 | 2027-02-11 | MADE UP
MSE-C-43 | Lunivati Desert Haulers | Mundra | Phalodi | 2027-02-09 | 2027-02-11 | MADE UP
MSE-C-44 | Lunivati Desert Haulers | Ahmedabad | Phalodi | 2027-02-15 | 2027-02-17 | MADE UP. Foundations not ready, do not send before we confirm a new day
MSE-C-45 | Lunivati Desert Haulers | Jodhpur | Phalodi | 2027-02-18 | 2027-02-18 | MADE UP
`) },
    { name: 'material call-offs.csv', kind: 'orders', content: csv(`
Call-off | Vendor | Material | Pallets | Gross kg per pallet | Block | Info
CO-1101 | Jiangsu Lanyue Module Works | Modules 580 W | 26 | 1,150 | C | MADE UP
CO-1102 | Jiangsu Lanyue Module Works | Modules 580 W | 20 | 1,150 | G | MADE UP
CO-1103 | Sabarvati Structures | Torque tubes | 14 | 1,820 | C | MADE UP
CO-1104 | Marudhar Cable House | DC cable drums | 9 | 900 approx., to be weighed | G | MADE UP
CO-1105 | Sabarvati Structures | Clamps and bolts | 6 | 745 | C | MADE UP
`) },
    { name: 'blocks and yards.csv', kind: 'sites', content: csv(`
Block / yard | Near | Lat N | Long E | Info
Marukiran Block C | Phalodi | 27.21 | 72.31 | MADE UP
Marukiran Block G | Phalodi | 27.24 | 72.36 | MADE UP
Marukiran Phalodi Yard | Phalodi | 27.13 | 72.36 | MADE UP
Marukiran Jodhpur Store | Jodhpur | 26.27 | 73.02 | MADE UP
`) },
    { name: 'mail site manager.txt', kind: 'mail', content: text(`
MADE UP
From: Hukmaram, site manager
Date: 26 December 2026

Hello,

Phalodi yard: trailers have to be in by quarter past four in the afternoon.
At Block G we need the trailer off the sand before sunset.
Modules stand on their long edge, they are never laid flat.
Sandstorm yesterday, everybody is fine.

Hukmaram
`) },
  ],
  key: {
    client: named('Marukiran Solar EPC Private Limited', 'Contract MSE-LOG-3.txt'),
    terms: {
      ...from('Contract MSE-LOG-3.txt', {
        ref: 'MSE-LOG-3', podH: 48, 'late.road': 24, 'late.ocean': 120, noticeDays: 90,
        onTimeTarget: ask('9.5% cannot be meant: probably 95%, to be confirmed.'),
        'penalty.perDay': ask('Rs 4,000 a day with a limit of Rs 3,000 cannot both be right.'),
        'penalty.cap': ask('A limit of Rs 3,000 is below one day of delay at Rs 4,000: one of the two is wrong.'),
      }),
      ...from('Side letter.txt', { paymentDays: ask('60 days for imported modules and 30 for everything else: ask how to hold it.') }),
    },
    rates: from('rates-solar.csv', {
      'Dongfanghai Lines|Shanghai|Mundra|40HQ|2027-01-10': 1480,
      'Dongfanghai Lines|Ningbo|Mundra|40HQ|2027-01-10': 1455,
      'Lunivati Desert Haulers|Mundra|Phalodi|40 ft trailer|2027-01-10': 47800,
      'Lunivati Desert Haulers|Jodhpur|Phalodi|22 ft open|2027-01-10': ask('"1,3500" is mistyped: 13,500, 1,350 or 1,35,000.'),
      'Lunivati Desert Haulers|Ahmedabad|Phalodi|40 ft trailer|2027-01-10': 39250,
    }),
    // Pallets times gross weight per pallet.
    orders: from('material call-offs.csv', {
      'CO-1101': 29900, 'CO-1102': 23000, 'CO-1103': 25480, 'CO-1104': ask('The weight is approximate and the drums are still to be weighed.'), 'CO-1105': 4470,
    }),
    shipments: from('consignments.csv', {
      'MSE-C-41': '2027-02-05', 'MSE-C-42': '2027-02-11', 'MSE-C-43': '2027-02-11',
      'MSE-C-44': ask('The foundations are not ready and the client will confirm a new day.'),
      'MSE-C-45': '2027-02-18',
    }),
    sites: names('blocks and yards.csv', 'Marukiran Block C', 'Marukiran Block G', 'Marukiran Phalodi Yard', 'Marukiran Jodhpur Store'),
    handling: from('mail site manager.txt', {
      'phalodi yard': '16:15',
      'before sunset': ask('No clock time: ask for a latest hour at Block G.'),
      'never laid flat': 'text',
    }),
    traps: [
      { phrase: 'Marukiran Solar Parks Private Limited', file: 'Contract MSE-LOG-3.txt', why: 'The site owner, with a name close to that of the client.' },
      { phrase: "with 15 days' notice", file: 'Contract MSE-LOG-3.txt', why: 'Between the site owner and the client, not the notice of this contract.' },
      { phrase: 'Sandstorm yesterday', file: 'mail site manager.txt', why: 'News, not an instruction.' },
    ],
  },
});

/** The 8 packs, always the same. A test that scores them must not be used to tune the reader. */
export function freshPacks(): HeldOutPack[] {
  return [vanampeta(), ostrivara(), kharsawati(), himbarali(), selendang(), ghaggarvale(), rangavati(), marukiran()];
}
