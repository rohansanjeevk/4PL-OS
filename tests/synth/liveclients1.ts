// Four made-up client packs and their answer keys (#1544), written and checked by helpers who had not seen the crew's rules or
// the checks on the reading step. Every company, person, price, reference and date is invented. They are for one run only, of
// the rules alone beside the rules with Claude (tests/logic/setupreaderlive.ts): until it has been made, do not read them,
// score them or change anything because of them.
type Answer = { state: 'value'; value: string | number; source?: string } | { state: 'ask'; reason: string };
type Ccy = 'INR' | 'USD' | 'EUR';
type Billed =
  | { state: 'value'; freight: number; ccy: Ccy; pct: number; fee: number; feeCcy: Ccy }
  | { state: 'ask'; reason: string };
type PackFile = { name: string; kind: 'contract' | 'annex' | 'rates' | 'shipments' | 'orders' | 'sites' | 'mail'; content: string };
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

const v = (value: string | number): Answer => ({ state: 'value', value });
const ask = (reason: string): { state: 'ask'; reason: string } => ({ state: 'ask', reason });
const names = (...n: string[]): Record<string, Answer> => Object.fromEntries(n.map((x) => [x, v(x)]));

// ───────────────────────── x-1  ceramic insulators, Wankaner (ordinary)
function insulators(): Pack {
  const A = 'Transport desk agreement.txt', R = 'Lorry freight chart.csv', O = 'Pending indents.csv', D = 'Dispatch register.csv', S = 'Works and stores.csv', M = 'Mail from dispatch.txt';
  const bill = (freight: number): Billed => ({ state: 'value', freight, ccy: 'INR', pct: 7, fee: 0, feeCcy: 'INR' });
  return {
    id: 'x-1', simulated: true, label: 'Ceramic insulators, Wankaner, by road',
    files: [
      { name: A, kind: 'contract', content: `MADE-UP SAMPLE. No firm or person named here exists.

TRANSPORT DESK AGREEMENT                         No. VPI/TD/2026-14

Vaghesari Porcelain Insulators Private Limited, Wankaner, Gujarat ("the Works") engages Tarapath Freight Desk LLP, Ahmedabad ("the Desk").

The Works has fired porcelain since 1987. It turns out about 11,000 tonnes a year and employs 340 people.

1. Period
The arrangement runs from 1 October 2026 and closes on 30 September 2027. Whoever wants to leave sooner writes to the other 45 days ahead.

2. Work
The Desk books lorries from the owners on our freight chart, follows each one to the store, and brings back the papers.

3. Money
We make good to the Desk whatever the lorry owner charges for the trip, at the chart price. For its own trouble the Desk adds seven rupees to every hundred rupees of that freight, and this is its whole earning from us. GST is over and above.
Bills reach us on the 5th of the month. Our accounts office clears a bill within 40 days of the date printed on it.

4. Papers
The stamped lorry receipt must be back with us no later than 72 hours after unloading.

5. Punctuality
Of every hundred lorries, ninety-four are to arrive as planned. We call a lorry late once it is more than 6 hours behind its planned time. For each day it stays late we hold back Rs 1,500 from the Desk's bill, stopping at Rs 12,000 for any one trip.

6. Trouble on the road
Critical (accident, breakdown, lorry missing): the Desk picks up the matter within 1 hour and has the load moving again inside 18 hours.
High (stuck at a check post, wrong papers): the Desk picks it up within 4 working hours.

7. Loading and care
Long-rod insulators travel standing up in their crates and are never laid flat. Nothing else may be stacked on our crates. The driver checks the ropes again after the first 50 km.

8. Insurance
Transit cover of Rs 2 crore is taken by the Works.

9. General
This paper takes the place of our letter of 3 June 2025. If we fall out over something, the two partners sit together first, and only then does anyone go to the court at Morbi.

Signed at Wankaner, 24 September 2026
` },
      { name: R, kind: 'rates', content: `"MADE-UP FIGURES. Lorry freight from Wankaner, rupees for the full trip (not per tonne)",,,,
"For lorries loading 1 Nov 2026 to 31 Mar 2027",,,,
Route,Dhruvtal Roadways,,Kesarvan Lorry Service,Ambakunj Carriers
,9 MT,16 MT,16 MT,16 MT
Wankaner - Nagpur,"38,500","52,000","50,500","53,200"
Wankaner - Jaipur,"31,000","43,800",no quote,"42,900"
Wankaner - Pune,"29,800","41,200","40,400",
` },
      { name: O, kind: 'orders', content: `Pending indents as on 26 Dec 2026 (made-up data),,,,
Indent,Item,Crates,Gross kg,Store
IND-701,Disc insulator 70 kN,28,"14,280",Nagpur
IND-702,Long rod 33 kV,22,"9,350",Nagpur
IND-702,Pin insulator 11 kV,10,"4,150",Nagpur
IND-703,Disc insulator 120 kN,26,"15,100",Nagpur
IND-704,Post insulator 33 kV,16,"7,840",Jaipur
IND-705,Disc insulator 70 kN,27,"13,770",Jaipur
IND-706,Long rod 66 kV,24,"8,900",Jaipur
IND-706,Bushing 11 kV,12,"3,260",Jaipur
IND-707,Pin insulator 11 kV,20,"8,300",Pune
IND-708,Disc insulator 90 kN,29,"15,660",Pune
` },
      { name: D, kind: 'shipments', content: `Dispatch register - made-up entries,,,,,,,
Trip,Indent,Lorry owner,Loading at,Going to,Lorry,Loads on,Due there
WK-311,IND-701,Dhruvtal Roadways,Wankaner,Nagpur,16 MT,29-Dec-2026,01-Jan-2027
WK-312,IND-704,Dhruvtal Roadways,Wankaner,Jaipur,9 MT,30-Dec-2026,01-Jan-2027
WK-313,IND-702,Kesarvan Lorry Service,Wankaner,Nagpur,16 MT,02-Jan-2027,05-Jan-2027
WK-314,IND-707,Dhruvtal Roadways,Wankaner,Pune,9 MT,04-Jan-2027,06-Jan-2027
WK-315,IND-703,Ambakunj Carriers,Wankaner,Nagpur,16 MT,05-Jan-2027,08-Jan-2027
WK-316,IND-705,Kesarvan Lorry Service,Wankaner,Jaipur,16 MT,07-Jan-2027,09-Jan-2027
WK-317,IND-706,Ambakunj Carriers,Wankaner,Jaipur,16 MT,08-Jan-2027,10-Jan-2027
WK-318,IND-708,Kesarvan Lorry Service,Wankaner,Pune,16 MT,11-Jan-2027,13-Jan-2027
` },
      { name: S, kind: 'sites', content: `Place,Town,What it is,Person there (all made up)
Wankaner Works,Wankaner,"Factory, 3 kilns",Hitesh Zalavadia
Nagpur Pole Yard,Nagpur,Open yard,Ruta Kshirsagar
Jaipur Line Stores,Jaipur,Store,Devkaran Bhati
Pune Substation Depot,Pune,Store,Amruta Gholap
` },
      { name: M, kind: 'mail', content: `[made-up mail]
From: Hitesh Zalavadia, dispatch
To: Tarapath Freight Desk
Date: 24 December 2026
Subject: before you start on Monday

Namaste,

The indents and the register are attached. Two things you will not find in them.

Ambakunj's office rang yesterday. For Nagpur on the 16 tonner they are now asking Rs 55,400, not what stands on the chart. I have neither agreed nor refused.

Ruta has taken charge at Nagpur from this month, new to us but with a pole yard behind her.

The Nagpur yard shuts its gate at 16:30, so a lorry has to be inside before that or it stands on the road till morning.

We sent out 212 lorries last quarter, and I would like fewer phone calls about the next 212!

Hitesh
` },
    ],
    key: {
      client: v('Vaghesari Porcelain Insulators Private Limited'),
      terms: {
        ref: v('VPI/TD/2026-14'), startAt: v('2026-10-01'), renewalAt: v('2027-09-30'), noticeDays: v(45), 'charge.pct': v(7), paymentDays: v(40), podH: v(72),
        onTimeTarget: v(0.94), 'late.road': v(6), 'penalty.perDay': v(1500), 'penalty.cap': v(12000), 'ackH.critical': v(1), 'resolveH.critical': v(18),
        'ackH.high': ask('Counted in working hours, and the agreement does not say which hours are worked.'),
      },
      rates: {
        'Dhruvtal Roadways|Wankaner|Nagpur|9 MT|2026-11-01': v(38500),
        'Dhruvtal Roadways|Wankaner|Nagpur|16 MT|2026-11-01': v(52000),
        'Kesarvan Lorry Service|Wankaner|Nagpur|16 MT|2026-11-01': v(50500),
        'Ambakunj Carriers|Wankaner|Nagpur|16 MT|2026-11-01': ask('The chart says 53,200 and the mail says the carrier now asks 55,400; nobody has agreed.'),
        'Dhruvtal Roadways|Wankaner|Jaipur|9 MT|2026-11-01': v(31000),
        'Dhruvtal Roadways|Wankaner|Jaipur|16 MT|2026-11-01': v(43800),
        'Ambakunj Carriers|Wankaner|Jaipur|16 MT|2026-11-01': v(42900),
        'Dhruvtal Roadways|Wankaner|Pune|9 MT|2026-11-01': v(29800),
        'Dhruvtal Roadways|Wankaner|Pune|16 MT|2026-11-01': v(41200),
        'Kesarvan Lorry Service|Wankaner|Pune|16 MT|2026-11-01': v(40400),
      },
      orders: {
        'IND-701': v(14280), 'IND-702': v(13500), 'IND-703': v(15100), 'IND-704': v(7840), 'IND-705': v(13770), 'IND-706': v(12160), 'IND-707': v(8300), 'IND-708': v(15660),
      },
      shipments: {
        'WK-311': v('2027-01-01'), 'WK-312': v('2027-01-01'), 'WK-313': v('2027-01-05'), 'WK-314': v('2027-01-06'), 'WK-315': v('2027-01-08'), 'WK-316': v('2027-01-09'), 'WK-317': v('2027-01-10'), 'WK-318': v('2027-01-13'),
      },
      sites: names('Wankaner Works', 'Nagpur Pole Yard', 'Jaipur Line Stores', 'Pune Substation Depot'),
      handling: { 'never laid flat': v('text'), 'stacked on our crates': v('text'), 'checks the ropes': v('text'), 'shuts its gate at 16:30': v('16:30') },
      billed: {
        'IND-701': bill(52000),
        'IND-702': bill(50500),
        'IND-703': ask('The chart and the mail give two prices for this carrier to Nagpur; someone has to settle which one holds.'),
        'IND-704': bill(31000),
        'IND-705': ask('The carrier on this trip gave no price for Jaipur.'),
        'IND-706': bill(42900),
        'IND-707': bill(29800),
        'IND-708': bill(40400),
      },
      traps: [
        { phrase: '11,000 tonnes a year', file: A, why: 'output of the factory, not a term' },
        { phrase: 'Transit cover of Rs 2 crore', file: A, why: 'insurance, not a penalty limit' },
        { phrase: 'no quote', file: R, why: 'not a price' },
        { phrase: '212 lorries last quarter', file: M, why: 'small talk' },
      ],
    },
    said: {
      client: { file: A, words: 'Vaghesari Porcelain Insulators Private Limited, Wankaner, Gujarat ("the Works") engages Tarapath Freight Desk LLP' },
      'term ref': { file: A, words: 'No. VPI/TD/2026-14' },
      'term startAt': { file: A, words: 'The arrangement runs from 1 October 2026 and closes on 30 September 2027.' },
      'term renewalAt': { file: A, words: 'The arrangement runs from 1 October 2026 and closes on 30 September 2027.' },
      'term noticeDays': { file: A, words: 'Whoever wants to leave sooner writes to the other 45 days ahead.' },
      'term charge.pct': { file: A, words: 'For its own trouble the Desk adds seven rupees to every hundred rupees of that freight, and this is its whole earning from us.' },
      'term paymentDays': { file: A, words: 'Our accounts office clears a bill within 40 days of the date printed on it.' },
      'term podH': { file: A, words: 'The stamped lorry receipt must be back with us no later than 72 hours after unloading.' },
      'term onTimeTarget': { file: A, words: 'Of every hundred lorries, ninety-four are to arrive as planned.' },
      'term late.road': { file: A, words: 'We call a lorry late once it is more than 6 hours behind its planned time.' },
      'term penalty.perDay': { file: A, words: "For each day it stays late we hold back Rs 1,500 from the Desk's bill, stopping at Rs 12,000 for any one trip." },
      'term penalty.cap': { file: A, words: "For each day it stays late we hold back Rs 1,500 from the Desk's bill, stopping at Rs 12,000 for any one trip." },
      'term ackH.critical': { file: A, words: 'the Desk picks up the matter within 1 hour and has the load moving again inside 18 hours.' },
      'term resolveH.critical': { file: A, words: 'the Desk picks up the matter within 1 hour and has the load moving again inside 18 hours.' },
      'term ackH.high': { file: A, words: 'the Desk picks it up within 4 working hours.' },
      'rate Dhruvtal Roadways|Wankaner|Nagpur|9 MT|2026-11-01': { file: R, words: '38,500' },
      'rate Dhruvtal Roadways|Wankaner|Nagpur|16 MT|2026-11-01': { file: R, words: '52,000' },
      'rate Kesarvan Lorry Service|Wankaner|Nagpur|16 MT|2026-11-01': { file: R, words: '50,500' },
      'rate Ambakunj Carriers|Wankaner|Nagpur|16 MT|2026-11-01': { file: R, words: '53,200' },
      'rate Dhruvtal Roadways|Wankaner|Jaipur|9 MT|2026-11-01': { file: R, words: '31,000' },
      'rate Dhruvtal Roadways|Wankaner|Jaipur|16 MT|2026-11-01': { file: R, words: '43,800' },
      'rate Ambakunj Carriers|Wankaner|Jaipur|16 MT|2026-11-01': { file: R, words: '42,900' },
      'rate Dhruvtal Roadways|Wankaner|Pune|9 MT|2026-11-01': { file: R, words: '29,800' },
      'rate Dhruvtal Roadways|Wankaner|Pune|16 MT|2026-11-01': { file: R, words: '41,200' },
      'rate Kesarvan Lorry Service|Wankaner|Pune|16 MT|2026-11-01': { file: R, words: '40,400' },
      'order IND-701': { file: O, words: '14,280' }, 'order IND-702': { file: O, words: '9,350' }, 'order IND-703': { file: O, words: '15,100' }, 'order IND-704': { file: O, words: '7,840' },
      'order IND-705': { file: O, words: '13,770' }, 'order IND-706': { file: O, words: '8,900' }, 'order IND-707': { file: O, words: '8,300' }, 'order IND-708': { file: O, words: '15,660' },
      'shipment WK-311': { file: D, words: '01-Jan-2027' }, 'shipment WK-312': { file: D, words: '01-Jan-2027' }, 'shipment WK-313': { file: D, words: '05-Jan-2027' }, 'shipment WK-314': { file: D, words: '06-Jan-2027' },
      'shipment WK-315': { file: D, words: '08-Jan-2027' }, 'shipment WK-316': { file: D, words: '09-Jan-2027' }, 'shipment WK-317': { file: D, words: '10-Jan-2027' }, 'shipment WK-318': { file: D, words: '13-Jan-2027' },
      'site Wankaner Works': { file: S, words: 'Wankaner Works' }, 'site Nagpur Pole Yard': { file: S, words: 'Nagpur Pole Yard' }, 'site Jaipur Line Stores': { file: S, words: 'Jaipur Line Stores' }, 'site Pune Substation Depot': { file: S, words: 'Pune Substation Depot' },
      'handling never laid flat': { file: A, words: 'Long-rod insulators travel standing up in their crates and are never laid flat.' },
      'handling stacked on our crates': { file: A, words: 'Nothing else may be stacked on our crates.' },
      'handling checks the ropes': { file: A, words: 'The driver checks the ropes again after the first 50 km.' },
      'handling shuts its gate at 16:30': { file: M, words: 'The Nagpur yard shuts its gate at 16:30, so a lorry has to be inside before that or it stands on the road till morning.' },
    },
  };
}

// ───────────────────────── x-2  pump castings, Coimbatore to East Africa (tidy)
function castings(): Pack {
  const A = '01_Sea_freight_agreement.txt', R = '02_Ocean_freight_USD.csv', O = '03_Export_orders.csv', D = '04_Sailing_plan.csv', S = '05_Locations.csv', M = '06_Covering_mail.txt';
  const bill = (freight: number): Billed => ({ state: 'value', freight, ccy: 'USD', pct: 0, fee: 85, feeCcy: 'USD' });
  const from = '2026-11-15', dec = '2026-12-01';
  return {
    id: 'x-2', simulated: true, label: 'Pump castings, Coimbatore to East Africa, by sea',
    files: [
      { name: A, kind: 'contract', content: `THIS IS A MADE-UP DOCUMENT FOR TESTING

SEA FREIGHT SERVICES AGREEMENT
Agreement number: NCP-SEA-026
Customer: Noyyal Crest Pumpcast Private Limited, Coimbatore, Tamil Nadu
Service provider: Anaikatti Cargo Coordination LLP, Coimbatore
All money in this agreement is in US dollars.

We have written this as questions and answers, because our own people asked for that.

When does the agreement begin, and when does it end?
It begins on 15 November 2026. It ends on 14 November 2027, unless both of us sign for longer.

Can one of us stop earlier?
Yes. Sixty days' written notice is enough, and no reason is needed.

What does the customer pay?
The shipping line's freight at cost, exactly as in the ocean freight list. On top of it, USD 85 for every order shipped, whether the order fills one container or several.

When is an invoice due?
30 days after the invoice date.

When does the customer get proof of delivery?
Within 48 hours of the container being handed over, as a scan of the signed delivery order.

When is a sailing counted as late?
When the vessel berths more than 36 hours after the planned arrival.

How many containers have to be on time?
At least 90 per cent, counted over a calendar quarter.

What happens if a container is late?
The service provider credits USD 120 for each late container.

What if something goes badly wrong?
A critical problem is acknowledged within 2 hours and solved within 24 hours. A container left behind at the port is an example.

What cover is there?
The service provider carries liability insurance of USD 500,000.

Signed in Coimbatore on 9 November 2026.
` },
      { name: R, kind: 'rates', content: `Shipping line,Port of loading,Port of discharge,Container,Freight per container (USD),Valid from,Valid until,Remark
Palk Meridian Line,Tuticorin,Mombasa,20GP,1180,2026-11-15,2027-03-31,made-up price
Palk Meridian Line,Tuticorin,Dar es Salaam,20GP,1290,2026-11-15,2027-03-31,made-up price
Palk Meridian Line,Tuticorin,Dar es Salaam,40HC,1960,2026-11-15,2027-03-31,made-up price
Zanj Monsoon Shipping,Cochin,Mombasa,20GP,1240,2026-12-01,2027-02-28,made-up price
Zanj Monsoon Shipping,Cochin,Mombasa,40HC,1875,2026-12-01,2027-02-28,made-up price
Cape Ketu Container Line,Tuticorin,Mombasa,20GP,1135,2026-11-15,2027-03-31,made-up price
Cape Ketu Container Line,Tuticorin,Dar es Salaam,40HC,1890,2026-11-15,2026-12-31,made-up price
` },
      { name: O, kind: 'orders', content: `Order number,Line,Casting,Pieces,Gross weight (kg),Ship to,Note
NC-4101,1,Volute casing 6 inch,310,18600,Mombasa,made-up order
NC-4102,1,Impeller 8 inch,900,11700,Mombasa,
NC-4102,2,Back plate,640,6400,Mombasa,
NC-4103,1,Volute casing 10 inch,420,39900,Mombasa,
NC-4104,1,Bearing housing,1150,20700,Dar es Salaam,
NC-4105,1,Motor stool,980,21560,Dar es Salaam,
NC-4106,1,Impeller 4 inch,2400,9600,Mombasa,
NC-4106,2,Suction cover,1300,11050,Mombasa,
NC-4107,1,Gland housing,2050,16400,Mombasa,
NC-4108,1,Volute casing 4 inch,560,17920,Dar es Salaam,
` },
      { name: D, kind: 'shipments', content: `Shipment,Order number,Shipping line,Port of loading,Port of discharge,Container,Number of containers,Planned departure,Planned arrival,Note
SP-61,NC-4101,Palk Meridian Line,Tuticorin,Mombasa,20GP,1,2026-12-30,2027-01-14,made-up sailing
SP-62,NC-4102,Zanj Monsoon Shipping,Cochin,Mombasa,20GP,1,2027-01-03,2027-01-15,
SP-63,NC-4103,Palk Meridian Line,Tuticorin,Mombasa,20GP,2,2027-01-06,2027-01-21,
SP-64,NC-4104,Palk Meridian Line,Tuticorin,Dar es Salaam,40HC,1,2027-01-06,2027-01-24,
SP-65,NC-4105,Cape Ketu Container Line,Tuticorin,Dar es Salaam,40HC,1,2027-01-09,2027-01-27,
SP-66,NC-4106,Zanj Monsoon Shipping,Cochin,Mombasa,40HC,1,2027-01-10,2027-01-22,
SP-67,NC-4107,Cape Ketu Container Line,Tuticorin,Mombasa,20GP,1,2027-01-12,2027-01-28,
SP-68,NC-4108,Palk Meridian Line,Tuticorin,Dar es Salaam,20GP,1,2027-01-13,2027-01-31,
` },
      { name: S, kind: 'sites', content: `Location name,Type,City,Country,Note
Peelamedu Foundry,Factory,Coimbatore,India,made-up address
Sulur Packing Shed,Export packing,Coimbatore,India,
Mombasa Pump Store,Warehouse,Mombasa,Kenya,
Dar Spares Warehouse,Warehouse,Dar es Salaam,Tanzania,
` },
      { name: M, kind: 'mail', content: `(Made-up mail, sent with files 01 to 05)
From: Yazhini Selvaraj, Exports
To: Anaikatti Cargo Coordination
Date: 23 December 2026
Subject: Our first eight orders

Dear all,

Here are the first eight orders. Everything you need to book them is in the attached files.

Please pass these points to the packers and the drivers:

- The castings are machined and rust quickly. Put two bags of drying agent in every container.
- Pallets are to be strapped to the container floor.
- Check that the weight certificate has gone to the shipping line before the container goes in at the port.
- The Mombasa store receives containers up to 15:00. Anything later is turned away until the next day.

For your interest, we poured 9,200 tonnes last year and hope for 10,000 in the next.

Kind regards,
Yazhini Selvaraj
` },
    ],
    key: {
      client: v('Noyyal Crest Pumpcast Private Limited'),
      terms: {
        ref: v('NCP-SEA-026'), startAt: v('2026-11-15'), renewalAt: v('2027-11-14'), noticeDays: v(60), 'charge.perShipment': v(85), paymentDays: v(30), podH: v(48),
        'late.ocean': v(36), onTimeTarget: v(0.9), 'penalty.perLate': ask('The credit is in US dollars, not rupees.'), 'ackH.critical': v(2), 'resolveH.critical': v(24),
      },
      rates: {
        [`Palk Meridian Line|Tuticorin|Mombasa|20GP|${from}`]: v(1180),
        [`Palk Meridian Line|Tuticorin|Dar es Salaam|20GP|${from}`]: v(1290),
        [`Palk Meridian Line|Tuticorin|Dar es Salaam|40HC|${from}`]: v(1960),
        [`Zanj Monsoon Shipping|Cochin|Mombasa|20GP|${dec}`]: v(1240),
        [`Zanj Monsoon Shipping|Cochin|Mombasa|40HC|${dec}`]: v(1875),
        [`Cape Ketu Container Line|Tuticorin|Mombasa|20GP|${from}`]: v(1135),
        [`Cape Ketu Container Line|Tuticorin|Dar es Salaam|40HC|${from}`]: ask('It runs out on 31 December 2026, and the sailing that uses it leaves on 9 January 2027.'),
      },
      orders: {
        'NC-4101': v(18600), 'NC-4102': v(18100), 'NC-4103': v(39900), 'NC-4104': v(20700), 'NC-4105': v(21560), 'NC-4106': v(20650), 'NC-4107': v(16400), 'NC-4108': v(17920),
      },
      shipments: {
        'SP-61': v('2027-01-14'), 'SP-62': v('2027-01-15'), 'SP-63': v('2027-01-21'), 'SP-64': v('2027-01-24'), 'SP-65': v('2027-01-27'), 'SP-66': v('2027-01-22'), 'SP-67': v('2027-01-28'), 'SP-68': v('2027-01-31'),
      },
      sites: names('Peelamedu Foundry', 'Sulur Packing Shed', 'Mombasa Pump Store', 'Dar Spares Warehouse'),
      handling: { 'two bags of drying agent': v('text'), 'strapped to the container floor': v('text'), 'weight certificate': v('text'), 'up to 15:00': v('15:00') },
      billed: {
        'NC-4101': bill(1180),
        'NC-4102': bill(1240),
        'NC-4103': bill(2360),
        'NC-4104': bill(1960),
        'NC-4105': ask('The price for this line to Dar es Salaam ran out on 31 December 2026, before the sailing on 9 January 2027.'),
        'NC-4106': bill(1875),
        'NC-4107': bill(1135),
        'NC-4108': bill(1290),
      },
      traps: [
        { phrase: 'liability insurance of USD 500,000', file: A, why: 'insurance cover, not a penalty limit' },
        { phrase: 'we poured 9,200 tonnes last year', file: M, why: 'output, not a weight to ship' },
        { phrase: 'Our first eight orders', file: M, why: 'a count, not a term' },
      ],
    },
    said: {
      client: { file: A, words: 'Customer: Noyyal Crest Pumpcast Private Limited, Coimbatore, Tamil Nadu' },
      'term ref': { file: A, words: 'Agreement number: NCP-SEA-026' },
      'term startAt': { file: A, words: 'It begins on 15 November 2026.' },
      'term renewalAt': { file: A, words: 'It ends on 14 November 2027, unless both of us sign for longer.' },
      'term noticeDays': { file: A, words: "Sixty days' written notice is enough, and no reason is needed." },
      'term charge.perShipment': { file: A, words: 'On top of it, USD 85 for every order shipped, whether the order fills one container or several.' },
      'term paymentDays': { file: A, words: 'When is an invoice due? 30 days after the invoice date.' },
      'term podH': { file: A, words: 'Within 48 hours of the container being handed over, as a scan of the signed delivery order.' },
      'term late.ocean': { file: A, words: 'When the vessel berths more than 36 hours after the planned arrival.' },
      'term onTimeTarget': { file: A, words: 'At least 90 per cent, counted over a calendar quarter.' },
      'term penalty.perLate': { file: A, words: 'The service provider credits USD 120 for each late container.' },
      'term ackH.critical': { file: A, words: 'A critical problem is acknowledged within 2 hours and solved within 24 hours.' },
      'term resolveH.critical': { file: A, words: 'A critical problem is acknowledged within 2 hours and solved within 24 hours.' },
      [`rate Palk Meridian Line|Tuticorin|Mombasa|20GP|${from}`]: { file: R, words: '1180' },
      [`rate Palk Meridian Line|Tuticorin|Dar es Salaam|20GP|${from}`]: { file: R, words: '1290' },
      [`rate Palk Meridian Line|Tuticorin|Dar es Salaam|40HC|${from}`]: { file: R, words: '1960' },
      [`rate Zanj Monsoon Shipping|Cochin|Mombasa|20GP|${dec}`]: { file: R, words: '1240' },
      [`rate Zanj Monsoon Shipping|Cochin|Mombasa|40HC|${dec}`]: { file: R, words: '1875' },
      [`rate Cape Ketu Container Line|Tuticorin|Mombasa|20GP|${from}`]: { file: R, words: '1135' },
      [`rate Cape Ketu Container Line|Tuticorin|Dar es Salaam|40HC|${from}`]: { file: R, words: '1890' },
      'order NC-4101': { file: O, words: '18600' }, 'order NC-4102': { file: O, words: '11700' }, 'order NC-4103': { file: O, words: '39900' }, 'order NC-4104': { file: O, words: '20700' },
      'order NC-4105': { file: O, words: '21560' }, 'order NC-4106': { file: O, words: '9600' }, 'order NC-4107': { file: O, words: '16400' }, 'order NC-4108': { file: O, words: '17920' },
      'shipment SP-61': { file: D, words: '2027-01-14' }, 'shipment SP-62': { file: D, words: '2027-01-15' }, 'shipment SP-63': { file: D, words: '2027-01-21' }, 'shipment SP-64': { file: D, words: '2027-01-24' },
      'shipment SP-65': { file: D, words: '2027-01-27' }, 'shipment SP-66': { file: D, words: '2027-01-22' }, 'shipment SP-67': { file: D, words: '2027-01-28' }, 'shipment SP-68': { file: D, words: '2027-01-31' },
      'site Peelamedu Foundry': { file: S, words: 'Peelamedu Foundry' }, 'site Sulur Packing Shed': { file: S, words: 'Sulur Packing Shed' }, 'site Mombasa Pump Store': { file: S, words: 'Mombasa Pump Store' }, 'site Dar Spares Warehouse': { file: S, words: 'Dar Spares Warehouse' },
      'handling two bags of drying agent': { file: M, words: 'Put two bags of drying agent in every container.' },
      'handling strapped to the container floor': { file: M, words: 'Pallets are to be strapped to the container floor.' },
      'handling weight certificate': { file: M, words: 'Check that the weight certificate has gone to the shipping line before the container goes in at the port.' },
      'handling up to 15:00': { file: M, words: 'The Mombasa store receives containers up to 15:00.' },
    },
  };
}

// ───────────────────────── x-3  bicycle tyres, Ludhiana (hard)
function tyres(): Pack {
  const A = 'agency agreement (made up).txt', R = 'bhada list dec.csv', O = 'ORDER BOOK.csv', D = 'gaadi chart.csv', S = 'godown list.csv', M = 'FW trucks - from Harleen.txt', N = 'accounts note.txt';
  const why = 'The agreement gives the agency 5 per cent on top of the truck hire; the mail says a flat Rs 850 a truck instead, not yet on paper.';
  const w = '2026-12-01';
  return {
    id: 'x-3', simulated: true, label: 'Bicycle tyres, Ludhiana, by road',
    files: [
      { name: A, kind: 'contract', content: `AGENCY AGREEMENT FOR TRUCKS, our file SCT-LOG/7/26
(made up, for trial only)

This is between Sutdhara Cycle Tyres Private Limited of Focal Point, Ludhiana, and Kikkar Lane Logistics Agency, also of Ludhiana, who will arrange our trucks.

We make 38,000 tyres a day in two shifts and have been in the trade for 41 years, so we know what a late truck costs.

The agency starts on the first of December 2026. The paper is good for two years, that is till 30 November 2028. If either party is not happy, two months' notice and we part as friends.

About payment. The agency pays the truck owner and shows us his bill, and we return that amount. Over and above the truck hire we give the agency 5% of it for running the show. The agency's bill is paid 45 days after we get it.

For the Kolkata run on a 32 ft truck, Malwa Chakki Transport has promised to hold Rs 76,000 till the end of March.

Trucks should reach on the promised day, 92 times in 100. If one reaches late and the fault is the agency's own, Rs 2,000 is cut for that truck. In a month we will not cut more than Rs 25,000 in all.

The signed bilty copy comes to us in 96 hours from unloading, by WhatsApp also okay.

Our tyres are tied in bundles. Loaders are not to use hooks on them. Rubber and oil are enemies, so no drums, grease or chemicals in the same truck.

Trucks are booked by phone with our dispatch room, second floor. Our old agent was with us for 12 years and retired in October. Nothing from his time carries over into this paper.

For the company: Gurnoor Dhanjal, Director
29.11.2026
` },
      { name: R, kind: 'rates', content: `BHADA LIST (made up nos.),,,,,,
Truck wala,From,To,Gaadi,Bhada Rs,w.e.f.,till
Panjdhar Goods Carrier,Ludhiana,Delhi,19 ft,"14,500/-",01/12/2026,31/03/2027
Malwa Chakki Transport,Ludhiana,Delhi,19 ft,"13,900/-",01/12/2026,31/03/2027
Panjdhar Goods Carrier,Ludhiana,Kanpur,22 ft,"33,800/-",01/12/2026,31/03/2027
Rangla Highway Movers,Ludhiana,Kanpur,,5.10,01/12/2026,31/03/2027
Malwa Chakki Transport,Ludhiana,Patna,22 ft,"51,600/-",01/12/2026,31/03/2027
Malwa Chakki Transport,Ludhiana,Kolkata,32 ft,"78,500/-",01/12/2026,31/03/2027
Rangla Highway Movers,Ludhiana,Kolkata,32 ft,"81,000/-",01/12/2026,31/12/2026
` },
      { name: O, kind: 'orders', content: `Order,Party,Tyre,Bundles,Weight,made up?
1181,Delhi,26 x 1.75,240,4800 kg,yes all
1182,Delhi,28 x 1.5,265,5035 kg,
1183,Kanpur,26 x 1.75,180,36 qtl,
1183,Kanpur,20 x 2.125,150,2550 kg,
1184,Kolkata,28 x 1.5,560,10640 kg,
1185,Kolkata,26 x 1.75,535,107 qtl,
1186,Kanpur,24 x 1.75,310,5.6,
1187,Patna,28 x 1.5,350,6650 kg,
1188,Delhi,16 x 2.125,210,3150 kg,
` },
      { name: D, kind: 'shipments', content: `GAADI CHART made up,,,,,,,,
Trip,Order,Truck wala,From,To,Gaadi,Loading,Reaching,Remark
T-31,1181,Panjdhar Goods Carrier,Ludhiana,Delhi,19 ft,28/12/2026,29/12/2026,
T-32,1182,Malwa Chakki Transport,Ludhiana,Delhi,19 ft,30/12/2026,31/12/2026,
T-33,1183,Panjdhar Goods Carrier,Ludhiana,Kanpur,22 ft,02/01/2027,04/01/2027,
T-34,1184,Malwa Chakki Transport,Ludhiana,Kolkata,32 ft,04/01/2027,09/01/2027,
T-35,1185,Rangla Highway Movers,Ludhiana,Kolkata,32 ft,11/01/2027,16/01/2027,festival rush
T-36,1186,Rangla Highway Movers,Ludhiana,Kanpur,,12/01/2027,14/01/2027,
T-37,1187,Malwa Chakki Transport,Ludhiana,Patna,22 ft,13/01/2027,17/01/2027,
T-38,1188,Panjdhar Goods Carrier,Ludhiana,Delhi,19 ft,18/01/2027,19/01/2027,
` },
      { name: S, kind: 'sites', content: `godown,city,incharge,(made up)
Focal Point Unit 2,Ludhiana,Satwant,
Jhandewalan Cycle Store,Delhi,Parveen,
Kanpur Party Godown,Kanpur,Shivoham,
Patna City Godown,Patna,Rukmini,
Howrah Tyre Shed,Kolkata,Subhankar,
` },
      { name: M, kind: 'mail', content: `Fwd: trucks (made up mail)
From: Harleen Dhanjal, Commercial
To: Kikkar Lane Logistics Agency
19 December 2026

Hello ji,

Good meeting on Thursday. As we said there, leave the five per cent. You will take Rs 850 flat on every truck from the first trip itself. I will get the paper changed when Gurnoor ji is back.

Trip T-37: the Patna party is shut on Sunday, so the truck will reach on 18 January and not the day in the chart.

At Howrah trucks can't enter once the day traffic starts. Be at the shed by 07:30, not after. Drivers should ring Subhankar two hours before reaching.

The new list of truck walas is in the bhada file. Rangla people are new, a cousin of our Kanpur party runs it, so give them a chance and tell me how they do.

Next year we want to touch 45,000 tyres a day, wish us luck.

Harleen
` },
      { name: N, kind: 'annex', content: `ACCOUNTS DEPT, SUTDHARA CYCLE TYRES (made up)
Note to all transport and service parties, 5 December 2026

Bills are taken in on Mondays only. Every party is paid 30 days from receipt of the bill, no exceptions.
Write our order no. on the bill, otherwise it goes back.
For any doubt come to the first floor and ask for Mr Narula. Please do not send people to the factory gate for payment matters.
Our turnover crossed Rs 160 crore this year. Thank you for your support.
` },
    ],
    key: {
      client: v('Sutdhara Cycle Tyres Private Limited'),
      terms: {
        ref: v('SCT-LOG/7/26'), startAt: v('2026-12-01'), renewalAt: v('2028-11-30'), noticeDays: ask('The notice is given in months, not days.'),
        'charge.pct': ask('5 per cent in the agreement, but a later mail says to leave it.'), 'charge.perShipment': ask('Rs 850 a truck stands only in a mail and goes against the agreement.'),
        paymentDays: ask('45 days in the agreement, 30 days in the accounts note.'), onTimeTarget: v(0.92),
        'penalty.perLate': ask("Rs 2,000 is cut only when the fault is the agency's own."), 'penalty.cap': v(25000), podH: v(96),
      },
      rates: {
        [`Panjdhar Goods Carrier|Ludhiana|Delhi|19 ft|${w}`]: v(14500),
        [`Malwa Chakki Transport|Ludhiana|Delhi|19 ft|${w}`]: v(13900),
        [`Panjdhar Goods Carrier|Ludhiana|Kanpur|22 ft|${w}`]: v(33800),
        [`Rangla Highway Movers|Ludhiana|Kanpur|*|${w}`]: ask('5.10 cannot be the price of a truck; the list does not say what it is per.'),
        [`Malwa Chakki Transport|Ludhiana|Patna|22 ft|${w}`]: v(51600),
        [`Malwa Chakki Transport|Ludhiana|Kolkata|32 ft|${w}`]: ask('The list says 78,500 and the agreement says 76,000.'),
        [`Rangla Highway Movers|Ludhiana|Kolkata|32 ft|${w}`]: ask('It runs out on 31 December 2026, and the trip that uses it loads on 11 January 2027.'),
      },
      orders: {
        '1181': v(4800), '1182': v(5035), '1183': v(6150), '1184': v(10640), '1185': v(10700), '1186': ask('The weight 5.6 has no unit.'), '1187': v(6650), '1188': v(3150),
      },
      shipments: {
        'T-31': v('2026-12-29'), 'T-32': v('2026-12-31'), 'T-33': v('2027-01-04'), 'T-34': v('2027-01-09'), 'T-35': v('2027-01-16'), 'T-36': v('2027-01-14'),
        'T-37': ask('The chart says 17 January 2027 and the mail says 18 January.'), 'T-38': v('2027-01-19'),
      },
      sites: names('Focal Point Unit 2', 'Jhandewalan Cycle Store', 'Kanpur Party Godown', 'Patna City Godown', 'Howrah Tyre Shed'),
      handling: { 'not to use hooks': v('text'), 'no drums, grease or chemicals': v('text'), 'by 07:30': v('07:30'), 'ring subhankar': v('text') },
      billed: {
        '1181': ask(why), '1182': ask(why), '1183': ask(why),
        '1184': ask(why + ' The truck hire to Kolkata also stands at two prices.'),
        '1185': ask(why + ' The price for this truck also ran out before the trip.'),
        '1186': ask(why + ' The price for this truck and the weight also have no unit.'),
        '1187': ask(why), '1188': ask(why),
      },
      traps: [
        { phrase: '38,000 tyres a day', file: A, why: 'output, not a term' },
        { phrase: 'in the trade for 41 years', file: A, why: 'age of the business, not a term' },
        { phrase: 'Write our order no. on the bill', file: N, why: 'an accounts matter, not something for the people who load or deliver' },
        { phrase: 'was with us for 12 years', file: A, why: 'history, not the length of the agreement' },
        { phrase: 'Our turnover crossed Rs 160 crore this year', file: N, why: 'turnover, not a limit' },
        { phrase: 'we want to touch 45,000 tyres a day', file: M, why: 'a hope, not a term' },
      ],
    },
    said: {
      client: { file: A, words: 'This is between Sutdhara Cycle Tyres Private Limited of Focal Point, Ludhiana, and Kikkar Lane Logistics Agency' },
      'term ref': { file: A, words: 'our file SCT-LOG/7/26' },
      'term startAt': { file: A, words: 'The agency starts on the first of December 2026.' },
      'term renewalAt': { file: A, words: 'The paper is good for two years, that is till 30 November 2028.' },
      'term noticeDays': { file: A, words: "If either party is not happy, two months' notice and we part as friends." },
      'term charge.pct': { file: A, words: 'Over and above the truck hire we give the agency 5% of it for running the show.' },
      'term charge.perShipment': { file: M, words: 'You will take Rs 850 flat on every truck from the first trip itself.' },
      'term paymentDays': { file: A, words: "The agency's bill is paid 45 days after we get it." },
      'term onTimeTarget': { file: A, words: 'Trucks should reach on the promised day, 92 times in 100.' },
      'term penalty.perLate': { file: A, words: "If one reaches late and the fault is the agency's own, Rs 2,000 is cut for that truck." },
      'term penalty.cap': { file: A, words: 'In a month we will not cut more than Rs 25,000 in all.' },
      'term podH': { file: A, words: 'The signed bilty copy comes to us in 96 hours from unloading, by WhatsApp also okay.' },
      [`rate Panjdhar Goods Carrier|Ludhiana|Delhi|19 ft|${w}`]: { file: R, words: '14,500/-' },
      [`rate Malwa Chakki Transport|Ludhiana|Delhi|19 ft|${w}`]: { file: R, words: '13,900/-' },
      [`rate Panjdhar Goods Carrier|Ludhiana|Kanpur|22 ft|${w}`]: { file: R, words: '33,800/-' },
      [`rate Rangla Highway Movers|Ludhiana|Kanpur|*|${w}`]: { file: R, words: '5.10' },
      [`rate Malwa Chakki Transport|Ludhiana|Patna|22 ft|${w}`]: { file: R, words: '51,600/-' },
      [`rate Malwa Chakki Transport|Ludhiana|Kolkata|32 ft|${w}`]: { file: R, words: '78,500/-' },
      [`rate Rangla Highway Movers|Ludhiana|Kolkata|32 ft|${w}`]: { file: R, words: '81,000/-' },
      'order 1181': { file: O, words: '4800 kg' }, 'order 1182': { file: O, words: '5035 kg' }, 'order 1183': { file: O, words: '36 qtl' }, 'order 1184': { file: O, words: '10640 kg' },
      'order 1185': { file: O, words: '107 qtl' }, 'order 1186': { file: O, words: '5.6' }, 'order 1187': { file: O, words: '6650 kg' }, 'order 1188': { file: O, words: '3150 kg' },
      'shipment T-31': { file: D, words: '29/12/2026' }, 'shipment T-32': { file: D, words: '31/12/2026' }, 'shipment T-33': { file: D, words: '04/01/2027' }, 'shipment T-34': { file: D, words: '09/01/2027' },
      'shipment T-35': { file: D, words: '16/01/2027' }, 'shipment T-36': { file: D, words: '14/01/2027' }, 'shipment T-37': { file: D, words: '17/01/2027' }, 'shipment T-38': { file: D, words: '19/01/2027' },
      'site Focal Point Unit 2': { file: S, words: 'Focal Point Unit 2' }, 'site Jhandewalan Cycle Store': { file: S, words: 'Jhandewalan Cycle Store' }, 'site Kanpur Party Godown': { file: S, words: 'Kanpur Party Godown' },
      'site Patna City Godown': { file: S, words: 'Patna City Godown' }, 'site Howrah Tyre Shed': { file: S, words: 'Howrah Tyre Shed' },
      'handling not to use hooks': { file: A, words: 'Loaders are not to use hooks on them.' },
      'handling no drums, grease or chemicals': { file: A, words: 'Rubber and oil are enemies, so no drums, grease or chemicals in the same truck.' },
      'handling by 07:30': { file: M, words: 'Be at the shed by 07:30, not after.' },
      'handling ring subhankar': { file: M, words: 'Drivers should ring Subhankar two hours before reaching.' },
    },
  };
}

// ───────────────────────── x-4  flower bulbs, Rotterdam (ordinary)
function bulbs(): Pack {
  const A = 'KBI planning contract.txt', R = 'Haulier prices 7 Dec 2026 - 30 Apr 2027.csv', O = 'Orders January.csv', D = 'Truck planning.csv', S = 'Addresses.csv', M = 'Mail Femke 22-12.txt';
  const bill = (freight: number): Billed => ({ state: 'value', freight, ccy: 'EUR', pct: 4.5, fee: 22.5, feeCcy: 'EUR' });
  const f = '2026-12-07';
  return {
    id: 'x-4', simulated: true, label: 'Flower bulbs, Rotterdam, by truck in Europe',
    files: [
      { name: A, kind: 'contract', content: `Fictional contract. All names and figures are made up.

CONTRACT FOR TRANSPORT PLANNING
Our reference KBI-2026/31

The undersigned:
Kievitsoog Bulb Import B.V., Rotterdam, hereafter "KBI", and
Drie Sluizen Transport Planning B.V., Dordrecht, hereafter "the planner",
have agreed the following.

Art. 1 Duration
This contract takes effect on 1 December 2026 and expires on 30 November 2027. Either party may cancel in writing, with 30 days between the letter and the last day.

Art. 2 The work
The planner books hauliers for tulip, hyacinth and lily bulbs from our cold store in Rotterdam to buyers abroad. In 2025 we moved 61 million bulbs.

Art. 3 What we pay the planner
For each order the planner's invoice shows three lines:
  a) the haulier's price, unchanged;
  b) a planning share, being 4.5% of line a;
  c) an administration amount of EUR 22.50.
VAT is added where it applies. The haulier's price comes from the price list that KBI makes for each season. The list is valid for the dates in its file name.
Invoices are sent on Fridays. KBI then has 21 days to pay.

Art. 4 Quality of service
The signed CMR is in our mailbox within 24 hours after unloading. Over a season, 95% of the trucks arrive on time. A truck that arrives up to 3 hours after the planned time is still on time; after that it is late.
For a late truck the planner gives back 10% of the haulier's price.

Art. 5 Problems
Critical means that the cooling has failed or the truck stands still. The planner then calls us within 1 hour, and a solution is in place within 8 hours.

Art. 6 The goods
Bulbs are alive. The trailer is kept between 9 and 15 degrees the whole way. Fruit and vegetables may never share the trailer, because the gas they give off spoils the flower inside the bulb. The ventilation flaps stay open during the trip.

Art. 7 Other
KBI was founded in 1964 and has 27 employees. The planner is insured for EUR 1,000,000 per event. Our season runs from September to May; in summer the office closes for three weeks. Dutch law applies, and the court in Rotterdam decides if we cannot work it out together.

Rotterdam, 20 November 2026
` },
      { name: R, kind: 'rates', content: `Made-up haulier prices,,,,
From,To,Veldhoek Cargo (EUR per kg),Oosterkaag Trucking (EUR per kg),Lindepad Transport (EUR per kg)
Rotterdam,Lyon,"0,098","0,104","0,095"
Rotterdam,Milan,"0,126",,"0,121"
Rotterdam,Poznan,"0,088","0,085","0,092"
` },
      { name: O, kind: 'orders', content: `order,product,crates,gross kg,buyer in,
KB-2201,tulip mixed,680,13600,Lyon,made-up orders
KB-2202,hyacinth blue,410,9000,Milan,
KB-2202,tulip red,240,4800,Milan,
KB-2203,lily white,730,16000,Poznan,
KB-2204,tulip yellow,660,13200,Poznan,
KB-2205,hyacinth pink,500,11000,Lyon,
KB-2206,tulip mixed,300,6000,Milan,
KB-2206,lily pink,250,5500,Milan,
KB-2207,tulip white,590,11800,Lyon,
KB-2208,lily orange,680,15000,Poznan,
` },
      { name: D, kind: 'shipments', content: `made-up planning,,,,,,,
trip,for order,haulier,load at,unload at,load date,planned arrival,status
R-901,KB-2201,Veldhoek Cargo,Waalhaven Cold Store,Lyon Bulb Hall,4 Jan 2027,6 Jan 2027,booked
R-902,KB-2202,Lindepad Transport,Waalhaven Cold Store,Milan Flower Market,5 Jan 2027,8 Jan 2027,booked
R-903,KB-2203,Oosterkaag Trucking,Waalhaven Cold Store,Poznan Greenhouse,6 Jan 2027,8 Jan 2027,booked
R-904,KB-2204,Veldhoek Cargo,Waalhaven Cold Store,Poznan Greenhouse,11 Jan 2027,13 Jan 2027,booked
R-905,KB-2205,Lindepad Transport,Waalhaven Cold Store,Lyon Bulb Hall,12 Jan 2027,14 Jan 2027,booked
R-906,KB-2206,Veldhoek Cargo,Waalhaven Cold Store,Milan Flower Market,13 Jan 2027,15 Jan 2027,booked
R-907,KB-2207,Oosterkaag Trucking,Waalhaven Cold Store,Lyon Bulb Hall,14 Jan 2027,18 Jan 2027,cancelled
R-908,KB-2208,Veldhoek Cargo,Waalhaven Cold Store,Poznan Greenhouse,19 Jan 2027,21 Jan 2027,to book
` },
      { name: S, kind: 'sites', content: `Name,City,Country,Remarks (made up)
Waalhaven Cold Store,Rotterdam,Netherlands,own store; 6 docks
Lyon Bulb Hall,Lyon,France,ring at the side gate
Milan Flower Market,Milan,Italy,
Poznan Greenhouse,Poznan,Poland,no truck over 4 m high
` },
      { name: M, kind: 'mail', content: `Made-up e-mail
From: Femke Wielemaker (KBI)
To: planning desk, Drie Sluizen
Sent: Tuesday 22 December 2026
Subject: January + a change

Hi,

The January files are attached. After I made the order list the buyer in Poznan phoned: KB-2204 has to become 15600 kg instead of what the list says. He still has to confirm that on paper, so I left the list alone.

The market in Milan stops unloading at 11:00, so make sure our trucks are there before then.

The hauliers are the same three as last season, so nobody has to be introduced. Only the Lyon hall is new for us; it took over from the old shed by the river.

I am off from 24 December to 3 January. Joost has my phone, and he answers about 80% of the time ;-)

Bye,
Femke
` },
    ],
    key: {
      client: v('Kievitsoog Bulb Import B.V.'),
      terms: {
        ref: v('KBI-2026/31'), startAt: v('2026-12-01'), renewalAt: v('2027-11-30'), noticeDays: v(30), 'charge.pct': v(4.5), 'charge.perShipment': v(22.5), paymentDays: v(21),
        podH: v(24), onTimeTarget: v(0.95), 'late.road': v(3), 'penalty.perLate': ask("It is 10 per cent of the haulier's price, not an amount in rupees."), 'ackH.critical': v(1), 'resolveH.critical': v(8),
      },
      rates: {
        [`Veldhoek Cargo|Rotterdam|Lyon|*|${f}`]: v(0.098),
        [`Oosterkaag Trucking|Rotterdam|Lyon|*|${f}`]: v(0.104),
        [`Lindepad Transport|Rotterdam|Lyon|*|${f}`]: v(0.095),
        [`Veldhoek Cargo|Rotterdam|Milan|*|${f}`]: v(0.126),
        [`Lindepad Transport|Rotterdam|Milan|*|${f}`]: v(0.121),
        [`Veldhoek Cargo|Rotterdam|Poznan|*|${f}`]: v(0.088),
        [`Oosterkaag Trucking|Rotterdam|Poznan|*|${f}`]: v(0.085),
        [`Lindepad Transport|Rotterdam|Poznan|*|${f}`]: v(0.092),
      },
      orders: {
        'KB-2201': v(13600), 'KB-2202': v(13800), 'KB-2203': v(16000), 'KB-2204': ask('The order list says 13,200 kg and the mail says 15,600 kg, still to be confirmed.'),
        'KB-2205': v(11000), 'KB-2206': v(11500), 'KB-2207': v(11800), 'KB-2208': v(15000),
      },
      shipments: {
        'R-901': v('2027-01-06'), 'R-902': v('2027-01-08'), 'R-903': v('2027-01-08'), 'R-904': v('2027-01-13'), 'R-905': v('2027-01-14'), 'R-906': v('2027-01-15'), 'R-907': v('2027-01-18'), 'R-908': v('2027-01-21'),
      },
      sites: names('Waalhaven Cold Store', 'Lyon Bulb Hall', 'Milan Flower Market', 'Poznan Greenhouse'),
      handling: {
        'between 9 and 15 degrees': v('text'), 'fruit and vegetables': v('text'), 'ventilation flaps': v('text'), 'stops unloading at 11:00': v('11:00'), 'ring at the side gate': v('text'), 'no truck over 4 m high': v('text'),
      },
      billed: {
        'KB-2201': bill(1332.8), // 13,600 × 0.098
        'KB-2202': bill(1669.8), // 13,800 × 0.121
        'KB-2203': bill(1360), // 16,000 × 0.085
        'KB-2204': ask('The price is per kg and the weight is open: 13,200 kg in the list, 15,600 kg in the mail.'),
        'KB-2205': bill(1045), // 11,000 × 0.095
        'KB-2206': bill(1449), // 11,500 × 0.126
        'KB-2207': ask('The trip is marked cancelled, so a person has to say whether anything is billed.'),
        'KB-2208': bill(1320), // 15,000 × 0.088
      },
      traps: [
        { phrase: 'we moved 61 million bulbs', file: A, why: 'volume of trade, not a term' },
        { phrase: 'insured for EUR 1,000,000 per event', file: A, why: 'insurance, not a penalty limit' },
        { phrase: 'the office closes for three weeks', file: A, why: 'summer closing, not a notice or payment term' },
        { phrase: 'has 27 employees', file: A, why: 'headcount, not a term' },
        { phrase: 'he answers about 80% of the time', file: M, why: 'a joke, not a target' },
      ],
    },
    said: {
      client: { file: A, words: 'Kievitsoog Bulb Import B.V., Rotterdam, hereafter "KBI"' },
      'term ref': { file: A, words: 'Our reference KBI-2026/31' },
      'term startAt': { file: A, words: 'This contract takes effect on 1 December 2026 and expires on 30 November 2027.' },
      'term renewalAt': { file: A, words: 'This contract takes effect on 1 December 2026 and expires on 30 November 2027.' },
      'term noticeDays': { file: A, words: 'Either party may cancel in writing, with 30 days between the letter and the last day.' },
      'term charge.pct': { file: A, words: 'b) a planning share, being 4.5% of line a;' },
      'term charge.perShipment': { file: A, words: 'c) an administration amount of EUR 22.50.' },
      'term paymentDays': { file: A, words: 'Invoices are sent on Fridays. KBI then has 21 days to pay.' },
      'term podH': { file: A, words: 'The signed CMR is in our mailbox within 24 hours after unloading.' },
      'term onTimeTarget': { file: A, words: 'Over a season, 95% of the trucks arrive on time.' },
      'term late.road': { file: A, words: 'A truck that arrives up to 3 hours after the planned time is still on time; after that it is late.' },
      'term penalty.perLate': { file: A, words: "For a late truck the planner gives back 10% of the haulier's price." },
      'term ackH.critical': { file: A, words: 'The planner then calls us within 1 hour, and a solution is in place within 8 hours.' },
      'term resolveH.critical': { file: A, words: 'The planner then calls us within 1 hour, and a solution is in place within 8 hours.' },
      [`rate Veldhoek Cargo|Rotterdam|Lyon|*|${f}`]: { file: R, words: '0,098' },
      [`rate Oosterkaag Trucking|Rotterdam|Lyon|*|${f}`]: { file: R, words: '0,104' },
      [`rate Lindepad Transport|Rotterdam|Lyon|*|${f}`]: { file: R, words: '0,095' },
      [`rate Veldhoek Cargo|Rotterdam|Milan|*|${f}`]: { file: R, words: '0,126' },
      [`rate Lindepad Transport|Rotterdam|Milan|*|${f}`]: { file: R, words: '0,121' },
      [`rate Veldhoek Cargo|Rotterdam|Poznan|*|${f}`]: { file: R, words: '0,088' },
      [`rate Oosterkaag Trucking|Rotterdam|Poznan|*|${f}`]: { file: R, words: '0,085' },
      [`rate Lindepad Transport|Rotterdam|Poznan|*|${f}`]: { file: R, words: '0,092' },
      'order KB-2201': { file: O, words: '13600' }, 'order KB-2202': { file: O, words: '9000' }, 'order KB-2203': { file: O, words: '16000' }, 'order KB-2204': { file: O, words: '13200' },
      'order KB-2205': { file: O, words: '11000' }, 'order KB-2206': { file: O, words: '6000' }, 'order KB-2207': { file: O, words: '11800' }, 'order KB-2208': { file: O, words: '15000' },
      'shipment R-901': { file: D, words: '6 Jan 2027' }, 'shipment R-902': { file: D, words: '8 Jan 2027' }, 'shipment R-903': { file: D, words: '8 Jan 2027' }, 'shipment R-904': { file: D, words: '13 Jan 2027' },
      'shipment R-905': { file: D, words: '14 Jan 2027' }, 'shipment R-906': { file: D, words: '15 Jan 2027' }, 'shipment R-907': { file: D, words: '18 Jan 2027' }, 'shipment R-908': { file: D, words: '21 Jan 2027' },
      'site Waalhaven Cold Store': { file: S, words: 'Waalhaven Cold Store' }, 'site Lyon Bulb Hall': { file: S, words: 'Lyon Bulb Hall' }, 'site Milan Flower Market': { file: S, words: 'Milan Flower Market' }, 'site Poznan Greenhouse': { file: S, words: 'Poznan Greenhouse' },
      'handling between 9 and 15 degrees': { file: A, words: 'The trailer is kept between 9 and 15 degrees the whole way.' },
      'handling fruit and vegetables': { file: A, words: 'Fruit and vegetables may never share the trailer' },
      'handling ventilation flaps': { file: A, words: 'The ventilation flaps stay open during the trip.' },
      'handling stops unloading at 11:00': { file: M, words: 'The market in Milan stops unloading at 11:00, so make sure our trucks are there before then.' },
      'handling ring at the side gate': { file: S, words: 'ring at the side gate' },
      'handling no truck over 4 m high': { file: S, words: 'no truck over 4 m high' },
    },
  };
}

export function livePacks1(): Pack[] {
  return [insulators(), castings(), tyres(), bulbs()];
}
