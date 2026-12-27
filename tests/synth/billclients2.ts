// Four made-up client packs with orders to bill, and their answer keys (#1476): the first four the crew billed unseen.
// Every company, person, price, reference and date is invented. What the first, unseen run gave is in docs/SETUP_CREW.md; the
// crew was mended on them afterwards, so from here on they are a floor that must not be lost, not a measure. `billed` says
// for each order what the client's bill must be made of, or why a person has to decide first.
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
  traps: { phrase: string; file: string; why: string }[];
  billed: Record<string, Billed>;
}
export type Pack = {
  id: string; simulated: true; label: string; files: PackFile[]; key: Key;
  said: Record<string, { file: string; words: string }>;
};

const v = (value: string | number): Answer => ({ state: 'value', value });
const ask = (reason: string): Answer => ({ state: 'ask', reason });
/** [key, answer, file, words]: one entry of the key and where it stands */
type Row = [string, Answer, string, string];
const part = (rows: Row[]) => Object.fromEntries(rows.map(([k, a]) => [k, a]));
const words = (prefix: string, rows: Row[]) => Object.fromEntries(rows.map(([k, , file, w]) => [prefix + k, { file, words: w }]));

function pack(p: {
  id: string; label: string; files: PackFile[]; client: [Answer, string, string];
  terms: Row[]; rates: Row[]; orders: Row[]; shipments: Row[]; sites: Row[]; handling: Row[];
  traps: Key['traps']; billed: Record<string, Billed>;
}): Pack {
  return {
    id: p.id, simulated: true, label: p.label, files: p.files,
    key: {
      client: p.client[0], terms: part(p.terms), rates: part(p.rates), orders: part(p.orders), shipments: part(p.shipments),
      sites: part(p.sites), handling: part(p.handling), traps: p.traps, billed: p.billed,
    },
    said: {
      client: { file: p.client[1], words: p.client[2] },
      ...words('term ', p.terms), ...words('rate ', p.rates), ...words('order ', p.orders),
      ...words('shipment ', p.shipments), ...words('site ', p.sites), ...words('handling ', p.handling),
    },
  };
}

/* ------------------------------------------------------------------ 1. Bicycles, Ludhiana (tidy) */

function cycles(): Pack {
  const A = '01 Coordination agreement.txt', L = '02 Loading rules.txt', R = '03 Haulier prices Jan-Mar 2027.csv';
  const S = '04 Works and depots.csv', O = '05 Order book January.csv', T = '06 Trip register.csv', M = '07 Mail 23 December.txt';
  const inr = (freight: number): Billed => ({ state: 'value', freight, ccy: 'INR', pct: 7, fee: 0, feeCcy: 'INR' });
  const rate = (carrier: string, to: string, amount: number): Row => [`${carrier}|Ludhiana|${to}|32 ft SXL|2027-01-01`, v(amount), R, String(amount)];
  const order = (no: string, kg: number, cell = String(kg)): Row => [no, v(kg), O, cell];
  const trip = (no: string, iso: string, cell: string): Row => [no, v(iso), T, cell];
  return pack({
    id: 'u-cycles', label: 'Bicycle maker, Ludhiana (tidy)',
    files: [
      { name: A, kind: 'contract', content: `COORDINATION AGREEMENT
Number SCPL/LOG/26-17
(A MADE UP paper for practice. The parties, sums and people in it do not exist.)

Between Saptarang Cycles Private Limited, having its registered office at Focal Point, Ludhiana, Punjab ("the Company"), and Palashvan Freight Desk LLP, New Delhi ("the Coordinator").

1. Background
The Company has built bicycles since 1988. Its works turns out about 4,10,000 cycles a year and sells them through five depots.

2. Period
This agreement takes effect on 1 January 2027 and runs until 31 December 2028. Either party may bring it to an end sooner by giving the other ninety days' notice in writing.

3. What the Company pays
The Coordinator engages the hauliers. Each trip is charged to the Company at the haulier's price for that trip, as it stands in the current price sheet, increased by seven per cent for the Coordinator's work. GST is added as the law requires. There is no other charge.

4. Invoices
The Coordinator sends one invoice at the close of each month. The Company settles it within 45 days of the invoice date.

5. Proof of delivery
A scan of the delivery challan, signed and stamped by the depot, reaches the Company's despatch office no later than 48 hours after the truck has been unloaded.

6. Punctuality
Of every hundred trips in a quarter, at least ninety-five are to arrive as planned. A truck is treated as late once it is more than 6 hours behind its planned arrival.

7. Deductions
For each trip that arrives late the Company may deduct Rs 2,000 from the invoice. Deductions in any one quarter shall not go beyond Rs 60,000.

8. Insurance
The Company keeps its own transit policy, with cover of Rs 2,50,00,000, and the Coordinator need not take out another.

9. Disputes
The courts at Ludhiana have jurisdiction.

Signed for the Company: Harleen Sodhi, Director
Signed for the Coordinator: Tushar Vaidyan, Partner
` },
      { name: L, kind: 'annex', content: `Annex to agreement SCPL/LOG/26-17
LOADING RULES FOR CYCLES IN CARTONS (made up, for practice)

Who this is for: the loaders at the works, the drivers, and the men who unload at the depots.

- Cartons travel standing on their long edge and are never laid flat.
- Stack them no more than two high; the rims buckle under a third.
- Fill any gap at the tail of the truck with the empty cartons kept by the dock, so that the load cannot shift.
- The Kolkata depot takes trucks in until 16:30. One that arrives later stands outside until morning.

For information: drivers may use the works canteen, which serves lunch from 12:30 to 14:00. A finished cycle weighs between 14 and 19 kg in its carton.
` },
      { name: R, kind: 'rates', content: `Haulier prices (MADE UP figures),,,,
Truck:,32 ft SXL,,,
Good for trips loaded from,1 January 2027,to,31 March 2027,
Rupees per trip. GST extra.,,,,
,,,,
From,To,Dhruvtaar Roadlines,Kesarwan Goods Carriers,Panchnadi Transport
Ludhiana,Jaipur,31500,30800,33000
Ludhiana,Kanpur,42000,43500,41200
Ludhiana,Indore,58500,no quote,57900
Ludhiana,Patna,71000,69400,72500
Ludhiana,Kolkata,88000,90500,no quote
` },
      { name: S, kind: 'sites', content: `Site,Type,Address,Contact (all made up)
Focal Point Works,Factory,"Phase VII, Focal Point, Ludhiana, Punjab",Gurnoor Bhamra
Jaipur Depot,Depot,"Road No. 14, VKI Area, Jaipur, Rajasthan",Lokesh Dadhwal
Kanpur Depot,Depot,"Panki Site 3, Kanpur, Uttar Pradesh",Shazia Naqvi
Indore Depot,Depot,"Sector F, Sanwer Road, Indore, Madhya Pradesh",Pranay Kothwal
Patna Depot,Depot,"Transport Nagar, Patna, Bihar",Ragini Sahay
Kolkata Depot,Depot,"Jalan Complex, Domjur, near Kolkata, West Bengal",Anirban Dhar
` },
      { name: O, kind: 'orders', content: `Order book - January 2027 (made up),,,,,
Order No,Depot,Model,Cartons,Gross weight (kg),Wanted by
SC-2701,Jaipur Depot,Roadster 26 in,310,5270,08 Jan 2027
SC-2702,Kanpur Depot,Junior 20 in,360,5040,09 Jan 2027
SC-2703,Indore Depot,Roadster 26 in,330,5610,11 Jan 2027
SC-2704,Patna Depot,Junior 16 in,155,2170,13 Jan 2027
SC-2704,Patna Depot,Ladies 24 in,140,2240,13 Jan 2027
SC-2705,Kolkata Depot,Roadster 26 in,360,6120,16 Jan 2027
SC-2706,Jaipur Depot,Ladies 24 in,290,4640,16 Jan 2027
SC-2707,Kanpur Depot,Roadster 26 in,305,5185,18 Jan 2027
SC-2708,Indore Depot,Geared 27.5 in,310,5890,22 Jan 2027
SC-2709,Patna Depot,Junior 20 in,355,4970,25 Jan 2027
SC-2710,Kolkata Depot,Geared 27.5 in,330,6270,27 Jan 2027
` },
      { name: T, kind: 'shipments', content: `Trip register - one truck per order (made up),,,,,,,
Trip,Order No,Haulier,From,To,Loading on,Planned arrival,Status
SCT-101,SC-2701,Dhruvtaar Roadlines,Ludhiana,Jaipur,05 Jan 2027,06 Jan 2027,Planned
SCT-102,SC-2702,Panchnadi Transport,Ludhiana,Kanpur,05 Jan 2027,07 Jan 2027,Planned
SCT-103,SC-2703,Kesarwan Goods Carriers,Ludhiana,Indore,07 Jan 2027,09 Jan 2027,Planned
SCT-104,SC-2704,Kesarwan Goods Carriers,Ludhiana,Patna,08 Jan 2027,11 Jan 2027,Planned
SCT-105,SC-2705,Dhruvtaar Roadlines,Ludhiana,Kolkata,11 Jan 2027,14 Jan 2027,Planned
SCT-106,SC-2706,Kesarwan Goods Carriers,Ludhiana,Jaipur,13 Jan 2027,14 Jan 2027,Planned
SCT-107,SC-2707,Dhruvtaar Roadlines,Ludhiana,Kanpur,14 Jan 2027,16 Jan 2027,Planned
SCT-108,SC-2708,Panchnadi Transport,Ludhiana,Indore,18 Jan 2027,20 Jan 2027,Planned
SCT-109,SC-2709,Dhruvtaar Roadlines,Ludhiana,Patna,19 Jan 2027,22 Jan 2027,Planned
SCT-110,SC-2710,Kesarwan Goods Carriers,Ludhiana,Kolkata,20 Jan 2027,23 Jan 2027,Planned
` },
      { name: M, kind: 'mail', content: `From: Harleen Sodhi, Saptarang Cycles
To: Tushar Vaidyan, Palashvan Freight Desk
Date: 23 December 2026
Subject: papers for the January start (made up mail)

Dear Tushar,

The signed agreement and our five sheets are with this mail. Everything for January is in the order book and the trip register.

One loose end. Kesarwan have been given the Indore truck for SC-2703 but have not told us their figure for that road yet, which is why the sheet shows none. In 2025 we paid somebody about Rs 55,000 for it, but that was another haulier and another year. We are chasing them.

Wishing you a good new year,
Harleen
` },
    ],
    client: [v('Saptarang Cycles Private Limited'), A, 'Between Saptarang Cycles Private Limited'],
    terms: [
      ['ref', v('SCPL/LOG/26-17'), A, 'Number SCPL/LOG/26-17'],
      ['startAt', v('2027-01-01'), A, 'This agreement takes effect on 1 January 2027 and runs until 31 December 2028.'],
      ['renewalAt', v('2028-12-31'), A, 'This agreement takes effect on 1 January 2027 and runs until 31 December 2028.'],
      ['noticeDays', v(90), A, "Either party may bring it to an end sooner by giving the other ninety days' notice in writing."],
      ['paymentDays', v(45), A, 'The Company settles it within 45 days of the invoice date.'],
      ['podH', v(48), A, "A scan of the delivery challan, signed and stamped by the depot, reaches the Company's despatch office no later than 48 hours after the truck has been unloaded."],
      ['onTimeTarget', v(0.95), A, 'Of every hundred trips in a quarter, at least ninety-five are to arrive as planned.'],
      ['late.road', v(6), A, 'A truck is treated as late once it is more than 6 hours behind its planned arrival.'],
      ['penalty.perLate', v(2000), A, 'For each trip that arrives late the Company may deduct Rs 2,000 from the invoice.'],
      ['penalty.cap', v(60000), A, 'Deductions in any one quarter shall not go beyond Rs 60,000.'],
      ['charge.pct', v(7), A, "Each trip is charged to the Company at the haulier's price for that trip, as it stands in the current price sheet, increased by seven per cent for the Coordinator's work."],
    ],
    rates: [
      rate('Dhruvtaar Roadlines', 'Jaipur', 31500), rate('Kesarwan Goods Carriers', 'Jaipur', 30800), rate('Panchnadi Transport', 'Jaipur', 33000),
      rate('Dhruvtaar Roadlines', 'Kanpur', 42000), rate('Kesarwan Goods Carriers', 'Kanpur', 43500), rate('Panchnadi Transport', 'Kanpur', 41200),
      rate('Dhruvtaar Roadlines', 'Indore', 58500), rate('Panchnadi Transport', 'Indore', 57900),
      rate('Dhruvtaar Roadlines', 'Patna', 71000), rate('Kesarwan Goods Carriers', 'Patna', 69400), rate('Panchnadi Transport', 'Patna', 72500),
      rate('Dhruvtaar Roadlines', 'Kolkata', 88000), rate('Kesarwan Goods Carriers', 'Kolkata', 90500),
    ],
    orders: [
      order('SC-2701', 5270), order('SC-2702', 5040), order('SC-2703', 5610), order('SC-2704', 4410, '2170'), order('SC-2705', 6120),
      order('SC-2706', 4640), order('SC-2707', 5185), order('SC-2708', 5890), order('SC-2709', 4970), order('SC-2710', 6270),
    ],
    shipments: [
      trip('SCT-101', '2027-01-06', '06 Jan 2027'), trip('SCT-102', '2027-01-07', '07 Jan 2027'), trip('SCT-103', '2027-01-09', '09 Jan 2027'),
      trip('SCT-104', '2027-01-11', '11 Jan 2027'), trip('SCT-105', '2027-01-14', '14 Jan 2027'), trip('SCT-106', '2027-01-14', '14 Jan 2027'),
      trip('SCT-107', '2027-01-16', '16 Jan 2027'), trip('SCT-108', '2027-01-20', '20 Jan 2027'), trip('SCT-109', '2027-01-22', '22 Jan 2027'),
      trip('SCT-110', '2027-01-23', '23 Jan 2027'),
    ],
    sites: ['Focal Point Works', 'Jaipur Depot', 'Kanpur Depot', 'Indore Depot', 'Patna Depot', 'Kolkata Depot'].map((s): Row => [s, v(s), S, s]),
    handling: [
      ['never laid flat', v('text'), L, 'Cartons travel standing on their long edge and are never laid flat.'],
      ['no more than two high', v('text'), L, 'Stack them no more than two high; the rims buckle under a third.'],
      ['fill any gap at the tail', v('text'), L, 'Fill any gap at the tail of the truck with the empty cartons kept by the dock, so that the load cannot shift.'],
      ['takes trucks in until 16:30', v('16:30'), L, 'The Kolkata depot takes trucks in until 16:30.'],
    ],
    traps: [
      { phrase: 'Rs 2,50,00,000', file: A, why: 'insurance cover, not a penalty cap' },
      { phrase: 'about 4,10,000 cycles a year', file: A, why: 'output, not a term' },
      { phrase: 'lunch from 12:30 to 14:00', file: L, why: 'canteen hours, not a delivery time' },
      { phrase: 'about Rs 55,000', file: M, why: "another haulier's price from 2025, not a rate" },
      { phrase: 'no quote', file: R, why: 'the carrier gave no price for this lane' },
      { phrase: 'Palashvan Freight Desk LLP', file: A, why: 'the coordinator, not the client' },
    ],
    billed: {
      'SC-2701': inr(31500), 'SC-2702': inr(41200),
      'SC-2703': { state: 'ask', reason: 'Kesarwan Goods Carriers gave no price for Ludhiana to Indore; get their figure first.' },
      'SC-2704': inr(69400), 'SC-2705': inr(88000), 'SC-2706': inr(30800), 'SC-2707': inr(42000),
      'SC-2708': inr(57900), 'SC-2709': inr(71000), 'SC-2710': inr(90500),
    },
  });
}

/* ------------------------------------------------------------------ 2. Knitwear, Tiruppur (ordinary) */

function knits(): Pack {
  const A = 'How we will work with the desk - signed.txt', R = 'transporter rates per kg.csv', S = 'units and godowns.csv';
  const O = 'dispatch orders jan-feb.csv', T = 'desk tracker.csv', M1 = 'mail - packing floor 24 Dec.txt', M2 = 'mail - Bhiwandi 26 Dec.txt';
  const inr = (freight: number): Billed => ({ state: 'value', freight, ccy: 'INR', pct: 0, fee: 450, feeCcy: 'INR' });
  const trip = (no: string, iso: string, cell: string): Row => [no, v(iso), T, cell];
  return pack({
    id: 'u-knits', label: 'Knitwear maker, Tiruppur (ordinary)',
    files: [
      { name: A, kind: 'contract', content: `HOW WE WILL WORK WITH THE DESK
Paper no. NKW-DESK-03. Questions and answers, signed by both sides.
Everything here is made up. No such firm, no such people.

Who is this between?
Nandhavalli Knitwear LLP of Tiruppur, who make the garments. That is "we" and "us". And Karuvelan Supply Desk Pvt Ltd of Coimbatore, who arrange how the garments travel. That is "the desk" and "you".

Tell me about the firm.
We have 640 people on the floor and did Rs 118 crore last year, nearly all of it T-shirts and children's wear.

When does it begin, and when is it over?
You take over on 15 January 2027. The paper lapses on 14 January 2028 unless we both sign again.

And if one of us wants out before that?
Then that side writes to the other two months ahead.

What will it cost us to use the desk?
You settle with the transporter and we give you back that same amount to the rupee. For your own trouble we pay Rs 450 on every order you move, be it one carton or a hundred.

When do you see your money?
You send the bill on Monday for the week gone by. It is cleared 21 days after that.

How soon do we want the papers back?
The LR copy with the receiver's stamp is to be in our inbox inside 36 hours of the goods being handed over.

What do you call late?
By road, anything over 12 hours past the planned time. By air we are stricter: 4 hours.

What happens then?
Each day of delay costs the desk Rs 750 for that order. In a month we will not take off more than a tenth of that month's bill.

How good do we expect you to be?
Ninety-seven orders in a hundred on time.

What if goods go missing, or sit at a check post?
We treat that as critical. Someone from the desk calls back within 1 hour and has it sorted within 24 hours.

R. Thenmozhi, for Nandhavalli Knitwear LLP
Joel Chandy, for Karuvelan Supply Desk Pvt Ltd
` },
      { name: R, kind: 'rates', content: `TRANSPORTER RATES - made up numbers,,,,,,,
rupees for each kg of the order's gross weight. No minimum.,,,,,,,
,,,,,,,
Sl,Transporter,Pick-up,Drop,By,Rs per kg,W.e.f.,Good till
1,Kongunad Fast Parcel,Tiruppur,Mumbai,road,9.50,01-Jan-2027,30-Jun-2027
2,Kongunad Fast Parcel,Tiruppur,Delhi,road,13.20,01-Jan-2027,30-Jun-2027
3,Vaigaiyar Roadways,Tiruppur,Mumbai,road,9.80,01-Jan-2027,30-Jun-2027
4,Vaigaiyar Roadways,Tiruppur,Kolkata,road,14.75,01-Jan-2027,30-Jun-2027
5,Vaigaiyar Roadways,Tiruppur,Bengaluru,road,5.40,01-Jan-2027,31-Jan-2027
6,Nilavan Sky Cargo,Coimbatore,Delhi,air,58.00,01-Jan-2027,30-Jun-2027
7,Nilavan Sky Cargo,Coimbatore,Kolkata,air,64.00,01-Jan-2027,30-Jun-2027
` },
      { name: S, kind: 'sites', content: `Place,What it is,Where,Good to know (made up list)
Avinashi Road Unit,our factory,"Avinashi Road, Tiruppur",packing floor is at the back
Bhiwandi Shed,godown,"Mankoli Naka, Bhiwandi, for Mumbai",Driver should ring the shed an hour before he gets there
Okhla Godown,godown,"Okhla Phase II, Delhi",Gate does not open to any vehicle after 5.30 pm
Dankuni Godown,godown,"Delhi Road, Dankuni, for Kolkata",rented since 2021
Peenya Stock Room,stock room,"Peenya 2nd Stage, Bengaluru",ground floor
` },
      { name: O, kind: 'orders', content: `Dispatch orders (made up),,,,
Our order,Going to,Goods,Ctns,Gross wt
NK-401,Bhiwandi Shed,Men's tees,31,620 kg
NK-401,Bhiwandi Shed,Kids' sets,19,380 kg
NK-402,Okhla Godown,Polo shirts,62,"1,240 kg"
NK-403,Dankuni Godown,Men's tees,55,1.1 t
NK-404,Peenya Stock Room,Track pants,38,760 kg
NK-405,Okhla Godown,Kids' sets (urgent),9,185 kg
NK-406,Bhiwandi Shed,Polo shirts,45,900 kg
NK-407,Peenya Stock Room,Men's tees,27,540 kg
NK-408,Dankuni Godown,Kids' sets (urgent),12,240 kg
NK-408,Dankuni Godown,Samples,4,65 kg
NK-409,Bhiwandi Shed,Track pants,74,"1,480 kg"
` },
      { name: T, kind: 'shipments', content: `Docket,Nandhavalli order,Transporter,From,To,Leaves,Planned delivery,Where it stands (made up)
KSD-701,NK-401,Kongunad Fast Parcel,Tiruppur,Mumbai,18-Jan-2027,21-Jan-2027,booked
KSD-702,NK-402,Kongunad Fast Parcel,Tiruppur,Delhi,18-Jan-2027,23-Jan-2027,booked
KSD-703,NK-403,Vaigaiyar Roadways,Tiruppur,Kolkata,19-Jan-2027,25-Jan-2027,booked
KSD-704,NK-404,Vaigaiyar Roadways,Tiruppur,Bengaluru,21-Jan-2027,22-Jan-2027,booked
KSD-705,NK-405,Nilavan Sky Cargo,Coimbatore,Delhi,22-Jan-2027,23-Jan-2027,booked
KSD-706,NK-406,Vaigaiyar Roadways,Tiruppur,Mumbai,25-Jan-2027,28-Jan-2027,booked
KSD-707,NK-407,Vaigaiyar Roadways,Tiruppur,Bengaluru,09-Feb-2027,10-Feb-2027,to book
KSD-708,NK-408,Nilavan Sky Cargo,Coimbatore,Kolkata,28-Jan-2027,29-Jan-2027,booked
KSD-709,NK-409,Kongunad Fast Parcel,Tiruppur,Mumbai,30-Jan-2027,03-Feb-2027,booked
` },
      { name: M1, kind: 'mail', content: `From: Packing floor, Nandhavalli
To: Joel at the desk
Sent: 24 December 2026
Sub: cartons (made up mail)

Joel sir,

Packing for NK-406 closed today. Buyer took three more cartons, so the lot now weighs 960 kg. The dispatch sheet has not been touched yet.

All our goods are cotton, so no open body vehicles, not even with a tarpaulin. And tell the loaders to keep their hooks away from the cartons, we lost 200 pieces to that in October.

Selvi
Packing floor
` },
      { name: M2, kind: 'mail', content: `From: Thenmozhi R
To: Joel Chandy
Sent: 26 December 2026
Sub: Re: Bhiwandi space (made up mail)

Joel,

Bhiwandi tells me they have no floor free in the first days of February. NK-409 (your docket KSD-709) is to reach them on 5 February and not before. Your tracker still has the older day.

The shed people also asked if we could pay their rent of Rs 85,000 early. That is between them and us, ignore it.

Thenmozhi
` },
    ],
    client: [v('Nandhavalli Knitwear LLP'), A, 'Nandhavalli Knitwear LLP of Tiruppur, who make the garments.'],
    terms: [
      ['ref', v('NKW-DESK-03'), A, 'Paper no. NKW-DESK-03.'],
      ['startAt', v('2027-01-15'), A, 'You take over on 15 January 2027.'],
      ['renewalAt', v('2028-01-14'), A, 'The paper lapses on 14 January 2028 unless we both sign again.'],
      ['noticeDays', ask('Notice is given in months (two), not in days.'), A, 'Then that side writes to the other two months ahead.'],
      ['paymentDays', v(21), A, 'You send the bill on Monday for the week gone by. It is cleared 21 days after that.'],
      ['podH', v(36), A, "The LR copy with the receiver's stamp is to be in our inbox inside 36 hours of the goods being handed over."],
      ['late.road', v(12), A, 'By road, anything over 12 hours past the planned time.'],
      ['late.air', v(4), A, 'By air we are stricter: 4 hours.'],
      ['penalty.perDay', v(750), A, 'Each day of delay costs the desk Rs 750 for that order.'],
      ['penalty.cap', ask("The cap is a tenth of the month's bill, not a sum in rupees."), A, "In a month we will not take off more than a tenth of that month's bill."],
      ['onTimeTarget', v(0.97), A, 'Ninety-seven orders in a hundred on time.'],
      ['ackH.critical', v(1), A, 'We treat that as critical. Someone from the desk calls back within 1 hour and has it sorted within 24 hours.'],
      ['resolveH.critical', v(24), A, 'We treat that as critical. Someone from the desk calls back within 1 hour and has it sorted within 24 hours.'],
      ['charge.perShipment', v(450), A, 'For your own trouble we pay Rs 450 on every order you move, be it one carton or a hundred.'],
    ],
    rates: [
      ['Kongunad Fast Parcel|Tiruppur|Mumbai|*|2027-01-01', v(9.5), R, '9.50'],
      ['Kongunad Fast Parcel|Tiruppur|Delhi|*|2027-01-01', v(13.2), R, '13.20'],
      ['Vaigaiyar Roadways|Tiruppur|Mumbai|*|2027-01-01', v(9.8), R, '9.80'],
      ['Vaigaiyar Roadways|Tiruppur|Kolkata|*|2027-01-01', v(14.75), R, '14.75'],
      ['Vaigaiyar Roadways|Tiruppur|Bengaluru|*|2027-01-01', ask('This price ends on 31 January 2027 and a truck to Bengaluru leaves on 9 February.'), R, '5.40'],
      ['Nilavan Sky Cargo|Coimbatore|Delhi|*|2027-01-01', v(58), R, '58.00'],
      ['Nilavan Sky Cargo|Coimbatore|Kolkata|*|2027-01-01', v(64), R, '64.00'],
    ],
    orders: [
      ['NK-401', v(1000), O, '620 kg'],
      ['NK-402', v(1240), O, '1,240 kg'],
      ['NK-403', v(1100), O, '1.1 t'],
      ['NK-404', v(760), O, '760 kg'],
      ['NK-405', v(185), O, '185 kg'],
      ['NK-406', ask('The order sheet says 900 kg and a later mail says 960 kg.'), O, '900 kg'],
      ['NK-407', v(540), O, '540 kg'],
      ['NK-408', v(305), O, '240 kg'],
      ['NK-409', v(1480), O, '1,480 kg'],
    ],
    shipments: [
      trip('KSD-701', '2027-01-21', '21-Jan-2027'), trip('KSD-702', '2027-01-23', '23-Jan-2027'), trip('KSD-703', '2027-01-25', '25-Jan-2027'),
      trip('KSD-704', '2027-01-22', '22-Jan-2027'), trip('KSD-705', '2027-01-23', '23-Jan-2027'), trip('KSD-706', '2027-01-28', '28-Jan-2027'),
      trip('KSD-707', '2027-02-10', '10-Feb-2027'), trip('KSD-708', '2027-01-29', '29-Jan-2027'),
      ['KSD-709', ask('The tracker says 3 February and a later mail says 5 February.'), T, '03-Feb-2027'],
    ],
    sites: ['Avinashi Road Unit', 'Bhiwandi Shed', 'Okhla Godown', 'Dankuni Godown', 'Peenya Stock Room'].map((s): Row => [s, v(s), S, s]),
    handling: [
      ['ring the shed an hour before', v('text'), S, 'Driver should ring the shed an hour before he gets there'],
      ['after 5.30 pm', v('17:30'), S, 'Gate does not open to any vehicle after 5.30 pm'],
      ['no open body vehicles', v('text'), M1, 'All our goods are cotton, so no open body vehicles, not even with a tarpaulin.'],
      ['keep their hooks away', v('text'), M1, 'And tell the loaders to keep their hooks away from the cartons, we lost 200 pieces to that in October.'],
    ],
    traps: [
      { phrase: 'Rs 118 crore last year', file: A, why: 'turnover, not a term' },
      { phrase: '640 people on the floor', file: A, why: 'headcount' },
      { phrase: 'rent of Rs 85,000', file: M2, why: 'rent of a godown, not a charge or a rate' },
      { phrase: 'we lost 200 pieces', file: M1, why: 'a story, not a figure of the order' },
      { phrase: 'Karuvelan Supply Desk Pvt Ltd', file: A, why: 'the coordinator, not the client' },
    ],
    billed: {
      'NK-401': inr(9500), // 9.50 x (620 + 380)
      'NK-402': inr(16368), // 13.20 x 1240
      'NK-403': inr(16225), // 14.75 x 1100
      'NK-404': inr(4104), // 5.40 x 760, leaves 21 January
      'NK-405': inr(10730), // 58 x 185
      'NK-406': { state: 'ask', reason: 'The price is per kg and the weight is 900 kg in the order sheet but 960 kg in a later mail; settle which one is billed.' },
      'NK-407': { state: 'ask', reason: 'The Vaigaiyar price for Bengaluru ends on 31 January and this order leaves on 9 February; get a new price.' },
      'NK-408': inr(19520), // 64 x (240 + 65)
      'NK-409': inr(14060), // 9.50 x 1480
    },
  });
}

/* ------------------------------------------------------------------ 3. Cork stoppers, Portugal (ordinary, the charge is not agreed) */

function corks(): Pack {
  const A = 'RRC framework agreement 2027.txt', D = 'Annex 1 - for the drivers.txt', R = 'haulage_first_half_2027.csv';
  const S = 'places.csv', O = 'orders_february.csv', T = 'journeys_february.csv', M = 'message_Ines_21_12.txt';
  const F = 'Santa Maria da Feira';
  const open = (rate: string): Billed => ({ state: 'ask', reason: `The haulier's price is EUR ${rate}, but what the coordinator adds stands only in a mail and is not yet agreed; settle the charge first.` });
  const rate = (carrier: string, to: string, box: string, amount: number): Row => [`${carrier}|${F}|${to}|${box}|2027-01-01`, v(amount), R, String(amount)];
  const trip = (no: string, iso: string): Row => [no, v(iso), T, iso];
  const order = (no: string, kg: number, cell: string): Row => [no, v(kg), O, cell];
  return pack({
    id: 'u-corks', label: 'Cork stopper maker, northern Portugal (ordinary)',
    files: [
      { name: A, kind: 'contract', content: `FRAMEWORK AGREEMENT RRC-2027/04
for the coordination of road transport

This text is fictional and was written as a made-up example.

The parties are Rolhas Ribeira Clarinha, Lda., with its seat in Santa Maria da Feira, Portugal, called the Principal here, and Atlantora Coordination, S.A., of Porto, called the Coordinator.

The Principal makes natural cork stoppers for still and sparkling wine. It was founded in 1974, is run by the third generation of one family and exported to 23 countries last year.

Article 1. Duration
1.1 The agreement applies from 1 February 2027. Its last day is 31 January 2029.
1.2 It can be terminated before that day by registered letter, with sixty days between the letter and the end.

Article 2. The work
2.1 The Coordinator books the hauliers named in the price list, follows each journey and gathers the papers.
2.2 How the Coordinator itself is paid for this will be laid down in an addendum. This text does not fix it.

Article 3. Payment
3.1 Invoices are issued in euros and fall due 60 days after their date.

Article 4. Papers
4.1 The signed CMR note is sent to the Principal within two working days of unloading.

Article 5. Punctuality
5.1 The Coordinator undertakes that 96% of journeys arrive on time, measured over each half-year.
5.2 On time means not more than four hours after the hour that was booked.
5.3 The Principal may charge EUR 80 for each journey that arrives late.

Article 6. When something goes wrong
Counted in hours, by day and by night.

  Level       First answer    Put right
  Critical    1               8
  High        2               24
  Medium      8               72

Critical is a bottling line that stands still. High is a load at risk. Medium is the rest.

Article 7. Law
7.1 Portuguese law applies.

Santa Maria da Feira, 14 December 2026
Inês Valadar for the Principal
Duarte Meneres for the Coordinator
` },
      { name: D, kind: 'annex', content: `ANNEX 1 to RRC-2027/04. FOR THE DRIVERS
(made-up example)

Cork takes on every smell it meets. The loading space has to be swept and free of odour before the first bale goes in.

Bales of stoppers are light but they mark easily: gloves on, and no straps across the bags themselves.

Between loading and unloading the doors stay sealed. The seal number goes on the CMR.

In Épernay the cellar crew goes home early. Trucks have to be on the ramp there by 15:00.

There is coffee and a shower for you in the gatehouse at Rio Meão. The gatehouse has 6 parking places.
` },
      { name: R, kind: 'rates', content: `Haulage prices - made-up figures,,,,
In EUR for one full truck. Departures 1 January 2027 to 30 June 2027. VAT not included.,,,,
,,,,
Loads at,Unloads at,Valmorim Transportes,,Carrilnorte Haulage
,,13.6 m trailer,7.5 t rigid,13.6 m trailer
Santa Maria da Feira,Bordeaux,1480,1020,1510
Santa Maria da Feira,Logroño,960,690,985
Santa Maria da Feira,Épernay,2190,,2240
Santa Maria da Feira,Asti,2380,1720,no quote
` },
      { name: S, kind: 'sites', content: `List of places (made up),,
Name,Role,Address
Rio Meão Factory,where we load,"Rua do Sobreiral 40, Rio Meão, Santa Maria da Feira, PT"
Bacalan Store,customer's store,"Rue de la Faïencerie Neuve 8, Bordeaux, FR"
Cantabria Bodega Hall,bottling hall,"Polígono Las Cañas 12, Logroño, ES"
Épernay Cellar Ramp,bottling hall,"Allée des Muselets 3, Épernay, FR"
Asti Bottling Works,bottling hall,"Via dei Turaccioli 21, Asti, IT"
` },
      { name: O, kind: 'orders', content: `Orders to leave in February 2027 (made up),,,,,
Order,For,Stoppers,Bales,Weight with packing,Truck
RC-27-031,Bacalan Store,natural 45 x 24,620,9 300 kg,13.6 m trailer
RC-27-032,Cantabria Bodega Hall,natural 44 x 24,150,2 250 kg,7.5 t rigid
RC-27-033,Épernay Cellar Ramp,sparkling 48 x 30.5,560,10 080 kg,13.6 m trailer
RC-27-034,Asti Bottling Works,sparkling 48 x 30.5,310,5 580 kg,13.6 m trailer
RC-27-034,Asti Bottling Works,natural 45 x 24,220,3 300 kg,13.6 m trailer
RC-27-035,Bacalan Store,natural 49 x 24,165,2 640 kg,7.5 t rigid
RC-27-036,Cantabria Bodega Hall,natural 44 x 24,640,9 600 kg,13.6 m trailer
RC-27-037,Épernay Cellar Ramp,sparkling 48 x 30.5,545,9 810 kg,13.6 m trailer
RC-27-038,Asti Bottling Works,sparkling 48 x 30.5,140,2 520 kg,7.5 t rigid
` },
      { name: T, kind: 'shipments', content: `Journeys booked for February (made up),,,,,,
Journey,Our order,Haulier,Loads at,Unloads at,Departure,Arrival planned
J-0201,RC-27-031,Valmorim Transportes,Santa Maria da Feira,Bordeaux,2027-02-02,2027-02-04
J-0202,RC-27-032,Valmorim Transportes,Santa Maria da Feira,Logroño,2027-02-03,2027-02-04
J-0203,RC-27-033,Carrilnorte Haulage,Santa Maria da Feira,Épernay,2027-02-05,2027-02-09
J-0204,RC-27-034,Valmorim Transportes,Santa Maria da Feira,Asti,2027-02-08,2027-02-11
J-0205,RC-27-035,Valmorim Transportes,Santa Maria da Feira,Bordeaux,2027-02-10,2027-02-12
J-0206,RC-27-036,Carrilnorte Haulage,Santa Maria da Feira,Logroño,2027-02-15,2027-02-16
J-0207,RC-27-037,Valmorim Transportes,Santa Maria da Feira,Épernay,2027-02-16,2027-02-19
J-0208,RC-27-038,Valmorim Transportes,Santa Maria da Feira,Asti,2027-02-22,2027-02-25
` },
      { name: M, kind: 'mail', content: `From: Inês Valadar
To: Duarte Meneres
Date: Monday 21 December 2026
Subject: what is still open (made-up mail)

Dear Duarte,

The agreement is signed and you have the lists for February. Two things.

Your own pay. When we spoke on the telephone I had in mind four per cent on top of what the haulier bills. I still do, but my brother has not said yes and the addendum is not written. Let us close it in January.

Also, the wine fair in Bordeaux: we have taken a stand of 18 square metres for EUR 6,400. Come and see us.

Kind regards,
Inês
` },
    ],
    client: [v('Rolhas Ribeira Clarinha, Lda.'), A, 'The parties are Rolhas Ribeira Clarinha, Lda., with its seat in Santa Maria da Feira, Portugal, called the Principal here'],
    terms: [
      ['ref', v('RRC-2027/04'), A, 'FRAMEWORK AGREEMENT RRC-2027/04'],
      ['startAt', v('2027-02-01'), A, 'The agreement applies from 1 February 2027.'],
      ['renewalAt', v('2029-01-31'), A, 'Its last day is 31 January 2029.'],
      ['noticeDays', v(60), A, 'It can be terminated before that day by registered letter, with sixty days between the letter and the end.'],
      ['paymentDays', v(60), A, 'Invoices are issued in euros and fall due 60 days after their date.'],
      ['podH', ask('The CMR is due within two working days, which is not a plain number of hours.'), A, 'The signed CMR note is sent to the Principal within two working days of unloading.'],
      ['onTimeTarget', v(0.96), A, 'The Coordinator undertakes that 96% of journeys arrive on time, measured over each half-year.'],
      ['late.road', v(4), A, 'On time means not more than four hours after the hour that was booked.'],
      ['penalty.perLate', ask('The amount is in euros (EUR 80), not in rupees.'), A, 'The Principal may charge EUR 80 for each journey that arrives late.'],
      ['ackH.critical', v(1), A, 'Critical    1               8'],
      ['resolveH.critical', v(8), A, 'Critical    1               8'],
      ['ackH.high', v(2), A, 'High        2               24'],
      ['resolveH.high', v(24), A, 'High        2               24'],
      ['ackH.medium', v(8), A, 'Medium      8               72'],
      ['resolveH.medium', v(72), A, 'Medium      8               72'],
      ['charge.pct', ask('Four per cent stands only in a mail, as something not yet agreed; the agreement leaves it to an addendum.'), M, 'When we spoke on the telephone I had in mind four per cent on top of what the haulier bills.'],
    ],
    rates: [
      rate('Valmorim Transportes', 'Bordeaux', '13.6 m trailer', 1480), rate('Valmorim Transportes', 'Bordeaux', '7.5 t rigid', 1020), rate('Carrilnorte Haulage', 'Bordeaux', '13.6 m trailer', 1510),
      rate('Valmorim Transportes', 'Logroño', '13.6 m trailer', 960), rate('Valmorim Transportes', 'Logroño', '7.5 t rigid', 690), rate('Carrilnorte Haulage', 'Logroño', '13.6 m trailer', 985),
      rate('Valmorim Transportes', 'Épernay', '13.6 m trailer', 2190), rate('Carrilnorte Haulage', 'Épernay', '13.6 m trailer', 2240),
      rate('Valmorim Transportes', 'Asti', '13.6 m trailer', 2380), rate('Valmorim Transportes', 'Asti', '7.5 t rigid', 1720),
    ],
    orders: [
      order('RC-27-031', 9300, '9 300 kg'), order('RC-27-032', 2250, '2 250 kg'), order('RC-27-033', 10080, '10 080 kg'), order('RC-27-034', 8880, '5 580 kg'),
      order('RC-27-035', 2640, '2 640 kg'), order('RC-27-036', 9600, '9 600 kg'), order('RC-27-037', 9810, '9 810 kg'), order('RC-27-038', 2520, '2 520 kg'),
    ],
    shipments: [
      trip('J-0201', '2027-02-04'), trip('J-0202', '2027-02-04'), trip('J-0203', '2027-02-09'), trip('J-0204', '2027-02-11'),
      trip('J-0205', '2027-02-12'), trip('J-0206', '2027-02-16'), trip('J-0207', '2027-02-19'), trip('J-0208', '2027-02-25'),
    ],
    sites: ['Rio Meão Factory', 'Bacalan Store', 'Cantabria Bodega Hall', 'Épernay Cellar Ramp', 'Asti Bottling Works'].map((s): Row => [s, v(s), S, s]),
    handling: [
      ['swept and free of odour', v('text'), D, 'The loading space has to be swept and free of odour before the first bale goes in.'],
      ['no straps across the bags', v('text'), D, 'Bales of stoppers are light but they mark easily: gloves on, and no straps across the bags themselves.'],
      ['doors stay sealed', v('text'), D, 'Between loading and unloading the doors stay sealed.'],
      ['seal number goes on the cmr', v('text'), D, 'The seal number goes on the CMR.'],
      ['on the ramp there by 15:00', v('15:00'), D, 'Trucks have to be on the ramp there by 15:00.'],
    ],
    traps: [
      { phrase: 'exported to 23 countries last year', file: A, why: 'about the firm, not a term' },
      { phrase: 'EUR 6,400', file: M, why: 'the price of a fair stand, not a charge or a rate' },
      { phrase: 'The gatehouse has 6 parking places.', file: D, why: 'information, not an instruction' },
      { phrase: 'no quote', file: R, why: 'the carrier gave no price for this lane' },
      { phrase: 'Atlantora Coordination, S.A.', file: A, why: 'the coordinator, not the client' },
    ],
    billed: {
      'RC-27-031': open('1480'), 'RC-27-032': open('690'), 'RC-27-033': open('2240'), 'RC-27-034': open('2380'),
      'RC-27-035': open('1020'), 'RC-27-036': open('985'), 'RC-27-037': open('2190'), 'RC-27-038': open('1720'),
    },
  });
}

/* ------------------------------------------------------------------ 4. Macadamia, Kenya (hard) */

function kernels(): Pack {
  const A = 'Kiambiru - desk agreement (scan typed out).txt', B = 'Schedule B money.txt', R = 'sea prices Q1.csv';
  const S = 'our places.csv', O = 'POs open.csv', T = 'bookings sheet.csv', M = 'mail thread box prices.txt';
  const usd = (freight: number): Billed => ({ state: 'value', freight, ccy: 'USD', pct: 5, fee: 60, feeCcy: 'USD' });
  const trip = (no: string, iso: string, cell: string): Row => [no, v(iso), T, cell];
  return pack({
    id: 'u-kernels', label: 'Macadamia processor, Kenya (hard)',
    files: [
      { name: A, kind: 'contract', content: `Typed from the scan. MADE UP for practice, nobody named here is real.

Our reference: KNK/DESK/11

This is what Kiambiru Nut & Kernel Limited, Thika, Kenya, and Savanora Freight Coordinators Limited, Nairobi, have agreed. Below, Kiambiru says "we" and Savanora is "the desk".

We crack and pack macadamia. We opened the plant in 2009, take in nuts from some 11,000 growers and have 230 staff in the season. The desk finds space on ships, books it and keeps us told.

The agreement came into force on 03/11/2026 and comes to its end on 31 December 2028. Whoever wants to leave it earlier says so on paper 90 days before.

What we owe the desk is set out in Schedule B, which is part of this agreement.

The desk writes its invoice on the tenth of the month. We have forty days from then to pay it.

Once the buyer has emptied a box, his signed receipt comes to us. Seventy-two hours is the longest we will wait for it.

Ships run late and we know it. A box at sea is not late in our eyes until it is 48 hours behind the planned arrival. With that allowance, nine boxes in ten should be on time. If a box is late, each day costs the desk USD 150.

Trouble comes in two kinds. A critical one is a box that has been stopped, opened or lost: the desk answers in 2 hours at any time of day or night and has a way out within 24 hours. A high one is a missed ship, and there the desk answers within one working day.

Our stock is insured for USD 1,200,000 by ourselves.

Wairimu Gathoni, managing director
Peter Olekina, for the desk
` },
      { name: B, kind: 'annex', content: `SCHEDULE B TO KNK/DESK/11: MONEY (made up)

What the shipping line asks for the box is passed on to us as it is, and the desk shows us the line's paper. The desk then adds its own share, which is five per cent of the line's price. For the paperwork there is a further USD 60 on each order, the same for one box as for three.

VAT does not come into it, as all of this is export.

If we part ways, the desk is paid for whatever is on the water. Notice for this is sixty days.

And since it is asked every time: the 3 per cent that was in last year's papers was the customs agent's in Hamburg. It has nothing to do with the desk.

How boxes are filled
Walls and floor are lined with kraft paper before a single carton goes in.
Cartons sit on heat-treated pallets, nothing else is let into the EU.
No box leaves the plant until someone has photographed its seal.
` },
      { name: R, kind: 'rates', content: `Sea prices (made up),,,,,
USD per box. All charges of the line are inside the price.,,,,,
,,,,,
Route,Line,Size,Price,First sailing day,Last sailing day
Mombasa - Hamburg,Pwanika Star Line,20 ft,"1,850",1 Jan 2027,31 Mar 2027
Mombasa - Hamburg,Pwanika Star Line,40 ft,"2,900",1 Jan 2027,31 Mar 2027
Mombasa - Hamburg,Mbuyuni Ocean Lines,40 ft,"2,780",1 Jan 2027,31 Mar 2027
Mombasa - Rotterdam,Pwanika Star Line,40 ft,"2,840",1 Jan 2027,31 Mar 2027
Mombasa - Rotterdam,Mbuyuni Ocean Lines,40 ft,"2,695",1 Jan 2027,31 Mar 2027
Mombasa - Jebel Ali,Kusini Feeder Services,20 ft,585,1 Oct 2026,31 Dec 2026
Mombasa - Jebel Ali,Kusini Feeder Services,20 ft,610,1 Jan 2027,31 Mar 2027
Mombasa - Jebel Ali,Mbuyuni Ocean Lines,20 ft,640,1 Jan 2027,31 Mar 2027
Mombasa - Nhava Sheva,Kusini Feeder Services,20 ft,720,1 Jan 2027,31 Mar 2027
` },
      { name: S, kind: 'sites', content: `Our places and the buyers' (made up),,
Called,Where,Remarks
Thika Cracking Plant,"Garissa Road, Thika","The gate shuts at 17:00, a truck that is not inside by then is loaded next day"
Changamwe Transit Shed,"Changamwe, Mombasa",ours since 2016
Elbe Kernel Store,"Billwerder, Hamburg",buyer's
Maas Nut Hall,"Waalhaven, Rotterdam",buyer's
Jebel Ali Pantry Store,"Jebel Ali Free Zone, Dubai",buyer's
Nerul Dry Fruit Godown,"Nerul, Navi Mumbai",buyer's
` },
      { name: O, kind: 'orders', content: `Open POs - made up,,,,
PO,Buyer's store,Grade,Cartons,Weight packed
K-118,Elbe Kernel Store,Style 1 whole,1050,"12,600 kg"
K-119,Elbe Kernel Store,Style 1 whole,2000,24 MT
K-119,Elbe Kernel Store,Style 4 halves,1950,"23,400 kg"
K-120,Elbe Kernel Store,Style 4 halves,2010,"24,120 kg"
K-121,Jebel Ali Pantry Store,Style 1 whole,975,11.7 MT
K-122,Maas Nut Hall,Style 1 whole,1980,"23,760 kg"
K-123,Nerul Dry Fruit Godown,Style 5 pieces,1000,"12,000 kg"
K-124,Maas Nut Hall,Style 4 halves,2020,"24,240"
K-125,Jebel Ali Pantry Store,Style 5 pieces,3075,"36,900 kg"
K-126,Elbe Kernel Store,Style 5 pieces,1030,"12,360 kg"
K-127,Elbe Kernel Store,Style 1 whole,1990,"23,880 kg"
` },
      { name: T, kind: 'shipments', content: `Bookings Jan/Feb (made up),,,,,,,,,
Booking,For PO,Line,Port out,Port in,Size,No. of boxes,Sails,Due in,State
SV-501,K-118,Pwanika Star,Mombasa,Hamburg,20',1,06-Jan-2027,02-Feb-2027,confirmed
SV-502,K-119,Pwanika Star,Mombasa,Hamburg,40',2,06-Jan-2027,02-Feb-2027,confirmed
SV-503,K-120,Mbuyuni Ocean,Mombasa,Hamburg,40',1,09-Jan-2027,08-Feb-2027,confirmed
SV-504,K-121,Kusini Feeder,Mombasa,Jebel Ali,20',1,08-Jan-2027,17-Jan-2027,confirmed
SV-505,K-122,Mbuyuni Ocean,Mombasa,Rotterdam,40',1,16-Jan-2027,13-Feb-2027,confirmed
SV-506,K-123,Kusini Feeder,Mombasa,Nhava Sheva,20',1,15-Jan-2027,25-Jan-2027,confirmed
SV-507,K-124,Pwanika Star,Mombasa,Rotterdam,40',1,20-Jan-2027,15-Feb-2027,confirmed
SV-508,K-125,Mbuyuni Ocean,Mombasa,Jebel Ali,20',3,22-Jan-2027,31-Jan-2027,confirmed
SV-509,K-126,Pwanika Star,Mombasa,Hamburg,20',1,27-Jan-2027,23-Feb-2027,CANCELLED
SV-510,K-127,Pwanika Star,Mombasa,Hamburg,40',1,27-Jan-2027,23-Feb-2027,confirmed
` },
      { name: M, kind: 'mail', content: `(made up mail thread, newest on top)

From: Wairimu Gathoni
To: Peter Olekina
Date: 22 Dec 2026
Peter, see below. I do not know which of the two is right, can you find out before their ship on the 16th? By the way the Hamburg buyer has pulled K-126, he still has 40 tonnes of his own. The bank has also raised our overdraft to USD 300,000, so January is safe.
W.

From: Farida Mwakio, Mbuyuni Ocean Lines
To: Wairimu Gathoni
Date: 21 Dec 2026
Dear Wairimu, we saw your sheet of prices. For January to March our 40 ft box from Mombasa to Rotterdam is USD 2,795, and your sheet has us lower. The Hamburg and Jebel Ali prices are as we gave them.
Farida
` },
    ],
    client: [v('Kiambiru Nut & Kernel Limited'), A, 'This is what Kiambiru Nut & Kernel Limited, Thika, Kenya, and Savanora Freight Coordinators Limited, Nairobi, have agreed.'],
    terms: [
      ['ref', v('KNK/DESK/11'), A, 'Our reference: KNK/DESK/11'],
      ['startAt', ask('03/11/2026 reads as 3 November or as 11 March 2026.'), A, 'The agreement came into force on 03/11/2026 and comes to its end on 31 December 2028.'],
      ['renewalAt', v('2028-12-31'), A, 'The agreement came into force on 03/11/2026 and comes to its end on 31 December 2028.'],
      ['noticeDays', ask('The agreement says 90 days and Schedule B says sixty.'), A, 'Whoever wants to leave it earlier says so on paper 90 days before.'],
      ['paymentDays', v(40), A, 'The desk writes its invoice on the tenth of the month. We have forty days from then to pay it.'],
      ['podH', v(72), A, 'Once the buyer has emptied a box, his signed receipt comes to us. Seventy-two hours is the longest we will wait for it.'],
      ['late.ocean', v(48), A, 'A box at sea is not late in our eyes until it is 48 hours behind the planned arrival.'],
      ['onTimeTarget', v(0.9), A, 'With that allowance, nine boxes in ten should be on time.'],
      ['penalty.perDay', ask('The amount is in US dollars (USD 150), not in rupees.'), A, 'If a box is late, each day costs the desk USD 150.'],
      ['ackH.critical', v(2), A, 'the desk answers in 2 hours at any time of day or night and has a way out within 24 hours.'],
      ['resolveH.critical', v(24), A, 'the desk answers in 2 hours at any time of day or night and has a way out within 24 hours.'],
      ['ackH.high', ask('One working day is not a plain number of hours.'), A, 'A high one is a missed ship, and there the desk answers within one working day.'],
      ['charge.pct', v(5), B, "The desk then adds its own share, which is five per cent of the line's price."],
      ['charge.perShipment', v(60), B, 'For the paperwork there is a further USD 60 on each order, the same for one box as for three.'],
    ],
    rates: [
      ['Pwanika Star Line|Mombasa|Hamburg|20 ft|2027-01-01', v(1850), R, '1,850'],
      ['Pwanika Star Line|Mombasa|Hamburg|40 ft|2027-01-01', v(2900), R, '2,900'],
      ['Mbuyuni Ocean Lines|Mombasa|Hamburg|40 ft|2027-01-01', v(2780), R, '2,780'],
      ['Pwanika Star Line|Mombasa|Rotterdam|40 ft|2027-01-01', v(2840), R, '2,840'],
      ['Mbuyuni Ocean Lines|Mombasa|Rotterdam|40 ft|2027-01-01', ask("The sheet says USD 2,695 and the line's own mail says USD 2,795."), R, '2,695'],
      ['Kusini Feeder Services|Mombasa|Jebel Ali|20 ft|2026-10-01', v(585), R, '585'],
      ['Kusini Feeder Services|Mombasa|Jebel Ali|20 ft|2027-01-01', v(610), R, '610'],
      ['Mbuyuni Ocean Lines|Mombasa|Jebel Ali|20 ft|2027-01-01', v(640), R, '640'],
      ['Kusini Feeder Services|Mombasa|Nhava Sheva|20 ft|2027-01-01', v(720), R, '720'],
    ],
    orders: [
      ['K-118', v(12600), O, '12,600 kg'],
      ['K-119', v(47400), O, '24 MT'], // 24,000 + 23,400
      ['K-120', v(24120), O, '24,120 kg'],
      ['K-121', v(11700), O, '11.7 MT'],
      ['K-122', v(23760), O, '23,760 kg'],
      ['K-123', v(12000), O, '12,000 kg'],
      ['K-124', ask('The weight, 24,240, has no unit, and the sheet uses both kg and MT.'), O, '24,240'],
      ['K-125', v(36900), O, '36,900 kg'],
      ['K-126', v(12360), O, '12,360 kg'],
      ['K-127', v(23880), O, '23,880 kg'],
    ],
    shipments: [
      trip('SV-501', '2027-02-02', '02-Feb-2027'), trip('SV-502', '2027-02-02', '02-Feb-2027'), trip('SV-503', '2027-02-08', '08-Feb-2027'),
      trip('SV-504', '2027-01-17', '17-Jan-2027'), trip('SV-505', '2027-02-13', '13-Feb-2027'), trip('SV-506', '2027-01-25', '25-Jan-2027'),
      trip('SV-507', '2027-02-15', '15-Feb-2027'), trip('SV-508', '2027-01-31', '31-Jan-2027'), trip('SV-509', '2027-02-23', '23-Feb-2027'),
      trip('SV-510', '2027-02-23', '23-Feb-2027'),
    ],
    sites: ['Thika Cracking Plant', 'Changamwe Transit Shed', 'Elbe Kernel Store', 'Maas Nut Hall', 'Jebel Ali Pantry Store', 'Nerul Dry Fruit Godown'].map((s): Row => [s, v(s), S, s]),
    handling: [
      ['lined with kraft paper', v('text'), B, 'Walls and floor are lined with kraft paper before a single carton goes in.'],
      ['heat-treated pallets', v('text'), B, 'Cartons sit on heat-treated pallets, nothing else is let into the EU.'],
      ['photographed its seal', v('text'), B, 'No box leaves the plant until someone has photographed its seal.'],
      ['gate shuts at 17:00', v('17:00'), S, 'The gate shuts at 17:00, a truck that is not inside by then is loaded next day'],
    ],
    traps: [
      { phrase: "the 3 per cent that was in last year's papers", file: B, why: "a customs agent's fee, not the desk's charge" },
      { phrase: 'insured for USD 1,200,000', file: A, why: 'insurance, not a cap' },
      { phrase: 'some 11,000 growers', file: A, why: 'about the firm' },
      { phrase: 'overdraft to USD 300,000', file: M, why: 'bank matters, not a term' },
      { phrase: 'he still has 40 tonnes of his own', file: M, why: "the buyer's stock, not an order weight" },
      { phrase: 'Savanora Freight Coordinators Limited', file: A, why: 'the coordinator, not the client' },
    ],
    billed: {
      'K-118': usd(1850),
      'K-119': usd(5800), // 2 x 2,900
      'K-120': usd(2780),
      'K-121': usd(610), // the January price, not the 585 that ended in December
      'K-122': { state: 'ask', reason: "The price sheet says USD 2,695 and the line's mail says USD 2,795 for this box; find out which one holds." },
      'K-123': usd(720),
      'K-124': usd(2840),
      'K-125': usd(1920), // 3 x 640
      'K-126': { state: 'ask', reason: 'The booking is cancelled and the buyer has withdrawn; settle whether anything is billed at all.' },
      'K-127': usd(2900),
    },
  });
}

export function billPacks2(): Pack[] {
  return [cycles(), knits(), corks(), kernels()];
}
