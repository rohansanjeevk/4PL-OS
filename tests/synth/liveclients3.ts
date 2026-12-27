// Four made-up client packs and their answer keys (#1544), written and checked by helpers who had not seen the crew's rules or
// the checks on the reading step. Every company, person, price, reference and date is invented. They are for one run only, of
// the rules alone beside the rules with Claude (tests/logic/setupreaderlive.ts): until it has been made, do not read them,
// score them or change anything because of them.
type Answer = { state: 'value'; value: string | number; source?: string } | { state: 'ask'; reason: string };
type PackFile = { name: string; kind: 'contract' | 'annex' | 'rates' | 'shipments' | 'orders' | 'sites' | 'mail'; content: string };
type Ccy = 'INR' | 'USD' | 'EUR';
type Billed =
  | { state: 'value'; freight: number; ccy: Ccy; pct: number; fee: number; feeCcy: Ccy }
  | { state: 'ask'; reason: string };
interface Key {
  client: Answer;
  terms: Record<string, Answer>;
  rates: Record<string, Answer>;
  orders: Record<string, Answer>;
  shipments: Record<string, Answer>;
  sites: Record<string, Answer>;
  handling: Record<string, Answer>;
  billed: Record<string, Billed>;
  traps: { phrase: string; file: string; why: string }[];
}
export type Pack = {
  id: string; simulated: true; label: string; files: PackFile[]; key: Key;
  said: Record<string, { file: string; words: string }>;
};

/** one key entry: name, answer, the file it stands in, the words copied from it */
type Row = [string, Answer, string, string];
const v = (value: string | number): Answer => ({ state: 'value', value });
const ask = (reason: string): Answer => ({ state: 'ask', reason });
const bill = (freight: number, ccy: Ccy, pct: number, fee: number, feeCcy: Ccy): Billed => ({ state: 'value', freight, ccy, pct, fee, feeCcy });
const hold = (reason: string): Billed => ({ state: 'ask', reason });

function pack(
  id: string, label: string, files: PackFile[], client: Row,
  parts: { terms: Row[]; rates: Row[]; orders: Row[]; shipments: Row[]; sites: Row[]; handling: Row[] },
  billed: Record<string, Billed>, traps: Key['traps'],
): Pack {
  const said: Pack['said'] = { client: { file: client[2], words: client[3] } };
  const take = (one: string, rows: Row[]) => {
    const out: Record<string, Answer> = {};
    for (const [k, a, file, words] of rows) { out[k] = a; said[`${one} ${k}`] = { file, words }; }
    return out;
  };
  const key: Key = {
    client: client[1],
    terms: take('term', parts.terms), rates: take('rate', parts.rates), orders: take('order', parts.orders),
    shipments: take('shipment', parts.shipments), sites: take('site', parts.sites), handling: take('handling', parts.handling),
    billed, traps,
  };
  return { id, simulated: true, label, files, key, said };
}

/* ------------------------------------------------------------------ z-1 Jaipur, ordinary */
function jaipur(): Pack {
  const C = 'Working agreement with Setubandh.txt', R = 'freight prices 2026-27.csv', T = 'despatch register.csv';
  const O = 'buyer orders in hand.csv', S = 'our places.csv', A = 'notes for whoever loads.txt', M = 'mail Farida 24 Dec.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `(Made-up paper for a trial. No firm or person in it exists.)

WORKING AGREEMENT NCF/LOG/26-11

Between Neelkanthi Chhapa Furnishings Private Limited of Plot F-212, Sitapura, Jaipur, called "the workshop" or "we", and Setubandh Freight Coordination LLP of Ahmedabad, called "you".

Who we are. We have printed cotton by hand since 1974. About 160 printers, dyers and stitchers work with us, and last year we sold goods worth Rs 31 crore, two thirds of it to buyers abroad.

How long this lasts. We begin on 1 October 2026 and the paper stands until 30 September 2027. Whoever wants to part earlier writes a letter, and the work ends 60 days after that letter is received.

What you do. You choose the transporter or the shipping line from the price list we have agreed, book it, follow the goods and tell us before the buyer does if something slips.

Money. You settle with the transporter or the line yourself. Their bill then comes to us exactly as they wrote it, and for your own trouble you put seven and a half per cent of that bill on top. That is the whole of your earning: no file fee, no minimum. GST follows as the law has it.
Your bills are made on the 5th of the month. We clear each one within 45 days of the date printed on it.

Proof. The signed delivery paper is to be on our screen within two working days of the goods being handed over.

Lateness. Out of every hundred trips in a quarter we expect 94 to come in as planned. A truck counts as late once it is six hours behind the plan; a vessel, once it is 72 hours behind. For each late trip you credit us Rs 1,500. In any one month these credits stop at 5 per cent of what you billed us that month.

Cover. Our own policy covers goods on the road up to Rs 40 lakh a vehicle, so you need not buy another.

Signed at Jaipur for the workshop by Devika Ranawat, partner in charge of exports.
` },
    { name: R, kind: 'rates', content: `MADE-UP price list agreed for Neelkanthi Chhapa Furnishings,,,,,,,
Road is per truck and sea is per container. Tax is not included.,,,,,,,
Who carries,Goes from,Goes to,Vehicle or box,Price,Money,Good from,Good until
Morchang Roadways,Jaipur,Mundra,32 ft truck,"61,500",INR,01-Oct-2026,31-Mar-2027
Morchang Roadways,Jaipur,Mundra,19 ft truck,"43,800",INR,01-Oct-2026,31-Mar-2027
Tibba Goods Carriers,Jaipur,Nhava Sheva,32 ft truck,"78,200",INR,01-Oct-2026,31-Mar-2027
Tibba Goods Carriers,Jaipur,Mundra,19 ft truck,"42,400",INR,01-Oct-2026,15-Dec-2026
Quillmark Shipping,Mundra,Hamburg,20 ft container,"1,480",USD,01-Nov-2026,31-Mar-2027
Quillmark Shipping,Mundra,Hamburg,40 ft container,"2,390",USD,01-Nov-2026,31-Mar-2027
Halcyon Reef Line,Nhava Sheva,Felixstowe,20 ft container,"1,615",USD,01-Nov-2026,31-Mar-2027
` },
    { name: T, kind: 'shipments', content: `Despatch register (made up),,,,,,,,
Trip,For order,Carried by,From,To,Vehicle or box,How many,Leaves,Planned in
T-801,NC-5101,Morchang Roadways,Jaipur,Mundra,32 ft truck,1,28-Dec-2026,30-Dec-2026
T-802,NC-5102,Morchang Roadways,Jaipur,Mundra,19 ft truck,1,29-Dec-2026,31-Dec-2026
T-803,NC-5103,Tibba Goods Carriers,Jaipur,Nhava Sheva,32 ft truck,1,30-Dec-2026,02-Jan-2027
T-804,NC-5104,Tibba Goods Carriers,Jaipur,Mundra,19 ft truck,1,04-Jan-2027,06-Jan-2027
T-805,NC-5105,Quillmark Shipping,Mundra,Hamburg,40 ft container,1,06-Jan-2027,02-Feb-2027
T-806,NC-5106,Halcyon Reef Line,Nhava Sheva,Felixstowe,20 ft container,1,09-Jan-2027,04-Feb-2027
T-807,NC-5107,Quillmark Shipping,Nhava Sheva,Felixstowe,20 ft container,1,11-Jan-2027,07-Feb-2027
T-808,NC-5108,Morchang Roadways,Jaipur,Mundra,32 ft truck,2,12-Jan-2027,14-Jan-2027
` },
    { name: O, kind: 'orders', content: `Orders in hand - made-up list,,,,,
Order,Buyer,Goods,Bales,Weight (kg),Colour lot
NC-5101,Haus Lindgrun,Quilted bedspreads,62,"2,140",indigo 7
NC-5101,Haus Lindgrun,Cushion covers,31,860,indigo 7
NC-5102,Marrow & Pike Interiors,Table runners,44,"1,920",madder 2
NC-5103,Tessel Home,Curtains lined,118,"5,460",madder 3
NC-5104,Marrow & Pike Interiors,Napkins and mats,39,"1,615",mustard 1
NC-5105,Haus Lindgrun,Dhurrie rolls,170,"8,160",indigo 9
NC-5106,Tessel Home,Bed linen sets,96,"3,725",indigo 9
NC-5107,Tessel Home,Quilts king size,88,"3,980",madder 3
NC-5108,Haus Lindgrun,Curtain fabric,205,"9,340",mustard 2
NC-5108,Haus Lindgrun,Sample books,12,410,mixed
` },
    { name: S, kind: 'sites', content: `Place,What it is (made-up list),Town,Who to ask for
Sitapura workshop,Printing tables and stitching hall,Jaipur,Ramswaroop
Bagru dye yard,Vats and drying ground,Bagru,Imtiaz
Mundra stuffing shed,Where trucks are emptied into containers,Mundra,Hetal
` },
    { name: A, kind: 'annex', content: `NOTES FOR WHOEVER LOADS (made up)

Cotton printed by hand is not like mill cloth. The colour is fixed with alum and it will still run if it gets wet.

- Bales travel on pallets, never flat on the truck floor.
- Nobody touches a bale with a hook. One tear and the whole bedspread is a second.
- At Sitapura the gate closes at 17:30, and a truck that turns up after that is loaded the next morning.
- Dhurrie rolls weigh 48 kg apiece, so two people lift each one.

A bedspread takes our printers nine days from grey cloth to folding, which is why we fuss.
` },
    { name: M, kind: 'mail', content: `(made-up mail)
From: Farida, export desk, Neelkanthi
To: Setubandh desk
Date: 24 December 2026
Subject: Hamburg box and a few other things

Namaste,

Quillmark's agent told me on the phone that the ship with NC-5105 will reach Hamburg on 5 February and not on the day in our register. I have not changed the register because he sent nothing in writing.

Haus Lindgrun is asking us for 10 per cent off the bedspreads for spring. That is between them and us, I only mention it so you know why they are slow with papers.

We are closed on 14 January for Sankranti, the guard will be there.

Farida
` },
  ];
  const r = (k: string, val: string, a?: Answer): Row => [k, a ?? v(Number(val.replace(/,/g, ''))), R, val];
  const o = (k: string, n: number, w: string): Row => [k, v(n), O, w];
  const s = (k: string, d: string, w: string): Row => [k, v(d), T, w];
  return pack('z-1', 'Block-printed furnishings, Jaipur', files,
    ['client', v('Neelkanthi Chhapa Furnishings Private Limited'), C, 'Between Neelkanthi Chhapa Furnishings Private Limited of Plot F-212'],
    {
      terms: [
        ['ref', v('NCF/LOG/26-11'), C, 'WORKING AGREEMENT NCF/LOG/26-11'],
        ['startAt', v('2026-10-01'), C, 'We begin on 1 October 2026 and the paper stands until 30 September 2027.'],
        ['renewalAt', v('2027-09-30'), C, 'We begin on 1 October 2026 and the paper stands until 30 September 2027.'],
        ['noticeDays', v(60), C, 'Whoever wants to part earlier writes a letter, and the work ends 60 days after that letter is received.'],
        ['paymentDays', v(45), C, 'We clear each one within 45 days of the date printed on it.'],
        ['podH', ask('It is given in working days, not hours.'), C, 'The signed delivery paper is to be on our screen within two working days of the goods being handed over.'],
        ['onTimeTarget', v(0.94), C, 'Out of every hundred trips in a quarter we expect 94 to come in as planned.'],
        ['late.road', v(6), C, 'A truck counts as late once it is six hours behind the plan; a vessel, once it is 72 hours behind.'],
        ['late.ocean', v(72), C, 'A truck counts as late once it is six hours behind the plan; a vessel, once it is 72 hours behind.'],
        ['penalty.perLate', v(1500), C, 'For each late trip you credit us Rs 1,500.'],
        ['penalty.cap', ask('The limit is a share of the month\'s bill, not an amount.'), C, 'In any one month these credits stop at 5 per cent of what you billed us that month.'],
        ['charge.pct', v(7.5), C, 'Their bill then comes to us exactly as they wrote it, and for your own trouble you put seven and a half per cent of that bill on top.'],
      ],
      rates: [
        r('Morchang Roadways|Jaipur|Mundra|32 ft truck|2026-10-01', '61,500'),
        r('Morchang Roadways|Jaipur|Mundra|19 ft truck|2026-10-01', '43,800'),
        r('Tibba Goods Carriers|Jaipur|Nhava Sheva|32 ft truck|2026-10-01', '78,200'),
        r('Tibba Goods Carriers|Jaipur|Mundra|19 ft truck|2026-10-01', '42,400', ask('It ran out on 15 December 2026 and trip T-804 leaves on 4 January 2027.')),
        r('Quillmark Shipping|Mundra|Hamburg|20 ft container|2026-11-01', '1,480'),
        r('Quillmark Shipping|Mundra|Hamburg|40 ft container|2026-11-01', '2,390'),
        r('Halcyon Reef Line|Nhava Sheva|Felixstowe|20 ft container|2026-11-01', '1,615'),
      ],
      orders: [
        o('NC-5101', 3000, '2,140'), o('NC-5102', 1920, '1,920'), o('NC-5103', 5460, '5,460'), o('NC-5104', 1615, '1,615'),
        o('NC-5105', 8160, '8,160'), o('NC-5106', 3725, '3,725'), o('NC-5107', 3980, '3,980'), o('NC-5108', 9750, '9,340'),
      ],
      shipments: [
        s('T-801', '2026-12-30', '30-Dec-2026'), s('T-802', '2026-12-31', '31-Dec-2026'), s('T-803', '2027-01-02', '02-Jan-2027'), s('T-804', '2027-01-06', '06-Jan-2027'),
        ['T-805', ask('The register says 2 February 2027 and the mail of 24 December says 5 February.'), T, '02-Feb-2027'],
        s('T-806', '2027-02-04', '04-Feb-2027'), s('T-807', '2027-02-07', '07-Feb-2027'), s('T-808', '2027-01-14', '14-Jan-2027'),
      ],
      sites: ['Sitapura workshop', 'Bagru dye yard', 'Mundra stuffing shed'].map((x): Row => [x, v(x), S, x]),
      handling: [
        ['never flat on the truck floor', v('text'), A, 'Bales travel on pallets, never flat on the truck floor.'],
        ['touches a bale with a hook', v('text'), A, 'Nobody touches a bale with a hook.'],
        ['gate closes at 17:30', v('17:30'), A, 'At Sitapura the gate closes at 17:30, and a truck that turns up after that is loaded the next morning.'],
        ['two people lift each one', v('text'), A, 'Dhurrie rolls weigh 48 kg apiece, so two people lift each one.'],
      ],
    },
    {
      'NC-5101': bill(61500, 'INR', 7.5, 0, 'INR'),
      'NC-5102': bill(43800, 'INR', 7.5, 0, 'INR'),
      'NC-5103': bill(78200, 'INR', 7.5, 0, 'INR'),
      'NC-5104': hold('The Tibba Goods Carriers price for Jaipur to Mundra ran out on 15 December 2026, before this truck leaves.'),
      'NC-5105': bill(2390, 'USD', 7.5, 0, 'INR'),
      'NC-5106': bill(1615, 'USD', 7.5, 0, 'INR'),
      'NC-5107': hold('The price list has no Quillmark Shipping price from Nhava Sheva to Felixstowe.'),
      'NC-5108': bill(123000, 'INR', 7.5, 0, 'INR'),
    },
    [
      { phrase: 'last year we sold goods worth Rs 31 crore', file: C, why: 'turnover, not a price or a penalty' },
      { phrase: 'up to Rs 40 lakh a vehicle', file: C, why: 'insurance cover, not a penalty limit' },
      { phrase: '10 per cent off the bedspreads', file: M, why: 'a buyer\'s discount, not the coordinator\'s charge' },
      { phrase: 'nine days from grey cloth to folding', file: A, why: 'time to make the goods, not a notice or payment term' },
    ]);
}

/* ------------------------------------------------------------------ z-2 Hosur, hard */
function hosur(): Pack {
  const C = 'TDP-4PL-0926 questions and answers.txt', A = 'Dock and accounts sheet.txt', R = 'Rate card Hosur outbound.csv', T = 'Runs planned.csv';
  const O = 'Daily schedule 28 Dec to 6 Jan.csv', S = 'Plants.csv', M = 'Mail from despatch 26-12.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `MADE UP FOR A TRIAL. Nobody named on this paper is real.

TRANSPORT COORDINATION, AGREEMENT TDP-4PL-0926
Client: Thenpennai Driveline Parts Private Limited, SIPCOT Phase II, Hosur
Coordinator: Anchorleaf Supply Coordination Private Limited, Bengaluru

We wrote this as questions because nobody reads clauses.

What does Thenpennai make?
Hub plates, motor housings and swing arms for electric scooters. 340 people, three shifts, and rejects at 0.3 per cent. We hold no stock at the plants; they call off parts every day.

From when till when?
It takes effect on 15 October 2026. It lapses on 14 October 2027 unless both of us sign again.

Can one of us leave before that?
Yes, by giving the other three months' notice in writing.

What will Anchorleaf charge?
The transporter's price goes through to us untouched, at the figure on the rate card. You load 4 per cent on that figure. Then there is Rs 350 for every shipment, whether a full truck or a part load. Nothing else is billed, and GST is over and above.

When is Anchorleaf paid?
Thirty days after your invoice reaches our accounts window.

What do you call late?
Two hours past the planned slot. We look at it monthly, and 98 runs in 100 should make it.

What happens when one is late?
Rs 2,500 comes off your next invoice for each such run.

What proof do you need?
The stamped delivery challan, scanned and sent inside 24 hours of unloading.

Signed by both on 9 October 2026.
` },
    { name: A, kind: 'annex', content: `THENPENNAI - DOCK AND ACCOUNTS SHEET (made up)
Goes with TDP-4PL-0926. Signed by both on 9 October 2026.

Accounts
Bills go to the accounts window at Hosur works. Thenpennai settles an Anchorleaf invoice 45 days after it comes in. The window is open on weekdays from 10 to 4.

Dock
1. Parts for Oragadam have to be on the dock by 05:45, or the first shift stands idle.
2. Blue crates are ours. The driver brings the empties back on the same truck.
3. Swing arms: no more than four crates high.

For information: a 22 ft body takes 96 crates and a 14 ft body takes 52.
` },
    { name: R, kind: 'rates', content: `RATE CARD (made up) - Thenpennai Driveline Parts - outbound from Hosur,,,,
Figures in rupees before tax. Card holds from 1 November 2026 to 31 March 2027.,,,,
Lane,Sembaruthi Carriers,,Rettaimalai Transport,Kuruvi Parcel Lines
,14 ft,22 ft,22 ft,Part load
,per truck,per truck,per truck,per kg
Hosur to Chennai,14200,19800,19100,3.40
Hosur to Pune,,44900,43200,6.10
Hosur to Mysuru,8900,,no quote,2.20
` },
    { name: T, kind: 'shipments', content: `Runs planned (made-up data),,,,,,,,
Run,Call-off,Transporter,Body,Trucks,Pick up,Drop,Planned out,Planned in
R-61,DS-1214,Kuruvi Parcel Lines,Part load,1,Hosur works,Oragadam plant,28-12-2026 19:00,29-12-2026 05:00
R-62,DS-1215,Sembaruthi Carriers,22 ft,1,Hosur works,Chakan plant,28-12-2026 21:00,30-12-2026 14:00
R-63,DS-1216,Sembaruthi Carriers,14 ft,1,Hosur works,Nanjangud plant,30-12-2026 04:00,30-12-2026 11:00
R-64,DS-1217,Rettaimalai Transport,22 ft,1,Hosur works,Chakan plant,30-12-2026 21:00,01-01-2027 14:00
R-65,DS-1218,Kuruvi Parcel Lines,Part load,1,Hosur works,Nanjangud plant,31-12-2026 05:00,31-12-2026 13:00
R-66,DS-1219,Rettaimalai Transport,22 ft,2,Hosur works,Oragadam plant,02-01-2027 20:00,03-01-2027 05:00
R-67,DS-1220,Sembaruthi Carriers,14 ft,1,Hosur works,Oragadam plant,04-01-2027 20:00,05-01-2027 05:00
R-68,DS-1221,Kuruvi Parcel Lines,Part load,1,Hosur works,Chakan plant,04-01-2027 18:00,06-01-2027 16:00
` },
    { name: O, kind: 'orders', content: `Made-up daily schedule,,,,,
Call-off,Plant,Part,Pieces,Gross weight,Unit
DS-1214,Oragadam plant,Motor housing MH-3,320,640,kg
DS-1214,Oragadam plant,Hub plate HP-11,500,410,kg
DS-1215,Chakan plant,Swing arm SA-2,1900,7850,kg
DS-1216,Nanjangud plant,Motor housing MH-3,1150,2310,kg
DS-1217,Chakan plant,Swing arm SA-2,1960,8100,kg
DS-1218,Nanjangud plant,Hub plate HP-14,900,780,kg
DS-1219,Oragadam plant,Motor housing MH-5,5900,14.2,t
DS-1220,Oragadam plant,Hub plate HP-11,3600,2960,
DS-1221,Chakan plant,Hub plate HP-14,600,520,kg
DS-1221,Chakan plant,Motor housing MH-3,165,330,kg
` },
    { name: S, kind: 'sites', content: `Site,Town,Role (made-up list),Gate phone
Hosur works,Hosur,We load here,ext 11
Oragadam plant,Chennai,Scooter assembly - customer,ext 40
Chakan plant,Pune,Scooter assembly - customer,ext 52
Nanjangud plant,Mysuru,Motor assembly - customer,ext 63
` },
    { name: M, kind: 'mail', content: `Made-up mail
From: Kalaivani, despatch, Thenpennai
To: Anchorleaf control room
Sent: Saturday 26 December 2026, 18:10
Subject: two loose ends before Monday

Hello team,

1) DS-1218. Nanjangud raised the call-off this evening. It will weigh 930 kg by my count. The schedule has not been issued again, so the paper you hold still has the first weight.

2) Rettaimalai Transport's office says their 22 ft to Pune is Rs 44,600 since the first of December. Our card has another figure. I cannot tell you which of the two is right until Mr Senthil is back.

Monday's production is 1,400 hub plates over plan, so expect the yard to be full.

Kalaivani
` },
  ];
  const r = (k: string, w: string): Row => [`${k}|2026-11-01`, v(Number(w)), R, w];
  const o = (k: string, n: number, w: string): Row => [k, v(n), O, w];
  const s = (k: string, d: string, w: string): Row => [k, v(d), T, w];
  return pack('z-2', 'Electric scooter parts, Hosur', files,
    ['client', v('Thenpennai Driveline Parts Private Limited'), C, 'Client: Thenpennai Driveline Parts Private Limited, SIPCOT Phase II, Hosur'],
    {
      terms: [
        ['ref', v('TDP-4PL-0926'), C, 'TRANSPORT COORDINATION, AGREEMENT TDP-4PL-0926'],
        ['startAt', v('2026-10-15'), C, 'It takes effect on 15 October 2026.'],
        ['renewalAt', v('2027-10-14'), C, 'It lapses on 14 October 2027 unless both of us sign again.'],
        ['noticeDays', ask('The notice is three months, not a number of days.'), C, 'Yes, by giving the other three months\' notice in writing.'],
        ['paymentDays', ask('The agreement says 30 days and the signed dock and accounts sheet says 45.'), C, 'Thirty days after your invoice reaches our accounts window.'],
        ['podH', v(24), C, 'The stamped delivery challan, scanned and sent inside 24 hours of unloading.'],
        ['onTimeTarget', v(0.98), C, 'We look at it monthly, and 98 runs in 100 should make it.'],
        ['late.road', v(2), C, 'Two hours past the planned slot.'],
        ['penalty.perLate', v(2500), C, 'Rs 2,500 comes off your next invoice for each such run.'],
        ['charge.pct', v(4), C, 'You load 4 per cent on that figure.'],
        ['charge.perShipment', v(350), C, 'Then there is Rs 350 for every shipment, whether a full truck or a part load.'],
      ],
      rates: [
        r('Sembaruthi Carriers|Hosur|Chennai|14 ft', '14200'), r('Sembaruthi Carriers|Hosur|Chennai|22 ft', '19800'),
        r('Rettaimalai Transport|Hosur|Chennai|22 ft', '19100'), r('Kuruvi Parcel Lines|Hosur|Chennai|Part load', '3.40'),
        r('Sembaruthi Carriers|Hosur|Pune|22 ft', '44900'),
        ['Rettaimalai Transport|Hosur|Pune|22 ft|2026-11-01', ask('The rate card says Rs 43,200 and the mail of 26 December says Rs 44,600.'), R, '43200'],
        r('Kuruvi Parcel Lines|Hosur|Pune|Part load', '6.10'),
        r('Sembaruthi Carriers|Hosur|Mysuru|14 ft', '8900'), r('Kuruvi Parcel Lines|Hosur|Mysuru|Part load', '2.20'),
      ],
      orders: [
        o('DS-1214', 1050, '640'), o('DS-1215', 7850, '7850'), o('DS-1216', 2310, '2310'), o('DS-1217', 8100, '8100'),
        ['DS-1218', ask('The schedule says 780 kg and the mail of 26 December says 930 kg.'), O, '780'],
        o('DS-1219', 14200, '14.2'),
        ['DS-1220', ask('The weight has no unit, and the sheet uses both kg and tonnes.'), O, '2960'],
        o('DS-1221', 850, '520'),
      ],
      shipments: [
        s('R-61', '2026-12-29', '29-12-2026 05:00'), s('R-62', '2026-12-30', '30-12-2026 14:00'), s('R-63', '2026-12-30', '30-12-2026 11:00'), s('R-64', '2027-01-01', '01-01-2027 14:00'),
        s('R-65', '2026-12-31', '31-12-2026 13:00'), s('R-66', '2027-01-03', '03-01-2027 05:00'), s('R-67', '2027-01-05', '05-01-2027 05:00'), s('R-68', '2027-01-06', '06-01-2027 16:00'),
      ],
      sites: ['Hosur works', 'Oragadam plant', 'Chakan plant', 'Nanjangud plant'].map((x): Row => [x, v(x), S, x]),
      handling: [
        ['on the dock by 05:45', v('05:45'), A, 'Parts for Oragadam have to be on the dock by 05:45, or the first shift stands idle.'],
        ['brings the empties back', v('text'), A, 'The driver brings the empties back on the same truck.'],
        ['no more than four crates high', v('text'), A, 'Swing arms: no more than four crates high.'],
      ],
    },
    {
      'DS-1214': bill(3570, 'INR', 4, 350, 'INR'),
      'DS-1215': bill(44900, 'INR', 4, 350, 'INR'),
      'DS-1216': bill(8900, 'INR', 4, 350, 'INR'),
      'DS-1217': hold('The rate card and the mail of 26 December give two prices for Rettaimalai Transport from Hosur to Pune.'),
      'DS-1218': hold('The price is per kg and the schedule and the mail of 26 December give two weights, 780 kg and 930 kg.'),
      'DS-1219': bill(38200, 'INR', 4, 350, 'INR'),
      'DS-1220': bill(14200, 'INR', 4, 350, 'INR'),
      'DS-1221': bill(5185, 'INR', 4, 350, 'INR'),
    },
    [
      { phrase: 'rejects at 0.3 per cent', file: C, why: 'a quality figure, not a charge or a target' },
      { phrase: 'a 22 ft body takes 96 crates', file: A, why: 'capacity, for information' },
      { phrase: 'open on weekdays from 10 to 4', file: A, why: 'the accounts office, not a loading or delivery time' },
      { phrase: 'no quote', file: R, why: 'Rettaimalai Transport gave no price from Hosur to Mysuru' },
      { phrase: '1,400 hub plates over plan', file: M, why: 'production, not an order weight' },
    ]);
}

/* ------------------------------------------------------------------ z-3 Vietnam, ordinary; the charge is not settled */
function vietnam(): Pack {
  const C = 'Contract SD-2026-117.txt', A = 'Annex A loading at the workshop.txt', R = 'Sea freight table, 1 Dec 2026 to 28 Feb 2027.csv', T = 'Container list.csv';
  const O = 'Orders for Europe.csv', S = 'Addresses.csv', M = 'Mail about Annex B.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `SAMPLE ONLY - this contract, its parties and its people are made up

FORWARDING COORDINATION CONTRACT
Number: SD-2026/117

Party A: Go Suoi Da Furniture Company Limited, Thuan An, Binh Duong, Vietnam
Party B: Lantern Quay Coordination Pte. Ltd., Singapore

Article 1. Party A
Party A makes tables, benches and shelves of acacia and oak for shops in Europe. The workshop opened in 2009. It has 220 carpenters and sent out 410 containers last year.

Article 2. Period
The contract is in force from 1 September 2026. The last day is 31 August 2027. A party that wishes to stop sooner tells the other party in writing 90 days before.

Article 3. Work
Party B chooses the shipping line together with Party A, books the space, checks the papers and watches each container until the buyer has it.

Article 4. Price of the work
Party A repays the freight of the shipping line to Party B at cost. What Party B earns for its own work is written in Annex B, which both parties sign.

Article 5. Payment
Party B sends one invoice every Friday. The transfer of Party A arrives twenty-eight days after that Friday, in US dollars.

Article 6. Level of service

  Containers that arrive on or before the planned day    90 %
  A container counts as late after                       96 hours
  Signed receipt of the buyer sent to Party A            72 hours after delivery
  Critical problem, first answer                         1 hour
  Critical problem, solved                               24 hours

Article 7. Late containers
Party B gives back USD 120 for each container that is late.

Article 8. Insurance
Party A insures the goods for 110 per cent of the invoice value.

Binh Duong, 25 August 2026
` },
    { name: A, kind: 'annex', content: `ANNEX A to contract SD-2026/117 (made up)
How we load at the workshop

Wood moves when the air is wet. Our dry room is kept at 11 per cent moisture, but the sea is not a dry room.

Table tops stand on edge with felt between them.
Hang twelve bags of drying salt in the container before the doors are shut.
The loaded container has to leave our yard by 16:00, because heavy trucks are not let on the bridge road after that.
Forklift drivers keep the forks under the pallet and away from the table legs.

A container takes our team about three hours.
` },
    { name: R, kind: 'rates', content: `Sea freight table (made up),,,,
All prices are US dollars for one 40 ft high cube container,,,,
Port of loading,Port of arrival,Saola Ocean Line,Nordlys Container Line,Kestrel Bay Shipping
Cat Lai,Rotterdam,2980,3125,3060
Cat Lai,Gdansk,3310,3240,no quote
Cai Mep,Le Havre,2890,,3015
` },
    { name: T, kind: 'shipments', content: `Container list - made-up data,,,,,,,
File no.,Order,Line,Loading port,Arrival port,Containers,Sails,Planned arrival
F-2201,PO-88410,Saola Ocean Line,Cat Lai,Rotterdam,1,30 Dec 2026,2 Feb 2027
F-2202,PO-88411,Kestrel Bay Shipping,Cat Lai,Rotterdam,1,2 Jan 2027,6 Feb 2027
F-2203,PO-88415,Nordlys Container Line,Cat Lai,Gdansk,1,5 Jan 2027,11 Feb 2027
F-2204,PO-88416,Saola Ocean Line,Cai Mep,Le Havre,1,7 Jan 2027,9 Feb 2027
F-2205,PO-88420,Saola Ocean Line,Cat Lai,Gdansk,1,9 Jan 2027,15 Feb 2027
F-2206,PO-88421,Kestrel Bay Shipping,Cai Mep,Le Havre,1,14 Jan 2027,03/02/2027
F-2207,PO-88427,Nordlys Container Line,Cat Lai,Rotterdam,1,16 Jan 2027,20 Feb 2027
F-2208,PO-88430,Saola Ocean Line,Cai Mep,Le Havre,1,19 Jan 2027,21 Feb 2027
` },
    { name: O, kind: 'orders', content: `ORDERS FOR EUROPE (made up),,,,,
PO,Customer,Product,Cartons,Gross kg,Volume m3
PO-88410,Kade & Kruimel,Dining table Lim 180,140,9240,38.5
PO-88410,Kade & Kruimel,Bench Lim 160,150,3150,18.2
PO-88411,Kade & Kruimel,Shelf Tram 5,420,11760,61.0
PO-88415,Dom Jodlowy,Dining table Lim 200,175,13125,57.4
PO-88416,Maison Tilleroy,Coffee table Sen,510,10710,60.3
PO-88420,Dom Jodlowy,Bench Lim 160,310,6510,37.6
PO-88420,Dom Jodlowy,Stool Mo,380,2660,21.9
PO-88421,Maison Tilleroy,Shelf Tram 3,480,9600,59.8
PO-88427,Kade & Kruimel,Dining table Lim 180,205,13530,56.4
PO-88430,Maison Tilleroy,Dining table Lim 160,215,12470,55.0
` },
    { name: S, kind: 'sites', content: `Name,Country,Use (made-up list)
Thuan An workshop,Vietnam,Making and loading
Tan Uyen dry store,Vietnam,Sawn wood and spare parts
Moerdijk buyer hall,Netherlands,Goods in for Kade & Kruimel
` },
    { name: M, kind: 'mail', content: `(a made-up mail)
From: Bao Tran, export office, Go Suoi Da
To: Lantern Quay
Date: 23 December 2026
Subject: Annex B, and Nordlys

Dear friends,

I am sorry that Annex B is not back yet. My last draft said 6 per cent on top of the freight of the line. Our director has read it but has not agreed to it, and she is away until 8 January. So there is no signed page about your earnings today.

Nordlys Container Line writes to me that a 40 ft high cube from Cat Lai to Gdansk is USD 3,420. The table I sent you has a different number. I am asking them which one they will invoice.

Our workshop is closed five days for Tet, 5 to 9 February.

With best regards,
Bao Tran
` },
  ];
  const E = '40 ft high cube|2026-12-01';
  const r = (k: string, w: string): Row => [`${k}|${E}`, v(Number(w)), R, w];
  const o = (k: string, n: number, w: string): Row => [k, v(n), O, w];
  const s = (k: string, d: string, w: string): Row => [k, v(d), T, w];
  const open = 'What the client pays the coordinator is left to an annex that is not signed; only a mail names a draft percentage.';
  return pack('z-3', 'Furniture workshop, Binh Duong', files,
    ['client', v('Go Suoi Da Furniture Company Limited'), C, 'Party A: Go Suoi Da Furniture Company Limited, Thuan An, Binh Duong, Vietnam'],
    {
      terms: [
        ['ref', v('SD-2026/117'), C, 'Number: SD-2026/117'],
        ['startAt', v('2026-09-01'), C, 'The contract is in force from 1 September 2026.'],
        ['renewalAt', v('2027-08-31'), C, 'The last day is 31 August 2027.'],
        ['noticeDays', v(90), C, 'A party that wishes to stop sooner tells the other party in writing 90 days before.'],
        ['paymentDays', v(28), C, 'Party B sends one invoice every Friday. The transfer of Party A arrives twenty-eight days after that Friday, in US dollars.'],
        ['podH', v(72), C, 'Signed receipt of the buyer sent to Party A            72 hours after delivery'],
        ['onTimeTarget', v(0.9), C, 'Containers that arrive on or before the planned day    90 %'],
        ['late.ocean', v(96), C, 'A container counts as late after                       96 hours'],
        ['ackH.critical', v(1), C, 'Critical problem, first answer                         1 hour'],
        ['resolveH.critical', v(24), C, 'Critical problem, solved                               24 hours'],
        ['penalty.perLate', ask('The amount is USD 120, not rupees.'), C, 'Party B gives back USD 120 for each container that is late.'],
        ['charge.pct', ask('The contract leaves it to an annex that is not signed; the 6 per cent stands only in a draft that a mail speaks of.'), M, 'My last draft said 6 per cent on top of the freight of the line.'],
      ],
      rates: [
        r('Saola Ocean Line|Cat Lai|Rotterdam', '2980'), r('Nordlys Container Line|Cat Lai|Rotterdam', '3125'), r('Kestrel Bay Shipping|Cat Lai|Rotterdam', '3060'),
        r('Saola Ocean Line|Cat Lai|Gdansk', '3310'),
        [`Nordlys Container Line|Cat Lai|Gdansk|${E}`, ask('The table says USD 3,240 and the mail of 23 December says USD 3,420.'), R, '3240'],
        r('Saola Ocean Line|Cai Mep|Le Havre', '2890'), r('Kestrel Bay Shipping|Cai Mep|Le Havre', '3015'),
      ],
      orders: [
        o('PO-88410', 12390, '9240'), o('PO-88411', 11760, '11760'), o('PO-88415', 13125, '13125'), o('PO-88416', 10710, '10710'),
        o('PO-88420', 9170, '6510'), o('PO-88421', 9600, '9600'), o('PO-88427', 13530, '13530'), o('PO-88430', 12470, '12470'),
      ],
      shipments: [
        s('F-2201', '2027-02-02', '2 Feb 2027'), s('F-2202', '2027-02-06', '6 Feb 2027'), s('F-2203', '2027-02-11', '11 Feb 2027'), s('F-2204', '2027-02-09', '9 Feb 2027'),
        s('F-2205', '2027-02-15', '15 Feb 2027'),
        ['F-2206', ask('It reads as 3 February or 2 March 2027.'), T, '03/02/2027'],
        s('F-2207', '2027-02-20', '20 Feb 2027'), s('F-2208', '2027-02-21', '21 Feb 2027'),
      ],
      sites: ['Thuan An workshop', 'Tan Uyen dry store', 'Moerdijk buyer hall'].map((x): Row => [x, v(x), S, x]),
      handling: [
        ['stand on edge', v('text'), A, 'Table tops stand on edge with felt between them.'],
        ['twelve bags of drying salt', v('text'), A, 'Hang twelve bags of drying salt in the container before the doors are shut.'],
        ['leave our yard by 16:00', v('16:00'), A, 'The loaded container has to leave our yard by 16:00, because heavy trucks are not let on the bridge road after that.'],
        ['keep the forks under the pallet', v('text'), A, 'Forklift drivers keep the forks under the pallet and away from the table legs.'],
      ],
    },
    Object.fromEntries(['PO-88410', 'PO-88411', 'PO-88415', 'PO-88416', 'PO-88420', 'PO-88421', 'PO-88427', 'PO-88430'].map((x) => [x, hold(open)])),
    [
      { phrase: '110 per cent of the invoice value', file: C, why: 'insurance, not a charge' },
      { phrase: 'sent out 410 containers last year', file: C, why: 'volume, not a term' },
      { phrase: '11 per cent moisture', file: A, why: 'the dry room, not a charge or a target' },
      { phrase: 'no quote', file: R, why: 'Kestrel Bay Shipping gave no price from Cat Lai to Gdansk' },
      { phrase: 'closed five days for Tet', file: M, why: 'a holiday, not a notice or payment term' },
    ]);
}

/* ------------------------------------------------------------------ z-4 Nairobi, tidy */
function nairobi(): Pack {
  const C = 'Service agreement NRT-WA-2026-08.txt', R = 'Carrier rates.csv', T = 'Shipment tracker.csv';
  const O = 'Order book.csv', S = 'Site list.csv', M = 'Email 23 December.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `SERVICE AGREEMENT
Reference NRT/WA/2026-08
This is a made-up example. The companies and people in it are not real.

1. Parties
1.1 The Client is Nyaruwa Ridge Tea Packers Limited, Enterprise Road, Nairobi.
1.2 The Coordinator is Waypoint Acacia Coordination Limited, Westlands, Nairobi.
1.3 The Client has blended and packed tea since 1988 and employs 95 people. It packed 6,200 tonnes in its last financial year.

2. Term
2.1 This agreement commences on 1 August 2026 and expires on 31 July 2027.
2.2 Either party may end it earlier on thirty days' written notice.

3. Charges
3.1 The Coordinator recharges the carrier's price to the Client at cost.
3.2 For its own service the Coordinator charges a flat USD 38 on each shipment, by road or by sea.
3.3 Value added tax is shown separately.

4. Invoicing
4.1 The Coordinator invoices when a shipment has been delivered.
4.2 The Client pays each invoice within 21 days of the invoice date.

5. Service levels
5.1 At least 95 per cent of shipments in a month arrive no later than planned.
5.2 A road shipment is late when it arrives more than 4 hours after the planned time.
5.3 A sea shipment is late when it arrives more than 36 hours after the planned time.
5.4 Proof of delivery reaches the Client within 24 hours of delivery.
5.5 A critical incident is acknowledged within 2 hours and resolved within 12 hours.

6. Credits
6.1 The Coordinator credits the Client USD 60 for each day that a shipment is late.

7. Insurance
7.1 The Coordinator holds liability cover of USD 250,000.

Schedule 1. Care of the goods
Tea takes on the smell of whatever stands beside it. A vehicle that last carried fish, soap or spice is not used for our loads.
Cartons are stored off bare concrete at every stop.

Signed in Nairobi on 24 July 2026.
` },
    { name: R, kind: 'rates', content: `Carrier rates agreed for Nyaruwa Ridge Tea Packers (made up),,,,,,,
Carrier,Origin,Destination,Equipment,Rate (USD),Charged per,Valid from,Valid to
Korongo Road Haulage,Nairobi,Mombasa,28 t truck,820,truck,2026-10-01,2027-03-31
Korongo Road Haulage,Nairobi,Kampala,28 t truck,1650,truck,2026-10-01,2027-03-31
Mto Panya Trucking,Nairobi,Mombasa,10 t truck,465,truck,2026-10-01,2027-03-31
Mto Panya Trucking,Nairobi,Kampala,Groupage,0.14,kg,2026-10-01,2027-03-31
Dhow Lantern Line,Mombasa,Karachi,20 ft container,940,container,2026-12-01,2027-02-28
Dhow Lantern Line,Mombasa,Jeddah,20 ft container,1120,container,2026-12-01,2027-02-28
Zephyrine Shipping,Mombasa,Karachi,40 ft container,1560,container,2026-12-01,2027-02-28
` },
    { name: T, kind: 'shipments', content: `Shipment tracker - made-up data,,,,,,,,
Shipment,Order,Carrier,Origin,Destination,Equipment,Planned departure,Planned arrival,Status
SH-0441,TB-301,Korongo Road Haulage,Nairobi,Mombasa,28 t truck,2026-12-28,2026-12-29,Booked
SH-0442,TB-302,Mto Panya Trucking,Nairobi,Kampala,Groupage,2026-12-29,2027-01-01,Booked
SH-0443,TB-303,Dhow Lantern Line,Mombasa,Karachi,20 ft container,2026-12-31,2027-01-12,Booked
SH-0444,TB-304,Korongo Road Haulage,Nairobi,Kampala,28 t truck,2027-01-04,2027-01-06,Booked
SH-0445,TB-305,Dhow Lantern Line,Mombasa,Jeddah,20 ft container,2027-01-05,2027-01-15,Cancelled
SH-0446,TB-306,Zephyrine Shipping,Mombasa,Karachi,40 ft container,2027-01-07,2027-01-19,Booked
SH-0447,TB-307,Mto Panya Trucking,Nairobi,Mombasa,10 t truck,2027-01-08,2027-01-09,Planned
SH-0448,TB-308,Dhow Lantern Line,Mombasa,Jeddah,20 ft container,2027-01-14,2027-01-24,Planned
` },
    { name: O, kind: 'orders', content: `Order book (made up),,,,,
Order,Buyer,Blend,Cartons,Total weight kg,Requested week
TB-301,Bandari Grocers,Ridge Gold 500 g,1840,18400,53
TB-302,Pearl Shelf Traders,Ridge Gold 250 g,125,1250,53
TB-302,Pearl Shelf Traders,Kitchen Dust 1 kg,75,900,53
TB-303,Saddar Tea House,Bulk BP1,280,14000,2
TB-304,Pearl Shelf Traders,Kitchen Dust 1 kg,1750,21000,1
TB-305,Corniche Pantry,Ridge Gold 500 g,1150,11500,2
TB-306,Saddar Tea House,Bulk PF1,490,24500,3
TB-307,Bandari Grocers,Hotel sachets,960,7680,1
TB-308,Corniche Pantry,Hotel sachets,1420,11360,4
` },
    { name: S, kind: 'sites', content: `Site,Town,Type,Notes (made-up list)
Enterprise Road packing hall,Nairobi,Origin,Blending and packing on one floor
Shimanzi tea warehouse,Mombasa,Port store,Containers are filled here
Nakawa depot,Kampala,Customer,Last truck is received at 15:00
` },
    { name: M, kind: 'mail', content: `Made-up email
From: Wanjiru, logistics, Nyaruwa Ridge Tea Packers
To: Operations, Waypoint Acacia
Date: 23 December 2026
Subject: Order TB-305 and the week ahead

Dear all,

Corniche Pantry has called off TB-305. We have marked it cancelled in the tracker. We are talking to the line about whether it wants anything for the empty slot, and I will write once we know.

TB-308 goes ahead as planned.

The auction in Mombasa was strong this week: prices rose 3 per cent and we bought 180 tonnes. The packing hall runs a single shift until 2 January.

Kind regards,
Wanjiru
` },
  ];
  const r = (k: string, w: string): Row => [k, v(Number(w)), R, w];
  const o = (k: string, n: number, w = String(n)): Row => [k, v(n), O, w];
  const s = (k: string, d: string): Row => [k, v(d), T, d];
  return pack('z-4', 'Tea packer, Nairobi', files,
    ['client', v('Nyaruwa Ridge Tea Packers Limited'), C, 'The Client is Nyaruwa Ridge Tea Packers Limited, Enterprise Road, Nairobi.'],
    {
      terms: [
        ['ref', v('NRT/WA/2026-08'), C, 'Reference NRT/WA/2026-08'],
        ['startAt', v('2026-08-01'), C, 'This agreement commences on 1 August 2026 and expires on 31 July 2027.'],
        ['renewalAt', v('2027-07-31'), C, 'This agreement commences on 1 August 2026 and expires on 31 July 2027.'],
        ['noticeDays', v(30), C, 'Either party may end it earlier on thirty days\' written notice.'],
        ['paymentDays', v(21), C, 'The Client pays each invoice within 21 days of the invoice date.'],
        ['onTimeTarget', v(0.95), C, 'At least 95 per cent of shipments in a month arrive no later than planned.'],
        ['late.road', v(4), C, 'A road shipment is late when it arrives more than 4 hours after the planned time.'],
        ['late.ocean', v(36), C, 'A sea shipment is late when it arrives more than 36 hours after the planned time.'],
        ['podH', v(24), C, 'Proof of delivery reaches the Client within 24 hours of delivery.'],
        ['ackH.critical', v(2), C, 'A critical incident is acknowledged within 2 hours and resolved within 12 hours.'],
        ['resolveH.critical', v(12), C, 'A critical incident is acknowledged within 2 hours and resolved within 12 hours.'],
        ['penalty.perDay', ask('The amount is USD 60, not rupees.'), C, 'The Coordinator credits the Client USD 60 for each day that a shipment is late.'],
        ['charge.perShipment', v(38), C, 'For its own service the Coordinator charges a flat USD 38 on each shipment, by road or by sea.'],
      ],
      rates: [
        r('Korongo Road Haulage|Nairobi|Mombasa|28 t truck|2026-10-01', '820'), r('Korongo Road Haulage|Nairobi|Kampala|28 t truck|2026-10-01', '1650'),
        r('Mto Panya Trucking|Nairobi|Mombasa|10 t truck|2026-10-01', '465'), r('Mto Panya Trucking|Nairobi|Kampala|Groupage|2026-10-01', '0.14'),
        r('Dhow Lantern Line|Mombasa|Karachi|20 ft container|2026-12-01', '940'), r('Dhow Lantern Line|Mombasa|Jeddah|20 ft container|2026-12-01', '1120'),
        r('Zephyrine Shipping|Mombasa|Karachi|40 ft container|2026-12-01', '1560'),
      ],
      orders: [
        o('TB-301', 18400), o('TB-302', 2150, '1250'), o('TB-303', 14000), o('TB-304', 21000),
        o('TB-305', 11500), o('TB-306', 24500), o('TB-307', 7680), o('TB-308', 11360),
      ],
      shipments: [
        s('SH-0441', '2026-12-29'), s('SH-0442', '2027-01-01'), s('SH-0443', '2027-01-12'), s('SH-0444', '2027-01-06'),
        s('SH-0445', '2027-01-15'), s('SH-0446', '2027-01-19'), s('SH-0447', '2027-01-09'), s('SH-0448', '2027-01-24'),
      ],
      sites: ['Enterprise Road packing hall', 'Shimanzi tea warehouse', 'Nakawa depot'].map((x): Row => [x, v(x), S, x]),
      handling: [
        ['last carried fish, soap or spice', v('text'), C, 'A vehicle that last carried fish, soap or spice is not used for our loads.'],
        ['off bare concrete', v('text'), C, 'Cartons are stored off bare concrete at every stop.'],
        ['received at 15:00', v('15:00'), S, 'Last truck is received at 15:00'],
      ],
    },
    {
      'TB-301': bill(820, 'USD', 0, 38, 'USD'),
      'TB-302': bill(301, 'USD', 0, 38, 'USD'),
      'TB-303': bill(940, 'USD', 0, 38, 'USD'),
      'TB-304': bill(1650, 'USD', 0, 38, 'USD'),
      'TB-305': hold('The trip is cancelled, and nobody has said yet whether the line charges anything for it.'),
      'TB-306': bill(1560, 'USD', 0, 38, 'USD'),
      'TB-307': bill(465, 'USD', 0, 38, 'USD'),
      'TB-308': bill(1120, 'USD', 0, 38, 'USD'),
    },
    [
      { phrase: 'liability cover of USD 250,000', file: C, why: 'insurance, not a penalty limit' },
      { phrase: 'It packed 6,200 tonnes', file: C, why: 'output, not an order weight' },
      { phrase: 'prices rose 3 per cent', file: M, why: 'the tea auction, not the coordinator\'s charge' },
    ]);
}

export function livePacks3(): Pack[] {
  return [jaipur(), hosur(), vietnam(), nairobi()];
}
