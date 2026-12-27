// Four made-up client packs with orders to bill, and their answer keys (#1476): the last four the crew billed unseen.
// Every company, person, price, reference and date is invented. What the first, unseen run gave is in docs/SETUP_CREW.md; the
// crew was mended on them afterwards, so from here on they are a floor that must not be lost, not a measure. `billed` says
// for each order what the client's bill must be made of, or why a person has to decide first.
type Answer = { state: 'value'; value: string | number; source?: string } | { state: 'ask'; reason: string };
type Ccy = 'INR' | 'USD' | 'EUR';
type Billed = { state: 'value'; freight: number; ccy: Ccy; pct: number; fee: number; feeCcy: Ccy } | { state: 'ask'; reason: string };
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
/** [entry, answer, words] rows become the key part and its "said". */
type Row = [string, Answer, string];
function part(said: Pack['said'], one: string, file: string, rows: Row[]): Record<string, Answer> {
  const out: Record<string, Answer> = {};
  for (const [k, a, words] of rows) { out[k] = a; said[`${one} ${k}`] = { file, words }; }
  return out;
}

// ------------------------------------------------------------------------------------------------------------ w-1
function w1(): Pack {
  const C = 'memorandum_lorry_movement.txt', R = 'lorry_hire_dec26_mar27.csv', O = 'indents_january.csv', T = 'trip_register.csv', S = 'depots.csv', M = 'mail_dispatch_office.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `MEMORANDUM OF UNDERSTANDING FOR LORRY MOVEMENT
No. PEB/MP/2026-07

(Made-up document. Neither company exists and no figure in it is real.)

This Memorandum is made at Nashik between Pothimala Exercise Books Private Limited, having its registered office at Ambad, Nashik (hereinafter "the Consignor"), and Tarangini Freight Desk LLP of Pune (hereinafter "the Movement Partner").

WHEREAS the Consignor has been making school exercise books since 1994 and sent out about 3,100 lorry loads last year, and WHEREAS the Movement Partner arranges and watches over lorries but owns none, it is agreed as under.

1. PERIOD
This Memorandum shall take effect on the first day of December 2026 and shall stand concluded on 30 November 2028 unless renewed in writing. Either side may withdraw before that by giving sixty days' written notice to the other.

2. LORRY HIRE AND REMUNERATION
(a) The Movement Partner shall engage a transporter from the hire sheet and shall pay the lorry hire. The Consignor shall make good such hire to the Movement Partner, order by order, at the figure standing in the hire sheet.
(b) For its own services the Movement Partner shall further be entitled to four per cent of the hire so paid, together with a sum of Rs 650/- on every order executed, whether the order travels on one lorry or on several.
(c) GST is extra as applicable. The Consignor has placed a refundable deposit of Rs 50,000/- with the Movement Partner, which carries no interest.

3. BILLS
Bills shall be raised once a fortnight. The Consignor shall clear each bill within forty-five days of receiving it.

4. PUNCTUALITY
A lorry reaching more than six hours after the planned time shall be reckoned as late. The Movement Partner undertakes that ninety-four lorries out of every hundred shall reach without being late. Where a lorry is late, a deduction of Rs 1,500/- shall be made for every day of delay, subject to a ceiling of Rs 9,000/- on any one order.

5. PAPERS
The signed copy of the lorry receipt shall be returned to the Consignor within 48 hours of unloading.

6. INSURANCE
The Consignor keeps its own transit policy, good for Rs 40 lakh per lorry.

Signed for both sides at Nashik.
` },
    { name: R, kind: 'rates', content: `"MADE UP for testing. Pothimala Exercise Books: lorry hire, rupees per lorry per trip, GST extra",,,,,,
"In force 1 December 2026 to 31 March 2027, except where the last column says otherwise",,,,,,
Lane,Dhruvika Roadlines,,Nandikesh Transport,,Olambra Logistics,Note
,20 ft SXL,32 ft MXL,20 ft SXL,32 ft MXL,32 ft MXL,
Nashik - Indore,"24,500","41,000",no quote,"40,300",no quote,
Nashik - Nagpur,"33,800","55,500",,"54,000",no quote,
Nashik - Hyderabad,,,"35,400","59,800","61,000",
Nashik - Lucknow,"58,000","96,000",no quote,"94,500",,
Nashik - Ahmedabad,no quote,"47,500",,,,this lane only up to 12 January 2027
` },
    { name: O, kind: 'orders', content: `"Pothimala Exercise Books - indents for January dispatch (made up). The two lorry columns are for the whole indent, also where it has two lines",,,,,,
Indent No.,For depot,Goods,Cartons,Weight (MT),Lorry size,No. of lorries
PB/311,Indore,Long books 172 pp,410,6.4,20 ft SXL,1
PB/312,Nagpur,Long books 172 pp,860,13.8,32 ft MXL,1
PB/313,Hyderabad,Assorted school pack,1720,27.5,32 ft MXL,2
PB/314,Lucknow,Drawing books,540,8.25,32 ft MXL,1
PB/314,Lucknow,Graph books,330,5.1,32 ft MXL,1
PB/315,Ahmedabad,Long books 92 pp,790,12.2,32 ft MXL,1
PB/316,Nagpur,Practical books,395,6.15,20 ft SXL,1
PB/317,Hyderabad,Drawing books,430,6.9,20 ft SXL,1
PB/318,Indore,Assorted school pack,800,12.6,32 ft MXL,1
PB/319,Lucknow,Long books 172 pp,880,14.1,32 ft MXL,1
PB/320,Nagpur,Graph books,370,5.85,20 ft SXL,1
` },
    { name: T, kind: 'shipments', content: `"Trip register, January 2027 (made up). The indent column leaves out the letters PB/",,,,,,
Trip,Indent,Transporter,From,To,Loading,Reaching
T-0091,311,Dhruvika Roadlines,Nashik,Indore,04-Jan-27,06-Jan-27
T-0092,312,Nandikesh Transport,Nashik,Nagpur,05-Jan-27,07-Jan-27
T-0093,313,Olambra Logistics,Nashik,Hyderabad,06-Jan-27,09-Jan-27
T-0094,314,Dhruvika Roadlines,Nashik,Lucknow,08-Jan-27,12-Jan-27
T-0095,315,Dhruvika Roadlines,Nashik,Ahmedabad,19-Jan-27,21-Jan-27
T-0096,316,Nandikesh Transport,Nashik,Nagpur,14-Jan-27,16-Jan-27
T-0097,317,Nandikesh Transport,Nashik,Hyderabad,15-Jan-27,18-Jan-27
T-0098,318,Nandikesh Transport,Nashik,Indore,18-Jan-27,20-Jan-27
T-0099,319,Nandikesh Transport,Nashik,Lucknow,20-Jan-27,25-Jan-27
T-0100,320,Dhruvika Roadlines,Nashik,Nagpur,21-Jan-27,23-Jan-27
` },
    { name: S, kind: 'sites', content: `Pothimala - our places (made-up list),,,
Place,Town,What it is,Gate note
Ambad Press,Nashik,Printing works and loading bay,
Indore Depot,Indore,Depot,
Nagpur Depot,Nagpur,Depot,
Hyderabad Godown,Hyderabad,Rented godown,
Lucknow Depot,Lucknow,Depot,Last lorry taken in at 17:30
Ahmedabad Depot,Ahmedabad,Depot,
` },
    { name: M, kind: 'mail', content: `From: Dispatch office, Pothimala
To: Traffic desk, Tarangini
Date: 22 December 2026
Subject: January books (made-up mail)

Dear team,

The school season is upon us; the press ran off 2.6 million books in November alone. Indents and the trip register are attached.

A few things for the lorry people. Cartons should lie flat, never on their edge. On the ghat there is mist at this time of year, so the load goes under two tarpaulins. And drivers are not to break the seal themselves; the depot in-charge does that.

One more point from accounts: they are working to the signed lorry receipt coming back within 72 hours, so please keep to that.

Regards,
Dispatch office
` },
  ];
  const said: Pack['said'] = { client: { file: C, words: 'Pothimala Exercise Books Private Limited' } };
  const D = '2026-12-01', dh = 'Dhruvika Roadlines|Nashik', na = 'Nandikesh Transport|Nashik', ol = 'Olambra Logistics|Nashik';
  const key: Key = {
    client: v('Pothimala Exercise Books Private Limited'),
    terms: part(said, 'term', C, [
      ['ref', v('PEB/MP/2026-07'), 'No. PEB/MP/2026-07'],
      ['startAt', v('2026-12-01'), 'This Memorandum shall take effect on the first day of December 2026'],
      ['renewalAt', v('2028-11-30'), 'shall stand concluded on 30 November 2028 unless renewed in writing'],
      ['noticeDays', v(60), "Either side may withdraw before that by giving sixty days' written notice to the other."],
      ['paymentDays', v(45), 'The Consignor shall clear each bill within forty-five days of receiving it.'],
      ['podH', ask('The agreement says 48 hours, the dispatch office mail says 72.'), 'The signed copy of the lorry receipt shall be returned to the Consignor within 48 hours of unloading.'],
      ['onTimeTarget', v(0.94), 'ninety-four lorries out of every hundred shall reach without being late'],
      ['penalty.perDay', v(1500), 'a deduction of Rs 1,500/- shall be made for every day of delay'],
      ['penalty.cap', v(9000), 'subject to a ceiling of Rs 9,000/- on any one order'],
      ['late.road', v(6), 'A lorry reaching more than six hours after the planned time shall be reckoned as late.'],
      ['charge.pct', v(4), 'the Movement Partner shall further be entitled to four per cent of the hire so paid'],
      ['charge.perShipment', v(650), 'together with a sum of Rs 650/- on every order executed'],
    ]),
    rates: part(said, 'rate', R, [
      [`${dh}|Indore|20 ft SXL|${D}`, v(24500), '24,500'],
      [`${dh}|Indore|32 ft MXL|${D}`, v(41000), '41,000'],
      [`${na}|Indore|32 ft MXL|${D}`, v(40300), '40,300'],
      [`${dh}|Nagpur|20 ft SXL|${D}`, v(33800), '33,800'],
      [`${dh}|Nagpur|32 ft MXL|${D}`, v(55500), '55,500'],
      [`${na}|Nagpur|32 ft MXL|${D}`, v(54000), '54,000'],
      [`${na}|Hyderabad|20 ft SXL|${D}`, v(35400), '35,400'],
      [`${na}|Hyderabad|32 ft MXL|${D}`, v(59800), '59,800'],
      [`${ol}|Hyderabad|32 ft MXL|${D}`, v(61000), '61,000'],
      [`${dh}|Lucknow|20 ft SXL|${D}`, v(58000), '58,000'],
      [`${dh}|Lucknow|32 ft MXL|${D}`, v(96000), '96,000'],
      [`${na}|Lucknow|32 ft MXL|${D}`, v(94500), '94,500'],
      [`${dh}|Ahmedabad|32 ft MXL|${D}`, ask('Ran out on 12 January 2027, before trip T-0095 loads on 19 January.'), '47,500'],
    ]),
    orders: part(said, 'order', O, [
      ['PB/311', v(6400), '6.4'], ['PB/312', v(13800), '13.8'], ['PB/313', v(27500), '27.5'], ['PB/314', v(13350), '8.25'], ['PB/315', v(12200), '12.2'],
      ['PB/316', v(6150), '6.15'], ['PB/317', v(6900), '6.9'], ['PB/318', v(12600), '12.6'], ['PB/319', v(14100), '14.1'], ['PB/320', v(5850), '5.85'],
    ]),
    shipments: part(said, 'shipment', T, [
      ['T-0091', v('2027-01-06'), '06-Jan-27'], ['T-0092', v('2027-01-07'), '07-Jan-27'], ['T-0093', v('2027-01-09'), '09-Jan-27'], ['T-0094', v('2027-01-12'), '12-Jan-27'],
      ['T-0095', v('2027-01-21'), '21-Jan-27'], ['T-0096', v('2027-01-16'), '16-Jan-27'], ['T-0097', v('2027-01-18'), '18-Jan-27'], ['T-0098', v('2027-01-20'), '20-Jan-27'],
      ['T-0099', v('2027-01-25'), '25-Jan-27'], ['T-0100', v('2027-01-23'), '23-Jan-27'],
    ]),
    sites: part(said, 'site', S, ['Ambad Press', 'Indore Depot', 'Nagpur Depot', 'Hyderabad Godown', 'Lucknow Depot', 'Ahmedabad Depot'].map((x): Row => [x, v(x), x])),
    handling: {
      ...part(said, 'handling', M, [
        ['lie flat', v('text'), 'Cartons should lie flat, never on their edge.'],
        ['two tarpaulins', v('text'), 'so the load goes under two tarpaulins'],
        ['break the seal', v('text'), 'drivers are not to break the seal themselves; the depot in-charge does that'],
      ]),
      ...part(said, 'handling', S, [['last lorry taken in at 17:30', v('17:30'), 'Last lorry taken in at 17:30']]),
    },
    billed: {
      'PB/311': { state: 'value', freight: 24500, ccy: 'INR', pct: 4, fee: 650, feeCcy: 'INR' },
      'PB/312': { state: 'value', freight: 54000, ccy: 'INR', pct: 4, fee: 650, feeCcy: 'INR' },
      'PB/313': { state: 'value', freight: 122000, ccy: 'INR', pct: 4, fee: 650, feeCcy: 'INR' }, // 2 lorries x 61,000
      'PB/314': { state: 'value', freight: 96000, ccy: 'INR', pct: 4, fee: 650, feeCcy: 'INR' },
      'PB/315': ask('The price for this lane ran out on 12 January 2027 and the lorry loads on 19 January: a new price is needed.'),
      'PB/316': ask('Nandikesh Transport gave no price for a 20 ft SXL to Nagpur.'),
      'PB/317': { state: 'value', freight: 35400, ccy: 'INR', pct: 4, fee: 650, feeCcy: 'INR' },
      'PB/318': { state: 'value', freight: 40300, ccy: 'INR', pct: 4, fee: 650, feeCcy: 'INR' },
      'PB/319': { state: 'value', freight: 94500, ccy: 'INR', pct: 4, fee: 650, feeCcy: 'INR' },
      'PB/320': { state: 'value', freight: 33800, ccy: 'INR', pct: 4, fee: 650, feeCcy: 'INR' },
    },
    traps: [
      { phrase: 'about 3,100 lorry loads last year', file: C, why: 'background, not a term' },
      { phrase: 'refundable deposit of Rs 50,000/-', file: C, why: 'a deposit, not a charge or a penalty' },
      { phrase: 'good for Rs 40 lakh per lorry', file: C, why: 'insurance cover, not a penalty cap or a rate' },
      { phrase: '2.6 million books in November', file: M, why: 'output, not a weight or a term' },
      { phrase: 'no quote', file: R, why: 'not a price' },
    ],
  };
  return { id: 'w-1', simulated: true, label: 'Exercise-book maker, road, India', files, key, said };
}

// ------------------------------------------------------------------------------------------------------------ w-2
function w2(): Pack {
  const C = 'how_we_work_together.txt', A = 'stuffing_notes.txt', R = 'ocean_freight_list_Q1.csv', O = 'open_orders.csv', T = 'sailings.csv', S = 'addresses.csv', M = 'mail_export_office.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `HOW KAYALORA AND BRINEFIELD WORK TOGETHER
Paper KCE-4PL-26/03

This is a made-up paper for a trial. "We" are Kayalora Coir Exports Private Limited, Alappuzha. "You" are Brinefield Cargo Desk Private Limited, Kochi.

Who are we?
We weave coir mats and pack them for buyers overseas. There are 260 of us, and about 700 boxes went out last year.

From when, and until when?
We begin on 15 December 2026. The paper runs out on 14 December 2027.

What if one of us wants to stop sooner?
Then that side writes to the other three months ahead.

What do we owe you?
Two things. The first is the ocean freight, in dollars, just as it stands in the freight list for that line, port and box; you pay the line and we pay you back the same figure with no percentage on it. The second is for your desk: INR 4,200 per order. That is all.

When do we pay?
You send your bills on alternate Fridays. We have thirty days from the date on the bill.

When is a box late?
When it comes off the ship more than 48 hours behind plan. Nine boxes in ten have to be in time.

And if it is late?
USD 75 comes off your next bill for each late box.

What shows that the goods arrived?
The buyer's signed receipt. It should be in our inbox within 72 hours of the box being handed over.

Who insures the goods?
We do, for up to USD 2 million in a year.
` },
    { name: A, kind: 'annex', content: `STUFFING NOTES FOR COIR (made up, goes with paper KCE-4PL-26/03)

Coir drinks water. Before the first bale goes in, somebody stands in the box, has the doors shut and looks for daylight. A box that lets light in goes back to the yard.

Hooks tear the wrap. Bales are lifted by hand or belt only.

Hang moisture strips along both walls: eight in a 40' HC, four in a 20' GP.

The empty box has to be at the factory gate by 11:00, otherwise the stuffing gang has gone to another job.
` },
    { name: R, kind: 'rates', content: `Ocean freight list - Kayalora - made up,,,,,,
"One figure per container, everything the line charges is inside it",,,,,,
Shipping line,Port of loading,Port of discharge,Container,USD,Sailing from,Sailing until
Quillhaven Line,Cochin,Hamburg,40' HC,"2,480",1 January 2027,31 March 2027
Quillhaven Line,Cochin,Hamburg,20' GP,"1,420",1 January 2027,31 March 2027
Quillhaven Line,Cochin,Felixstowe,20' GP,"1,510",1 January 2027,31 March 2027
Tidemarrow Shipping,Cochin,Rotterdam,40' HC,"2,395",1 January 2027,31 March 2027
Tidemarrow Shipping,Cochin,Rotterdam,20' GP,"1,365",1 January 2027,31 March 2027
Tidemarrow Shipping,Cochin,Jebel Ali,20' GP,640,1 January 2027,31 March 2027
Osprelle Container Line,Cochin,Jebel Ali,20' GP,615,1 January 2027,31 March 2027
Osprelle Container Line,Cochin,Felixstowe,40' HC,"2,610",1 January 2027,31 March 2027
Osprelle Container Line,Cochin,New York,40' HC,"3,940",1 January 2027,31 March 2027
` },
    { name: O, kind: 'orders', content: `Open orders - made up - one order fills one container,,,,
Order,Port,What,Bales,Gross kg
K-2071,Hamburg,Door mats natural,690,"17,900"
K-2072,Rotterdam,Matting rolls 1 m,240,"9,150"
K-2073,Jebel Ali,Door mats printed,310,"8,640"
K-2074,New York,Rubber-backed mats,720,"18,420"
K-2075,Felixstowe,Door mats natural,335,"8,980"
K-2076,Rotterdam,Matting rolls 2 m,205,"9,800"
K-2076,Rotterdam,Door mats printed,275,"7,450"
K-2077,Jebel Ali,Matting rolls 1 m,220,"8,300"
K-2078,Hamburg,Geotextile rolls,180,"10,260"
K-2079,Felixstowe,Rubber-backed mats,705,"18,050"
` },
    { name: T, kind: 'shipments', content: `Sailing plan (made up),,,,,,,,
File no.,Our order,Line,Loads at,Discharges at,Box,Sails,Due in,State
BCD/26/0418,K-2071,Quillhaven Line,Cochin,Hamburg,40HC,2027-01-07,2027-02-03,booked
BCD/26/0419,K-2072,Tidemarrow Shipping,Cochin,Rotterdam,20GP,2027-01-09,2027-02-04,booked
BCD/26/0420,K-2073,Osprelle Container Line,Cochin,Jebel Ali,20GP,2027-01-12,2027-01-19,booked
BCD/26/0421,K-2074,Osprelle Container Line,Cochin,New York,40HC,2027-01-14,2027-02-16,booked
BCD/26/0422,K-2075,Quillhaven Line,Cochin,Felixstowe,20GP,2027-01-15,2027-02-10,booked
BCD/26/0423,K-2076,Tidemarrow Shipping,Cochin,Rotterdam,40HC,2027-01-19,2027-02-14,booked
BCD/26/0424,K-2077,Tidemarrow Shipping,Cochin,Jebel Ali,20GP,2027-01-21,2027-01-28,CANCELLED by the buyer
BCD/26/0425,K-2078,Quillhaven Line,Cochin,Hamburg,20GP,2027-01-28,2027-02-24,booked
BCD/26/0426,K-2079,Osprelle Container Line,Cochin,Felixstowe,40HC,2027-02-02,2027-02-27,booked
` },
    { name: S, kind: 'sites', content: `Address list (made up),,
Name,Town,Use
Kayalora Mat Works,Alappuzha,factory; boxes are stuffed here
Vembanad Box Yard,Kochi,empty and full containers wait here
Elbe Mat Store,Hamburg,buyer's store
Maas Mat Store,Rotterdam,buyer's store
Creek Trade Shed,Jebel Ali,buyer's shed
` },
    { name: M, kind: 'mail', content: `From: Export office, Kayalora
To: Bookings, Brinefield
Date: 23 December 2026
Subject: New York price, and a word on fees (made-up mail)

Hello,

The freight list has USD 3,940 for a 40' HC to New York with Osprelle Container Line. Their office has since written to us that the price for January sailings is USD 4,180. We have no corrected list and do not know which of the two stands. We have asked them.

You asked how it was before you. Our last agent took 3 per cent of the freight, and we never understood his bills. We are glad this paper is simpler.

Kind regards,
Export office
` },
  ];
  const said: Pack['said'] = { client: { file: C, words: 'Kayalora Coir Exports Private Limited' } };
  const D = '2027-01-01', q = 'Quillhaven Line|Cochin', t = 'Tidemarrow Shipping|Cochin', o = 'Osprelle Container Line|Cochin';
  const usd = (freight: number): Billed => ({ state: 'value', freight, ccy: 'USD', pct: 0, fee: 4200, feeCcy: 'INR' });
  const key: Key = {
    client: v('Kayalora Coir Exports Private Limited'),
    terms: part(said, 'term', C, [
      ['ref', v('KCE-4PL-26/03'), 'Paper KCE-4PL-26/03'],
      ['startAt', v('2026-12-15'), 'We begin on 15 December 2026.'],
      ['renewalAt', v('2027-12-14'), 'The paper runs out on 14 December 2027.'],
      ['noticeDays', ask('Given as three months, not in days.'), 'Then that side writes to the other three months ahead.'],
      ['paymentDays', v(30), 'We have thirty days from the date on the bill.'],
      ['podH', v(72), 'It should be in our inbox within 72 hours of the box being handed over.'],
      ['onTimeTarget', v(0.9), 'Nine boxes in ten have to be in time.'],
      ['penalty.perLate', ask('In dollars, not rupees.'), 'USD 75 comes off your next bill for each late box.'],
      ['late.ocean', v(48), 'When it comes off the ship more than 48 hours behind plan.'],
      ['charge.perShipment', v(4200), 'The second is for your desk: INR 4,200 per order.'],
    ]),
    rates: part(said, 'rate', R, [
      [`${q}|Hamburg|40' HC|${D}`, v(2480), '2,480'],
      [`${q}|Hamburg|20' GP|${D}`, v(1420), '1,420'],
      [`${q}|Felixstowe|20' GP|${D}`, v(1510), '1,510'],
      [`${t}|Rotterdam|40' HC|${D}`, v(2395), '2,395'],
      [`${t}|Rotterdam|20' GP|${D}`, v(1365), '1,365'],
      [`${t}|Jebel Ali|20' GP|${D}`, v(640), '640'],
      [`${o}|Jebel Ali|20' GP|${D}`, v(615), '615'],
      [`${o}|Felixstowe|40' HC|${D}`, v(2610), '2,610'],
      [`${o}|New York|40' HC|${D}`, ask('The list says USD 3,940, the export office mail says the line now asks USD 4,180.'), '3,940'],
    ]),
    orders: part(said, 'order', O, [
      ['K-2071', v(17900), '17,900'], ['K-2072', v(9150), '9,150'], ['K-2073', v(8640), '8,640'], ['K-2074', v(18420), '18,420'], ['K-2075', v(8980), '8,980'],
      ['K-2076', v(17250), '9,800'], ['K-2077', v(8300), '8,300'], ['K-2078', v(10260), '10,260'], ['K-2079', v(18050), '18,050'],
    ]),
    shipments: part(said, 'shipment', T, [
      ['BCD/26/0418', v('2027-02-03'), '2027-02-03'], ['BCD/26/0419', v('2027-02-04'), '2027-02-04'], ['BCD/26/0420', v('2027-01-19'), '2027-01-19'],
      ['BCD/26/0421', v('2027-02-16'), '2027-02-16'], ['BCD/26/0422', v('2027-02-10'), '2027-02-10'], ['BCD/26/0423', v('2027-02-14'), '2027-02-14'],
      ['BCD/26/0424', v('2027-01-28'), '2027-01-28'], ['BCD/26/0425', v('2027-02-24'), '2027-02-24'], ['BCD/26/0426', v('2027-02-27'), '2027-02-27'],
    ]),
    sites: part(said, 'site', S, ['Kayalora Mat Works', 'Vembanad Box Yard', 'Elbe Mat Store', 'Maas Mat Store', 'Creek Trade Shed'].map((x): Row => [x, v(x), x])),
    handling: part(said, 'handling', A, [
      ['looks for daylight', v('text'), 'somebody stands in the box, has the doors shut and looks for daylight'],
      ['by hand or belt only', v('text'), 'Bales are lifted by hand or belt only.'],
      ['moisture strips', v('text'), "Hang moisture strips along both walls: eight in a 40' HC, four in a 20' GP."],
      ['at the factory gate by 11:00', v('11:00'), 'The empty box has to be at the factory gate by 11:00'],
    ]),
    billed: {
      'K-2071': usd(2480),
      'K-2072': usd(1365),
      'K-2073': usd(615),
      'K-2074': ask('The freight list and the mail give different New York prices (USD 3,940 and USD 4,180).'),
      'K-2075': usd(1510),
      'K-2076': usd(2395),
      'K-2077': ask('The sailing is marked cancelled by the buyer: is anything to be billed?'),
      'K-2078': usd(1420),
      'K-2079': usd(2610),
    },
    traps: [
      { phrase: 'Our last agent took 3 per cent of the freight', file: M, why: 'an earlier agent, not this agreement' },
      { phrase: 'There are 260 of us, and about 700 boxes went out last year', file: C, why: 'background' },
      { phrase: 'for up to USD 2 million in a year', file: C, why: 'insurance cover' },
    ],
  };
  return { id: 'w-2', simulated: true, label: 'Coir mat exporter, sea, from Cochin', files, key, said };
}

// ------------------------------------------------------------------------------------------------------------ w-3
function w3(): Pack {
  const C = 'air_service_terms_VSW-CPF-112.txt', R = 'airline_prices.csv', O = 'export_orders_wk1-4.csv', T = 'flight_plan.csv', S = 'locations.csv', M1 = 'mail_carton_care.txt', M2 = 'mail_order_1145.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `AIR SERVICE TERMS                                   VSW/CPF/112
Fictional companies, made-up figures.

Parties
  Verisnap Sensor Works Private Limited, Bengaluru ("Verisnap")
  Cloudpier Coordination LLP, Chennai ("Cloudpier")

Duration
  Start            15 December 2026
  End              14 June 2028
  Leaving early    30 days' notice in writing, from either party

Money
  Cloudpier books the flight and pays the airline. It then bills Verisnap for what the airline charged, which is the airline's price per kilo times the gross weight on Verisnap's order sheet, plus 7.5% of that amount for its own work. No booking fee and no file fee is taken. Sensors are heavy for their size, so volume weight never comes into it. All amounts are in Indian rupees, before tax.
  Verisnap settles every bill within 20 days of its date.

Service
  A shipment is late once it lands over 12 hours behind plan.
  From 1 April 2027 at least 96% of shipments are to be on time; until then the parties only watch the figure.
  Signed proof of delivery reaches Verisnap within 24 hours of the handover.

When something goes wrong
  Level        First answer     Put right
  Critical     1 hour           8 hours
  High         2 hours          24 hours
  Medium       6 hours          3 working days

Background
  Verisnap employs 140 people and has built pressure sensors since 2009. Its goods are insured under its own policy for 110 per cent of the invoice value.
` },
    { name: R, kind: 'rates', content: `Airline prices for Verisnap - fictional / made up,,,
"Rs per kg gross, fuel and security included, any weight",,,
"Flights from 15 December 2026 through 28 February 2027",,,
Route,Aerolune Cargo,Skyvane Freighters,Kestrelle Air
BLR-FRA,312,298.50,305
BLR-SIN,118,,112.50
BLR-ORD,455,468,no quote
BLR-NBO,,236,241
BLR-NRT,274,,266
` },
    { name: O, kind: 'orders', content: `Verisnap export orders (made up),,,,,
Sales order,Ship to,Part,Pcs,Net kg,Gross kg
VS26-1140,Frankfurt,PS-40 sensor,920,161,184
VS26-1141,Singapore,PS-12 sensor,300,54,62.5
VS26-1141,Singapore,Mounting ring,800,37,41.5
VS26-1142,Chicago,PS-40 sensor,1180,207,236
VS26-1143,Nairobi,PT-7 transmitter,95,81,95
VS26-1144,Tokyo,PS-12 sensor,610,112,128
VS26-1144,Tokyo,PT-7 transmitter,75,66,77
VS26-1144,Tokyo,Cable set,140,31,35
VS26-1145,Frankfurt,PT-7 transmitter,150,131,150
VS26-1146,Chicago,Mounting ring,1500,69,78
VS26-1147,Singapore,PS-40 sensor,1550,272,310.4
VS26-1148,Frankfurt,PS-12 sensor,420,77.5,88.6
VS26-1149,Tokyo,Cable set,230,50,57
` },
    { name: T, kind: 'shipments', content: `Flight plan January 2027 (made up),,,,,,
Cloudpier ref,Airline,Sales order,Ex,To,Takes off,Lands
CP7701,Skyvane Freighters,VS26-1140,BLR,FRA,Tue 5 Jan 2027,Wed 6 Jan 2027
CP7702,Kestrelle Air,VS26-1141,BLR,SIN,Thu 7 Jan 2027,Fri 8 Jan 2027
CP7703,Aerolune Cargo,VS26-1142,BLR,ORD,Mon 11 Jan 2027,Wed 13 Jan 2027
CP7704,Skyvane Freighters,VS26-1143,BLR,NBO,Tue 12 Jan 2027,Thu 14 Jan 2027
CP7705,Kestrelle Air,VS26-1144,BLR,NRT,Mon 18 Jan 2027,Tue 19 Jan 2027
CP7706,Aerolune Cargo,VS26-1145,BLR,FRA,Wed 20 Jan 2027,Thu 21 Jan 2027
CP7707,Kestrelle Air,VS26-1146,BLR,ORD,Thu 21 Jan 2027,Sat 23 Jan 2027
CP7708,Aerolune Cargo,VS26-1147,BLR,SIN,Fri 22 Jan 2027,Sat 23 Jan 2027
CP7709,Kestrelle Air,VS26-1148,BLR,FRA,Mon 25 Jan 2027,Tue 26 Jan 2027
CP7710,Aerolune Cargo,VS26-1149,BLR,NRT,Wed 27 Jan 2027,Thu 28 Jan 2027
` },
    { name: S, kind: 'sites', content: `Locations (made up),,
Location,City,Nearest airport
Peenya Sensor Plant,Bengaluru,BLR
Rhine-Main Test Lab,Frankfurt,FRA
Jurong Parts Hub,Singapore,SIN
Lakeside Assembly,Chicago,ORD
Nairobi Service Bench,Nairobi,NBO
Narita Parts Hub,Tokyo,NRT
` },
    { name: M1, kind: 'mail', content: `From: Shipping bay, Verisnap
To: Operations, Cloudpier
Sent: 18 December 2026
Subject: Treating our cartons well (made-up mail)

Hi all,

Since you are new to us, here is what we tell every trucker and every cargo shed.

Magnets ruin the parts. Park the cartons at least a metre away from motors and loudspeakers.
Each carton has a tilt dot. If the dot is red when you take the carton over, note it on the airway bill.
Our bay closes early: collect from the plant no later than 15:30.

Last year 11 cartons out of 4,000 came back damaged, and we would like fewer.

Thanks,
Shipping bay
` },
    { name: M2, kind: 'mail', content: `From: Sales support, Verisnap
To: Operations, Cloudpier
Sent: 24 December 2026
Subject: VS26-1145 has grown (made-up mail)

Hi,

The lab in Frankfurt has asked for more transmitters on VS26-1145. It will now weigh 172 kg gross, not the 150 kg on the order sheet. The new sheet is not out yet.

Everything else on the sheet is unchanged.

Sales support
` },
  ];
  const said: Pack['said'] = { client: { file: C, words: 'Verisnap Sensor Works Private Limited' } };
  const D = '2026-12-15', a = 'Aerolune Cargo|BLR', s = 'Skyvane Freighters|BLR', k = 'Kestrelle Air|BLR';
  const inr = (freight: number): Billed => ({ state: 'value', freight, ccy: 'INR', pct: 7.5, fee: 0, feeCcy: 'INR' });
  const key: Key = {
    client: v('Verisnap Sensor Works Private Limited'),
    terms: part(said, 'term', C, [
      ['ref', v('VSW/CPF/112'), 'VSW/CPF/112'],
      ['startAt', v('2026-12-15'), 'Start 15 December 2026'],
      ['renewalAt', v('2028-06-14'), 'End 14 June 2028'],
      ['noticeDays', v(30), "30 days' notice in writing, from either party"],
      ['paymentDays', v(20), 'Verisnap settles every bill within 20 days of its date.'],
      ['podH', v(24), 'Signed proof of delivery reaches Verisnap within 24 hours of the handover.'],
      ['onTimeTarget', ask('96% holds only from 1 April 2027; before that there is no target.'), 'From 1 April 2027 at least 96% of shipments are to be on time; until then the parties only watch the figure.'],
      ['late.air', v(12), 'A shipment is late once it lands over 12 hours behind plan.'],
      ['ackH.critical', v(1), 'Critical 1 hour 8 hours'],
      ['resolveH.critical', v(8), 'Critical 1 hour 8 hours'],
      ['ackH.high', v(2), 'High 2 hours 24 hours'],
      ['resolveH.high', v(24), 'High 2 hours 24 hours'],
      ['ackH.medium', v(6), 'Medium 6 hours 3 working days'],
      ['resolveH.medium', ask('Given in working days, and the working day is not said.'), 'Medium 6 hours 3 working days'],
      ['charge.pct', v(7.5), 'plus 7.5% of that amount for its own work'],
    ]),
    rates: part(said, 'rate', R, [
      [`${a}|FRA|*|${D}`, v(312), '312'],
      [`${s}|FRA|*|${D}`, v(298.5), '298.50'],
      [`${k}|FRA|*|${D}`, v(305), '305'],
      [`${a}|SIN|*|${D}`, v(118), '118'],
      [`${k}|SIN|*|${D}`, v(112.5), '112.50'],
      [`${a}|ORD|*|${D}`, v(455), '455'],
      [`${s}|ORD|*|${D}`, v(468), '468'],
      [`${s}|NBO|*|${D}`, v(236), '236'],
      [`${k}|NBO|*|${D}`, v(241), '241'],
      [`${a}|NRT|*|${D}`, v(274), '274'],
      [`${k}|NRT|*|${D}`, v(266), '266'],
    ]),
    orders: part(said, 'order', O, [
      ['VS26-1140', v(184), '184'], ['VS26-1141', v(104), '62.5'], ['VS26-1142', v(236), '236'], ['VS26-1143', v(95), '95'], ['VS26-1144', v(240), '128'],
      ['VS26-1145', ask('The order sheet says 150 kg, a later mail says 172 kg.'), '150'],
      ['VS26-1146', v(78), '78'], ['VS26-1147', v(310.4), '310.4'], ['VS26-1148', v(88.6), '88.6'], ['VS26-1149', v(57), '57'],
    ]),
    shipments: part(said, 'shipment', T, [
      ['CP7701', v('2027-01-06'), 'Wed 6 Jan 2027'], ['CP7702', v('2027-01-08'), 'Fri 8 Jan 2027'], ['CP7703', v('2027-01-13'), 'Wed 13 Jan 2027'], ['CP7704', v('2027-01-14'), 'Thu 14 Jan 2027'],
      ['CP7705', v('2027-01-19'), 'Tue 19 Jan 2027'], ['CP7706', v('2027-01-21'), 'Thu 21 Jan 2027'], ['CP7707', v('2027-01-23'), 'Sat 23 Jan 2027'], ['CP7708', v('2027-01-23'), 'Sat 23 Jan 2027'],
      ['CP7709', v('2027-01-26'), 'Tue 26 Jan 2027'], ['CP7710', v('2027-01-28'), 'Thu 28 Jan 2027'],
    ]),
    sites: part(said, 'site', S, ['Peenya Sensor Plant', 'Rhine-Main Test Lab', 'Jurong Parts Hub', 'Lakeside Assembly', 'Nairobi Service Bench', 'Narita Parts Hub'].map((x): Row => [x, v(x), x])),
    handling: part(said, 'handling', M1, [
      ['a metre away from motors', v('text'), 'Park the cartons at least a metre away from motors and loudspeakers.'],
      ['note it on the airway bill', v('text'), 'If the dot is red when you take the carton over, note it on the airway bill.'],
      ['no later than 15:30', v('15:30'), 'collect from the plant no later than 15:30'],
    ]),
    billed: {
      'VS26-1140': inr(54924),   // 184 x 298.50
      'VS26-1141': inr(11700),   // 104 x 112.50
      'VS26-1142': inr(107380),  // 236 x 455
      'VS26-1143': inr(22420),   // 95 x 236
      'VS26-1144': inr(63840),   // 240 x 266
      'VS26-1145': ask('The price is per kg and the weight is in doubt: 150 kg on the order sheet, 172 kg in the mail.'),
      'VS26-1146': ask('Kestrelle Air gave no price for BLR-ORD.'),
      'VS26-1147': inr(36627.2), // 310.4 x 118
      'VS26-1148': inr(27023),   // 88.6 x 305
      'VS26-1149': inr(15618),   // 57 x 274
    },
    traps: [
      { phrase: 'for 110 per cent of the invoice value', file: C, why: 'insurance, not a charge' },
      { phrase: 'No booking fee and no file fee is taken', file: C, why: 'says there is no fixed amount' },
      { phrase: 'employs 140 people', file: C, why: 'background' },
      { phrase: '11 cartons out of 4,000 came back damaged', file: M1, why: 'background, not a target' },
      { phrase: 'no quote', file: R, why: 'not a price' },
    ],
  };
  return { id: 'w-3', simulated: true, label: 'Sensor maker, air, from Bengaluru', files, key, said };
}

// ------------------------------------------------------------------------------------------------------------ w-4
function w4(): Pack {
  const C = 'framework_road_SH-PL_14-2026.txt', A = 'annex_1_loading_and_invoicing.txt', R = 'haulage_prices_2027_H1.csv', O = 'seed_orders_jan.csv', T = 'tour_list.csv', S = 'warehouses.csv', M = 'mail_management.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `FRAMEWORK FOR ROAD TRANSPORT
Number SH-PL 14/2026

(Made-up text for an exercise; the firms below do not exist.)

Hollerbeck Saatgut GmbH, Erfurt, in the following: the Seed House
Fennmark Vervoersplanning B.V., Utrecht, in the following: the Planner

§ 1 Duration
The framework applies from 01.01.2027 and ends on 31.12.2028. A party that wishes to end it earlier gives 42 days' notice by letter.

§ 2 Work of the Planner
The Planner chooses the haulier from the price list, orders the truck and follows it until it is unloaded.

§ 3 Money
The haulier's invoice passes through the Planner to the Seed House. What the Planner receives for its own work is laid down in a separate letter between the two managements and is not repeated here. The Planner's invoices are due 30 days after the invoice date.

§ 4 Punctuality
A truck is late if it arrives over 3 hours after the agreed time. 97 of 100 trucks shall be punctual. For each late truck the Planner credits 60 euros, but never more than 10 per cent of the haulage of that month.

§ 5 Consignment note
The signed CMR note is with the Seed House 24 hours after unloading at the latest.

§ 6 Other
The Seed House has 85 employees and sold 11.400 tonnes of seed in the last season. Annex 1 is part of this framework.
` },
    { name: A, kind: 'annex', content: `ANNEX 1 TO FRAMEWORK SH-PL 14/2026 - LOADING AND INVOICING (made up)

1. The trailer comes swept and dry. A trailer with old grain on the floor is sent away.
2. Seed never shares a truck with fertiliser, animal feed or anything that smells.
3. Big bags get two straps per row.
4. One invoice per calendar week, by e-mail as PDF. Invoices are due 14 days after the invoice date.
` },
    { name: R, kind: 'rates', content: `"Haulage prices, first half of 2027 (made up)",,,,
"Euro per truck and trip, tolls and diesel included, valid from 01.01.2027 to 30.06.2027",,,,
Haulier,From,To,Vehicle,Price
Trautwerk Spedition,Erfurt,Lyon,Semi-trailer,"1.480,00"
Trautwerk Spedition,Erfurt,Wroclaw,Semi-trailer,"790,00"
Trautwerk Spedition,Erfurt,Utrecht,12-t truck,"610,00"
Koboldt Linie,Erfurt,Lyon,Semi-trailer,"1.445,00"
Koboldt Linie,Erfurt,Utrecht,Semi-trailer,"870,00"
Koboldt Linie,Erfurt,Aarhus,Semi-trailer,"1.265,00"
Velmara Trans,Erfurt,Wroclaw,Semi-trailer,"765,00"
Velmara Trans,Erfurt,Wroclaw,12-t truck,"520,00"
Velmara Trans,Erfurt,Graz,Semi-trailer,"1.120,00"
` },
    { name: O, kind: 'orders', content: `Seed orders January 2027 (made up),,,
Order,Customer town,Seed,Load
A-5521,Lyon,Winter rape in big bags,"21,6 t"
A-5522,Wroclaw,Field beans in sacks,6.200 kg
A-5523,Utrecht,Grass mixture in big bags,"18,45 t"
A-5524,Graz,Spring barley in big bags,19 t
A-5525,Aarhus,Clover in sacks,480
A-5526,Lyon,Spring wheat in big bags,"12,5 t"
A-5526,Lyon,Peas in sacks,7.350 kg
A-5527,Utrecht,Clover in sacks,5.900 kg
A-5528,Wroclaw,Spring barley in big bags,"22,3 t"
` },
    { name: T, kind: 'shipments', content: `Tour list (made up),,,,,,,
Tour,Haulier,Vehicle,From,To,For order,Loading day,Unloading day
R27-003,Trautwerk Spedition,Semi-trailer,Erfurt,Lyon,A-5521,11.01.2027,13.01.2027
R27-004,Velmara Trans,12-t truck,Erfurt,Wroclaw,A-5522,12.01.2027,13.01.2027
R27-005,Koboldt Linie,Semi-trailer,Erfurt,Utrecht,A-5523,13.01.2027,14.01.2027
R27-006,Velmara Trans,Semi-trailer,Erfurt,Graz,A-5524,18.01.2027,19.01.2027
R27-007,Koboldt Linie,Semi-trailer,Erfurt,Aarhus,A-5525,19.01.2027,21.01.2027
R27-008,Koboldt Linie,Semi-trailer,Erfurt,Lyon,A-5526,20.01.2027,22.01.2027
R27-009,Trautwerk Spedition,12-t truck,Erfurt,Utrecht,A-5527,21.01.2027,22.01.2027
R27-010,Trautwerk Spedition,Semi-trailer,Erfurt,Wroclaw,A-5528,25.01.2027,26.01.2027
` },
    { name: S, kind: 'sites', content: `Warehouses (made up),,
Warehouse,Town,Remarks
Saatlager Erfurt Nord,Erfurt,loading point for all tours
Depot Rhone,Lyon,trucks are unloaded until 14:00 at the latest
Magazyn Odra,Wroclaw,
Loods Vecht,Utrecht,
Lager Mur,Graz,
Lager Aarhus Havn,Aarhus,
` },
    { name: M, kind: 'mail', content: `From: Management, Hollerbeck Saatgut
To: Management, Fennmark
Date: 21.12.2026
Subject: Open point before we start (made-up mail)

Good day,

The framework is signed, the tours for January are planned. One point is still open: the letter about your remuneration has not been written. In our meeting you named 6 per cent on top of the haulage. My own note of the same meeting says 35 euros per tour and no percentage. Let us settle this in the first week of January and put it on paper.

We wish you a quiet end of the year.

Management, Hollerbeck Saatgut
` },
  ];
  const said: Pack['said'] = { client: { file: C, words: 'Hollerbeck Saatgut GmbH' } };
  const D = '2027-01-01', tr = 'Trautwerk Spedition|Erfurt', ko = 'Koboldt Linie|Erfurt', ve = 'Velmara Trans|Erfurt';
  const open = ask('The files do not settle what the client pays the coordinator: the letter is not written, and the mail names both 6 per cent and 35 euros a tour.');
  const key: Key = {
    client: v('Hollerbeck Saatgut GmbH'),
    terms: {
      ...part(said, 'term', C, [
        ['ref', v('SH-PL 14/2026'), 'Number SH-PL 14/2026'],
        ['startAt', v('2027-01-01'), 'The framework applies from 01.01.2027'],
        ['renewalAt', v('2028-12-31'), 'ends on 31.12.2028'],
        ['noticeDays', v(42), "A party that wishes to end it earlier gives 42 days' notice by letter."],
        ['paymentDays', ask('The framework says 30 days, its annex 1 says 14.'), "The Planner's invoices are due 30 days after the invoice date."],
        ['podH', v(24), 'The signed CMR note is with the Seed House 24 hours after unloading at the latest.'],
        ['onTimeTarget', v(0.97), '97 of 100 trucks shall be punctual.'],
        ['late.road', v(3), 'A truck is late if it arrives over 3 hours after the agreed time.'],
        ['penalty.perLate', ask('In euros, not rupees.'), 'For each late truck the Planner credits 60 euros'],
        ['penalty.cap', ask('A share of the month\'s haulage, not an amount.'), 'never more than 10 per cent of the haulage of that month'],
      ]),
      ...part(said, 'term', M, [
        ['charge.pct', ask('Only in a mail, and contradicted there: 6 per cent, or no percentage.'), 'In our meeting you named 6 per cent on top of the haulage.'],
        ['charge.perShipment', ask('Only in a mail, and contradicted there: 35 euros per tour, or a percentage.'), 'My own note of the same meeting says 35 euros per tour and no percentage.'],
      ]),
    },
    rates: part(said, 'rate', R, [
      [`${tr}|Lyon|Semi-trailer|${D}`, v(1480), '1.480,00'],
      [`${tr}|Wroclaw|Semi-trailer|${D}`, v(790), '790,00'],
      [`${tr}|Utrecht|12-t truck|${D}`, v(610), '610,00'],
      [`${ko}|Lyon|Semi-trailer|${D}`, v(1445), '1.445,00'],
      [`${ko}|Utrecht|Semi-trailer|${D}`, v(870), '870,00'],
      [`${ko}|Aarhus|Semi-trailer|${D}`, v(1265), '1.265,00'],
      [`${ve}|Wroclaw|Semi-trailer|${D}`, v(765), '765,00'],
      [`${ve}|Wroclaw|12-t truck|${D}`, v(520), '520,00'],
      [`${ve}|Graz|Semi-trailer|${D}`, v(1120), '1.120,00'],
    ]),
    orders: part(said, 'order', O, [
      ['A-5521', v(21600), '21,6 t'], ['A-5522', v(6200), '6.200 kg'], ['A-5523', v(18450), '18,45 t'], ['A-5524', v(19000), '19 t'],
      ['A-5525', ask('480 stands without a unit: kilos or sacks?'), '480'],
      ['A-5526', v(19850), '12,5 t'], ['A-5527', v(5900), '5.900 kg'], ['A-5528', v(22300), '22,3 t'],
    ]),
    shipments: part(said, 'shipment', T, [
      ['R27-003', v('2027-01-13'), '13.01.2027'], ['R27-004', v('2027-01-13'), '13.01.2027'], ['R27-005', v('2027-01-14'), '14.01.2027'], ['R27-006', v('2027-01-19'), '19.01.2027'],
      ['R27-007', v('2027-01-21'), '21.01.2027'], ['R27-008', v('2027-01-22'), '22.01.2027'], ['R27-009', v('2027-01-22'), '22.01.2027'], ['R27-010', v('2027-01-26'), '26.01.2027'],
    ]),
    sites: part(said, 'site', S, ['Saatlager Erfurt Nord', 'Depot Rhone', 'Magazyn Odra', 'Loods Vecht', 'Lager Mur', 'Lager Aarhus Havn'].map((x): Row => [x, v(x), x])),
    handling: {
      ...part(said, 'handling', A, [
        ['swept and dry', v('text'), 'The trailer comes swept and dry.'],
        ['never shares a truck', v('text'), 'Seed never shares a truck with fertiliser, animal feed or anything that smells.'],
        ['two straps per row', v('text'), 'Big bags get two straps per row.'],
      ]),
      ...part(said, 'handling', S, [['until 14:00 at the latest', v('14:00'), 'trucks are unloaded until 14:00 at the latest']]),
    },
    billed: Object.fromEntries(['A-5521', 'A-5522', 'A-5523', 'A-5524', 'A-5525', 'A-5526', 'A-5527', 'A-5528'].map((x) => [x, open])),
    traps: [
      { phrase: 'sold 11.400 tonnes of seed in the last season', file: C, why: 'background' },
      { phrase: 'has 85 employees', file: C, why: 'background' },
    ],
  };
  return { id: 'w-4', simulated: true, label: 'Seed house, road, Europe', files, key, said };
}

export function billPacks4(): Pack[] { return [w1(), w2(), w3(), w4()]; }
