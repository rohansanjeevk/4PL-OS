// Four made-up client packs and their answer keys (#1544), written and checked by helpers who had not seen the crew's rules or
// the checks on the reading step. Every company, person, price, reference and date is invented. They are for one run only, of
// the rules alone beside the rules with Claude (tests/logic/setupreaderlive.ts): until it has been made, do not read them,
// score them or change anything because of them.
// Four made-up client packs with orders to bill, and their answer keys. Every company, person, price and reference is invented.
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
const no = (reason: string): Billed => ({ state: 'ask', reason });
const at = (file: string, m: Record<string, string>) => Object.fromEntries(Object.entries(m).map(([k, words]) => [k, { file, words }]));

/* ---------------------------------------------------------------- y-1  Bengaluru, diagnostic kits by air (hard) */

const y1: Pack = {
  id: 'y-1', simulated: true, label: 'Diagnostic kits by air, Bengaluru',
  files: [
    { name: 'RVA_Quillhaven_agreement.txt', kind: 'contract', content: `AGREEMENT FOR AIR FREIGHT CO-ORDINATION
(a made-up document between made-up companies)

Our file: RVA/LOG/2026-07

This is made between Rogavid Assays Private Limited, Peenya, Bengaluru ("we", "Rogavid") and Quillhaven Freight Desk LLP (the "Coordinator"). Rogavid has made diagnostic kits since 2009, employs 140 people and turned over ₹48 crore last year.

1. Life of the agreement
It takes effect on the first of August 2026 and lapses on 31 July 2027 unless both of us sign for another year. Either of us may walk away sooner by giving the other sixty days in writing.

2. The work
The Coordinator picks the airline from the tariff sheet we share, books the space, watches the consignment to the consignee's door and tells us when it slips.

3. Money
We do not want to be left guessing at a mark-up. Whatever the carrier charges for a consignment comes to us at cost. To that the Coordinator adds seven and a half per cent of the same figure, and a further ₹450 for each order it handles, however many cartons are in it. GST is extra.
The bill is raised when the consignment is delivered. Our accounts team releases the money 45 days after the date on it.

4. Being on time
A reagent that sits on a hot apron is scrap. We expect 97 of every 100 consignments to land when planned. One that lands more than four hours behind plan is late. For each late consignment that is the Coordinator's doing, ₹1,500 comes off its next bill; in any month these deductions stop at five per cent of that month's billing.

5. When something goes wrong
We call a problem critical when the cold chain is broken or a hospital is about to run out. The Coordinator picks up a critical problem within one hour and has it put right within eight.

6. Care of the goods
Kits stay between 2 and 8 °C from our dock to the consignee's fridge, so no box waits on the tarmac. Boxes with dry ice are not to be stacked more than two high.

7. Cover
The Coordinator carries liability insurance of ₹2 crore.

Signed for Rogavid: Hemalatha Byregowda, Head of Supply
Signed for Quillhaven: Prosenjit Lahkar
` },
    { name: 'air_tariff_2026-27.csv', kind: 'rates', content: `Rogavid air tariff - made-up figures,,,,,,,
Fuel and security are inside the price,,,,,,,
Airline / agent,Ex,To,Charged by,Price,Cur.,Good from,Good until
Skyfern Cargo,Bengaluru,Delhi,kg,62.50,INR,01-Oct-2026,31-Mar-2027
Brisewing Express,Bengaluru,Delhi,consignment,14800,INR,01-Oct-2026,31-Mar-2027
Skyfern Cargo,Bengaluru,Guwahati,kg,88.00,INR,01-Oct-2026,31-Mar-2027
Altimar Air,Bengaluru,Nairobi,kg,3.10,USD,01-Oct-2026,31-Mar-2027
Altimar Air,Bengaluru,Dubai,kg,1.85,USD,01-Jul-2026,15-Dec-2026
Altimar Air,Bengaluru,Frankfurt,kg,3.42,USD,01-Oct-2026,31-Mar-2027
Brisewing Express,Bengaluru,Singapore,consignment,640,USD,01-Nov-2026,31-Mar-2027
Skyfern Cargo,Bengaluru,Colombo,consignment,415,USD,01-Nov-2026,31-Mar-2027
` },
    { name: 'dispatch_orders_Dec.csv', kind: 'orders', content: `Dispatch orders (made-up data),,,,,
SO no.,Line,Kit,Cartons,Gross wt of line,UoM
RV-5101,1,Dengue NS1 rapid,40,120,KG
RV-5101,2,Malaria Pf/Pv rapid,28,84,KG
RV-5102,1,HIV 1/2 rapid,100,310,KG
RV-5103,1,HbA1c cartridge,37,148,KG
RV-5104,1,Troponin I strip,25,95,KG
RV-5105,1,Typhoid IgM,18,72,KG
RV-5106,1,CRP latex,20,55,KG
RV-5106,2,ASO latex,22,60.5,KG
RV-5106,3,RF latex,9,24.5,KG
RV-5107,1,Vitamin D ELISA,36,118,KG
RV-5107,2,Ferritin ELISA,30,94,KG
RV-5107,3,Control vials,1,2500,G
RV-5108,1,Pregnancy strip (bulk),22,66,KG
` },
    { name: 'flight_watch.csv', kind: 'shipments', content: `Flight watch - made up,,,,,,,
Consignment,SO,Carrier,Off,On,Leaves (dd.mm.yy),Lands (dd.mm.yy),Now
RVX-901,RV-5101,Skyfern Cargo,BLR,DEL,28.12.26,28.12.26,Booked
RVX-902,RV-5102,Altimar Air,BLR,NBO,29.12.26,30.12.26,Booked
RVX-903,RV-5103,Brisewing Express,BLR,SIN,29.12.26,30.12.26,Booked
RVX-904,RV-5104,Altimar Air,BLR,DXB,30.12.26,31.12.26,Booked
RVX-905,RV-5105,Skyfern Cargo,BLR,GAU,02.01.27,03.01.27,Packing
RVX-906,RV-5106,Brisewing Express,BLR,DEL,04.01.27,04.01.27,Packing
RVX-907,RV-5107,Altimar Air,BLR,FRA,05.01.27,07.01.27,Awaiting labels
RVX-908,RV-5108,Skyfern Cargo,BLR,CMB,08.01.27,08.01.27,Awaiting labels
` },
    { name: 'places.csv', kind: 'sites', content: `Where our kits start and stop (made up),,,
Place,Town,Airport,Remarks
Peenya Plant,Bengaluru,BLR (Bengaluru),Cold room on the ground floor
Okhla Kit Depot,Delhi,DEL (Delhi),The last van is let in at 16:30
Azara Cold Store,Guwahati,GAU (Guwahati),Generator on site
Industrial Area Lab Store,Nairobi,NBO (Nairobi),Run by our distributor
` },
    { name: 'mail_from_Hemalatha.txt', kind: 'mail', content: `(made-up mail)
From: Hemalatha Byregowda
To: Prosenjit Lahkar
Date: 24 December 2026
Subject: before the holidays

Dear Prosenjit,

Three small things.

RV-5105 for Guwahati has grown. The lab has added cartons and the store now tells me 90 kg; the order sheet has not been touched yet, and the store will weigh it again on Wednesday.

Somebody in accounts still has the nine per cent you first quoted us in May on his spreadsheet. Ignore him, the signed paper is what counts.

For anyone new on your side: our airport codes are explained in the list of places, and Dubai, Singapore, Frankfurt and Colombo are DXB, SIN, FRA and CMB.

Have a quiet week,
Hemalatha
` },
  ],
  key: {
    client: v('Rogavid Assays Private Limited'),
    terms: {
      ref: v('RVA/LOG/2026-07'), startAt: v('2026-08-01'), renewalAt: v('2027-07-31'), noticeDays: v(60), paymentDays: v(45),
      onTimeTarget: v(0.97), 'late.air': v(4), 'penalty.perLate': ask("It is taken off only when the lateness is the Coordinator's own doing."), 'penalty.cap': ask('The cap is a percentage of the month\'s billing, not an amount in rupees.'),
      'ackH.critical': v(1), 'resolveH.critical': v(8), 'charge.pct': v(7.5), 'charge.perShipment': v(450),
    },
    rates: {
      'Skyfern Cargo|Bengaluru|Delhi|*|2026-10-01': v(62.5),
      'Brisewing Express|Bengaluru|Delhi|*|2026-10-01': v(14800),
      'Skyfern Cargo|Bengaluru|Guwahati|*|2026-10-01': v(88),
      'Altimar Air|Bengaluru|Nairobi|*|2026-10-01': v(3.1),
      'Altimar Air|Bengaluru|Dubai|*|2026-07-01': ask('This price ran out on 15 December 2026 and a consignment on it leaves on 30 December.'),
      'Altimar Air|Bengaluru|Frankfurt|*|2026-10-01': v(3.42),
      'Brisewing Express|Bengaluru|Singapore|*|2026-11-01': v(640),
      'Skyfern Cargo|Bengaluru|Colombo|*|2026-11-01': v(415),
    },
    orders: {
      'RV-5101': v(204), 'RV-5102': v(310), 'RV-5103': v(148), 'RV-5104': v(95),
      'RV-5105': ask('The order sheet says 72 kg and a later mail says 90 kg, to be weighed again.'),
      'RV-5106': v(140), 'RV-5107': v(214.5), 'RV-5108': v(66),
    },
    shipments: {
      'RVX-901': v('2026-12-28'), 'RVX-902': v('2026-12-30'), 'RVX-903': v('2026-12-30'), 'RVX-904': v('2026-12-31'),
      'RVX-905': v('2027-01-03'), 'RVX-906': v('2027-01-04'), 'RVX-907': v('2027-01-07'), 'RVX-908': v('2027-01-08'),
    },
    sites: { 'Peenya Plant': v('Peenya Plant'), 'Okhla Kit Depot': v('Okhla Kit Depot'), 'Azara Cold Store': v('Azara Cold Store'), 'Industrial Area Lab Store': v('Industrial Area Lab Store') },
    handling: { 'between 2 and 8': v('text'), 'stacked more than two high': v('text'), 'last van is let in at 16:30': v('16:30') },
    traps: [
      { phrase: 'nine per cent you first quoted us', file: 'mail_from_Hemalatha.txt', why: 'An early quote, replaced by the signed agreement.' },
      { phrase: 'liability insurance of ₹2 crore', file: 'RVA_Quillhaven_agreement.txt', why: 'Insurance cover, not a penalty cap.' },
      { phrase: 'turned over ₹48 crore last year', file: 'RVA_Quillhaven_agreement.txt', why: 'Turnover, not a term.' },
      { phrase: 'five per cent of that month\'s billing', file: 'RVA_Quillhaven_agreement.txt', why: 'Limit on deductions, not the charge.' },
    ],
    billed: {
      'RV-5101': { state: 'value', freight: 12750, ccy: 'INR', pct: 7.5, fee: 450, feeCcy: 'INR' },
      'RV-5102': { state: 'value', freight: 961, ccy: 'USD', pct: 7.5, fee: 450, feeCcy: 'INR' },
      'RV-5103': { state: 'value', freight: 640, ccy: 'USD', pct: 7.5, fee: 450, feeCcy: 'INR' },
      'RV-5104': no('The Dubai price ended on 15 December 2026, before this consignment leaves; a new price is needed.'),
      'RV-5105': no('The price is per kg and the weight is 72 kg in the order sheet but 90 kg in a later mail; the final weight is needed.'),
      'RV-5106': { state: 'value', freight: 14800, ccy: 'INR', pct: 7.5, fee: 450, feeCcy: 'INR' },
      'RV-5107': { state: 'value', freight: 733.59, ccy: 'USD', pct: 7.5, fee: 450, feeCcy: 'INR' },
      'RV-5108': { state: 'value', freight: 415, ccy: 'USD', pct: 7.5, fee: 450, feeCcy: 'INR' },
    },
  },
  said: {
    ...at('RVA_Quillhaven_agreement.txt', {
      client: 'This is made between Rogavid Assays Private Limited, Peenya, Bengaluru',
      'term ref': 'Our file: RVA/LOG/2026-07',
      'term startAt': 'It takes effect on the first of August 2026 and lapses on 31 July 2027 unless both of us sign for another year.',
      'term renewalAt': 'It takes effect on the first of August 2026 and lapses on 31 July 2027 unless both of us sign for another year.',
      'term noticeDays': 'Either of us may walk away sooner by giving the other sixty days in writing.',
      'term paymentDays': 'Our accounts team releases the money 45 days after the date on it.',
      'term onTimeTarget': 'We expect 97 of every 100 consignments to land when planned.',
      'term late.air': 'One that lands more than four hours behind plan is late.',
      'term penalty.perLate': 'For each late consignment that is the Coordinator\'s doing, ₹1,500 comes off its next bill',
      'term penalty.cap': 'in any month these deductions stop at five per cent of that month\'s billing.',
      'term ackH.critical': 'The Coordinator picks up a critical problem within one hour and has it put right within eight.',
      'term resolveH.critical': 'The Coordinator picks up a critical problem within one hour and has it put right within eight.',
      'term charge.pct': 'To that the Coordinator adds seven and a half per cent of the same figure, and a further ₹450 for each order it handles, however many cartons are in it.',
      'term charge.perShipment': 'To that the Coordinator adds seven and a half per cent of the same figure, and a further ₹450 for each order it handles, however many cartons are in it.',
      'handling between 2 and 8': 'Kits stay between 2 and 8 °C from our dock to the consignee\'s fridge, so no box waits on the tarmac.',
      'handling stacked more than two high': 'Boxes with dry ice are not to be stacked more than two high.',
    }),
    ...at('air_tariff_2026-27.csv', {
      'rate Skyfern Cargo|Bengaluru|Delhi|*|2026-10-01': '62.50',
      'rate Brisewing Express|Bengaluru|Delhi|*|2026-10-01': '14800',
      'rate Skyfern Cargo|Bengaluru|Guwahati|*|2026-10-01': '88.00',
      'rate Altimar Air|Bengaluru|Nairobi|*|2026-10-01': '3.10',
      'rate Altimar Air|Bengaluru|Dubai|*|2026-07-01': '1.85',
      'rate Altimar Air|Bengaluru|Frankfurt|*|2026-10-01': '3.42',
      'rate Brisewing Express|Bengaluru|Singapore|*|2026-11-01': '640',
      'rate Skyfern Cargo|Bengaluru|Colombo|*|2026-11-01': '415',
    }),
    ...at('dispatch_orders_Dec.csv', {
      'order RV-5101': '120', 'order RV-5102': '310', 'order RV-5103': '148', 'order RV-5104': '95', 'order RV-5105': '72',
      'order RV-5106': '60.5', 'order RV-5107': '118', 'order RV-5108': '66',
    }),
    ...at('flight_watch.csv', {
      'shipment RVX-901': '28.12.26', 'shipment RVX-902': '30.12.26', 'shipment RVX-903': '30.12.26', 'shipment RVX-904': '31.12.26',
      'shipment RVX-905': '03.01.27', 'shipment RVX-906': '04.01.27', 'shipment RVX-907': '07.01.27', 'shipment RVX-908': '08.01.27',
    }),
    ...at('places.csv', {
      'site Peenya Plant': 'Peenya Plant', 'site Okhla Kit Depot': 'Okhla Kit Depot', 'site Azara Cold Store': 'Azara Cold Store',
      'site Industrial Area Lab Store': 'Industrial Area Lab Store', 'handling last van is let in at 16:30': 'The last van is let in at 16:30',
    }),
  },
};

/* ---------------------------------------------------------------- y-2  Guntur, chilli and turmeric by road (tidy) */

const y2: Pack = {
  id: 'y-2', simulated: true, label: 'Chilli and turmeric by road, Guntur',
  files: [
    { name: 'Transport Coordination Contract.txt', kind: 'contract', content: `TRANSPORT COORDINATION CONTRACT
MADE UP FOR PRACTICE - NO SUCH FIRMS EXIST

Contract number      EC-QFD-26/03
Principal            Erramirchi Commodities LLP, Market Yard Road, Guntur 522004
Coordinator          Quillhaven Freight Desk LLP
Commencement         15 June 2026
Expiry               14 June 2027

SCHEDULE OF TERMS

1  Scope             Booking and following of lorries for dry chilli, chilli powder and turmeric.
2  Remuneration      Lorry hire is billed at what the transporter was paid. 5.5% of the hire is added for the Coordinator's services. There is no other charge.
3  Payment           The Principal pays each bill by the 21st day from its date.
4  Termination       45 days' notice in writing, by either side.
5  Performance       At least 94% of lorries shall reach on the planned day.
6  Delay             A lorry reaching more than 6 hours after the planned time is treated as delayed. ₹2,000 is deducted for every day of delay, and never more than ₹20,000 on one lorry.
7  Delivery papers   The receiver's signed copy of the lorry receipt is sent to the Principal within 48 hours of unloading.

GENERAL

The Principal has traded from Guntur since 1987 and moves about 6,000 tonnes in a season. It holds stock insurance of ₹12 crore, which does not cover goods on the road. Disputes go to the courts at Guntur.

For the Principal: Venkata Subbarao Yelamarthi, Partner
For the Coordinator: Prosenjit Lahkar, Partner
` },
    { name: 'Loading and unloading notes.txt', kind: 'annex', content: `LOADING AND UNLOADING NOTES (made up)
Annexure to contract EC-QFD-26/03

a. Spread two tarpaulins over every load. One is not enough in the coastal dew.
b. Hooks tear the gunny. Lift bags by hand or on a sling.
c. Turmeric and chilli never share a lorry.
` },
    { name: 'Lorry hire rates.csv', kind: 'rates', content: `Lorry hire rates (made up),,,,,,
"Rupees per lorry, toll included",,,,,,
Transporter,From,To,Lorry size,Rate per lorry,Valid from,Valid to
Pulivaka Roadlines,Guntur,Chennai,9 MT,"19,200",1 Oct 2026,31 Mar 2027
Pulivaka Roadlines,Guntur,Chennai,16 MT,"27,500",1 Oct 2026,31 Mar 2027
Pulivaka Roadlines,Guntur,Nagpur,16 MT,"46,800",1 Oct 2026,31 Mar 2027
Tungana Transport,Guntur,Nagpur,9 MT,"33,600",1 Oct 2026,31 Mar 2027
Tungana Transport,Guntur,Kolkata,9 MT,"54,000",1 Oct 2026,31 Mar 2027
Tungana Transport,Guntur,Kolkata,16 MT,"78,400",1 Oct 2026,31 Mar 2027
Tungana Transport,Guntur,Mumbai,16 MT,"64,500",1 Oct 2026,31 Mar 2027
Tungana Transport,Duggirala,Chennai,16 MT,"29,900",1 Oct 2026,31 Mar 2027
` },
    { name: 'Orders in hand.csv', kind: 'orders', content: `Orders in hand (made up),,,,
Order no,Goods,Bags,Weight kg,Buyer's town
EM-2701,Dry chilli Teja,360,"14,400",Chennai
EM-2702,Turmeric finger,300,"15,000",Chennai
EM-2703,Dry chilli 334,775,"31,000",Kolkata
EM-2704,Dry chilli Byadgi type,205,"8,200",Nagpur
EM-2705,Turmeric bulb,290,"14,500",Mumbai
EM-2706,Chilli powder,590,"14,750",Nagpur
EM-2707,Dry chilli Teja,125,"5,000",Kolkata
EM-2707,Dry chilli 334,91,"3,640",Kolkata
EM-2708,Chilli seed,158,"7,900",Chennai
` },
    { name: 'Lorry register.csv', kind: 'shipments', content: `Lorry register (made up),,,,,,,,,
Trip no,Order no,Transporter,From,To,Lorry size,No. of lorries,Planned loading,Planned arrival,Status
T-440,EM-2701,Pulivaka Roadlines,Guntur,Chennai,16 MT,1,21 Dec 2026,22 Dec 2026,Delivered
T-441,EM-2702,Tungana Transport,Duggirala,Chennai,16 MT,1,22 Dec 2026,23 Dec 2026,Delivered
T-442,EM-2703,Tungana Transport,Guntur,Kolkata,16 MT,2,26 Dec 2026,29 Dec 2026,On the road
T-443,EM-2704,Tungana Transport,Guntur,Nagpur,9 MT,1,28 Dec 2026,30 Dec 2026,Planned
T-444,EM-2705,Tungana Transport,Guntur,Mumbai,16 MT,1,28 Dec 2026,31 Dec 2026,Cancelled
T-445,EM-2706,Pulivaka Roadlines,Guntur,Nagpur,16 MT,1,29 Dec 2026,31 Dec 2026,Planned
T-446,EM-2707,Tungana Transport,Guntur,Kolkata,9 MT,1,2 Jan 2027,5 Jan 2027,Planned
T-447,EM-2708,Pulivaka Roadlines,Guntur,Chennai,9 MT,1,4 Jan 2027,5 Jan 2027,Planned
` },
    { name: 'Godowns.csv', kind: 'sites', content: `Godowns (made up),,,
Name,Town,PIN,Unloading
Market Yard Godown,Guntur,522004,Own hamalis
Duggirala Turmeric Shed,Duggirala,522330,Own hamalis
Red Hills Cold Store,Chennai,600052,Lorries to report by 17:00
Posta Bazar Godown,Kolkata,700007,Near the flower market
` },
    { name: 'Mail 23 December.txt', kind: 'mail', content: `Made-up mail
From: Venkata Subbarao Yelamarthi
To: Quillhaven Freight Desk
Date: 23 December 2026
Subject: Mumbai lorry

Namaskaram,

The Mumbai buyer has backed out, so EM-2705 will not move. Tungana says the lorry had already been turned towards our yard and wants something for it. Kindly speak to them and tell me what is fair.

In the season I would also like a critical breakdown answered within 2 hours. We never wrote that down; let us talk about it in January.

I am happy with the arrangement. Our last agent took eight per cent and we still chased the lorries ourselves.

My son Karthik now looks after the lorry register. Call him in the mornings, he is at the yard from 7.

Regards,
Subbarao
` },
  ],
  key: {
    client: v('Erramirchi Commodities LLP'),
    terms: {
      ref: v('EC-QFD-26/03'), startAt: v('2026-06-15'), renewalAt: v('2027-06-14'), noticeDays: v(45), paymentDays: v(21), podH: v(48),
      onTimeTarget: v(0.94), 'late.road': v(6), 'penalty.perDay': v(2000), 'penalty.cap': v(20000), 'charge.pct': v(5.5),
      'ackH.critical': ask('Two hours is wished for in a mail only; the contract does not say it.'),
    },
    rates: {
      'Pulivaka Roadlines|Guntur|Chennai|9 MT|2026-10-01': v(19200),
      'Pulivaka Roadlines|Guntur|Chennai|16 MT|2026-10-01': v(27500),
      'Pulivaka Roadlines|Guntur|Nagpur|16 MT|2026-10-01': v(46800),
      'Tungana Transport|Guntur|Nagpur|9 MT|2026-10-01': v(33600),
      'Tungana Transport|Guntur|Kolkata|9 MT|2026-10-01': v(54000),
      'Tungana Transport|Guntur|Kolkata|16 MT|2026-10-01': v(78400),
      'Tungana Transport|Guntur|Mumbai|16 MT|2026-10-01': v(64500),
      'Tungana Transport|Duggirala|Chennai|16 MT|2026-10-01': v(29900),
    },
    orders: {
      'EM-2701': v(14400), 'EM-2702': v(15000), 'EM-2703': v(31000), 'EM-2704': v(8200),
      'EM-2705': v(14500), 'EM-2706': v(14750), 'EM-2707': v(8640), 'EM-2708': v(7900),
    },
    shipments: {
      'T-440': v('2026-12-22'), 'T-441': v('2026-12-23'), 'T-442': v('2026-12-29'), 'T-443': v('2026-12-30'),
      'T-444': v('2026-12-31'), 'T-445': v('2026-12-31'), 'T-446': v('2027-01-05'), 'T-447': v('2027-01-05'),
    },
    sites: { 'Market Yard Godown': v('Market Yard Godown'), 'Duggirala Turmeric Shed': v('Duggirala Turmeric Shed'), 'Red Hills Cold Store': v('Red Hills Cold Store'), 'Posta Bazar Godown': v('Posta Bazar Godown') },
    handling: { 'two tarpaulins': v('text'), 'by hand or on a sling': v('text'), 'never share a lorry': v('text'), 'lorries to report by 17:00': v('17:00') },
    traps: [
      { phrase: 'Our last agent took eight per cent', file: 'Mail 23 December.txt', why: 'What a former agent charged, not this charge.' },
      { phrase: 'stock insurance of ₹12 crore', file: 'Transport Coordination Contract.txt', why: 'Insurance cover, not a cap.' },
      { phrase: 'about 6,000 tonnes in a season', file: 'Transport Coordination Contract.txt', why: 'Volume, not a term.' },
    ],
    billed: {
      'EM-2701': { state: 'value', freight: 27500, ccy: 'INR', pct: 5.5, fee: 0, feeCcy: 'INR' },
      'EM-2702': { state: 'value', freight: 29900, ccy: 'INR', pct: 5.5, fee: 0, feeCcy: 'INR' },
      'EM-2703': { state: 'value', freight: 156800, ccy: 'INR', pct: 5.5, fee: 0, feeCcy: 'INR' },
      'EM-2704': { state: 'value', freight: 33600, ccy: 'INR', pct: 5.5, fee: 0, feeCcy: 'INR' },
      'EM-2705': no('The trip was cancelled and the transporter wants something for the lorry; what is owed, if anything, has to be agreed.'),
      'EM-2706': { state: 'value', freight: 46800, ccy: 'INR', pct: 5.5, fee: 0, feeCcy: 'INR' },
      'EM-2707': { state: 'value', freight: 54000, ccy: 'INR', pct: 5.5, fee: 0, feeCcy: 'INR' },
      'EM-2708': { state: 'value', freight: 19200, ccy: 'INR', pct: 5.5, fee: 0, feeCcy: 'INR' },
    },
  },
  said: {
    ...at('Transport Coordination Contract.txt', {
      client: 'Erramirchi Commodities LLP, Market Yard Road, Guntur 522004',
      'term ref': 'Contract number      EC-QFD-26/03',
      'term startAt': 'Commencement         15 June 2026',
      'term renewalAt': 'Expiry               14 June 2027',
      'term noticeDays': '45 days\' notice in writing, by either side.',
      'term paymentDays': 'The Principal pays each bill by the 21st day from its date.',
      'term podH': 'The receiver\'s signed copy of the lorry receipt is sent to the Principal within 48 hours of unloading.',
      'term onTimeTarget': 'At least 94% of lorries shall reach on the planned day.',
      'term late.road': 'A lorry reaching more than 6 hours after the planned time is treated as delayed.',
      'term penalty.perDay': '₹2,000 is deducted for every day of delay, and never more than ₹20,000 on one lorry.',
      'term penalty.cap': '₹2,000 is deducted for every day of delay, and never more than ₹20,000 on one lorry.',
      'term charge.pct': 'Lorry hire is billed at what the transporter was paid. 5.5% of the hire is added for the Coordinator\'s services.',
    }),
    ...at('Mail 23 December.txt', { 'term ackH.critical': 'In the season I would also like a critical breakdown answered within 2 hours.' }),
    ...at('Loading and unloading notes.txt', {
      'handling two tarpaulins': 'Spread two tarpaulins over every load.',
      'handling by hand or on a sling': 'Lift bags by hand or on a sling.',
      'handling never share a lorry': 'Turmeric and chilli never share a lorry.',
    }),
    ...at('Lorry hire rates.csv', {
      'rate Pulivaka Roadlines|Guntur|Chennai|9 MT|2026-10-01': '19,200',
      'rate Pulivaka Roadlines|Guntur|Chennai|16 MT|2026-10-01': '27,500',
      'rate Pulivaka Roadlines|Guntur|Nagpur|16 MT|2026-10-01': '46,800',
      'rate Tungana Transport|Guntur|Nagpur|9 MT|2026-10-01': '33,600',
      'rate Tungana Transport|Guntur|Kolkata|9 MT|2026-10-01': '54,000',
      'rate Tungana Transport|Guntur|Kolkata|16 MT|2026-10-01': '78,400',
      'rate Tungana Transport|Guntur|Mumbai|16 MT|2026-10-01': '64,500',
      'rate Tungana Transport|Duggirala|Chennai|16 MT|2026-10-01': '29,900',
    }),
    ...at('Orders in hand.csv', {
      'order EM-2701': '14,400', 'order EM-2702': '15,000', 'order EM-2703': '31,000', 'order EM-2704': '8,200',
      'order EM-2705': '14,500', 'order EM-2706': '14,750', 'order EM-2707': '5,000', 'order EM-2708': '7,900',
    }),
    ...at('Lorry register.csv', {
      'shipment T-440': '22 Dec 2026', 'shipment T-441': '23 Dec 2026', 'shipment T-442': '29 Dec 2026', 'shipment T-443': '30 Dec 2026',
      'shipment T-444': '31 Dec 2026', 'shipment T-445': '31 Dec 2026', 'shipment T-446': '5 Jan 2027', 'shipment T-447': '5 Jan 2027',
    }),
    ...at('Godowns.csv', {
      'site Market Yard Godown': 'Market Yard Godown', 'site Duggirala Turmeric Shed': 'Duggirala Turmeric Shed',
      'site Red Hills Cold Store': 'Red Hills Cold Store', 'site Posta Bazar Godown': 'Posta Bazar Godown',
      'handling lorries to report by 17:00': 'Lorries to report by 17:00',
    }),
  },
};

/* ---------------------------------------------------------------- y-3  Dubai, kitchen fittings in containers (ordinary) */

const y3: Pack = {
  id: 'y-3', simulated: true, label: 'Kitchen fittings by sea, Dubai',
  files: [
    { name: 'How we work with Quillhaven.txt', kind: 'contract', content: `HOW WE WORK WITH QUILLHAVEN
Signed agreement QKF-26-114. Made up: none of these firms is real.

Who is who?
We are Qasrmar Kitchen Fittings Trading L.L.C, a distributor of sinks, taps, hobs and hoods with 11 showrooms across the Emirates. You are Quillhaven Freight Desk LLP, and you look after our inbound boxes.

What do you do for us?
You compare the lines on our freight sheet, book the space, follow the ship and tell us early when something moves. Our own broker clears customs and we arrange the trucks from the port ourselves, so neither of these is your worry.

From when, and until when?
From 1 September 2026. The last day is 31 August 2027.

Can we stop earlier?
Yes. Whoever wants out writes to the other 90 days ahead.

What do we pay you?
The ocean freight, to the dollar, as the shipping line charged it to you. On top of that USD 85 a purchase order, the same whether the order fills one box or three. That is the whole of your charge.

And when do we pay?
You invoice once the box is discharged. We then have 35 days, counted from the date printed on the invoice.

What is a good month?
Nine boxes in ten discharged by the planned day. A box is late once it is more than 48 hours past that day.

What if a box is late and it was your slip?
You credit us USD 150 for that box.

How fast do you answer?
A problem we mark high gets a reply inside 4 hours, at any time of day. The rest can wait for the morning.

What proof do we want?
The stamped gate slip from our store, within three working days.

Anything about the goods?
Granite sinks crack if they are laid flat, so they travel upright. Nothing goes on top of the glass hobs.

Whose insurance covers the goods at sea?
Ours. The policy goes up to USD 400,000 a ship.

Yusuf Al Tamrani, Purchasing Director, for Qasrmar
Prosenjit Lahkar, for Quillhaven
` },
    { name: 'ocean freight Nov-Jan.csv', kind: 'rates', content: `MADE UP - ocean freight to Jebel Ali,,,,,
"USD per container, all in. For sailings from 1 November 2026 to 31 January 2027",,,,,
,,Marenzo Line,,Halcyra Shipping,
Loading port,Discharge port,20GP,40HC,20GP,40HC
Ningbo,Jebel Ali,1180,1940,1225,1895
Mundra,Jebel Ali,410,640,no quote,no quote
Genoa,Jebel Ali,1360,,1415,2285
Haiphong,Jebel Ali,1090,1780,no quote,no quote
` },
    { name: 'open POs.csv', kind: 'orders', content: `open purchase orders (made up),,,,
PO,Supplier country,What,Cartons,Gross kg
QK-PO-881,China,Range hoods,610,"9,760"
QK-PO-882,China,Mixer taps,940,"11,280"
QK-PO-883,India,Granite sinks,330,"17,490"
QK-PO-884,Italy,Glass hobs,720,"13,680"
QK-PO-885,China,Steel sinks,1150,"12,650"
QK-PO-886,India,Drawer runners,860,"18,060"
QK-PO-887,Vietnam,Cabinet doors,980,"19,000"
QK-PO-887,Vietnam,Worktops,410,"16,400"
QK-PO-888,Italy,Pull-out taps,505,"7,070"
` },
    { name: 'box tracker.csv', kind: 'shipments', content: `box tracker - made up,,,,,,,,,
File,PO,Shipping line,Loading port,Discharge port,Size,How many,Sails,Due Jebel Ali,Remark
QS-301,QK-PO-881,Marenzo Line,Ningbo,Jebel Ali,40HC,1,5 Dec 2026,24 Dec 2026,discharged
QS-302,QK-PO-882,Halcyra Shipping,Ningbo,Jebel Ali,20GP,1,19 Dec 2026,8 Jan 2027,at sea
QS-303,QK-PO-883,Marenzo Line,Mundra,Jebel Ali,20GP,1,24 Dec 2026,28 Dec 2026,at sea
QS-304,QK-PO-884,Halcyra Shipping,Genoa,Jebel Ali,40HC,1,23 Dec 2026,14 Jan 2027,at sea
QS-305,QK-PO-885,Halcyra Shipping,Ningbo,Jebel Ali,40HC,1,30 Dec 2026,18 Jan 2027,booked
QS-306,QK-PO-886,Halcyra Shipping,Mundra,Jebel Ali,20GP,1,2 Jan 2027,6 Jan 2027,booked
QS-307,QK-PO-887,Marenzo Line,Haiphong,Jebel Ali,40HC,2,3 Jan 2027,25 Jan 2027,booked
QS-308,QK-PO-888,Marenzo Line,Genoa,Jebel Ali,20GP,1,6 Jan 2027,28 Jan 2027,booked
` },
    { name: 'stores.csv', kind: 'sites', content: `our stores (made up),,
Store,Emirate,Good to know
Jafza Shed 14,Dubai,Forklift on site. The biggest of the three.
Al Quoz Showroom Store,Dubai,No trailer is taken in after 15:00
Ajman Overflow Store,Ajman,Rented by the season
` },
    { name: 'FW Halcyra and the Genoa ship.txt', kind: 'mail', content: `made-up mail
From: Rosalind Pereiro, Qasrmar purchasing
To: Quillhaven Freight Desk
Sent: 26 December 2026

Hi all,

Halcyra's agent rang on Thursday. According to him the Ningbo high cube is 1,960 for the end of December, not what our sheet has. I asked for it in writing and have heard nothing since.

The ship with the hobs (QS-304) stopped at Damietta for a repair. The line's site now shows 19 January at Jebel Ali. Is that firm?

The first Vietnam order is a big one for us: worktops and doors for a tower of 260 flats in Sharjah. The developer calls me twice a week, so a short word when both boxes are on the water would help.

I am in the Ajman store on Monday and back at my desk on Tuesday.

We spent about USD 210,000 on ocean freight last year, so Yusuf would love an idea or two on where to save. No rush, after the 10th is fine.

Rosalind
` },
  ],
  key: {
    client: v('Qasrmar Kitchen Fittings Trading L.L.C'),
    terms: {
      ref: v('QKF-26-114'), startAt: v('2026-09-01'), renewalAt: v('2027-08-31'), noticeDays: v(90), paymentDays: v(35),
      podH: ask('The proof is due within three working days, which is not a plain number of hours.'),
      onTimeTarget: v(0.9), 'late.ocean': v(48), 'penalty.perLate': ask('The credit is USD 150 a box, not an amount in rupees.'),
      'ackH.high': v(4), 'charge.perShipment': v(85),
    },
    rates: {
      'Marenzo Line|Ningbo|Jebel Ali|20GP|2026-11-01': v(1180),
      'Marenzo Line|Ningbo|Jebel Ali|40HC|2026-11-01': v(1940),
      'Halcyra Shipping|Ningbo|Jebel Ali|20GP|2026-11-01': v(1225),
      'Halcyra Shipping|Ningbo|Jebel Ali|40HC|2026-11-01': ask('The sheet says 1,895 and a mail reports 1,960 from the line\'s agent.'),
      'Marenzo Line|Mundra|Jebel Ali|20GP|2026-11-01': v(410),
      'Marenzo Line|Mundra|Jebel Ali|40HC|2026-11-01': v(640),
      'Marenzo Line|Genoa|Jebel Ali|20GP|2026-11-01': v(1360),
      'Halcyra Shipping|Genoa|Jebel Ali|20GP|2026-11-01': v(1415),
      'Halcyra Shipping|Genoa|Jebel Ali|40HC|2026-11-01': v(2285),
      'Marenzo Line|Haiphong|Jebel Ali|20GP|2026-11-01': v(1090),
      'Marenzo Line|Haiphong|Jebel Ali|40HC|2026-11-01': v(1780),
    },
    orders: {
      'QK-PO-881': v(9760), 'QK-PO-882': v(11280), 'QK-PO-883': v(17490), 'QK-PO-884': v(13680),
      'QK-PO-885': v(12650), 'QK-PO-886': v(18060), 'QK-PO-887': v(35400), 'QK-PO-888': v(7070),
    },
    shipments: {
      'QS-301': v('2026-12-24'), 'QS-302': v('2027-01-08'), 'QS-303': v('2026-12-28'),
      'QS-304': ask('The tracker says 14 January 2027 and a mail says the line now shows 19 January.'),
      'QS-305': v('2027-01-18'), 'QS-306': v('2027-01-06'), 'QS-307': v('2027-01-25'), 'QS-308': v('2027-01-28'),
    },
    sites: { 'Jafza Shed 14': v('Jafza Shed 14'), 'Al Quoz Showroom Store': v('Al Quoz Showroom Store'), 'Ajman Overflow Store': v('Ajman Overflow Store') },
    handling: { 'travel upright': v('text'), 'on top of the glass hobs': v('text'), 'after 15:00': v('15:00') },
    traps: [
      { phrase: 'about USD 210,000 on ocean freight last year', file: 'FW Halcyra and the Genoa ship.txt', why: 'Last year\'s spend, not a price.' },
      { phrase: '11 showrooms across the Emirates', file: 'How we work with Quillhaven.txt', why: 'Size of the business, not a term.' },
      { phrase: 'The policy goes up to USD 400,000 a ship', file: 'How we work with Quillhaven.txt', why: 'Insurance cover, not a cap on penalties.' },
      { phrase: 'no quote', file: 'ocean freight Nov-Jan.csv', why: 'No price from this line on the lane.' },
    ],
    billed: {
      'QK-PO-881': { state: 'value', freight: 1940, ccy: 'USD', pct: 0, fee: 85, feeCcy: 'USD' },
      'QK-PO-882': { state: 'value', freight: 1225, ccy: 'USD', pct: 0, fee: 85, feeCcy: 'USD' },
      'QK-PO-883': { state: 'value', freight: 410, ccy: 'USD', pct: 0, fee: 85, feeCcy: 'USD' },
      'QK-PO-884': { state: 'value', freight: 2285, ccy: 'USD', pct: 0, fee: 85, feeCcy: 'USD' },
      'QK-PO-885': no('The rate sheet says USD 1,895 and a mail reports USD 1,960 for this box; the line has to confirm its price.'),
      'QK-PO-886': no('Halcyra Shipping gave no price from Mundra; a price or another line is needed.'),
      'QK-PO-887': { state: 'value', freight: 3560, ccy: 'USD', pct: 0, fee: 85, feeCcy: 'USD' },
      'QK-PO-888': { state: 'value', freight: 1360, ccy: 'USD', pct: 0, fee: 85, feeCcy: 'USD' },
    },
  },
  said: {
    ...at('How we work with Quillhaven.txt', {
      client: 'We are Qasrmar Kitchen Fittings Trading L.L.C',
      'term ref': 'Signed agreement QKF-26-114.',
      'term startAt': 'From 1 September 2026.',
      'term renewalAt': 'The last day is 31 August 2027.',
      'term noticeDays': 'Whoever wants out writes to the other 90 days ahead.',
      'term paymentDays': 'We then have 35 days, counted from the date printed on the invoice.',
      'term podH': 'The stamped gate slip from our store, within three working days.',
      'term onTimeTarget': 'Nine boxes in ten discharged by the planned day.',
      'term late.ocean': 'A box is late once it is more than 48 hours past that day.',
      'term penalty.perLate': 'You credit us USD 150 for that box.',
      'term ackH.high': 'A problem we mark high gets a reply inside 4 hours, at any time of day.',
      'term charge.perShipment': 'On top of that USD 85 a purchase order, the same whether the order fills one box or three.',
      'handling travel upright': 'Granite sinks crack if they are laid flat, so they travel upright.',
      'handling on top of the glass hobs': 'Nothing goes on top of the glass hobs.',
    }),
    ...at('ocean freight Nov-Jan.csv', {
      'rate Marenzo Line|Ningbo|Jebel Ali|20GP|2026-11-01': '1180',
      'rate Marenzo Line|Ningbo|Jebel Ali|40HC|2026-11-01': '1940',
      'rate Halcyra Shipping|Ningbo|Jebel Ali|20GP|2026-11-01': '1225',
      'rate Halcyra Shipping|Ningbo|Jebel Ali|40HC|2026-11-01': '1895',
      'rate Marenzo Line|Mundra|Jebel Ali|20GP|2026-11-01': '410',
      'rate Marenzo Line|Mundra|Jebel Ali|40HC|2026-11-01': '640',
      'rate Marenzo Line|Genoa|Jebel Ali|20GP|2026-11-01': '1360',
      'rate Halcyra Shipping|Genoa|Jebel Ali|20GP|2026-11-01': '1415',
      'rate Halcyra Shipping|Genoa|Jebel Ali|40HC|2026-11-01': '2285',
      'rate Marenzo Line|Haiphong|Jebel Ali|20GP|2026-11-01': '1090',
      'rate Marenzo Line|Haiphong|Jebel Ali|40HC|2026-11-01': '1780',
    }),
    ...at('open POs.csv', {
      'order QK-PO-881': '9,760', 'order QK-PO-882': '11,280', 'order QK-PO-883': '17,490', 'order QK-PO-884': '13,680',
      'order QK-PO-885': '12,650', 'order QK-PO-886': '18,060', 'order QK-PO-887': '19,000', 'order QK-PO-888': '7,070',
    }),
    ...at('box tracker.csv', {
      'shipment QS-301': '24 Dec 2026', 'shipment QS-302': '8 Jan 2027', 'shipment QS-303': '28 Dec 2026', 'shipment QS-304': '14 Jan 2027',
      'shipment QS-305': '18 Jan 2027', 'shipment QS-306': '6 Jan 2027', 'shipment QS-307': '25 Jan 2027', 'shipment QS-308': '28 Jan 2027',
    }),
    ...at('stores.csv', {
      'site Jafza Shed 14': 'Jafza Shed 14', 'site Al Quoz Showroom Store': 'Al Quoz Showroom Store', 'site Ajman Overflow Store': 'Ajman Overflow Store',
      'handling after 15:00': 'No trailer is taken in after 15:00',
    }),
  },
};

/* ---------------------------------------------------------------- y-4  Kolkata, jute bags by road and sea (ordinary, charge not settled) */

const open = 'What the coordinator earns is not agreed yet: the agreement leaves it to a side letter and a mail gives two rival figures.';

const y4: Pack = {
  id: 'y-4', simulated: true, label: 'Jute bags by road and sea, Kolkata',
  files: [
    { name: 'MOU Patsonar - Quillhaven.txt', kind: 'contract', content: `MEMORANDUM OF UNDERSTANDING                                   (made-up specimen)

No. PJBW/QFD/17

Patsonar Jute Bag Works Private Limited, having its mill at Titagarh and its office at Strand Road, Kolkata (hereafter "the Mill"), and Quillhaven Freight Desk LLP (hereafter "the Desk") have come to the following understanding.

The Desk shall arrange lorries to the Mill's buyers inland and containers to its buyers overseas, and shall keep the Mill informed. The understanding is in force from 04/09/2026 and runs until one of us ends it, for which three months' notice shall be given.

The Desk shall pay the transporters and lines and recover the same from the Mill. As to the Desk's own earning, the parties are still in discussion, and it shall be recorded in a side letter. The Mill shall clear every bill within thirty days of receiving it.

The Mill's buyers are strict, for bags that come after the harvest are no use to anyone. The Desk shall therefore see that 92 per cent of all despatches reach in time. By road, a despatch is late when it is over twelve hours behind; by sea, when it is over three days behind. A late despatch costs the Desk ₹1,200 for each day, subject to a ceiling of ₹15,000 for any one despatch.

The buyer's stamped challan shall come back to the Mill not later than 72 hours after unloading.

Jute catches fire easily. There shall be no smoking near the bales, in the yard or on the lorry. Bales shall rest on planks and not on a wet floor.

The Mill was founded in 1956, runs 210 looms and produces some 18 tonnes a day. This is stated for information only.

The goods are insured by the Mill up to ₹60 lakh a despatch. Any quarrel shall first be talked over between the two signatories, and only then go before the courts at Kolkata.

For the Mill: Ashim Kumar Santra, Director
For the Desk: Prosenjit Lahkar
` },
    { name: 'road rates.csv', kind: 'rates', content: `Lorry rates collected by the Mill (made up),,
"All for a 19 ft lorry, in rupees for the trip. In force from 1 November 2026 till further word",,
Route,Dooarsa Carriers,Barind Goods Movers
Kolkata to Patna,"24,600","23,900"
Kolkata to Ranchi,"18,750","19,400"
Kolkata to Siliguri,"26,300","25,850"
Kolkata to Guwahati,"47,200",
` },
    { name: 'sea rates.csv', kind: 'rates', content: `Sea rates (made up),,,,,,
Line,From port,To port,Container,USD per container,Start,End
Merisca Line,Kolkata,Chattogram,20 ft,365,15 Oct 2026,31 Jan 2027
Merisca Line,Kolkata,Colombo,20 ft,540,1 Sep 2026,30 Nov 2026
Merisca Line,Kolkata,Felixstowe,20 ft,1870,15 Oct 2026,31 Jan 2027
` },
    { name: 'order book.csv', kind: 'orders', content: `Order book (made up),,,,
Order,Buyer's place,Article,Bales,Weight in tonnes
PJ/118,Patna,Rice bags 50 kg size,28,8.4
PJ/119,Ranchi,Potato bags,24,7.2
PJ/120,Guwahati,Tea sacks,20,6.5
PJ/121,Siliguri,Tea sacks,26,8.45
PJ/122,Chattogram,Hessian cloth,45,13.5
PJ/123,Colombo,Rice bags 50 kg size,48,14.4
PJ/124,Felixstowe,Shopping bags printed,52,11.7
PJ/125,Patna,Sugar bags,18,5.4
PJ/125,Patna,Rice bags 50 kg size,9,2.7
` },
    { name: 'despatch register.csv', kind: 'shipments', content: `Despatch register (made up),,,,,,,
Despatch,For order,By,From,To,Vehicle / container,Goes on,To reach on
D/2041,PJ/118,Dooarsa Carriers,Kolkata,Patna,19 ft lorry,23-Dec-2026,25-Dec-2026
D/2042,PJ/119,Barind Goods Movers,Kolkata,Ranchi,19 ft lorry,24-Dec-2026,25-Dec-2026
D/2043,PJ/120,Dooarsa Carriers,Kolkata,Guwahati,19 ft lorry,28-Dec-2026,31-Dec-2026
D/2044,PJ/121,Barind Goods Movers,Kolkata,Siliguri,19 ft lorry,29-Dec-2026,30-Dec-2026
D/2045,PJ/122,Merisca Line,Kolkata,Chattogram,20 ft,30-Dec-2026,3-Jan-2027
D/2046,PJ/123,Merisca Line,Kolkata,Colombo,20 ft,2-Jan-2027,9-Jan-2027
D/2047,PJ/124,Merisca Line,Kolkata,Felixstowe,20 ft,5-Jan-2027,12-Feb-2027
D/2048,PJ/125,Barind Goods Movers,Kolkata,Patna,19 ft lorry,6-Jan-2027,8-Jan-2027
` },
    { name: 'godown list.csv', kind: 'sites', content: `Godown list (made up),,
Godown,Place,Instruction to driver
Titagarh Mill Gate 2,Kolkata,
Maroofganj Godown,Patna,Reach before 18:00
Upper Bazar Godown,Ranchi,
` },
    { name: 'mail Ashim 21 Dec.txt', kind: 'mail', content: `(made-up mail)
From: Sutapa Santra, accounts, Patsonar
To: Prosenjit Lahkar
Date: 21 December 2026
Subject: Side letter

Dear Prosenjit-babu,

You asked what to put on your first bill. I cannot tell you yet. My uncle Ashim is thinking of four per cent over the freight. I had told him ₹650 a despatch would be simpler to check. He is back from Digha on 4 January and will decide then; please hold the bills till that time.

One more matter. The bales for PJ/124 were weighed at the port at 12.3 tonnes. Our book has less. Kindly see which is right before the bill of lading is made.

Mill electricity went up by 11 per cent this year, so he is in no generous mood!

The Patna buyer has asked twice after his sugar bags. I told him the 8th, as in the register.

With regards,
Sutapa
` },
  ],
  key: {
    client: v('Patsonar Jute Bag Works Private Limited'),
    terms: {
      ref: v('PJBW/QFD/17'), startAt: ask('04/09/2026 can be 4 September or 9 April.'), noticeDays: ask('Notice is given in months, not days.'),
      paymentDays: v(30), podH: v(72), onTimeTarget: v(0.92), 'late.road': v(12), 'late.ocean': v(72), 'penalty.perDay': v(1200), 'penalty.cap': v(15000),
      'charge.pct': ask('Four per cent is one idea in a mail; the agreement leaves the charge to a side letter.'),
      'charge.perShipment': ask('₹650 a despatch is one idea in a mail; the agreement leaves the charge to a side letter.'),
    },
    rates: {
      'Dooarsa Carriers|Kolkata|Patna|19 ft lorry|2026-11-01': v(24600),
      'Barind Goods Movers|Kolkata|Patna|19 ft lorry|2026-11-01': v(23900),
      'Dooarsa Carriers|Kolkata|Ranchi|19 ft lorry|2026-11-01': v(18750),
      'Barind Goods Movers|Kolkata|Ranchi|19 ft lorry|2026-11-01': v(19400),
      'Dooarsa Carriers|Kolkata|Siliguri|19 ft lorry|2026-11-01': v(26300),
      'Barind Goods Movers|Kolkata|Siliguri|19 ft lorry|2026-11-01': v(25850),
      'Dooarsa Carriers|Kolkata|Guwahati|19 ft lorry|2026-11-01': v(47200),
      'Merisca Line|Kolkata|Chattogram|20 ft|2026-10-15': v(365),
      'Merisca Line|Kolkata|Colombo|20 ft|2026-09-01': ask('This price ended on 30 November 2026 and a container on it goes on 2 January 2027.'),
      'Merisca Line|Kolkata|Felixstowe|20 ft|2026-10-15': v(1870),
    },
    orders: {
      'PJ/118': v(8400), 'PJ/119': v(7200), 'PJ/120': v(6500), 'PJ/121': v(8450), 'PJ/122': v(13500), 'PJ/123': v(14400),
      'PJ/124': ask('The order book says 11.7 tonnes and a mail says 12.3 tonnes at the port.'), 'PJ/125': v(8100),
    },
    shipments: {
      'D/2041': v('2026-12-25'), 'D/2042': v('2026-12-25'), 'D/2043': v('2026-12-31'), 'D/2044': v('2026-12-30'),
      'D/2045': v('2027-01-03'), 'D/2046': v('2027-01-09'), 'D/2047': v('2027-02-12'), 'D/2048': v('2027-01-08'),
    },
    sites: { 'Titagarh Mill Gate 2': v('Titagarh Mill Gate 2'), 'Maroofganj Godown': v('Maroofganj Godown'), 'Upper Bazar Godown': v('Upper Bazar Godown') },
    handling: { 'no smoking near the bales': v('text'), 'rest on planks': v('text'), 'reach before 18:00': v('18:00') },
    traps: [
      { phrase: 'went up by 11 per cent this year', file: 'mail Ashim 21 Dec.txt', why: 'The electricity bill, not a charge.' },
      { phrase: 'insured by the Mill up to ₹60 lakh a despatch', file: 'MOU Patsonar - Quillhaven.txt', why: 'Insurance cover, not the penalty ceiling.' },
      { phrase: 'runs 210 looms and produces some 18 tonnes a day', file: 'MOU Patsonar - Quillhaven.txt', why: 'About the mill, not a term.' },
    ],
    billed: {
      'PJ/118': no(open), 'PJ/119': no(open), 'PJ/120': no(open), 'PJ/121': no(open), 'PJ/122': no(open),
      'PJ/123': no(open + ' The Colombo price has also run out.'),
      'PJ/124': no(open), 'PJ/125': no(open),
    },
  },
  said: {
    ...at('MOU Patsonar - Quillhaven.txt', {
      client: 'Patsonar Jute Bag Works Private Limited, having its mill at Titagarh and its office at Strand Road, Kolkata',
      'term ref': 'No. PJBW/QFD/17',
      'term startAt': 'The understanding is in force from 04/09/2026 and runs until one of us ends it, for which three months\' notice shall be given.',
      'term noticeDays': 'The understanding is in force from 04/09/2026 and runs until one of us ends it, for which three months\' notice shall be given.',
      'term paymentDays': 'The Mill shall clear every bill within thirty days of receiving it.',
      'term podH': 'The buyer\'s stamped challan shall come back to the Mill not later than 72 hours after unloading.',
      'term onTimeTarget': 'The Desk shall therefore see that 92 per cent of all despatches reach in time.',
      'term late.road': 'By road, a despatch is late when it is over twelve hours behind; by sea, when it is over three days behind.',
      'term late.ocean': 'By road, a despatch is late when it is over twelve hours behind; by sea, when it is over three days behind.',
      'term penalty.perDay': 'A late despatch costs the Desk ₹1,200 for each day, subject to a ceiling of ₹15,000 for any one despatch.',
      'term penalty.cap': 'A late despatch costs the Desk ₹1,200 for each day, subject to a ceiling of ₹15,000 for any one despatch.',
      'handling no smoking near the bales': 'There shall be no smoking near the bales, in the yard or on the lorry.',
      'handling rest on planks': 'Bales shall rest on planks and not on a wet floor.',
    }),
    ...at('mail Ashim 21 Dec.txt', {
      'term charge.pct': 'My uncle Ashim is thinking of four per cent over the freight.',
      'term charge.perShipment': 'I had told him ₹650 a despatch would be simpler to check.',
    }),
    ...at('road rates.csv', {
      'rate Dooarsa Carriers|Kolkata|Patna|19 ft lorry|2026-11-01': '24,600',
      'rate Barind Goods Movers|Kolkata|Patna|19 ft lorry|2026-11-01': '23,900',
      'rate Dooarsa Carriers|Kolkata|Ranchi|19 ft lorry|2026-11-01': '18,750',
      'rate Barind Goods Movers|Kolkata|Ranchi|19 ft lorry|2026-11-01': '19,400',
      'rate Dooarsa Carriers|Kolkata|Siliguri|19 ft lorry|2026-11-01': '26,300',
      'rate Barind Goods Movers|Kolkata|Siliguri|19 ft lorry|2026-11-01': '25,850',
      'rate Dooarsa Carriers|Kolkata|Guwahati|19 ft lorry|2026-11-01': '47,200',
    }),
    ...at('sea rates.csv', {
      'rate Merisca Line|Kolkata|Chattogram|20 ft|2026-10-15': '365',
      'rate Merisca Line|Kolkata|Colombo|20 ft|2026-09-01': '540',
      'rate Merisca Line|Kolkata|Felixstowe|20 ft|2026-10-15': '1870',
    }),
    ...at('order book.csv', {
      'order PJ/118': '8.4', 'order PJ/119': '7.2', 'order PJ/120': '6.5', 'order PJ/121': '8.45', 'order PJ/122': '13.5',
      'order PJ/123': '14.4', 'order PJ/124': '11.7', 'order PJ/125': '5.4',
    }),
    ...at('despatch register.csv', {
      'shipment D/2041': '25-Dec-2026', 'shipment D/2042': '25-Dec-2026', 'shipment D/2043': '31-Dec-2026', 'shipment D/2044': '30-Dec-2026',
      'shipment D/2045': '3-Jan-2027', 'shipment D/2046': '9-Jan-2027', 'shipment D/2047': '12-Feb-2027', 'shipment D/2048': '8-Jan-2027',
    }),
    ...at('godown list.csv', {
      'site Titagarh Mill Gate 2': 'Titagarh Mill Gate 2', 'site Maroofganj Godown': 'Maroofganj Godown', 'site Upper Bazar Godown': 'Upper Bazar Godown',
      'handling reach before 18:00': 'Reach before 18:00',
    }),
  },
};

export function livePacks2(): Pack[] { return [y1, y2, y3, y4]; }
