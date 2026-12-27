// Four made-up client packs with their answer keys (#1463): half of the second set the setup crew was scored on before
// anybody had looked at them (the other half: blindclients3.ts). Every company, person, price, reference and date is invented.
// What that one run showed is in docs/SETUP_CREW.md; the crew was then mended on them, so from here on they are a floor
// that must not be lost, not a measure. Key conventions: the header of heldoutclients.ts.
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

type Entry = { k: string; a: Answer; file: string; words: string };
/** A value: name of the entry, the value, the file, the words. */
const V = (k: string, value: string | number, file: string, words: string): Entry => ({ k, a: { state: 'value', value, source: file }, file, words });
/** A point to ask about. */
const Q = (k: string, reason: string, file: string, words: string): Entry => ({ k, a: { state: 'ask', reason }, file, words });
const T = (phrase: string, file: string, why: string) => ({ phrase, file, why });

function build(id: string, label: string, files: PackFile[], entries: Entry[], traps: Key['traps']): Pack {
  const key: Key = { client: { state: 'ask', reason: 'not set' }, terms: {}, rates: {}, orders: {}, shipments: {}, sites: {}, handling: {}, traps };
  const part: Record<string, Record<string, Answer>> = { term: key.terms, rate: key.rates, order: key.orders, shipment: key.shipments, site: key.sites, handling: key.handling };
  const said: Pack['said'] = {};
  for (const { k, a, file, words } of entries) {
    if (said[k]) throw new Error(`${id}: ${k} twice`);
    said[k] = { file, words };
    if (k === 'client') key.client = a;
    else { const i = k.indexOf(' '); part[k.slice(0, i)][k.slice(i + 1)] = a; }
  }
  return { id, simulated: true, label, files, key, said };
}

/* ------------------------------------------------------------------ 1. Miraj, India: string instruments (ordinary) */
function instruments(): Pack {
  const C = 'Swaramangal transport agreement (made up).txt';
  const X = 'Annexe A care of instruments (made up).txt';
  const R = 'Lorry rates Oct-Mar (made up).csv';
  const S = 'Dispatch register Dec 2026 (made up).csv';
  const O = 'Orders in hand (made up).csv';
  const P = 'Our places (made up).csv';
  const M = 'Mail Ashwini 21 Dec (made up).txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `AGREEMENT FOR THE MOVEMENT OF MUSICAL INSTRUMENTS
(A made-up paper for practice. No such company, no such people.)

Agreement No. SVN/LOG/2026/014

This paper is between Swaramangal Vadya Nirmiti Private Limited, whose registered office is at Plot 41, MIDC, Miraj, District Sangli ("the Makers"), and the firm that will arrange our transport ("the Coordinator").

1. About the Makers
Our family has built sitars and tanpuras since 1962. Today 85 craftsmen sit in two workshops, and last year's sales came to Rs 14.6 crore. Harmoniums make up about 30 per cent of what we send out.

2. Period
The arrangement takes effect from 1 October 2026. It stays in force up to 30 September 2028, after which the two sides may sign afresh.
Whoever wishes to walk away before that has to tell the other in writing, ninety days ahead.

3. Bills
The Coordinator makes one bill for the month's work and sends it on the last day of that month. The Makers clear it within 45 days of receiving it. A bill with a mistake in it is sent back to the Coordinator within 7 days for correction.

4. Punctuality
A lorry is treated as late when it is more than 4 hours behind the time planned for it. With sea freight we are more patient: a ship may be up to 48 hours behind, and only after that do we call it late.
Out of every hundred consignments in a month, ninety-four are to reach on time.

5. Deductions
Where a consignment is late through the Coordinator's fault, Rs 1,500 is deducted from the bill for that consignment. For every day the delay continues, a further Rs 600 is deducted. In any one month these deductions taken together shall not cross Rs 40,000.

6. Delivery papers
A photograph of the signed challan is sent to the Makers within 36 hours of unloading.

7. Insurance
The Makers keep a transit policy of Rs 50 lakh per trip. The Coordinator need not take one out.

8. Annexe
Annexe A (care of instruments, and what to do when something goes wrong) forms part of this agreement.

For the Makers: Ashwini Kulkarni, Director
For the Coordinator: ____________________
` },
    { name: X, kind: 'annex', content: `ANNEXE A to Agreement No. SVN/LOG/2026/014 - made up, for practice only

Part 1. How our goods want to be treated

A sitar is two gourds and a hollow neck held together with glue and patience. Kindly remember this at every loading.

* Sitars and tanpuras travel standing, neck to the sky, whatever the space in the lorry.
* No hooks. The crates have rope handles on both sides and these are strong enough.
* While waiting, crates are kept out of direct sun, since the shellac polish softens in the heat.
* At Kolkata the godown gate comes down at 5.30 in the evening and is not opened again for anybody, so the lorry has to be inside before then.

Part 2. When something goes wrong

    Kind of trouble                                  Reply to us in        Settled in
    Critical (instrument broken, lorry missing)      1 hour                8 hours
    High (will miss a concert or a shop opening)     3 hours               one working day

Part 3. Papers

The photograph of the signed challan comes to us within 24 hours of unloading.
` },
    { name: R, kind: 'rates', content: `Swaramangal - lorry rates (made up for practice),,,,,
"Rs per trip, full lorry, toll included. Good from 1 October 2026 to 31 March 2027",,,,,
,,,,,
From,To,Krishnakath Roadways,,Sahyagiri Freight,Tantu Transport
,,14 ft,19 ft,19 ft,14 ft
Miraj,Pune,"9,800","13,200","12,900","10,100"
Miraj,Mumbai,"16,400","21,500","20,750","16,900"
Miraj,Kolkata,,"74,000","71,500",no quote
` },
    { name: S, kind: 'shipments', content: `Dispatch register (made up),,,,,,,
Dispatch no,Goods,Sent from,Going to,By,Left on,Should reach on,Remark
SW-2611,Harmoniums 20 crates,Miraj,Kolkata,Road,24-12-2026,29-12-2026,Sahyagiri lorry
SW-2613,Tabla pairs and stands,Mumbai,Hamburg,Sea,16-12-2026,19-01-2027,
SW-2614,Harmonium spares,Miraj,Mumbai,Road,02-01-2027,03-01-2027,
SW-2615,Sarods 10,Miraj,Kolkata,Road,,second week of Jan,Polish not dry yet
` },
    { name: O, kind: 'orders', content: `Orders in hand on 26 December 2026 (made up),,,,,
Order no,Party,Item,Pcs,Kg each packed,Kg in all
SO-881,Pune Showroom,Sitar full size,12,16.5,198
SO-881,Pune Showroom,Tanpura ladies,4,19,76
SO-882,Kolkata Godown,Harmonium 9 stop,20,14,280
SO-883,Hamburg buyer,Tabla pair,30,11,330
SO-883,Hamburg buyer,Folding stand,30,1.2,36
SO-884,Kolkata Godown,Sarod,10,not weighed yet,
,,All orders so far,,,920
` },
    { name: P, kind: 'sites', content: `OUR PLACES (made up),,,,
Place,Town,Person,Weekly off,Note for the lorry
Miraj Workshop,Miraj,Dilip Shikalgar,Sunday,
Pune Showroom,Pune,Rekha Joglekar,Monday,"Goods are taken in till 4 pm, the lane fills up after that"
Kolkata Godown,Kolkata,Subir Pal,Sunday,"Ring Subir babu an hour before reaching, he keeps the key"
` },
    { name: M, kind: 'mail', content: `From: Ashwini Kulkarni
To: the transport desk
Date: 21 December 2026
Subject: a few things before New Year (made-up mail)

Namaskar,

Three small matters.

Tantu Transport telephoned. From this month they want Rs 17,600 for the Miraj to Mumbai trip and not the figure in our sheet. I have not agreed anything, so please do not take either figure as final until I have spoken to the owner. All other lorry prices stay as they are.

If a crate is opened on the way for checking, fresh silica gel goes in before it is closed. Damp is what kills a tanpura.

And some good news: we sold 212 instruments at the Pune festival in 3 days, which is why the workshop looks so empty in the photographs.

Regards,
Ashwini
` },
  ];
  const at = '2026-10-01';
  const e: Entry[] = [
    V('client', 'Swaramangal Vadya Nirmiti Private Limited', C, 'This paper is between Swaramangal Vadya Nirmiti Private Limited'),
    V('term ref', 'SVN/LOG/2026/014', C, 'Agreement No. SVN/LOG/2026/014'),
    V('term startAt', '2026-10-01', C, 'The arrangement takes effect from 1 October 2026.'),
    V('term renewalAt', '2028-09-30', C, 'It stays in force up to 30 September 2028, after which the two sides may sign afresh.'),
    V('term noticeDays', 90, C, 'Whoever wishes to walk away before that has to tell the other in writing, ninety days ahead.'),
    V('term paymentDays', 45, C, 'The Makers clear it within 45 days of receiving it.'),
    V('term late.road', 4, C, 'A lorry is treated as late when it is more than 4 hours behind the time planned for it.'),
    V('term late.ocean', 48, C, 'a ship may be up to 48 hours behind, and only after that do we call it late.'),
    V('term onTimeTarget', 0.94, C, 'Out of every hundred consignments in a month, ninety-four are to reach on time.'),
    V('term penalty.perLate', 1500, C, "Where a consignment is late through the Coordinator's fault, Rs 1,500 is deducted from the bill for that consignment."),
    V('term penalty.perDay', 600, C, 'For every day the delay continues, a further Rs 600 is deducted.'),
    V('term penalty.cap', 40000, C, 'In any one month these deductions taken together shall not cross Rs 40,000.'),
    Q('term podH', 'The agreement says 36 hours, Annexe A says 24 hours', C, 'A photograph of the signed challan is sent to the Makers within 36 hours of unloading.'),
    V('term ackH.critical', 1, X, 'Critical (instrument broken, lorry missing) 1 hour 8 hours'),
    V('term resolveH.critical', 8, X, 'Critical (instrument broken, lorry missing) 1 hour 8 hours'),
    V('term ackH.high', 3, X, 'High (will miss a concert or a shop opening) 3 hours one working day'),
    Q('term resolveH.high', 'Given as one working day, not in clock hours', X, 'High (will miss a concert or a shop opening) 3 hours one working day'),
    V(`rate Krishnakath Roadways|Miraj|Pune|14 ft|${at}`, 9800, R, '9,800'),
    V(`rate Krishnakath Roadways|Miraj|Pune|19 ft|${at}`, 13200, R, '13,200'),
    V(`rate Sahyagiri Freight|Miraj|Pune|19 ft|${at}`, 12900, R, '12,900'),
    V(`rate Tantu Transport|Miraj|Pune|14 ft|${at}`, 10100, R, '10,100'),
    V(`rate Krishnakath Roadways|Miraj|Mumbai|14 ft|${at}`, 16400, R, '16,400'),
    V(`rate Krishnakath Roadways|Miraj|Mumbai|19 ft|${at}`, 21500, R, '21,500'),
    V(`rate Sahyagiri Freight|Miraj|Mumbai|19 ft|${at}`, 20750, R, '20,750'),
    Q(`rate Tantu Transport|Miraj|Mumbai|14 ft|${at}`, 'The sheet says Rs 16,900, the mail of 21 December says the carrier now wants Rs 17,600', R, '16,900'),
    V(`rate Krishnakath Roadways|Miraj|Kolkata|19 ft|${at}`, 74000, R, '74,000'),
    V(`rate Sahyagiri Freight|Miraj|Kolkata|19 ft|${at}`, 71500, R, '71,500'),
    V('order SO-881', 274, O, '198'),
    V('order SO-882', 280, O, '280'),
    V('order SO-883', 366, O, '330'),
    Q('order SO-884', 'Not weighed yet', O, 'not weighed yet'),
    V('shipment SW-2611', '2026-12-29', S, '29-12-2026'),
    V('shipment SW-2613', '2027-01-19', S, '19-01-2027'),
    V('shipment SW-2614', '2027-01-03', S, '03-01-2027'),
    Q('shipment SW-2615', 'Only a week is given, not a day', S, 'second week of Jan'),
    V('site Miraj Workshop', 'Miraj Workshop', P, 'Miraj Workshop'),
    V('site Pune Showroom', 'Pune Showroom', P, 'Pune Showroom'),
    V('site Kolkata Godown', 'Kolkata Godown', P, 'Kolkata Godown'),
    V('handling neck to the sky', 'text', X, 'Sitars and tanpuras travel standing, neck to the sky, whatever the space in the lorry.'),
    V('handling no hooks', 'text', X, 'No hooks. The crates have rope handles on both sides and these are strong enough.'),
    V('handling out of direct sun', 'text', X, 'While waiting, crates are kept out of direct sun, since the shellac polish softens in the heat.'),
    V('handling 5.30 in the evening', '17:30', X, 'At Kolkata the godown gate comes down at 5.30 in the evening and is not opened again for anybody, so the lorry has to be inside before then.'),
    V('handling till 4 pm', '16:00', P, 'Goods are taken in till 4 pm, the lane fills up after that'),
    V('handling an hour before reaching', 'text', P, 'Ring Subir babu an hour before reaching, he keeps the key'),
    V('handling fresh silica gel', 'text', M, 'If a crate is opened on the way for checking, fresh silica gel goes in before it is closed.'),
  ];
  return build('a-instruments-miraj', 'Sitars and harmoniums from Miraj, India (ordinary)', files, e, [
    T('within 7 days for correction', C, 'sending back a wrong bill, not the payment term'),
    T('Rs 50 lakh per trip', C, 'insurance cover, not a rate or a penalty cap'),
    T('about 30 per cent of what we send out', C, 'product mix, not a target'),
    T('no quote', R, 'the carrier gave no price for this lane'),
    T('All orders so far', O, 'a sum of the sheet, not an order'),
    T('212 instruments at the Pune festival in 3 days', M, 'news, not a term'),
  ]);
}

/* ------------------------------------------------------------------ 2. Águeda, Portugal: bicycle parts (tidy) */
function cycles(): Pack {
  const C = 'PV framework agreement (fictional).txt';
  const X = 'PV load care sheet (fictional).txt';
  const R = 'Haulage prices valid 1 July 2026 to 30 June 2027 (fictional).csv';
  const S = 'Shipments week 52 (fictional).csv';
  const O = 'Open orders 2026-12-23 (fictional).csv';
  const P = 'Site list (fictional).csv';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `FRAMEWORK AGREEMENT ON FREIGHT COORDINATION
Fictional document, written as test data.

Reference: PV-FC-2026/07
Client: Pedal do Vouga - Componentes, Lda., Zona Industrial de Barrô, Águeda, Portugal
Provider: the freight coordinator named on the signature page

Article 1 - Background
The Client makes hubs, rims and cranksets for bicycles. It employs 140 people, was founded in 1987 and exports 82% of its output, chiefly to the Netherlands, Germany and Spain.

Article 2 - Duration
2.1 This agreement enters into force on 1 July 2026 and expires on 30 June 2027.
2.2 Either party may terminate it at any time by giving 60 calendar days' written notice.

Article 3 - Invoicing and payment
3.1 The Provider issues one consolidated invoice per calendar month.
3.2 Payment is due 30 days from the invoice date.
3.3 Portuguese VAT at 23% is added where it applies.

Article 4 - Service levels
4.1 The Provider delivers at least 97.5% of consignments on time, measured per quarter.
4.2 A consignment is counted as late once its delay against the planned arrival is greater than the following:

    Mode       Tolerance
    Road       2 hours
    Air        6 hours
    Ocean      24 hours

4.3 The signed CMR or delivery note is uploaded within 24 hours of delivery.
4.4 Incidents are handled within these times, counted round the clock, weekends included:

    Priority     Acknowledged     Resolved
    Critical     30 minutes       6 hours
    High         2 hours          12 hours
    Medium       4 hours          48 hours

Article 5 - Service credits
5.1 The Client receives a credit of EUR 75 for each late consignment.
5.2 Credits in a month are limited to 5% of that month's invoice.

Article 6 - Liability
The Provider holds liability insurance of at least EUR 2,000,000 per event.

Signed in Águeda, 18 June 2026
Marta Figueiral, Managing Director
` },
    { name: X, kind: 'annex', content: `LOAD CARE SHEET - for drivers and dock staff
Fictional document, written as test data.

1. Carbon rims
   Carbon rims are lifted by two people, whatever the carton weighs.
2. Wheel cartons
   Store wheel cartons on edge. Laid flat, the spokes at the bottom take the whole weight.
3. Stacking
   Pallets with the orange corner boards are not to be double-stacked.
4. Lashing
   Use textile straps with edge protectors; chains cut through the cartons.

A full pallet of cranksets is 1.45 m high and holds 48 cartons.
` },
    { name: R, kind: 'rates', content: `Pedal do Vouga - haulage prices (fictional)
Vehicle: 13.6 m curtain trailer; full load; EUR per trip; fuel included

Origin,Destination,Distance km,Lameiro & Filhos,Norte Atlântico Carga,Eyckmans Wegvervoer
Águeda,Leixões,85,310,295,340
Águeda,Vitoria-Gasteiz,690,1140,1185,1210
Águeda,Eindhoven,2060,2890,2975,2760
` },
    { name: S, kind: 'shipments', content: `Shipments in progress - fictional data
Dates are year-month-day

Reference,Origin,Destination,Mode,Departure,Planned arrival,Carrier
PV-S-4401,Águeda,Eindhoven,Road,2026-12-28,2026-12-31,Eyckmans Wegvervoer
PV-S-4402,Kaohsiung,Leixões,Ocean,2026-11-27,2027-01-08,Mar de Prata Line
PV-S-4403,Taipei,Porto,Air,2027-01-04,2027-01-06,Asa Norte Air Cargo
PV-S-4404,Águeda,Vitoria-Gasteiz,Road,2027-01-11,to be confirmed,Lameiro & Filhos
` },
    { name: O, kind: 'orders', content: `Open orders - fictional data

Order number,Customer,Article,Cartons,Gross weight (kg)
PV-20931,Eindhoven Assembly,Front hub 32h,120,1080
PV-20931,Eindhoven Assembly,Rear hub 32h,120,1560
PV-20932,Eindhoven Assembly,Carbon rim 28 in,60,414
PV-20933,Vitoria Depot,Crankset 170 mm,480,7680
PV-20934,Vitoria Depot,Alloy rim 26 in,200,2150
` },
    { name: P, kind: 'sites', content: `Sites - fictional data

Site,Street,Town,Country,Contact,Dock note
Águeda Plant,Rua do Areeiro 12,Águeda,Portugal,Nuno Sarmento,Drivers wear a high-visibility vest in the yard
Vitoria Depot,Calle Harizti 8,Vitoria-Gasteiz,Spain,Ane Urkiola,
Eindhoven Assembly,Ketelhoek 40,Eindhoven,Netherlands,Joost Verhagen,Last delivery accepted at 15:30
` },
  ];
  const at = '2026-07-01', tr = '13.6 m curtain trailer';
  const e: Entry[] = [
    V('client', 'Pedal do Vouga - Componentes, Lda.', C, 'Client: Pedal do Vouga - Componentes, Lda.'),
    V('term ref', 'PV-FC-2026/07', C, 'Reference: PV-FC-2026/07'),
    V('term startAt', '2026-07-01', C, 'This agreement enters into force on 1 July 2026 and expires on 30 June 2027.'),
    V('term renewalAt', '2027-06-30', C, 'This agreement enters into force on 1 July 2026 and expires on 30 June 2027.'),
    V('term noticeDays', 60, C, "Either party may terminate it at any time by giving 60 calendar days' written notice."),
    V('term paymentDays', 30, C, 'Payment is due 30 days from the invoice date.'),
    V('term onTimeTarget', 0.975, C, 'The Provider delivers at least 97.5% of consignments on time, measured per quarter.'),
    V('term late.road', 2, C, 'Road 2 hours'),
    V('term late.air', 6, C, 'Air 6 hours'),
    V('term late.ocean', 24, C, 'Ocean 24 hours'),
    V('term podH', 24, C, 'The signed CMR or delivery note is uploaded within 24 hours of delivery.'),
    V('term ackH.critical', 0.5, C, 'Critical 30 minutes 6 hours'),
    V('term resolveH.critical', 6, C, 'Critical 30 minutes 6 hours'),
    V('term ackH.high', 2, C, 'High 2 hours 12 hours'),
    V('term resolveH.high', 12, C, 'High 2 hours 12 hours'),
    V('term ackH.medium', 4, C, 'Medium 4 hours 48 hours'),
    V('term resolveH.medium', 48, C, 'Medium 4 hours 48 hours'),
    Q('term penalty.perLate', 'In euros, not rupees', C, 'The Client receives a credit of EUR 75 for each late consignment.'),
    Q('term penalty.cap', "A share of the month's invoice, not an amount", C, "Credits in a month are limited to 5% of that month's invoice."),
    V(`rate Lameiro & Filhos|Águeda|Leixões|${tr}|${at}`, 310, R, '310'),
    V(`rate Norte Atlântico Carga|Águeda|Leixões|${tr}|${at}`, 295, R, '295'),
    V(`rate Eyckmans Wegvervoer|Águeda|Leixões|${tr}|${at}`, 340, R, '340'),
    V(`rate Lameiro & Filhos|Águeda|Vitoria-Gasteiz|${tr}|${at}`, 1140, R, '1140'),
    V(`rate Norte Atlântico Carga|Águeda|Vitoria-Gasteiz|${tr}|${at}`, 1185, R, '1185'),
    V(`rate Eyckmans Wegvervoer|Águeda|Vitoria-Gasteiz|${tr}|${at}`, 1210, R, '1210'),
    V(`rate Lameiro & Filhos|Águeda|Eindhoven|${tr}|${at}`, 2890, R, '2890'),
    V(`rate Norte Atlântico Carga|Águeda|Eindhoven|${tr}|${at}`, 2975, R, '2975'),
    V(`rate Eyckmans Wegvervoer|Águeda|Eindhoven|${tr}|${at}`, 2760, R, '2760'),
    V('order PV-20931', 2640, O, '1080'),
    V('order PV-20932', 414, O, '414'),
    V('order PV-20933', 7680, O, '7680'),
    V('order PV-20934', 2150, O, '2150'),
    V('shipment PV-S-4401', '2026-12-31', S, '2026-12-31'),
    V('shipment PV-S-4402', '2027-01-08', S, '2027-01-08'),
    V('shipment PV-S-4403', '2027-01-06', S, '2027-01-06'),
    Q('shipment PV-S-4404', 'The arrival is still to be confirmed', S, 'to be confirmed'),
    V('site Águeda Plant', 'Águeda Plant', P, 'Águeda Plant'),
    V('site Vitoria Depot', 'Vitoria Depot', P, 'Vitoria Depot'),
    V('site Eindhoven Assembly', 'Eindhoven Assembly', P, 'Eindhoven Assembly'),
    V('handling lifted by two people', 'text', X, 'Carbon rims are lifted by two people, whatever the carton weighs.'),
    V('handling wheel cartons on edge', 'text', X, 'Store wheel cartons on edge.'),
    V('handling not to be double-stacked', 'text', X, 'Pallets with the orange corner boards are not to be double-stacked.'),
    V('handling textile straps', 'text', X, 'Use textile straps with edge protectors; chains cut through the cartons.'),
    V('handling high-visibility vest', 'text', P, 'Drivers wear a high-visibility vest in the yard'),
    V('handling last delivery accepted at 15:30', '15:30', P, 'Last delivery accepted at 15:30'),
  ];
  return build('a-cycles-agueda', 'Bicycle parts from Águeda, Portugal (tidy)', files, e, [
    T('exports 82% of its output', C, 'export share, not the on-time target'),
    T('VAT at 23%', C, 'a tax rate, not a term'),
    T('EUR 2,000,000 per event', C, 'insurance cover, not a penalty cap'),
    T('Distance km', R, 'a column of distances, not a carrier'),
    T('A full pallet of cranksets is 1.45 m high and holds 48 cartons.', X, 'a fact about the pallet, not an instruction'),
  ]);
}

/* ------------------------------------------------------------------ 3. Nairobi, Kenya: solar panels (ordinary) */
function solar(): Pack {
  const C = 'Nuru Juu - how we will work together (made-up).txt';
  const X = 'Looking after panels, crew notes (made-up).txt';
  const R = 'transporters price list MADE-UP.csv';
  const S = 'whats on the road and sea MADE-UP.csv';
  const O = 'LPOs open MADE-UP.csv';
  const P = 'stores MADE-UP.csv';
  const M = 'Email Wanjiru re stores (made-up).txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `HOW WE WILL WORK TOGETHER
Signed agreement no. NJE-26-031. (Made-up company, made-up agreement.)

We are Nuru Juu Energy Supplies Limited, of Mombasa Road, Nairobi. We bring in solar panels, inverters and batteries and get them to installers up-country. You are our freight coordinator. We don't enjoy legal language, so our lawyer let us write this as questions and answers. It binds us both all the same.

Q. When do we begin?
A. On 15 September 2026.

Q. And how long for?
A. Two years. The last day is 14 September 2028.

Q. What if one of us wants out before that?
A. Write to the other side and give them three months.

Q. When do you get your money?
A. Your invoice comes to us on the first Monday of the month. Thirty days later, at the latest, it has been paid.

Q. How often must you be on time?
A. Nine deliveries in every ten.

Q. On time meaning what, exactly?
A. For a truck, not more than 6 hours after the planned time. For a ship we wait longer: not more than 72 hours.

Q. What does being late cost you?
A. KES 5,000 comes off your invoice for each late delivery. We stop counting at KES 100,000 in a quarter.

Q. How do we know the goods got there?
A. Send us a scan of the stamped delivery note. We want to see it within 48 hours of the truck being emptied.

Q. Something has gone wrong. How fast do you move?
A. It depends how bad it is. Smashed panels, or a truck stuck at the border, is critical: call us back inside 1 hour and have it sorted out inside 12 hours. An installer standing idle is high: you answer in 3 hours and it is fixed in 36 hours. A wrong name on a delivery note is low: 24 hours to answer, 120 hours to put right.

Q. How big are you, by the way?
A. 64 staff. We supplied 11 MW of panels last year and hope for 15 MW this year.

Signed: Peter Mutiso, General Manager, 9 September 2026
` },
    { name: X, kind: 'annex', content: `LOOKING AFTER PANELS
Notes for truck crews. Made-up, for testing.

Our panels come 31 to a pallet. A cracked one looks fine until it is on the roof, so we would rather you were fussy.

Panels ride on their long edge, never flat.

Nobody stands on a pallet, not even for a second to reach a strap.

If rain is about, the tarpaulin goes on before the truck leaves the yard, not after.

Batteries and inverters: keep them apart from anything wet, on a dry pallet of their own.

We load at Athi River up to 4.45 pm. A truck that turns up after that sleeps outside and is loaded in the morning.

Questions: Wanjiru Kariithi, stores.
` },
    { name: R, kind: 'rates', content: `PRICE LIST TRANSPORTERS (made-up)
Transporter,From,To,Truck / box,Price,Currency,For,Start,End
Baraka Njia Haulage,Mombasa,Nairobi,40 ft,"95,000",KES,trip,1 Oct 2026,31 Mar 2027
Savannah Magurudumu,Mombasa,Nairobi,40 ft,"91,500",KES,trip,1 Oct 2026,31 Mar 2027
Baraka Njia Haulage,Nairobi,Kisumu,10 t truck,"48,000",KES,trip,1 Oct 2026,31 Mar 2027
Baraka Njia Haulage,Nairobi,Eldoret,10 t truck,"44,000",KES,trip,1 Oct 2026,31 Mar 2027
Savannah Magurudumu,Nairobi,Eldoret,10 t truck,"41,500",KES,trip,1 Oct 2026,30 Nov 2026
Ziwa Cross-Border,Nairobi,Kampala,10 t truck,"1,150",,trip,1 Oct 2026,31 Mar 2027
Pwani Blue Line,Ningbo,Mombasa,40 ft HC,"2,350",USD,container,1 Nov 2026,31 Jan 2027
` },
    { name: S, kind: 'shipments', content: `ON THE ROAD AND AT SEA - made-up
Our ref,Cargo,From,To,How,Who,Leaves,Due
NJ-611,Panels 2 x 40 HC,Ningbo,Mombasa,Sea,Pwani Blue Line,4 Dec 2026,6 Jan 2027
NJ-612,Panels 20 pallets,Mombasa,Nairobi,Road,Baraka Njia Haulage,27 Dec 2026,28 Dec 2026
NJ-614,Batteries,Nairobi,Eldoret,Road,Savannah Magurudumu,8 Jan 2027,9 Jan 2027
NJ-615,Panels 1 x 40 HC,Ningbo,Mombasa,Sea,Pwani Blue Line,22 Dec 2026,02/03/2027
` },
    { name: O, kind: 'orders', content: `LPOs STILL OPEN - made-up
LPO,For,What,Pieces,Weight (tonnes)
LPO-5501,Kisumu Store,Panels 550 W,620,17.36
LPO-5501,Kisumu Store,Mounting rails,400,3.2
LPO-5502,Kisumu Store,Inverters 10 kW,40,1.4
LPO-5503,Eldoret Store,Batteries 5 kWh,96,4.8
LPO-5504,Eldoret Store,Pump sets,15,supplier to advise
` },
    { name: P, kind: 'sites', content: `STORES (made-up)
Name,Where,County,In charge,Phone hours,Trucks
Athi River Yard,Off Namanga Road,Machakos,Wanjiru Kariithi,8 to 5,Takes 40 ft
Kisumu Store,Obote Road,Kisumu,Achieng Odera,8 to 5,Trucks are turned away after 3.30 pm
Eldoret Store,Uganda Road,Uasin Gishu,Kiplagat Ruto,8 to 5,Reverse in with a man guiding you
` },
    { name: M, kind: 'mail', content: `From: Wanjiru Kariithi
To: Freight desk
Sent: Wednesday 23 December 2026
Subject: stores over the holidays (made-up)

Hi all,

Quick ones from me before I travel.

Kiplagat has only two loaders until mid January, so for Eldoret have the truck there by 11 am, please.

Peter and I also said on the phone that a medium problem, say a missing packing list, should get an answer in 6 hours. I don't think anybody ever wrote that down, it is not in the agreement.

We did our stock count: 3,140 panels at Athi River and 96 batteries. Merry Christmas, back on 5 January.

Wanjiru
` },
  ];
  const at = '2026-10-01';
  const lv = 'Smashed panels, or a truck stuck at the border, is critical: call us back inside 1 hour and have it sorted out inside 12 hours.';
  const lh = 'An installer standing idle is high: you answer in 3 hours and it is fixed in 36 hours.';
  const ll = 'A wrong name on a delivery note is low: 24 hours to answer, 120 hours to put right.';
  const e: Entry[] = [
    V('client', 'Nuru Juu Energy Supplies Limited', C, 'We are Nuru Juu Energy Supplies Limited, of Mombasa Road, Nairobi.'),
    V('term ref', 'NJE-26-031', C, 'Signed agreement no. NJE-26-031.'),
    V('term startAt', '2026-09-15', C, 'Q. When do we begin? A. On 15 September 2026.'),
    V('term renewalAt', '2028-09-14', C, 'Two years. The last day is 14 September 2028.'),
    Q('term noticeDays', 'Given in months, not days', C, 'Write to the other side and give them three months.'),
    V('term paymentDays', 30, C, 'Your invoice comes to us on the first Monday of the month. Thirty days later, at the latest, it has been paid.'),
    V('term onTimeTarget', 0.9, C, 'Nine deliveries in every ten.'),
    V('term late.road', 6, C, 'For a truck, not more than 6 hours after the planned time.'),
    V('term late.ocean', 72, C, 'For a ship we wait longer: not more than 72 hours.'),
    Q('term penalty.perLate', 'In Kenya shillings, not rupees', C, 'KES 5,000 comes off your invoice for each late delivery.'),
    Q('term penalty.cap', 'In Kenya shillings, not rupees', C, 'We stop counting at KES 100,000 in a quarter.'),
    V('term podH', 48, C, 'We want to see it within 48 hours of the truck being emptied.'),
    V('term ackH.critical', 1, C, lv),
    V('term resolveH.critical', 12, C, lv),
    V('term ackH.high', 3, C, lh),
    V('term resolveH.high', 36, C, lh),
    V('term ackH.low', 24, C, ll),
    V('term resolveH.low', 120, C, ll),
    Q('term ackH.medium', 'Said on the phone and in a mail only, not in the agreement', M, 'Peter and I also said on the phone that a medium problem, say a missing packing list, should get an answer in 6 hours.'),
    V(`rate Baraka Njia Haulage|Mombasa|Nairobi|40 ft|${at}`, 95000, R, '95,000'),
    V(`rate Savannah Magurudumu|Mombasa|Nairobi|40 ft|${at}`, 91500, R, '91,500'),
    V(`rate Baraka Njia Haulage|Nairobi|Kisumu|10 t truck|${at}`, 48000, R, '48,000'),
    V(`rate Baraka Njia Haulage|Nairobi|Eldoret|10 t truck|${at}`, 44000, R, '44,000'),
    Q(`rate Savannah Magurudumu|Nairobi|Eldoret|10 t truck|${at}`, 'Ran out on 30 November 2026, but shipment NJ-614 goes with this carrier on this lane in January 2027', R, '41,500'),
    Q(`rate Ziwa Cross-Border|Nairobi|Kampala|10 t truck|${at}`, 'No currency given, and the sheet uses both KES and USD', R, '1,150'),
    V('rate Pwani Blue Line|Ningbo|Mombasa|40 ft HC|2026-11-01', 2350, R, '2,350'),
    V('order LPO-5501', 20560, O, '17.36'),
    V('order LPO-5502', 1400, O, '1.4'),
    V('order LPO-5503', 4800, O, '4.8'),
    Q('order LPO-5504', 'The supplier has not given the weight', O, 'supplier to advise'),
    V('shipment NJ-611', '2027-01-06', S, '6 Jan 2027'),
    V('shipment NJ-612', '2026-12-28', S, '28 Dec 2026'),
    V('shipment NJ-614', '2027-01-09', S, '9 Jan 2027'),
    Q('shipment NJ-615', 'Reads as 2 March or 3 February 2027; nothing in the sheet settles the order', S, '02/03/2027'),
    V('site Athi River Yard', 'Athi River Yard', P, 'Athi River Yard'),
    V('site Kisumu Store', 'Kisumu Store', P, 'Kisumu Store'),
    V('site Eldoret Store', 'Eldoret Store', P, 'Eldoret Store'),
    V('handling on their long edge', 'text', X, 'Panels ride on their long edge, never flat.'),
    V('handling nobody stands on a pallet', 'text', X, 'Nobody stands on a pallet, not even for a second to reach a strap.'),
    V('handling the tarpaulin goes on', 'text', X, 'If rain is about, the tarpaulin goes on before the truck leaves the yard, not after.'),
    V('handling apart from anything wet', 'text', X, 'Batteries and inverters: keep them apart from anything wet, on a dry pallet of their own.'),
    V('handling up to 4.45 pm', '16:45', X, 'We load at Athi River up to 4.45 pm.'),
    V('handling after 3.30 pm', '15:30', P, 'Trucks are turned away after 3.30 pm'),
    V('handling with a man guiding you', 'text', P, 'Reverse in with a man guiding you'),
    V('handling by 11 am', '11:00', M, 'Kiplagat has only two loaders until mid January, so for Eldoret have the truck there by 11 am, please.'),
  ];
  return build('a-solar-nairobi', 'Solar panels in Nairobi, Kenya (ordinary)', files, e, [
    T('We supplied 11 MW of panels last year', C, 'size of the business, not a term'),
    T('31 to a pallet', X, 'a fact about packing, not an instruction'),
    T('8 to 5', P, 'phone hours, not a latest delivery time'),
    T('3,140 panels at Athi River', M, 'a stock count, not an order'),
    T('back on 5 January', M, "someone's holiday, not a shipment date"),
  ]);
}

/* ------------------------------------------------------------------ 4. Mérida, Mexico: honey (hard) */
function honey(): Pack {
  const C = 'Letter to our freight people - invented, made up.txt';
  const X = 'Alta de proveedor - supplier set-up form (made up).txt';
  const R = 'fletes_terrestres_made_up.csv';
  const S = 'embarques_made_up.csv';
  const O = 'pedidos_made_up.csv';
  const P = 'bodegas_made_up.csv';
  const M = 'RE RE ML-303 and other things (made up).txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `Mérida, Yucatán, 28 July 2026
(A made-up letter from a made-up company.)

Our letter MTC-118-B. Please quote it when you write.

Dear friends,

This letter, once you have signed the copy and sent it back, is the whole of our agreement. I write on behalf of Mieles Tres Cenotes, S.A. de C.V., which my mother started in 1998 with 40 hives and which now buys from 1,240 beekeepers between Tizimín and Calakmul.

You take over our freight on 3 August 2026. We try it for a year, so the letter runs out on 2 August 2027, and in the month before that we sit down together and see. Should either of us have had enough earlier, forty-five days' warning in writing is all it takes.

You send your bill every Friday for the loads of that week. We then have twenty-one days from the date on the bill to pay it.

I am not unreasonable about delays. The road to Veracruz is what it is. If 92 loads out of 100 arrive when you said they would, I am content. By land, I call it late when more than 3 hours have gone by; by sea, more than 48 hours. For a late load you give us back 50 dollars, provided that we complain within the week.

The signed remisión should be back with us 72 hours after delivery, but from the ranchos, where there is no signal, take whatever time you need.

A leaking drum or a lost truck is critical. Somebody rings me within 1 hour, day or night, and it is put right as soon as humanly possible. A container held at the port is high: I expect an answer in 4 hours and the container moving again in 24 hours.

One more thing, and it matters to me more than the money. Drums stand bung up from our door to the buyer's. And nothing with a smell shares the truck with honey: no soap, no diesel, no onions. In 2019 we lost 18 tonnes to a load of detergent.

With my regards,
Elsy Canul Pech
Director
Countersigned 31 July 2026
` },
    { name: X, kind: 'annex', content: `ALTA DE PROVEEDOR / SUPPLIER SET-UP FORM
Filled in by accounts. Made up, not a real supplier.

Date of form ............ 6 August 2026
Supplier type ........... Freight coordination
Agreement on file ....... MTC-118-B
Payment terms ........... 30 days from date of invoice
Payment run ............. Thursdays
Credit limit ............ MXN 400,000
Cost centre ............. 5120

Notes from the warehouse (added by Rodolfo)
The driver opens the box and lets us see a clean, dry floor before the first drum goes in.
The seal number gets written on the remisión while the driver is still here.
Usual drum: 290 kg net, about 308 kg with the steel.
` },
    { name: R, kind: 'rates', content: `Fletes terrestres / road freight - made up,,,,
Vigencia: 3 August 2026 - 31 January 2027,,,,
Ruta,Camión,Autolíneas Chaacmool,Fletes La Xtabay,Rutas del Henequén
Mérida - Progreso,torton,"6,800","7,150",no quote
Mérida - Veracruz,53 ft dry van,"31,500","30,900","33,200"
Tizimín - Mérida,torton,"7,400",890 per tonne?,"7,900"
Valladolid - Mérida,torton,"6,200",,"6,650"
"Pesos (MXN), one trip, IVA not included",,,,
` },
    { name: S, kind: 'shipments', content: `Embarques - made up,,,,,,
Embarque,Carga,De,A,Medio,Salida,Llegada prevista
ML-301,Multifloral 64 tambores,Mérida,Veracruz,camión,28/12/2026,30/12/2026
ML-303,Xtabentún 20 tambores,Progreso,Houston,barco,02/01/2027,07/01/2027
ML-304,Multifloral 64 tambores,Veracruz,Bremerhaven,barco,09/01/2027,when the line tells us
ML-305,Raw honey from Tizimín,Tizimín,Mérida,camión,08/01/2027,08/01/2027
` },
    { name: O, kind: 'orders', content: `Pedidos abiertos / open orders - made up,,,,,
Pedido,Cliente,Producto,Bultos,Peso bruto,Unidad
PED-71,Bremerhaven buyer,Multifloral honey,64 drums,"19,712",kg
PED-72,Houston buyer,Xtabentún honey,20 drums,6.16,t
PED-72,Houston buyer,Beeswax blocks,10 boxes,0.25,t
PED-73,Monterrey bakery,Orange blossom honey,30 drums,"9,240",kg
PED-74,Cancún hotels,Jars of 500 g,300 boxes,"2,700",
` },
    { name: P, kind: 'sites', content: `Bodegas - made up,,,,
Bodega,Dirección,Encargado,Capacity (drums),Observaciones
Mérida Central,Calle 60 Norte km 9,Rodolfo Uc,900,The last truck of the day is let in at 2:30 pm
Tizimín Acopio,Carretera a Río Lagartos,Wilma Chan,260,Let Wilma know the evening before or there will be nobody to load
Progreso Patio,Calle 37 no. 112,Aurelio May,120,
` },
    { name: M, kind: 'mail', content: `From: Rodolfo Uc
To: freight desk
Cc: Elsy Canul Pech
Date: 24 December 2026
Subject: RE: RE: ML-303 and other things (made up)

Good afternoon,

ML-303: the shipping line wrote this morning. They now say Houston on 12 January. I have not touched the list, I want to see it from them on paper first.

For the containers at Progreso, Aurelio hands them over to the port at 11 in the morning at the latest, so the drums have to be with him the day before.

Doña Elsy asked me to send you the paragraph we want to add in the new year. It is only a DRAFT and nobody has signed it:

   "A mistake in the papers is a medium matter. It is answered within 10 hours and corrected within 60 hours."

Tell me what you think of it.

The harvest is going well, we took in 74 tonnes in November against 61 the year before.

Rodolfo
` },
  ];
  const at = '2026-08-03';
  const draft = 'It is answered within 10 hours and corrected within 60 hours.';
  const crit = 'Somebody rings me within 1 hour, day or night, and it is put right as soon as humanly possible.';
  const high = 'A container held at the port is high: I expect an answer in 4 hours and the container moving again in 24 hours.';
  const late = 'By land, I call it late when more than 3 hours have gone by; by sea, more than 48 hours.';
  const e: Entry[] = [
    V('client', 'Mieles Tres Cenotes, S.A. de C.V.', C, 'I write on behalf of Mieles Tres Cenotes, S.A. de C.V.'),
    V('term ref', 'MTC-118-B', C, 'Our letter MTC-118-B. Please quote it when you write.'),
    V('term startAt', '2026-08-03', C, 'You take over our freight on 3 August 2026.'),
    V('term renewalAt', '2027-08-02', C, 'We try it for a year, so the letter runs out on 2 August 2027'),
    V('term noticeDays', 45, C, "Should either of us have had enough earlier, forty-five days' warning in writing is all it takes."),
    Q('term paymentDays', 'The letter says twenty-one days, the supplier form says 30', C, 'We then have twenty-one days from the date on the bill to pay it.'),
    V('term onTimeTarget', 0.92, C, 'If 92 loads out of 100 arrive when you said they would, I am content.'),
    V('term late.road', 3, C, late),
    V('term late.ocean', 48, C, late),
    Q('term penalty.perLate', 'In dollars, not rupees, and only if they complain within the week', C, 'For a late load you give us back 50 dollars, provided that we complain within the week.'),
    Q('term podH', '72 hours, but with no limit for deliveries from the ranchos', C, 'The signed remisión should be back with us 72 hours after delivery, but from the ranchos, where there is no signal, take whatever time you need.'),
    V('term ackH.critical', 1, C, crit),
    Q('term resolveH.critical', 'As soon as humanly possible is not a number of hours', C, crit),
    V('term ackH.high', 4, C, high),
    V('term resolveH.high', 24, C, high),
    Q('term ackH.medium', 'Only in an unsigned draft', M, draft),
    Q('term resolveH.medium', 'Only in an unsigned draft', M, draft),
    V(`rate Autolíneas Chaacmool|Mérida|Progreso|torton|${at}`, 6800, R, '6,800'),
    V(`rate Fletes La Xtabay|Mérida|Progreso|torton|${at}`, 7150, R, '7,150'),
    V(`rate Autolíneas Chaacmool|Mérida|Veracruz|53 ft dry van|${at}`, 31500, R, '31,500'),
    V(`rate Fletes La Xtabay|Mérida|Veracruz|53 ft dry van|${at}`, 30900, R, '30,900'),
    V(`rate Rutas del Henequén|Mérida|Veracruz|53 ft dry van|${at}`, 33200, R, '33,200'),
    V(`rate Autolíneas Chaacmool|Tizimín|Mérida|torton|${at}`, 7400, R, '7,400'),
    Q(`rate Fletes La Xtabay|Tizimín|Mérida|torton|${at}`, 'Marked per tonne with a question mark, while the sheet is per trip', R, '890 per tonne?'),
    V(`rate Rutas del Henequén|Tizimín|Mérida|torton|${at}`, 7900, R, '7,900'),
    V(`rate Autolíneas Chaacmool|Valladolid|Mérida|torton|${at}`, 6200, R, '6,200'),
    V(`rate Rutas del Henequén|Valladolid|Mérida|torton|${at}`, 6650, R, '6,650'),
    V('order PED-71', 19712, O, '19,712'),
    V('order PED-72', 6410, O, '6.16'),
    V('order PED-73', 9240, O, '9,240'),
    Q('order PED-74', 'No unit beside the weight, and the sheet uses both kg and t', O, '2,700'),
    V('shipment ML-301', '2026-12-30', S, '30/12/2026'),
    Q('shipment ML-303', 'The list says 7 January, the mail of 24 December says 12 January, not yet confirmed', S, '07/01/2027'),
    Q('shipment ML-304', 'No date yet', S, 'when the line tells us'),
    V('shipment ML-305', '2027-01-08', S, '08/01/2027'),
    V('site Mérida Central', 'Mérida Central', P, 'Mérida Central'),
    V('site Tizimín Acopio', 'Tizimín Acopio', P, 'Tizimín Acopio'),
    V('site Progreso Patio', 'Progreso Patio', P, 'Progreso Patio'),
    V('handling bung up', 'text', C, "Drums stand bung up from our door to the buyer's."),
    V('handling nothing with a smell', 'text', C, 'And nothing with a smell shares the truck with honey: no soap, no diesel, no onions.'),
    V('handling dry floor', 'text', X, 'The driver opens the box and lets us see a clean, dry floor before the first drum goes in.'),
    V('handling seal number', 'text', X, 'The seal number gets written on the remisión while the driver is still here.'),
    V('handling 2:30 pm', '14:30', P, 'The last truck of the day is let in at 2:30 pm'),
    V('handling the evening before', 'text', P, 'Let Wilma know the evening before or there will be nobody to load'),
    V('handling 11 in the morning', '11:00', M, 'For the containers at Progreso, Aurelio hands them over to the port at 11 in the morning at the latest, so the drums have to be with him the day before.'),
  ];
  return build('a-honey-merida', 'Honey from Mérida, Mexico (hard)', files, e, [
    T('no quote', R, 'the carrier gave no price for this lane'),
    T('MXN 400,000', X, 'a credit limit, not a penalty cap or a rate'),
    T('In 2019 we lost 18 tonnes to a load of detergent.', C, 'a story, not an order or an instruction'),
    T('Usual drum: 290 kg net, about 308 kg with the steel.', X, 'a fact about the drum, not an order weight'),
    T('we took in 74 tonnes in November against 61 the year before', M, 'harvest news, not an order'),
  ]);
}

export function blindPacks2(): Pack[] {
  return [instruments(), cycles(), solar(), honey()];
}
