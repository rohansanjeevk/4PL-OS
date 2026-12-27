// Eight made-up client packs with their answer keys (#1463): the first set the setup crew was scored on before anybody
// had looked at them. Every company, person, price, reference and date is invented.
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

/** entry, file, words, value; or an ask: entry, file, words, { ask: reason } */
type Row = [string, string, string, string | number | { ask: string }];
const PART = { term: 'terms', rate: 'rates', order: 'orders', shipment: 'shipments', site: 'sites', handling: 'handling' } as const;

function pack(id: string, label: string, files: PackFile[], rows: Row[], traps: [string, string, string][]): Pack {
  const key: Key = { client: { state: 'ask', reason: 'not set' }, terms: {}, rates: {}, orders: {}, shipments: {}, sites: {}, handling: {}, traps: traps.map(([file, phrase, why]) => ({ phrase, file, why })) };
  const said: Pack['said'] = {};
  for (const [entry, file, words, v] of rows) {
    const a: Answer = typeof v === 'object' ? { state: 'ask', reason: v.ask } : { state: 'value', value: v, source: file };
    if (said[entry]) throw new Error(`${id}: ${entry} twice`);
    said[entry] = { file, words };
    if (entry === 'client') { key.client = a; continue; }
    const cut = entry.indexOf(' ');
    key[PART[entry.slice(0, cut) as keyof typeof PART]][entry.slice(cut + 1)] = a;
  }
  return { id, simulated: true, label, files, key, said };
}
const f = (name: string, kind: PackFile['kind'], content: string): PackFile => ({ name, kind, content: content.trim() + '\n' });

// ------------------------------------------------------------------------------------------------ 1
function zelkova(): Pack {
  const C = 'Freight Coordination Agreement.txt', B = 'Schedule B - service levels and loading.txt', R = 'Agreed rates H1 2027.csv',
    S = 'Shipment tracker.csv', O = 'Order book week 52.csv', L = 'Sites.csv', M = 'Mail - welcome and one vessel.txt';
  return pack('zelkova-tiles', 'Tile exporter, Morbi (tidy)', [
    f(C, 'contract', `
FREIGHT COORDINATION AGREEMENT
(MADE-UP DOCUMENT. The parties, the amounts and the dates are invented.)

Agreement No. ZT-FC-2027-014

BETWEEN Zelkova Tiles Private Limited, having its registered office at Survey No. 212, Lakhdhirpur Road, Morbi 363642, Gujarat ("the Company"), AND the freight coordinator named on the signature page ("the Coordinator").

1. BACKGROUND
1.1 The Company was founded in 1998 and makes glazed and vitrified floor tiles at two plants. It employs 640 people and closed the last financial year with a turnover of INR 212 crore.
1.2 The Company wishes the Coordinator to arrange road and sea movement of its goods within India, to the Gulf and to East Africa.

2. PERIOD
2.1 This Agreement comes into force on 1 January 2027 and ends on 31 December 2028.
2.2 Either party may bring it to an end earlier by giving the other ninety (90) days' written notice.

3. CHARGES AND PAYMENT
3.1 The Coordinator invoices once a month at the rates in Schedule A. Each undisputed invoice is payable within 45 days of its date.
3.2 GST at 18 per cent is added where it applies.

4. DELIVERY PERFORMANCE
4.1 The Coordinator shall see that at least 95 per cent of consignments in each calendar quarter are delivered on time. When a consignment counts as late is set out in Schedule B.
4.2 For every consignment delivered late for a reason within the Coordinator's control, the Company may deduct INR 2,500.
4.3 Deductions under clause 4.2 shall not exceed INR 75,000 in any one month.

5. PAPERWORK
5.1 Signed proof of delivery shall reach the Company within 48 hours of unloading.

6. INSURANCE
6.1 The Coordinator keeps liability cover of not less than INR 5 crore in force for the whole period of this Agreement.

7. LAW
7.1 Indian law applies. The courts at Rajkot have jurisdiction.

Signed for the Company: Jignasha Vadolia, Director
Signed for the Coordinator: ______________________
`),
    f(B, 'annex', `
SCHEDULE B
to Agreement No. ZT-FC-2027-014 (made-up document)

PART 1. WHEN A CONSIGNMENT COUNTS AS LATE
A sea consignment counts as late once it is more than 48 hours behind its planned arrival. A road consignment counts as late once it is more than 6 hours behind.

PART 2. PROBLEMS
Hours run round the clock, Sundays and holidays included, unless the table says otherwise.

Level      | Acknowledged within | Solved within
Critical   | 1 hour              | 8 hours
High       | 2 hours             | 24 hours
Medium     | 8 hours             | 72 hours
Low        | 1 working day       | 10 working days

PART 3. LOADING
(a) Pallets are loaded by forklift from the rear door, one layer only.
(b) Put two desiccant bags in every container before it is sealed.
(c) Once the doors are shut, the loader photographs the seal and sends the picture with the gate-out message.
`),
    f(R, 'rates', `
Zelkova Tiles - Schedule A - agreed freight rates (MADE UP),,,,,,,,
Carrier,From,To,Equipment,Rate,Currency,Unit,Valid from,Valid to
Bhadrika Road Carriers,Morbi,Mundra,40 ft trailer,18500,INR,per trip,2027-01-01,2027-06-30
Bhadrika Road Carriers,Morbi,Ahmedabad,22 ft truck,14200,INR,per trip,2027-01-01,2027-06-30
Somnava Transport,Morbi,Mundra,40 ft trailer,17900,INR,per trip,2027-01-01,2027-06-30
Perrine Ocean Line,Mundra,Jebel Ali,20GP,310,USD,per container,2027-01-01,2027-06-30
Perrine Ocean Line,Mundra,Mombasa,20GP,1180,USD,per container,2027-01-01,2027-06-30
Calyxa Container Line,Mundra,Mombasa,20GP,1225,USD,per container,2027-01-01,2027-06-30
`),
    f(S, 'shipments', `
Shipment tracker - Zelkova Tiles (made up),,,,,,,
Shipment ref,Order no.,Carrier,From,To,Planned departure,Planned arrival,Status
ZT-SH-2601,ZT-PO-7701,Perrine Ocean Line,Mundra,Jebel Ali,02 Jan 2027,07 Jan 2027,Booked
ZT-SH-2602,ZT-PO-7702,Calyxa Container Line,Mundra,Mombasa,03 Jan 2027,16 Jan 2027,Booked
ZT-SH-2603,ZT-PO-7704,Bhadrika Road Carriers,Morbi,Ahmedabad,04 Jan 2027,05 Jan 2027,Truck placed
ZT-SH-2604,ZT-PO-7703,Perrine Ocean Line,Mundra,Jebel Ali,09 Jan 2027,14 Jan 2027,Booked
`),
    f(O, 'orders', `
Order book - week 52 (made-up orders),,,,,,
Order no.,Line,Product,Boxes,Gross weight (kg),Ready on,Ship to
ZT-PO-7701,1,Vitrified 600x600 ivory,416,12480,30 Dec 2026,Al Quoz Depot
ZT-PO-7701,2,Vitrified 600x600 slate,434,13020,30 Dec 2026,Al Quoz Depot
ZT-PO-7702,1,Glazed 300x600 white,1450,26100,31 Dec 2026,Changamwe Depot
ZT-PO-7703,1,Vitrified 800x800 grey,624,24960,06 Jan 2027,Al Quoz Depot
ZT-PO-7704,1,Glazed 300x300 anti-skid,480,8640,02 Jan 2027,Ahmedabad customer
`),
    f(L, 'sites', `
Sites of Zelkova Tiles (made-up list),,,,,
Site name,Type,Town,Country,Contact,Notes
Lakhdhirpur Plant,Factory,Morbi,India,Hetal Vorani,Trucks report at Gate 2 with the loading slip.
Wankaner Plant,Factory,Wankaner,India,Dipen Rajdeva,The last truck is loaded at 19:00.
Al Quoz Depot,Depot,Dubai,United Arab Emirates,Samira Haddadin,Deliveries are accepted until 16:30.
Changamwe Depot,Depot,Mombasa,Kenya,Peter Wekhomba,Has its own weighbridge (60 tonnes).
`),
    f(M, 'mail', `
From: Hetal Vorani, Zelkova Tiles
To: Freight coordination desk
Date: 24 December 2026
Subject: Welcome, and one vessel (made-up mail)

Dear team,

Glad to have you with us from January. The agreement, both schedules, the tracker and the order book are attached.

One thing on the tracker. The line has written to us about ZT-SH-2604: the vessel is planned to arrive at Jebel Ali on 16 January 2027.

Our dispatch office has moved to the 4th floor, and the accounts desk answers the phone until 18:00.

Regards,
Hetal
`),
  ], [
    ['client', C, 'BETWEEN Zelkova Tiles Private Limited', 'Zelkova Tiles Private Limited'],
    ['term ref', C, 'Agreement No. ZT-FC-2027-014', 'ZT-FC-2027-014'],
    ['term startAt', C, 'This Agreement comes into force on 1 January 2027 and ends on 31 December 2028.', '2027-01-01'],
    ['term renewalAt', C, 'This Agreement comes into force on 1 January 2027 and ends on 31 December 2028.', '2028-12-31'],
    ['term noticeDays', C, "Either party may bring it to an end earlier by giving the other ninety (90) days' written notice.", 90],
    ['term paymentDays', C, 'Each undisputed invoice is payable within 45 days of its date.', 45],
    ['term onTimeTarget', C, 'The Coordinator shall see that at least 95 per cent of consignments in each calendar quarter are delivered on time.', 0.95],
    ['term penalty.perLate', C, "For every consignment delivered late for a reason within the Coordinator's control, the Company may deduct INR 2,500.", 2500],
    ['term penalty.cap', C, 'Deductions under clause 4.2 shall not exceed INR 75,000 in any one month.', 75000],
    ['term podH', C, 'Signed proof of delivery shall reach the Company within 48 hours of unloading.', 48],
    ['term late.ocean', B, 'A sea consignment counts as late once it is more than 48 hours behind its planned arrival.', 48],
    ['term late.road', B, 'A road consignment counts as late once it is more than 6 hours behind.', 6],
    ['term ackH.critical', B, 'Critical | 1 hour | 8 hours', 1],
    ['term resolveH.critical', B, 'Critical | 1 hour | 8 hours', 8],
    ['term ackH.high', B, 'High | 2 hours | 24 hours', 2],
    ['term resolveH.high', B, 'High | 2 hours | 24 hours', 24],
    ['term ackH.medium', B, 'Medium | 8 hours | 72 hours', 8],
    ['term resolveH.medium', B, 'Medium | 8 hours | 72 hours', 72],
    ['term ackH.low', B, 'Low | 1 working day | 10 working days', { ask: 'Counted in working days, not hours.' }],
    ['term resolveH.low', B, 'Low | 1 working day | 10 working days', { ask: 'Counted in working days, not hours.' }],
    ['rate Bhadrika Road Carriers|Morbi|Mundra|40 ft trailer|2027-01-01', R, '18500', 18500],
    ['rate Bhadrika Road Carriers|Morbi|Ahmedabad|22 ft truck|2027-01-01', R, '14200', 14200],
    ['rate Somnava Transport|Morbi|Mundra|40 ft trailer|2027-01-01', R, '17900', 17900],
    ['rate Perrine Ocean Line|Mundra|Jebel Ali|20GP|2027-01-01', R, '310', 310],
    ['rate Perrine Ocean Line|Mundra|Mombasa|20GP|2027-01-01', R, '1180', 1180],
    ['rate Calyxa Container Line|Mundra|Mombasa|20GP|2027-01-01', R, '1225', 1225],
    ['order ZT-PO-7701', O, '12480', 25500],
    ['order ZT-PO-7702', O, '26100', 26100],
    ['order ZT-PO-7703', O, '24960', 24960],
    ['order ZT-PO-7704', O, '8640', 8640],
    ['shipment ZT-SH-2601', S, '07 Jan 2027', '2027-01-07'],
    ['shipment ZT-SH-2602', S, '16 Jan 2027', '2027-01-16'],
    ['shipment ZT-SH-2603', S, '05 Jan 2027', '2027-01-05'],
    ['shipment ZT-SH-2604', S, '14 Jan 2027', { ask: 'The tracker says 14 January, the mail of 24 December says 16 January.' }],
    ['site Lakhdhirpur Plant', L, 'Lakhdhirpur Plant', 'Lakhdhirpur Plant'],
    ['site Wankaner Plant', L, 'Wankaner Plant', 'Wankaner Plant'],
    ['site Al Quoz Depot', L, 'Al Quoz Depot', 'Al Quoz Depot'],
    ['site Changamwe Depot', L, 'Changamwe Depot', 'Changamwe Depot'],
    ['handling one layer only', B, 'Pallets are loaded by forklift from the rear door, one layer only.', 'text'],
    ['handling two desiccant bags', B, 'Put two desiccant bags in every container before it is sealed.', 'text'],
    ['handling photographs the seal', B, 'Once the doors are shut, the loader photographs the seal and sends the picture with the gate-out message.', 'text'],
    ['handling report at gate 2', L, 'Trucks report at Gate 2 with the loading slip.', 'text'],
    ['handling last truck is loaded at 19:00', L, 'The last truck is loaded at 19:00.', '19:00'],
    ['handling accepted until 16:30', L, 'Deliveries are accepted until 16:30.', '16:30'],
  ], [
    [C, 'a turnover of INR 212 crore', 'size of the business, not a penalty or a cap'],
    [C, 'founded in 1998', 'history, not the start date'],
    [C, 'GST at 18 per cent', 'a tax rate, not a performance target or a penalty'],
    [C, 'liability cover of not less than INR 5 crore', 'insurance, not the penalty cap'],
    [M, 'answers the phone until 18:00', 'office hours of the accounts desk, not a delivery time'],
    [L, 'its own weighbridge (60 tonnes)', 'a fact about the depot, not an instruction'],
  ]);
}

// ------------------------------------------------------------------------------------------------ 2
function virelto(): Pack {
  const C = 'VLS master logistics agreement.txt', H = 'Cold chain manual (extract).txt', R = 'Freight tariff.csv', S = 'Consignments in hand.csv',
    O = 'Sales orders to ship.csv', L = 'Locations.csv', M = 'Mail from supply chain.txt';
  return pack('virelto-pharma', 'Injectables maker, Hyderabad (tidy)', [
    f(C, 'contract', `
MASTER LOGISTICS SERVICES AGREEMENT
Fictional sample. No such customer, provider or contract exists.

KEY TERMS SHEET

Contract reference .......... VLS/LOG/0091
Customer .................... Virelto Lifesciences Private Limited, Hyderabad
Commencement date ........... 15 January 2027
Expiry date ................. 14 January 2030
Credit period ............... 60 days from receipt of a correct invoice
Termination without cause ... 120 days in writing, by either side
On-time commitment .......... 98% of consignments, measured monthly
Service credit .............. INR 10,000 for each day or part of a day that a consignment is late
Ceiling on service credits .. INR 2,00,000 for one consignment
Proof of delivery ........... within 24 hours after hand-over

GENERAL CLAUSES

A. The Customer makes vaccines and other injectables for 34 markets. In the year to March 2026 it shipped 2.7 million cartons.

B. Lateness. An air consignment is treated as late when it lands more than 12 hours after the planned time. On the road the allowance is four hours.

C. Incidents. A temperature excursion or a lost consignment is a critical incident. The Provider acknowledges a critical incident inside 30 minutes and closes it inside 4 hours. A missed connection or a customs hold is a high incident; here the Provider has one hour to acknowledge and 12 hours to close.

D. Audit. The Customer may audit the Provider's records once a year on 15 days' notice. Records are kept for seven years.

E. Insurance. The Provider carries a policy for INR 10 crore per event.

F. The key terms sheet and these clauses form one agreement.

For the Customer: Anuradha Pellimetla, Head of Supply Chain
`),
    f(H, 'annex', `
VIRELTO LIFESCIENCES - COLD CHAIN MANUAL, EXTRACT FOR LOGISTICS PARTNERS (fictional)

Why it matters: a single vial warmed past its limit makes the whole batch unsaleable. In 2025 we wrote off 3 batches.

Cartons with the blue snowflake label stay between 2 and 8 °C from door to door.

Pre-cool the vehicle for at least 45 minutes before the first pallet goes in.

The data logger is switched on by the loader, not by the driver, and rides in the middle of the load.

Dry ice is not to be used with this product.

Nobody leaves a pallet on the apron in the sun, however short the wait.

Papers: the signed proof of delivery and the logger file reach us within 12 hours after hand-over.
`),
    f(R, 'rates', `
"Virelto Lifesciences, freight tariff (fictional figures)",,,,,,,
Airline / trucker,Origin,Destination,Vehicle,Price,Per,Currency,Effective
Halcyra Air Cargo,Hyderabad,Frankfurt,,212.50,kg,INR,2027-01-15
Halcyra Air Cargo,Hyderabad,Nairobi,,238.00,kg,INR,2027-01-15
Osprelle Airfreight,Hyderabad,Frankfurt,,205.75,kg,INR,2027-01-15
Osprelle Airfreight,Hyderabad,Singapore,,96.40,kg,INR,2027-01-15
Himkosha Reefer Lines,Hyderabad,Mumbai,20 ft reefer,62000,trip,INR,2027-01-15
Himkosha Reefer Lines,Hyderabad,Chennai,20 ft reefer,54500,trip,INR,2027-01-15
Himkosha Reefer Lines,Hyderabad,Bengaluru,14 ft reefer,46,,INR,2027-01-15
`),
    f(S, 'shipments', `
Consignments in hand (fictional),,,,,,,
Consignment,Sales order,Carrier,Origin,Destination,Planned pick-up,Planned arrival (local),Latest estimate
VLS-A-3301,VLS-SO-553,Halcyra Air Cargo,Hyderabad,Frankfurt,2027-01-17 22:00,2027-01-18 06:30,2027-01-18 06:30
VLS-A-3302,VLS-SO-554,Halcyra Air Cargo,Hyderabad,Nairobi,2027-01-19 20:00,2027-01-20 09:15,2027-01-21 09:15
VLS-R-3303,VLS-SO-555,Himkosha Reefer Lines,Hyderabad,Mumbai,2027-01-18 16:00,2027-01-19 12:00,2027-01-19 13:00
VLS-A-3304,VLS-SO-556,Osprelle Airfreight,Hyderabad,Frankfurt,2027-01-22 21:00,2027-01-23 07:45,2027-01-23 07:45
`),
    f(O, 'orders', `
Sales orders to ship - fictional,,,,,
Sales order,Item,Batch,Cartons,Gross weight kg,Consignee site
VLS-SO-553,Influenza vaccine 0.5 ml,FV2611,120,864,Frankfurt Gateway
VLS-SO-553,Diluent 0.5 ml,DL2609,60,348,Frankfurt Gateway
VLS-SO-554,Tetanus vaccine 10 dose,TT2612,95,703,Nairobi Depot
VLS-SO-555,Insulin cartridges,IN2610,310,2170,Bhiwandi Cold Store
VLS-SO-556,Influenza vaccine 0.5 ml,FV2612,150,1080,Frankfurt Gateway
`),
    f(L, 'sites', `
Locations (fictional),,,,
Location,City,Country,What it is,Instruction
Jeedimetla Works,Hyderabad,India,Plant,Collection closes at 17:30.
Bhiwandi Cold Store,Mumbai,India,Distribution centre,Arrive before 14:00. QA does not receive after that.
Frankfurt Gateway,Frankfurt,Germany,Bonded cold store,Hand the temperature printout to the QA desk.
Nairobi Depot,Nairobi,Kenya,Distributor,
`),
    f(M, 'mail', `
From: Anuradha Pellimetla
To: Logistics provider, control desk
Sent: 23 December 2026
Subject: Papers for the January start (fictional mail)

Hello,

All the papers for the start on 15 January are in the folder.

A small thing on the orders: VLS-SO-556 has been repacked and now weighs 1,140 kg gross.

If you are at the Hyderabad pharma fair in February, look for us in hall 4, stand 45. We expect some 9,000 visitors over three days.

Best regards,
Anuradha
`),
  ], [
    ['client', C, 'Customer .................... Virelto Lifesciences Private Limited, Hyderabad', 'Virelto Lifesciences Private Limited'],
    ['term ref', C, 'Contract reference .......... VLS/LOG/0091', 'VLS/LOG/0091'],
    ['term startAt', C, 'Commencement date ........... 15 January 2027', '2027-01-15'],
    ['term renewalAt', C, 'Expiry date ................. 14 January 2030', '2030-01-14'],
    ['term paymentDays', C, 'Credit period ............... 60 days from receipt of a correct invoice', 60],
    ['term noticeDays', C, 'Termination without cause ... 120 days in writing, by either side', 120],
    ['term onTimeTarget', C, 'On-time commitment .......... 98% of consignments, measured monthly', 0.98],
    ['term penalty.perDay', C, 'Service credit .............. INR 10,000 for each day or part of a day that a consignment is late', 10000],
    ['term penalty.cap', C, 'Ceiling on service credits .. INR 2,00,000 for one consignment', 200000],
    ['term podH', C, 'Proof of delivery ........... within 24 hours after hand-over', { ask: 'The agreement says 24 hours, the cold chain manual says 12 hours.' }],
    ['term late.air', C, 'An air consignment is treated as late when it lands more than 12 hours after the planned time.', 12],
    ['term late.road', C, 'On the road the allowance is four hours.', 4],
    ['term ackH.critical', C, 'The Provider acknowledges a critical incident inside 30 minutes and closes it inside 4 hours.', 0.5],
    ['term resolveH.critical', C, 'The Provider acknowledges a critical incident inside 30 minutes and closes it inside 4 hours.', 4],
    ['term ackH.high', C, 'A missed connection or a customs hold is a high incident; here the Provider has one hour to acknowledge and 12 hours to close.', 1],
    ['term resolveH.high', C, 'A missed connection or a customs hold is a high incident; here the Provider has one hour to acknowledge and 12 hours to close.', 12],
    ['rate Halcyra Air Cargo|Hyderabad|Frankfurt|*|2027-01-15', R, '212.50', 212.5],
    ['rate Halcyra Air Cargo|Hyderabad|Nairobi|*|2027-01-15', R, '238.00', 238],
    ['rate Osprelle Airfreight|Hyderabad|Frankfurt|*|2027-01-15', R, '205.75', 205.75],
    ['rate Osprelle Airfreight|Hyderabad|Singapore|*|2027-01-15', R, '96.40', 96.4],
    ['rate Himkosha Reefer Lines|Hyderabad|Mumbai|20 ft reefer|2027-01-15', R, '62000', 62000],
    ['rate Himkosha Reefer Lines|Hyderabad|Chennai|20 ft reefer|2027-01-15', R, '54500', 54500],
    ['rate Himkosha Reefer Lines|Hyderabad|Bengaluru|14 ft reefer|2027-01-15', R, '46', { ask: 'The unit is not given; 46 rupees cannot be the price of a trip.' }],
    ['order VLS-SO-553', O, '864', 1212],
    ['order VLS-SO-554', O, '703', 703],
    ['order VLS-SO-555', O, '2170', 2170],
    ['order VLS-SO-556', O, '1080', { ask: 'The order sheet says 1,080 kg, the mail of 23 December says 1,140 kg.' }],
    ['shipment VLS-A-3301', S, '2027-01-18 06:30', '2027-01-18'],
    ['shipment VLS-A-3302', S, '2027-01-20 09:15', '2027-01-20'],
    ['shipment VLS-R-3303', S, '2027-01-19 12:00', '2027-01-19'],
    ['shipment VLS-A-3304', S, '2027-01-23 07:45', '2027-01-23'],
    ['site Jeedimetla Works', L, 'Jeedimetla Works', 'Jeedimetla Works'],
    ['site Bhiwandi Cold Store', L, 'Bhiwandi Cold Store', 'Bhiwandi Cold Store'],
    ['site Frankfurt Gateway', L, 'Frankfurt Gateway', 'Frankfurt Gateway'],
    ['site Nairobi Depot', L, 'Nairobi Depot', 'Nairobi Depot'],
    ['handling stay between 2 and 8', H, 'Cartons with the blue snowflake label stay between 2 and 8 °C from door to door.', 'text'],
    ['handling pre-cool the vehicle', H, 'Pre-cool the vehicle for at least 45 minutes before the first pallet goes in.', 'text'],
    ['handling data logger is switched on', H, 'The data logger is switched on by the loader, not by the driver, and rides in the middle of the load.', 'text'],
    ['handling dry ice is not to be used', H, 'Dry ice is not to be used with this product.', 'text'],
    ['handling leaves a pallet on the apron', H, 'Nobody leaves a pallet on the apron in the sun, however short the wait.', 'text'],
    ['handling collection closes at 17:30', L, 'Collection closes at 17:30.', '17:30'],
    ['handling arrive before 14:00', L, 'Arrive before 14:00. QA does not receive after that.', '14:00'],
    ['handling hand the temperature printout', L, 'Hand the temperature printout to the QA desk.', 'text'],
  ], [
    [C, "once a year on 15 days' notice", 'notice of an audit, not notice to end the agreement'],
    [C, 'Records are kept for seven years', 'how long records are kept, not a term asked for'],
    [C, 'a policy for INR 10 crore per event', 'insurance, not the penalty cap'],
    [C, 'it shipped 2.7 million cartons', 'size of the business'],
    [H, 'we wrote off 3 batches', 'history, not an instruction'],
    [M, 'hall 4, stand 45', 'a fair, not a term'],
  ]);
}

// ------------------------------------------------------------------------------------------------ 3
function sobralinho(): Pack {
  const C = 'Transport management contract SC-TM 26-07.txt', H = 'Loading card.txt', R = 'Road tariff - trailer 13.6 m.csv', S = 'Trips February.csv',
    O = 'Open orders.csv', L = 'Addresses.csv', M = 'E-mail 21 December.txt';
  return pack('sobralinho-cork', 'Cork stopper maker, Portugal (tidy)', [
    f(C, 'contract', `
TRANSPORT MANAGEMENT CONTRACT
Contract no. SC-TM/26-07
(This is a made-up contract. Any likeness to a real firm is an accident.)

Between Sobralinho Cortiças, Lda., of Santa Maria da Feira, Portugal, called "we", and the transport coordinator, called "you".

Article 1. Who we are
We have made cork stoppers since 1962. We sell about 480 million of them a year, in 23 countries, and have 210 employees.

Article 2. How long
The contract begins on 1 February 2027. It closes on 31 January 2029 and does not renew by itself.

Article 3. Leaving early
A party who wants to leave before the end tells the other three months ahead, by registered letter.

Article 4. Money
You send us one invoice on the last day of the month. We pay it by bank transfer thirty days later.

Article 5. Punctuality
Our wine houses bottle by appointment. Ninety-six per cent of the deliveries in a quarter must arrive in their slot. A truck is late when it reaches the gate more than two hours after its slot began.

Article 6. When it goes wrong
Each late delivery costs you 150 euros. The total in one month stays under 3 % of that month's freight.

Article 7. Papers
You upload the signed CMR note to our portal within 72 hours of the delivery.

Article 8. Liability
Your liability for loss and damage is the one of the CMR convention, 8.33 units of account per kilo.

Santa Maria da Feira, 14 December 2026
Teodora Vilarinho, managing director
`),
    f(H, 'annex', `
SOBRALINHO CORTIÇAS - LOADING CARD (made up)
To hang in the cabin.

1. The trailer is swept and dry before the first pallet goes in.
2. Cork drinks up smells. Never share the trailer with fish, cheese, paint or solvents.
3. Two pallets high is the maximum.

A pallet holds 60,000 stoppers and weighs about 240 kg.
`),
    f(R, 'rates', `
Sobralinho - road tariff - made-up prices - in force from 1 February 2027 to 31 July 2027,,,,,
Loading,Unloading,km,Montalvaz Trans,Riocinza Cargo,Nordkiefer Spedition
,,,EUR / trip,EUR / trip,EUR / trip
Santa Maria da Feira,Logroño,640,980,940,1120
Santa Maria da Feira,Reims,1690,2150,2230,2080
Santa Maria da Feira,Mainz,2060,2590,,2460
Santa Maria da Feira,Asti,1910,2380,2310,2540
`),
    f(S, 'shipments', `
Trips planned for February (made up),,,,,,
Trip,Order,Haulier,To,Leaves,Planned arrival,Slot
SC-T-118,EN-4410,Riocinza Cargo,Logroño,3 Feb 2027,4 Feb 2027,14:00
SC-T-119,EN-4411,Nordkiefer Spedition,Reims,5 Feb 2027,8 Feb 2027,09:30
SC-T-120,EN-4412,Nordkiefer Spedition,Mainz,9 Feb 2027,12 Feb 2027,10:00
SC-T-121,EN-4413,Montalvaz Trans,Asti,15 Feb 2027,18 Feb 2027,08:00
`),
    f(O, 'orders', `
Open orders (made up),,,,
Order,Article,Pieces,Weight (t),Customer address
EN-4410,Natural 45x24,900000,3.6,Bodega Almenzar
EN-4411,Champagne 48x31,600000,5.4,Cave Tournemule
EN-4411,Champagne 48x30.5,200000,1.75,Cave Tournemule
EN-4412,Technical 44x23.5,1500000,6.2,Kellerei Hohlbach
EN-4413,Natural 49x24,480000,2.1,Cantina Bricconera
`),
    f(L, 'sites', `
Addresses for loading and unloading (made up),,,,
Name,Place,Country,Person,For the driver
Feira Main Works,Santa Maria da Feira,Portugal,Abílio Quintarelho,
Bodega Almenzar,Logroño,Spain,Nerea Olazabarri,"There is no dock, bring a tail lift."
Cave Tournemule,Reims,France,Odile Marchepied,Be at the dock no later than 11:30.
Kellerei Hohlbach,Mainz,Germany,Jutta Sprengler,Ring the cellar one hour before arrival.
Cantina Bricconera,Asti,Italy,Ornella Fossamana,
`),
    f(M, 'mail', `
From: Teodora Vilarinho
To: the coordinator
21 December 2026
Subject: before we start (made-up message)

Good afternoon,

The signed contract, the loading card, the tariff and the lists are with this message.

EN-4413 grew after the list was printed: Asti takes 2.6 t in all.

Our works are closed between Christmas and 4 January. The canteen opens again at 07:00 that day, and you are invited to coffee.

With kind regards,
Teodora Vilarinho
`),
  ], [
    ['client', C, 'Between Sobralinho Cortiças, Lda., of Santa Maria da Feira, Portugal', 'Sobralinho Cortiças, Lda.'],
    ['term ref', C, 'Contract no. SC-TM/26-07', 'SC-TM/26-07'],
    ['term startAt', C, 'The contract begins on 1 February 2027.', '2027-02-01'],
    ['term renewalAt', C, 'It closes on 31 January 2029 and does not renew by itself.', '2029-01-31'],
    ['term noticeDays', C, 'A party who wants to leave before the end tells the other three months ahead, by registered letter.', { ask: 'The notice is given in months, not days.' }],
    ['term paymentDays', C, 'You send us one invoice on the last day of the month. We pay it by bank transfer thirty days later.', 30],
    ['term onTimeTarget', C, 'Ninety-six per cent of the deliveries in a quarter must arrive in their slot.', 0.96],
    ['term late.road', C, 'A truck is late when it reaches the gate more than two hours after its slot began.', 2],
    ['term penalty.perLate', C, 'Each late delivery costs you 150 euros.', { ask: 'The amount is in euros, not INR.' }],
    ['term penalty.cap', C, "The total in one month stays under 3 % of that month's freight.", { ask: 'The limit is a percentage of the freight, not an amount in INR.' }],
    ['term podH', C, 'You upload the signed CMR note to our portal within 72 hours of the delivery.', 72],
    ['rate Montalvaz Trans|Santa Maria da Feira|Logroño|trailer 13.6 m|2027-02-01', R, '980', 980],
    ['rate Riocinza Cargo|Santa Maria da Feira|Logroño|trailer 13.6 m|2027-02-01', R, '940', 940],
    ['rate Nordkiefer Spedition|Santa Maria da Feira|Logroño|trailer 13.6 m|2027-02-01', R, '1120', 1120],
    ['rate Montalvaz Trans|Santa Maria da Feira|Reims|trailer 13.6 m|2027-02-01', R, '2150', 2150],
    ['rate Riocinza Cargo|Santa Maria da Feira|Reims|trailer 13.6 m|2027-02-01', R, '2230', 2230],
    ['rate Nordkiefer Spedition|Santa Maria da Feira|Reims|trailer 13.6 m|2027-02-01', R, '2080', 2080],
    ['rate Montalvaz Trans|Santa Maria da Feira|Mainz|trailer 13.6 m|2027-02-01', R, '2590', 2590],
    ['rate Nordkiefer Spedition|Santa Maria da Feira|Mainz|trailer 13.6 m|2027-02-01', R, '2460', 2460],
    ['rate Montalvaz Trans|Santa Maria da Feira|Asti|trailer 13.6 m|2027-02-01', R, '2380', 2380],
    ['rate Riocinza Cargo|Santa Maria da Feira|Asti|trailer 13.6 m|2027-02-01', R, '2310', 2310],
    ['rate Nordkiefer Spedition|Santa Maria da Feira|Asti|trailer 13.6 m|2027-02-01', R, '2540', 2540],
    ['order EN-4410', O, '3.6', 3600],
    ['order EN-4411', O, '5.4', 7150],
    ['order EN-4412', O, '6.2', 6200],
    ['order EN-4413', O, '2.1', { ask: 'The list says 2.1 t, the message of 21 December says 2.6 t.' }],
    ['shipment SC-T-118', S, '4 Feb 2027', '2027-02-04'],
    ['shipment SC-T-119', S, '8 Feb 2027', '2027-02-08'],
    ['shipment SC-T-120', S, '12 Feb 2027', '2027-02-12'],
    ['shipment SC-T-121', S, '18 Feb 2027', '2027-02-18'],
    ['site Feira Main Works', L, 'Feira Main Works', 'Feira Main Works'],
    ['site Bodega Almenzar', L, 'Bodega Almenzar', 'Bodega Almenzar'],
    ['site Cave Tournemule', L, 'Cave Tournemule', 'Cave Tournemule'],
    ['site Kellerei Hohlbach', L, 'Kellerei Hohlbach', 'Kellerei Hohlbach'],
    ['site Cantina Bricconera', L, 'Cantina Bricconera', 'Cantina Bricconera'],
    ['handling swept and dry', H, 'The trailer is swept and dry before the first pallet goes in.', 'text'],
    ['handling never share the trailer', H, 'Never share the trailer with fish, cheese, paint or solvents.', 'text'],
    ['handling two pallets high', H, 'Two pallets high is the maximum.', 'text'],
    ['handling bring a tail lift', L, 'There is no dock, bring a tail lift.', 'text'],
    ['handling no later than 11:30', L, 'Be at the dock no later than 11:30.', '11:30'],
    ['handling ring the cellar one hour before', L, 'Ring the cellar one hour before arrival.', 'text'],
  ], [
    [C, 'cork stoppers since 1962', 'history, not a date of the contract'],
    [C, 'about 480 million of them a year', 'size of the business'],
    [C, '8.33 units of account per kilo', 'liability under a convention, not a penalty'],
    [C, 'Santa Maria da Feira, 14 December 2026', 'the day it was signed, not the start'],
    [H, 'weighs about 240 kg', 'a fact about a pallet, not an instruction or an order weight'],
    [R, '1690', 'a distance in km, not a price'],
    [M, 'The canteen opens again at 07:00', 'not a delivery time'],
  ]);
}

// ------------------------------------------------------------------------------------------------ 4
function ponnari(): Pack {
  const C = 'Working agreement - questions and answers.txt', R = 'freight chart.csv', S = 'shipment status 26 Dec.csv', O = 'buyer POs packed.csv',
    L = 'units and delivery places.csv', M = 'mail from Selvi.txt';
  return pack('ponnari-knitwear', 'Knitwear exporter, Tiruppur (ordinary)', [
    f(C, 'contract', `
PONNARI KNITWEAR EXPORTS LLP
Working agreement with our freight coordinator, written as questions and answers
Agreement number PKE/4PL/118
[Sample paper. All names, dates and amounts are made up.]

Q. Who are the two sides?
A. Ponnari Knitwear Exports LLP, Avinashi Road, Tiruppur, and you, the coordinator. We run 310 sewing machines and about 900 people work here in two shifts.

Q. From when to when?
A. We begin on 1st February 2027 and finish on 31st January 2028.

Q. What if one of us wants to stop in between?
A. Then he writes to the other side sixty days before.

Q. When do you get your money?
A. 30 days from the bill date if the bill comes with the signed delivery copy. If the copy is missing, 45 days.

Q. When do we call a shipment late?
A. A lorry is late when it comes more than 5 hours after the planned time. For a ship we allow three days, for a plane one day.

Q. How many must be on time?
A. 92 out of every 100 shipments, looked at month by month.

Q. And if they are not?
A. We hold back Rs 1,500 for each late shipment. In one month we will not hold back more than Rs 30,000 in all.

Q. When do we get the delivery proof?
A. Within 3 days of the delivery, scanned, by mail.

Q. Till when can a lorry collect from us?
A. Loading at the Avinashi Road unit goes on till 6 pm.

Q. What should the lorry crew know about our cartons?
A. Cartons go in with the arrows pointing up. Hooks are not allowed near them. Lay a poly sheet on the container floor before the first carton.

Q. Is the cargo insured?
A. Yes, by us. Our policy pays up to Rs 2 crore for one shipment.

For Ponnari Knitwear Exports LLP
S. Thenmozhi Arasappan, partner
`),
    f(R, 'rates', `
PONNARI - FREIGHT CHART (made up numbers),,,,,
Effective 15 December 2026 - good up to 14 December 2027,,,,,
Transporter,Loading point,Unloading point,Vehicle / box,Freight,Basis
Vaigarai Roadlines,Tiruppur,Tuticorin,20 ft container,"Rs 21,500",one trip
Vaigarai Roadlines,Tiruppur,Chennai,32 ft SXL,"Rs 34,000",one trip
Kovanji Transport,Tiruppur,Tuticorin,20 ft container,"Rs 22,250",one trip
Kovanji Transport,Tiruppur,Bengaluru,19 ft,"Rs 16,800",one trip
Merivelle Line,Tuticorin,Felixstowe,40HC,"USD 2,150",one box
Merivelle Line,Tuticorin,Felixstowe,20GP,"USD 1,340",one box
"Waiting at the unit is free for 4 hours, after that the lorry owner talks to us",,,,,
`),
    f(S, 'shipments', `
Shipment status as on 26/12/2026 - sample data (made up),,,,,,
Shpt no,Buyer PO,By,From,To,Left / leaves,Due in
PKE-S-061,4500871,Merivelle Line,Tuticorin,Felixstowe,24/12/2026,23/01/2027
PKE-S-062,4500902,Merivelle Line,Tuticorin,Felixstowe,31/12/2026,30/01/2027
PKE-S-063,4500915,Kovanji Transport,Tiruppur,Bengaluru,28/12/2026,29/12/2026
PKE-S-064,4500933,Vaigarai Roadlines,Tiruppur,Chennai,03/01/2027,04/01/2027
`),
    f(O, 'orders', `
Buyer POs packed and ready (made up),,,,,
Buyer PO,Style,Colour,Cartons,Kg per carton (gross),Destination
4500871,Crew neck tee,Navy,240,14.5,Felixstowe DC
4500871,Polo,White,160,12,Felixstowe DC
4500902,Kids hoodie,Red,410,13,Felixstowe DC
4500915,Sample set,Mixed,96,15.5,Hosur Road Sample Room
4500933,Leggings,Black,300,11.2,Chennai customer
`),
    f(L, 'sites', `
Our units and the places we deliver to (made-up list),,,,
Place,Town,Who,Kind,Remarks
Avinashi Road Unit,Tiruppur,Muthuvelan,Factory,Pickup up to 7.00 pm.
Harbour CFS,Tuticorin,Rexlin Fernando,Stuffing point,Driver keeps invoice and packing list in the cabin.
Hosur Road Sample Room,Bengaluru,Shyla D.,Buying office,"Goods lift stops in the afternoon, so deliver by 3 pm."
Felixstowe DC,Felixstowe,Gemma Tarrowby,Buyer's warehouse,Book the unloading slot two days ahead.
`),
    f(M, 'mail', `
From: Selvi (shipping), Ponnari Knitwear Exports
To: coordinator
Date: Sat 26 Dec 2026
Subject: papers + one more point (made-up mail)

Hi,

Sending you the agreement, freight chart, status, PO list and places.

One more point we forgot to write in the agreement. For critical problems we expect your first answer within 2 hours and the solution within 10 hours. Partner madam also wants this.

Pongal holidays are 14 to 17 January, only 40 people will be in the unit then. This year we did 1,120 shipments, next year we hope for 1,300.

Thanks,
Selvi
`),
  ], [
    ['client', C, 'Ponnari Knitwear Exports LLP, Avinashi Road, Tiruppur, and you, the coordinator.', 'Ponnari Knitwear Exports LLP'],
    ['term ref', C, 'Agreement number PKE/4PL/118', 'PKE/4PL/118'],
    ['term startAt', C, 'We begin on 1st February 2027 and finish on 31st January 2028.', '2027-02-01'],
    ['term renewalAt', C, 'We begin on 1st February 2027 and finish on 31st January 2028.', '2028-01-31'],
    ['term noticeDays', C, 'Then he writes to the other side sixty days before.', 60],
    ['term paymentDays', C, '30 days from the bill date if the bill comes with the signed delivery copy. If the copy is missing, 45 days.', { ask: 'Depends on a condition: 30 days with the signed copy, 45 days without.' }],
    ['term late.road', C, 'A lorry is late when it comes more than 5 hours after the planned time.', 5],
    ['term late.ocean', C, 'For a ship we allow three days, for a plane one day.', 72],
    ['term late.air', C, 'For a ship we allow three days, for a plane one day.', 24],
    ['term onTimeTarget', C, '92 out of every 100 shipments, looked at month by month.', 0.92],
    ['term penalty.perLate', C, 'We hold back Rs 1,500 for each late shipment.', 1500],
    ['term penalty.cap', C, 'In one month we will not hold back more than Rs 30,000 in all.', 30000],
    ['term podH', C, 'Within 3 days of the delivery, scanned, by mail.', 72],
    ['term ackH.critical', M, 'For critical problems we expect your first answer within 2 hours and the solution within 10 hours.', { ask: 'Said only in a mail, not in the agreement.' }],
    ['term resolveH.critical', M, 'For critical problems we expect your first answer within 2 hours and the solution within 10 hours.', { ask: 'Said only in a mail, not in the agreement.' }],
    ['rate Vaigarai Roadlines|Tiruppur|Tuticorin|20 ft container|2026-12-15', R, 'Rs 21,500', 21500],
    ['rate Vaigarai Roadlines|Tiruppur|Chennai|32 ft SXL|2026-12-15', R, 'Rs 34,000', 34000],
    ['rate Kovanji Transport|Tiruppur|Tuticorin|20 ft container|2026-12-15', R, 'Rs 22,250', 22250],
    ['rate Kovanji Transport|Tiruppur|Bengaluru|19 ft|2026-12-15', R, 'Rs 16,800', 16800],
    ['rate Merivelle Line|Tuticorin|Felixstowe|40HC|2026-12-15', R, 'USD 2,150', 2150],
    ['rate Merivelle Line|Tuticorin|Felixstowe|20GP|2026-12-15', R, 'USD 1,340', 1340],
    ['order 4500871', O, '14.5', 5400],
    ['order 4500902', O, '13', 5330],
    ['order 4500915', O, '15.5', 1488],
    ['order 4500933', O, '11.2', 3360],
    ['shipment PKE-S-061', S, '23/01/2027', '2027-01-23'],
    ['shipment PKE-S-062', S, '30/01/2027', '2027-01-30'],
    ['shipment PKE-S-063', S, '29/12/2026', '2026-12-29'],
    ['shipment PKE-S-064', S, '04/01/2027', '2027-01-04'],
    ['site Avinashi Road Unit', L, 'Avinashi Road Unit', 'Avinashi Road Unit'],
    ['site Harbour CFS', L, 'Harbour CFS', 'Harbour CFS'],
    ['site Hosur Road Sample Room', L, 'Hosur Road Sample Room', 'Hosur Road Sample Room'],
    ['site Felixstowe DC', L, 'Felixstowe DC', 'Felixstowe DC'],
    ['handling goes on till 6 pm', C, 'Loading at the Avinashi Road unit goes on till 6 pm.', { ask: 'The agreement says 6 pm, the list of places says 7 pm.' }],
    ['handling pickup up to 7.00 pm', L, 'Pickup up to 7.00 pm.', { ask: 'The list of places says 7 pm, the agreement says 6 pm.' }],
    ['handling arrows pointing up', C, 'Cartons go in with the arrows pointing up.', 'text'],
    ['handling hooks are not allowed', C, 'Hooks are not allowed near them.', 'text'],
    ['handling lay a poly sheet', C, 'Lay a poly sheet on the container floor before the first carton.', 'text'],
    ['handling invoice and packing list in the cabin', L, 'Driver keeps invoice and packing list in the cabin.', 'text'],
    ['handling deliver by 3 pm', L, 'Goods lift stops in the afternoon, so deliver by 3 pm.', '15:00'],
    ['handling book the unloading slot', L, 'Book the unloading slot two days ahead.', 'text'],
  ], [
    [C, 'We run 310 sewing machines', 'size of the business'],
    [C, 'Our policy pays up to Rs 2 crore', 'insurance, not the penalty cap'],
    [R, 'free for 4 hours', 'free waiting time, not a lateness limit or a rate'],
    [M, '14 to 17 January', 'holidays, not a term'],
    [M, 'we did 1,120 shipments', 'size of the business'],
  ]);
}

// ------------------------------------------------------------------------------------------------ 5
function olkeri(): Pack {
  const C = 'Olkeri service contract.txt', H = 'Note for truckers and handlers.txt', R = 'Air and truck prices.csv', S = 'Flights planned.csv',
    O = 'Standing orders wk1.csv', L = 'Where we pack and deliver.csv', M = 'Re Valentine plan.txt';
  return pack('olkeri-blooms', 'Rose grower, Naivasha (ordinary)', [
    f(C, 'contract', `
SERVICE CONTRACT - made-up sample, not a real agreement

Grower: Olkeri Blooms Limited, South Lake Road, Naivasha, Kenya
Coordinator: as signed below

Subject              | What we agreed
Contract no.         | OB-2026-31
First day            | 4 January 2027
Last day             | 3 January 2028
Leaving early        | 45 days' notice; an e-mail is enough
Invoices             | weekly, on Monday; paid 14 days after the invoice date
Proof of delivery    | sent within 12 hours of hand-over
Punctuality          | 97 shipments in 100
Late by air          | more than 3 hours after the planned landing
Late by road         | more than 90 minutes behind the slot
Late fee             | USD 200 for each late shipment
Upper limit of fees  | USD 4,000 a month

Olkeri Blooms has 38 hectares under glass and 1,150 staff, and cut 61 million stems last season. A rose loses about a day of vase life for every hour it stands in the warm.

Problems. When a shipment is in danger of missing the auction we call the problem critical. You answer within 15 minutes and have a way out within 2 hours. Wrong papers, a short count and the like are medium: you answer within 4 hours and settle it within 3 working days.

Claims for damaged stems are capped by the airline at 22 units of account per kilo; that is between you, us and the airline.

Signed at Naivasha on 9 December 2026
Naisula Lekopien, for the grower
`),
    f(H, 'annex', `
NOTE FOR TRUCKERS AND HANDLERS (made up)
from the Olkeri cold room

Roses are alive. Treat them like passengers.

* Buckets travel upright, never on their side.
* No fruit and no vegetables in the same truck. Ethylene ages the stems.
* Set the truck to 4 °C an hour before you load.
* Leave the fridge unit running while you wait at the cargo gate.

One box holds 300 to 400 stems.
`),
    f(R, 'rates', `
"Olkeri Blooms, prices we were given (made-up), all in US dollars",,,,,,,
Who,Ex,To,Truck,Price,Per,Starts,Ends
Savorra Air Cargo,Nairobi,Amsterdam,,2.35,kg,4 Jan 2027,31 Mar 2027
Savorra Air Cargo,Nairobi,London,,2.60,kg,4 Jan 2027,31 Mar 2027
Savorra Air Cargo,Nairobi,Dubai,,1.15,kg,4 Jan 2027,31 Mar 2027
Tumbiro Airways,Nairobi,Amsterdam,,2.20,kg,1 Oct 2026,31 Dec 2026
Tumbiro Airways,Nairobi,Dubai,,1.05,kg,1 Oct 2026,31 Mar 2027
Ndovira Haulage,Naivasha,Nairobi,10 t reefer,260,trip,4 Jan 2027,30 Jun 2027
Ndovira Haulage,Naivasha,Nairobi,5 t reefer,190,trip,4 Jan 2027,30 Jun 2027
`),
    f(S, 'shipments', `
Flights planned - first half of January (made up),,,,,,
Our ref,Order,Airline / trucker,From,To,Off,Planned in
OB-0701,W1-AMS-A,Savorra Air Cargo,Nairobi,Amsterdam,04-Jan-27,05-Jan-27
OB-0702,W1-LON,Savorra Air Cargo,Nairobi,London,05-Jan-27,06-Jan-27
OB-0703,W1-DXB,Tumbiro Airways,Nairobi,Dubai,06-Jan-27,07-Jan-27
OB-0704,W1-AMS-B,Tumbiro Airways,Nairobi,Amsterdam,08-Jan-27,09-Jan-27
`),
    f(O, 'orders', `
Standing orders week 1 (made up),,,,,
Order,Variety,Length cm,Boxes,Weight kg,Goes to
W1-AMS-A,Red Tarina,60,210,3780,Aalsmeer Unpack Hall
,White Selma,50,140,2240,Aalsmeer Unpack Hall
,Peach Oloi,50,60,960,Aalsmeer Unpack Hall
W1-LON,Mixed bouquets,40,130,1690,Heathrow Flower Bay
W1-DXB,Red Tarina,70,85,1615,Dubai Flower Store
W1-AMS-B,Red Tarina,60,180,3240,Aalsmeer Unpack Hall
,Yellow Naru,50,75,1200,Aalsmeer Unpack Hall
TOTAL,,,880,14725,
`),
    f(L, 'sites', `
Where we pack and deliver (made up),,,,
Name,Town,Country,Ask for,Good to know
South Lake Packhouse,Naivasha,Kenya,Joyce Nampaso,
Nairobi Cold Shed,Nairobi,Kenya,Night supervisor,Last acceptance 21:00 for the night flights.
Aalsmeer Unpack Hall,Aalsmeer,Netherlands,Wietske Duinhof,Trolleys stand on the auction dock by 04:30.
Heathrow Flower Bay,London,United Kingdom,Priti Lakhwara,
Dubai Flower Store,Dubai,United Arab Emirates,Rosalind Mbithe,Has 400 m2 of cold room.
`),
    f(M, 'mail', `
From: Naisula Lekopien
To: coordinator
Date: 23 December 2026
Subject: Re: Valentine plan (made-up message)

Karibu, and thank you for the call.

The London flight has shifted. OB-0702 is now planned in on 7 January, not a day earlier.

For Valentine we will need roughly three times the normal space between 1 and 10 February, about 90 tonnes. We will send orders in the third week of January.

A small worry: last year 12 boxes were stolen at the airport. The police report is number 77/2026.

Asante,
Naisula
`),
  ], [
    ['client', C, 'Grower: Olkeri Blooms Limited, South Lake Road, Naivasha, Kenya', 'Olkeri Blooms Limited'],
    ['term ref', C, 'Contract no. | OB-2026-31', 'OB-2026-31'],
    ['term startAt', C, 'First day | 4 January 2027', '2027-01-04'],
    ['term renewalAt', C, 'Last day | 3 January 2028', '2028-01-03'],
    ['term noticeDays', C, "Leaving early | 45 days' notice; an e-mail is enough", 45],
    ['term paymentDays', C, 'Invoices | weekly, on Monday; paid 14 days after the invoice date', 14],
    ['term podH', C, 'Proof of delivery | sent within 12 hours of hand-over', 12],
    ['term onTimeTarget', C, 'Punctuality | 97 shipments in 100', 0.97],
    ['term late.air', C, 'Late by air | more than 3 hours after the planned landing', 3],
    ['term late.road', C, 'Late by road | more than 90 minutes behind the slot', 1.5],
    ['term penalty.perLate', C, 'Late fee | USD 200 for each late shipment', { ask: 'The amount is in US dollars, not INR.' }],
    ['term penalty.cap', C, 'Upper limit of fees | USD 4,000 a month', { ask: 'The amount is in US dollars, not INR.' }],
    ['term ackH.critical', C, 'When a shipment is in danger of missing the auction we call the problem critical. You answer within 15 minutes and have a way out within 2 hours.', 0.25],
    ['term resolveH.critical', C, 'When a shipment is in danger of missing the auction we call the problem critical. You answer within 15 minutes and have a way out within 2 hours.', 2],
    ['term ackH.medium', C, 'Wrong papers, a short count and the like are medium: you answer within 4 hours and settle it within 3 working days.', 4],
    ['term resolveH.medium', C, 'Wrong papers, a short count and the like are medium: you answer within 4 hours and settle it within 3 working days.', { ask: 'Counted in working days, not hours.' }],
    ['rate Savorra Air Cargo|Nairobi|Amsterdam|*|2027-01-04', R, '2.35', 2.35],
    ['rate Savorra Air Cargo|Nairobi|London|*|2027-01-04', R, '2.60', 2.6],
    ['rate Savorra Air Cargo|Nairobi|Dubai|*|2027-01-04', R, '1.15', 1.15],
    ['rate Tumbiro Airways|Nairobi|Amsterdam|*|2026-10-01', R, '2.20', { ask: 'The price ran out on 31 December 2026; OB-0704 flies on 8 January 2027.' }],
    ['rate Tumbiro Airways|Nairobi|Dubai|*|2026-10-01', R, '1.05', 1.05],
    ['rate Ndovira Haulage|Naivasha|Nairobi|10 t reefer|2027-01-04', R, '260', 260],
    ['rate Ndovira Haulage|Naivasha|Nairobi|5 t reefer|2027-01-04', R, '190', 190],
    ['order W1-AMS-A', O, '3780', 6980],
    ['order W1-LON', O, '1690', 1690],
    ['order W1-DXB', O, '1615', 1615],
    ['order W1-AMS-B', O, '3240', 4440],
    ['shipment OB-0701', S, '05-Jan-27', '2027-01-05'],
    ['shipment OB-0702', S, '06-Jan-27', { ask: 'The flight list says 6 January, the message of 23 December says 7 January.' }],
    ['shipment OB-0703', S, '07-Jan-27', '2027-01-07'],
    ['shipment OB-0704', S, '09-Jan-27', '2027-01-09'],
    ['site South Lake Packhouse', L, 'South Lake Packhouse', 'South Lake Packhouse'],
    ['site Nairobi Cold Shed', L, 'Nairobi Cold Shed', 'Nairobi Cold Shed'],
    ['site Aalsmeer Unpack Hall', L, 'Aalsmeer Unpack Hall', 'Aalsmeer Unpack Hall'],
    ['site Heathrow Flower Bay', L, 'Heathrow Flower Bay', 'Heathrow Flower Bay'],
    ['site Dubai Flower Store', L, 'Dubai Flower Store', 'Dubai Flower Store'],
    ['handling buckets travel upright', H, 'Buckets travel upright, never on their side.', 'text'],
    ['handling no fruit and no vegetables', H, 'No fruit and no vegetables in the same truck.', 'text'],
    ['handling set the truck to 4', H, 'Set the truck to 4 °C an hour before you load.', 'text'],
    ['handling leave the fridge unit running', H, 'Leave the fridge unit running while you wait at the cargo gate.', 'text'],
    ['handling last acceptance 21:00', L, 'Last acceptance 21:00 for the night flights.', '21:00'],
    ['handling on the auction dock by 04:30', L, 'Trolleys stand on the auction dock by 04:30.', '04:30'],
  ], [
    [C, '38 hectares under glass and 1,150 staff', 'size of the business'],
    [C, 'about a day of vase life for every hour', 'a fact about roses, not a lateness limit'],
    [C, '22 units of account per kilo', 'airline liability, not a penalty'],
    [C, 'Signed at Naivasha on 9 December 2026', 'the day it was signed, not the start'],
    [O, '14725', 'the total of the sheet, not an order'],
    [M, 'between 1 and 10 February, about 90 tonnes', 'a forecast, not an order or a term'],
    [M, 'number 77/2026', 'a police report, not the agreement number'],
  ]);
}

// ------------------------------------------------------------------------------------------------ 6
function jhumroli(): Pack {
  const C = 'Letter of agreement Jhumroli.txt', H = 'Annexure 1 - when things go wrong, and care of goods.txt', R = 'Truck rates ex Indore.csv',
    S = 'Despatch register.csv', O = 'Distributor orders.csv', L = 'Plant and godowns.csv', M = 'Mail from accounts.txt';
  return pack('jhumroli-snacks', 'Snack maker, Indore (ordinary)', [
    f(C, 'contract', `
JHUMROLI SNACKS PRIVATE LIMITED
Plot 44, Sanwer Road Industrial Area, Indore
(made up for practice, there is no such firm)

LETTER OF AGREEMENT                                   Our ref.: JSPL/SCM/LoA-27
                                                      Date: 22 December 2026

Dear Partner,

We are happy to put on paper what we settled across the table last week. You will look after all our road freight out of Indore. For your picture of us: we sell namkeen and fried snacks through 61 distributors in nine states, and last year we moved 18,400 tonnes.

The work starts on 1 January 2027. This letter lapses on 31 March 2028, and before that we will sit together again. Should either of us wish to stop sooner, we ask for 75 days' warning in writing.

You will raise one bill a fortnight. A bill is cleared on the twenty-first day after it reaches our accounts department.

Distributors plan their shop rounds around our trucks, so the bar is high: 94% of drops inside the promised time, counted month by month. No truck is called late until it is four hours past the planned time. A drop that is late through your fault costs you Rs 800 for each day of delay. We stop counting at Rs 4,000 for the drop.

The stamped LR copy is our proof of delivery. We want to see it within 36 hours of unloading.

Most of our packs have a shelf life of 120 days from the day they are made. The goods are insured by us for Rs 60 lakh a truck.

What to do when something goes wrong, and how our cartons like to be treated, is in Annexure 1.

Yours sincerely,
Bhavesh Dhakolia
General Manager, Supply Chain
`),
    f(H, 'annex', `
ANNEXURE 1 (made up) to letter JSPL/SCM/LoA-27

A. When things go wrong

High - truck broken down, accident, goods wet. Somebody from your side picks up within 45 minutes, and the load is moving again within 6 hours.

Low - a torn carton, a wrong invoice copy. You reply within 12 hours. It should be sorted out by the end of the week.

B. Care of goods

Namkeen cartons crush easily, so nothing heavy goes on top of them.
Soap, incense and kerosene leave a taste in fried food. Keep them off our trucks.
Climbing on the cartons is forbidden.
`),
    f(R, 'rates', `
JHUMROLI SNACKS - TRUCK RATES EX INDORE - MADE UP,,,,,
"In rupees for one full truck, toll included. Hold good 1 Jan 2027 to 30 Jun 2027.",,,,,
From,To,Rasheen Roadways,,Narmadesh Carriers,Tilwara Goods Movers
,,19 ft,32 ft,32 ft,19 ft
Indore,Nagpur,"21,800","33,500","32,900","22,400"
Indore,Jaipur,"24,600","37,200","38,100",no quote
Indore,Raipur,"35,300","51,700","49,500","34,750"
`),
    f(S, 'shipments', `
Despatch register (made-up entries),,,,,,
LR no.,Order,Transporter,Going to,Truck,Leaves Indore,Planned to reach
JS-LR-9041,SO/2612/118,Rasheen Roadways,Nagpur,32 ft,02-01-2027,03-01-2027
JS-LR-9042,SO/2612/119,Narmadesh Carriers,Jaipur,32 ft,02-01-2027,04-01-2027
JS-LR-9043,SO/2612/121,Tilwara Goods Movers,Raipur,19 ft,28-12-2026,30-12-2026
JS-LR-9044,SO/2612/122,Rasheen Roadways,Nagpur,19 ft,13-01-2027,14-01-2027
`),
    f(O, 'orders', `
Distributor orders pending (made up),,,,,
SO no.,SKU,Cartons,Wt.,Party,Remark
SO/2612/118,Ratlami sev 200 g,900,"5,400 kg",Nagpur Godown,
SO/2612/118,Moong dal 200 g,350,"2,100 kg",Nagpur Godown,
SO/2612/119,Family pack mix,800,7.2 MT,Jaipur Godown,Buyer wants fresh batch
SO/2612/121,Banana chips,410,"1,640",Raipur Godown,
SO/2612/122,Ratlami sev 200 g,500,"3,000 kg",Nagpur Godown,
`),
    f(L, 'sites', `
Plant and godowns (made up),,,,
Name,City,In charge,Kind,Remark
Sanwer Road Plant,Indore,Lokesh Purandar,Plant,Six loading bays.
Nagpur Godown,Nagpur,Vandana Kohmare,Distributor,"Unload before 10:30, the lane is shut to trucks afterwards."
Jaipur Godown,Jaipur,Hanwant Shekhani,Distributor,Bring two loaders. There is nobody on site to unload.
Raipur Godown,Raipur,Omkar Baghelia,Distributor,Phone the godown two hours before reaching.
`),
    f(M, 'mail', `
From: Accounts, Jhumroli Snacks
To: Freight partner
Date: 24 December 2026
Subject: Vendor code and billing (made-up mail)

Dear Sir / Madam,

Your vendor code is 700318. Kindly mention it on every bill.

As agreed with Mr Dhakolia, bills are paid 30 days after they reach us. TDS of 2% will be deducted as per law.

The accounts counter is open from 11:00 to 16:00 on weekdays.

Regards,
Accounts Department
`),
  ], [
    ['client', C, 'JHUMROLI SNACKS PRIVATE LIMITED', 'Jhumroli Snacks Private Limited'],
    ['term ref', C, 'Our ref.: JSPL/SCM/LoA-27', 'JSPL/SCM/LoA-27'],
    ['term startAt', C, 'The work starts on 1 January 2027.', '2027-01-01'],
    ['term renewalAt', C, 'This letter lapses on 31 March 2028, and before that we will sit together again.', '2028-03-31'],
    ['term noticeDays', C, "Should either of us wish to stop sooner, we ask for 75 days' warning in writing.", 75],
    ['term paymentDays', C, 'A bill is cleared on the twenty-first day after it reaches our accounts department.', { ask: 'The letter says 21 days, the mail from accounts says 30 days.' }],
    ['term onTimeTarget', C, 'Distributors plan their shop rounds around our trucks, so the bar is high: 94% of drops inside the promised time, counted month by month.', 0.94],
    ['term late.road', C, 'No truck is called late until it is four hours past the planned time.', 4],
    ['term penalty.perDay', C, 'A drop that is late through your fault costs you Rs 800 for each day of delay.', 800],
    ['term penalty.cap', C, 'We stop counting at Rs 4,000 for the drop.', 4000],
    ['term podH', C, 'The stamped LR copy is our proof of delivery. We want to see it within 36 hours of unloading.', 36],
    ['term ackH.high', H, 'Somebody from your side picks up within 45 minutes, and the load is moving again within 6 hours.', 0.75],
    ['term resolveH.high', H, 'Somebody from your side picks up within 45 minutes, and the load is moving again within 6 hours.', 6],
    ['term ackH.low', H, 'You reply within 12 hours. It should be sorted out by the end of the week.', 12],
    ['term resolveH.low', H, 'It should be sorted out by the end of the week.', { ask: '"By the end of the week" does not make a number of hours.' }],
    ['rate Rasheen Roadways|Indore|Nagpur|19 ft|2027-01-01', R, '21,800', 21800],
    ['rate Rasheen Roadways|Indore|Nagpur|32 ft|2027-01-01', R, '33,500', 33500],
    ['rate Narmadesh Carriers|Indore|Nagpur|32 ft|2027-01-01', R, '32,900', 32900],
    ['rate Tilwara Goods Movers|Indore|Nagpur|19 ft|2027-01-01', R, '22,400', 22400],
    ['rate Rasheen Roadways|Indore|Jaipur|19 ft|2027-01-01', R, '24,600', 24600],
    ['rate Rasheen Roadways|Indore|Jaipur|32 ft|2027-01-01', R, '37,200', 37200],
    ['rate Narmadesh Carriers|Indore|Jaipur|32 ft|2027-01-01', R, '38,100', 38100],
    ['rate Rasheen Roadways|Indore|Raipur|19 ft|2027-01-01', R, '35,300', 35300],
    ['rate Rasheen Roadways|Indore|Raipur|32 ft|2027-01-01', R, '51,700', 51700],
    ['rate Narmadesh Carriers|Indore|Raipur|32 ft|2027-01-01', R, '49,500', 49500],
    ['rate Tilwara Goods Movers|Indore|Raipur|19 ft|2027-01-01', R, '34,750', 34750],
    ['order SO/2612/118', O, '5,400 kg', 7500],
    ['order SO/2612/119', O, '7.2 MT', 7200],
    ['order SO/2612/121', O, '1,640', { ask: 'The weight has no unit; the other lines are in kg and in MT.' }],
    ['order SO/2612/122', O, '3,000 kg', 3000],
    ['shipment JS-LR-9041', S, '03-01-2027', '2027-01-03'],
    ['shipment JS-LR-9042', S, '04-01-2027', '2027-01-04'],
    ['shipment JS-LR-9043', S, '30-12-2026', '2026-12-30'],
    ['shipment JS-LR-9044', S, '14-01-2027', '2027-01-14'],
    ['site Sanwer Road Plant', L, 'Sanwer Road Plant', 'Sanwer Road Plant'],
    ['site Nagpur Godown', L, 'Nagpur Godown', 'Nagpur Godown'],
    ['site Jaipur Godown', L, 'Jaipur Godown', 'Jaipur Godown'],
    ['site Raipur Godown', L, 'Raipur Godown', 'Raipur Godown'],
    ['handling nothing heavy goes on top', H, 'Namkeen cartons crush easily, so nothing heavy goes on top of them.', 'text'],
    ['handling keep them off our trucks', H, 'Soap, incense and kerosene leave a taste in fried food. Keep them off our trucks.', 'text'],
    ['handling climbing on the cartons', H, 'Climbing on the cartons is forbidden.', 'text'],
    ['handling unload before 10:30', L, 'Unload before 10:30, the lane is shut to trucks afterwards.', '10:30'],
    ['handling bring two loaders', L, 'Bring two loaders. There is nobody on site to unload.', 'text'],
    ['handling phone the godown two hours before', L, 'Phone the godown two hours before reaching.', 'text'],
  ], [
    [C, 'last year we moved 18,400 tonnes', 'size of the business'],
    [C, 'a shelf life of 120 days', 'shelf life, not a notice or payment period'],
    [C, 'insured by us for Rs 60 lakh a truck', 'insurance, not the penalty cap'],
    [R, 'no quote', 'no price for Tilwara Goods Movers, Indore to Jaipur'],
    [M, 'TDS of 2% will be deducted', 'a tax deduction, not a penalty'],
    [M, 'open from 11:00 to 16:00', 'hours of the accounts counter, not a delivery time'],
    [M, 'Your vendor code is 700318', 'not the agreement number'],
  ]);
}

// ------------------------------------------------------------------------------------------------ 7
function kavrath(): Pack {
  const C = 'KAP agreement signed copy.txt', H = 'Annexure II service conditions.txt', R = 'Lane matrix INR per trip.csv', S = 'Vehicle movement sheet.csv',
    O = 'Delivery schedules.csv', L = 'Plant codes.csv', M = 'FW Chakan gate and schedules.txt';
  return pack('kavrath-autoparts', 'Engine parts maker, Pune (hard)', [
    f(C, 'contract', `
AGREEMENT FOR LOGISTICS CO-ORDINATION
Document no. KAP-LOG-A-0427
(simulated text; Kavrath Autoparts is a made-up company)

This Agreement is made between KAVRATH AUTOPARTS PRIVATE LIMITED, Plot C-19, Chakan Industrial Area Phase II, Pune (hereinafter "KAP") and the Co-ordinator, and replaces the earlier document KAP-LOG-A-0219 of 2023, under which bills were payable in 75 days.

WHEREAS KAP supplies crankshafts and camshafts to eleven vehicle makers, with sales of Rs 640 crore in FY 2025-26, and a stopped assembly line costs its customers about Rs 2,40,000 an hour;

NOW IT IS AGREED:

(1) Duration. The Agreement takes effect on 05/01/2027. Unless it is ended before, it runs out on 31 December 2029.

(2) Ending it before. Either side may do so without giving a reason. The letter has to be in the other side's hands one hundred days before the day on which the work is to stop.

(3) Bills. KAP checks a bill against the gate register. Bills found in order are paid 30 working days after the date of the gate register entry.

(4) Late vehicles. For each shipment that arrives late KAP debits Rs 5,000. Debits of one quarter taken together do not go beyond Rs 1,00,000. What counts as late, and how often it may happen, is in Annexure II.

(5) Proof. The electronic proof of delivery is on KAP's portal not later than 4 hours after the vehicle is unloaded.

(6) Bins. Blue returnable bins go back to Chakan on the same vehicle. KAP owns 7,800 of them.

(7) Insurance. The Co-ordinator is insured for third-party claims up to Rs 3 crore.

(8) Disputes are heard at Pune by a sole arbitrator within 90 days of the reference.

Signed: Yashodhan Mirkhelkar (KAP)
`),
    f(H, 'annex', `
ANNEXURE II TO KAP-LOG-A-0427 (made up)
SERVICE CONDITIONS

2.1 A vehicle is on time if it is at the gate within one hour of the planned time. After that it is late.

2.2 Line-feed parts: 99 per cent on time. Service spares: 95 per cent on time.

2.3 A debit of Rs 6,000 is raised for every shipment that arrives late.

2.4 Breakdown of a vehicle carrying line-feed parts is a critical matter. KAP's control room is told how you will handle it in a quarter of an hour, counted from the breakdown, and the parts are on another vehicle within 3 hours.

2.5 Matters classed as high (short quantity, damaged pack) - first response 1 hour, closure 8 hours.

2.6 Matters classed as low - first response next working day, closure in five working days.

2.7 Crankshafts lie in their cradles, strapped at both ends. Machined faces are touched with clean gloves only.

2.8 In the last twelve months the previous partner had 41 late vehicles and 6 breakdowns.
`),
    f(R, 'rates', `
KAP lane matrix (made-up figures),,,,,,
Lane,Vehicle,W.e.f.,Upto,Trayodhan Freight,Bhimashree Cargo Movers,Sahyavan Roadlines
Chakan - Sriperumbudur,32 ft MXL,01-Jan-2027,30-Jun-2027,58000,56500,59200
Chakan - Manesar,32 ft MXL,01-Jan-2027,30-Jun-2027,71500,no quote,69800
Chakan - Sanand,20 ft,01-Jan-2027,30-Jun-2027,27400,28100,
Chakan - Pantnagar,32 ft MXL,01-Jul-2026,31-Dec-2026,no quote,,82300
`),
    f(S, 'shipments', `
Vehicle movement sheet - filled by Chakan and by the export desk (made up),,,,,,
Trip ref,Schedule,Transporter,Lane,Pickup,Planned arrival,Vehicle no.
KS-TR-801,DS-9918,Trayodhan Freight,Chakan - Sriperumbudur,26/12/2026,28/12/2026,to be told
KS-TR-802,DS-9919,Bhimashree Cargo Movers,Chakan - Sriperumbudur,12/28/2026,12/30/2026,to be told
KS-TR-803,DS-9920,Trayodhan Freight,Chakan - Sanand,04/01/2027,05/01/2027,to be told
KS-TR-804,DS-9921,Sahyavan Roadlines,Chakan - Manesar,03/01/2027,06/01/2027,to be told
KS-TR-805,to follow,Sahyavan Roadlines,Chakan - Pantnagar,09/01/2027,13/01/2027,to be told
`),
    f(O, 'orders', `
Delivery schedules for the coming fortnight (made up),,,,,
Schedule no.,Part,Qty,Wt,UoM,For plant
DS-9918,Crankshaft 4-cyl,420,6.3,MT,Sriperumbudur Line 2
DS-9919,Camshaft inlet,900,2430,kg,Sriperumbudur Line 2
DS-9919,Crankshaft 3-cyl,300,3.6,MT,Sriperumbudur Line 2
DS-9920,Camshaft exhaust,650,1755,kg,Sanand Spares Store
DS-9921,Crankshaft 4-cyl,380,5.7,MT,Manesar Engine Plant
`),
    f(L, 'sites', `
Plant codes and gates (made up),,,,
Code,Plant,Town,Gate contact,Gate remark
P10,Chakan Machining,Chakan,Sudarshan Ghole,
C21,Sriperumbudur Line 2,Sriperumbudur,Kalaiselvi R.,Night shift stock: vehicle inside by 22:00.
C34,Manesar Engine Plant,Manesar,Ritu Dhankara,Entry only with the gate pass printed in two copies.
C40,Sanand Spares Store,Sanand,Nimisha Gohelani,Store built in 2019.
`),
    f(M, 'mail', `
From: Yashodhan Mirkhelkar
To: Co-ordination desk
Date: 26 December 2026
Subject: FW: Chakan gate + schedules (made-up mail)

Team,

See below from the gate. Also DS-9920 went up, it is 2,055 kg now, the sheet may not show this.

Y.

---- Forwarded ----
From: Sudarshan Ghole, Chakan gate
The right-hand bay is being dug up from Monday. Would the drivers kindly use the left-hand bay till it is ready. Work takes 20 days or so, the contractor has quoted Rs 85,000.
`),
  ], [
    ['client', C, 'This Agreement is made between KAVRATH AUTOPARTS PRIVATE LIMITED', 'Kavrath Autoparts Private Limited'],
    ['term ref', C, 'Document no. KAP-LOG-A-0427', 'KAP-LOG-A-0427'],
    ['term startAt', C, 'The Agreement takes effect on 05/01/2027.', { ask: '05/01/2027 reads as 5 January or as 1 May.' }],
    ['term renewalAt', C, 'Unless it is ended before, it runs out on 31 December 2029.', '2029-12-31'],
    ['term noticeDays', C, "The letter has to be in the other side's hands one hundred days before the day on which the work is to stop.", 100],
    ['term paymentDays', C, 'Bills found in order are paid 30 working days after the date of the gate register entry.', { ask: 'Counted in working days.' }],
    ['term penalty.perLate', C, 'For each shipment that arrives late KAP debits Rs 5,000.', { ask: 'The agreement says Rs 5,000, Annexure II says Rs 6,000.' }],
    ['term penalty.cap', C, 'Debits of one quarter taken together do not go beyond Rs 1,00,000.', 100000],
    ['term podH', C, "The electronic proof of delivery is on KAP's portal not later than 4 hours after the vehicle is unloaded.", 4],
    ['term onTimeTarget', H, 'Line-feed parts: 99 per cent on time. Service spares: 95 per cent on time.', { ask: 'Two targets, depending on the kind of parts.' }],
    ['term late.road', H, 'A vehicle is on time if it is at the gate within one hour of the planned time. After that it is late.', 1],
    ['term ackH.critical', H, "KAP's control room is told how you will handle it in a quarter of an hour, counted from the breakdown, and the parts are on another vehicle within 3 hours.", 0.25],
    ['term resolveH.critical', H, "KAP's control room is told how you will handle it in a quarter of an hour, counted from the breakdown, and the parts are on another vehicle within 3 hours.", 3],
    ['term ackH.high', H, 'Matters classed as high (short quantity, damaged pack) - first response 1 hour, closure 8 hours.', 1],
    ['term resolveH.high', H, 'Matters classed as high (short quantity, damaged pack) - first response 1 hour, closure 8 hours.', 8],
    ['term ackH.low', H, 'Matters classed as low - first response next working day, closure in five working days.', { ask: 'Counted in working days, not hours.' }],
    ['term resolveH.low', H, 'Matters classed as low - first response next working day, closure in five working days.', { ask: 'Counted in working days, not hours.' }],
    ['rate Trayodhan Freight|Chakan|Sriperumbudur|32 ft MXL|2027-01-01', R, '58000', 58000],
    ['rate Bhimashree Cargo Movers|Chakan|Sriperumbudur|32 ft MXL|2027-01-01', R, '56500', 56500],
    ['rate Sahyavan Roadlines|Chakan|Sriperumbudur|32 ft MXL|2027-01-01', R, '59200', 59200],
    ['rate Trayodhan Freight|Chakan|Manesar|32 ft MXL|2027-01-01', R, '71500', 71500],
    ['rate Sahyavan Roadlines|Chakan|Manesar|32 ft MXL|2027-01-01', R, '69800', 69800],
    ['rate Trayodhan Freight|Chakan|Sanand|20 ft|2027-01-01', R, '27400', 27400],
    ['rate Bhimashree Cargo Movers|Chakan|Sanand|20 ft|2027-01-01', R, '28100', 28100],
    ['rate Sahyavan Roadlines|Chakan|Pantnagar|32 ft MXL|2026-07-01', R, '82300', { ask: 'The rate ran out on 31 December 2026; trip KS-TR-805 runs in 2027.' }],
    ['order DS-9918', O, '6.3', 6300],
    ['order DS-9919', O, '2430', 6030],
    ['order DS-9920', O, '1755', { ask: 'The sheet says 1,755 kg, the mail of 26 December says 2,055 kg.' }],
    ['order DS-9921', O, '5.7', 5700],
    ['shipment KS-TR-801', S, '28/12/2026', '2026-12-28'],
    ['shipment KS-TR-802', S, '12/30/2026', '2026-12-30'],
    ['shipment KS-TR-803', S, '05/01/2027', { ask: 'The sheet mixes day/month and month/day: 5 January or 1 May.' }],
    ['shipment KS-TR-804', S, '06/01/2027', { ask: 'The sheet mixes day/month and month/day: 6 January or 1 June.' }],
    ['shipment KS-TR-805', S, '13/01/2027', '2027-01-13'],
    ['site Chakan Machining', L, 'Chakan Machining', 'Chakan Machining'],
    ['site Sriperumbudur Line 2', L, 'Sriperumbudur Line 2', 'Sriperumbudur Line 2'],
    ['site Manesar Engine Plant', L, 'Manesar Engine Plant', 'Manesar Engine Plant'],
    ['site Sanand Spares Store', L, 'Sanand Spares Store', 'Sanand Spares Store'],
    ['handling returnable bins go back', C, 'Blue returnable bins go back to Chakan on the same vehicle.', 'text'],
    ['handling strapped at both ends', H, 'Crankshafts lie in their cradles, strapped at both ends.', 'text'],
    ['handling clean gloves only', H, 'Machined faces are touched with clean gloves only.', 'text'],
    ['handling vehicle inside by 22:00', L, 'Night shift stock: vehicle inside by 22:00.', '22:00'],
    ['handling gate pass printed in two copies', L, 'Entry only with the gate pass printed in two copies.', 'text'],
    ['handling use the left-hand bay', M, 'Would the drivers kindly use the left-hand bay till it is ready.', 'text'],
  ], [
    [C, 'bills were payable in 75 days', 'the earlier agreement, no longer in force'],
    [C, 'KAP-LOG-A-0219', 'the number of the agreement that was replaced'],
    [C, 'about Rs 2,40,000 an hour', "the customers' cost of a stopped line, not a penalty"],
    [C, 'third-party claims up to Rs 3 crore', 'insurance, not the penalty cap'],
    [C, 'within 90 days of the reference', 'length of an arbitration, not a notice or payment period'],
    [H, '41 late vehicles and 6 breakdowns', 'history of the previous partner'],
    [R, 'no quote', 'no price in that cell'],
    [M, 'the contractor has quoted Rs 85,000', 'building work, not a freight rate'],
  ]);
}

// ------------------------------------------------------------------------------------------------ 8
function thanhlam(): Pack {
  const C = 'Framework agreement EN.txt', D = 'Addendum 1 DRAFT v2.txt', R = 'Ocean rates 2027-01-04 to 2027-03-31.csv', S = 'Booking list.csv',
    O = 'PO list Dec.csv', L = 'Factories and warehouses.csv', M = 'Email Hanh 25 Dec.txt';
  return pack('thanh-lam-furniture', 'Furniture maker, Binh Duong (hard)', [
    f(C, 'contract', `
FRAMEWORK AGREEMENT ON FREIGHT MANAGEMENT
No. TLF-FW-09
Simulated document, no real parties. Signed at Thu Dau Mot on 18 December 2026.

Party A: Thanh Lam Timber Furniture Joint Stock Company, Thu Dau Mot, Binh Duong, Vietnam
Party B: the freight manager

Party A makes dining tables and shelves from acacia and rubber wood. It has three workshops, 1,480 workers and a yearly export of about 2,100 containers. Its financial year runs from 1 April to 31 March.

I. What is covered
Every booking with a cargo-ready date of 4 January 2027 or later falls under this agreement, and it is in force from that day. It stays in force up to and including 30 June 2028.

II. Paying
Party B sends a statement on the 25th of the month. Party A has its bank pay the statement 28 days after receiving it.

III. Being on time
For the sea leg the yardstick is the arrival date in the booking. Nobody complains about the first 36 hours. Beyond that the shipment is late. For the truck leg between workshop and port the grace is 3 hours. Party A looks at the figures twice a year and expects nine shipments in ten to be on time.

IV. Delivery papers
Party B hands over the signed delivery receipt no more than five days after the container has been emptied.

V. Trouble
Trouble comes in two grades. A container lost, or in the water, is critical: Party B reports straight away and presents a solution within 12 hours. A container rolled to a later ship, or stopped by customs, is high: Party B reports within 3 hours and presents a solution within 36 hours.

VI. How the goods are loaded
Table tops stand on edge with foam sheets between them. The loaders look over the container floor for nails and wet spots before anything goes in. The top row is held with straps, not with rope.

VII. Other
Party A holds a cargo policy of USD 1.5 million. This agreement is written in Vietnamese and English; the Vietnamese text decides.

Duong Khac Vinh, General Director
`),
    f(D, 'annex', `
DRAFT v2 - NOT AGREED - for discussion in January (made up)
ADDENDUM 1 TO FRAMEWORK AGREEMENT No. TLF-FW-09

Proposed new section VIII, Late shipments

Party B would pay VND 4,000,000 for each shipment that is late under section III. In one quarter the sum would not go above VND 40,000,000.

[Comment D.K.V.: legal has not looked at this yet. Our lawyer needs 10 days.]
`),
    f(R, 'rates', `
"Ocean freight ex Cat Lai, price per container (simulated)",,,,
Port of loading,Port of discharge,Pelagora Line 20GP (USD),Pelagora Line 40HC (USD),Meridosa Shipping 40HC (USD)
Cat Lai,Los Angeles,1420,2350,2290
Cat Lai,Felixstowe,1610,2780,2860
Cat Lai,Hamburg,1575,2690,-
,,,,
Free time at destination: 7 days,,,,
`),
    f(S, 'shipments', `
Booking list (simulated),,,,,,,
Booking,PO,Line,Port of discharge,Box,ETD,ETA,Note
TLF-B-551,PO-88120,Pelagora Line,Los Angeles,40HC,2027-01-06,2027-01-27,
TLF-B-552,PO-88121,Meridosa Shipping,Felixstowe,40HC,2027-01-09,2027-02-11,
TLF-B-553,PO-88122,Pelagora Line,Hamburg,20GP,2027-01-12,2027-02-15,docs cut-off 2027-01-09
TLF-B-554,PO-88123,Meridosa Shipping,Los Angeles,40HC,2027-01-15,week 6,line will confirm
TLF-B-555,PO-88123,Pelagora Line,Los Angeles,40HC,2027-01-20,2027-02-10,
`),
    f(O, 'orders', `
PO list December (simulated),,,,,
PO,Item,Pcs,CBM,G.W.,Warehouse
PO-88120,Dining table Mekra 180,210,58,"9,450 kgs",Ontario CA Warehouse
PO-88121,Shelf Tavi 5-tier,640,61,"10,880 kgs",Ipswich Warehouse
PO-88121,Spare parts,40,1,120 kgs,Ipswich Warehouse
PO-88122,Bench Loma,300,27,approx. 4 to 5 tons,Hamburg Warehouse
PO-88123,Dining table Mekra 220,390,118,"20,670 kgs",Ontario CA Warehouse
`),
    f(L, 'sites', `
Factories and warehouses (simulated),,,,
Name,City,Country,Contact,Remarks
Thu Dau Mot Workshop,Thu Dau Mot,Vietnam,Mr Phuc Loi,Empty container must be at the ramp by 16:00.
Ontario CA Warehouse,Ontario,USA,Denise Karrowick,Rack height 9 m.
Ipswich Warehouse,Ipswich,United Kingdom,Colm Haverty,No forklift here: containers are emptied by hand.
Hamburg Warehouse,Hamburg,Germany,Maike Dorrensen,
`),
    f(M, 'mail', `
From: Hanh (export dept.), Thanh Lam
To: freight manager
Date: 25 December 2026
Subject: some points (simulated e-mail)

Hello,

Mr Vinh asked me to answer your questions.

About ending the agreement: he thinks 60 days' notice is fair for both.

Pelagora called. Their 40HC to Los Angeles is 2,480 dollars from January.

TLF-B-552: the vessel changed, planned arrival at Felixstowe is 14 February 2027.

And a favour. The February weather is humid, so could the loading team hang one moisture strip on each container door?

Tet holiday is from 5 to 13 February, the workshops are closed. The company party is on 16 January at 18:30, you are welcome!

Hanh
`),
  ], [
    ['client', C, 'Party A: Thanh Lam Timber Furniture Joint Stock Company, Thu Dau Mot, Binh Duong, Vietnam', 'Thanh Lam Timber Furniture Joint Stock Company'],
    ['term ref', C, 'No. TLF-FW-09', 'TLF-FW-09'],
    ['term startAt', C, 'Every booking with a cargo-ready date of 4 January 2027 or later falls under this agreement, and it is in force from that day.', '2027-01-04'],
    ['term renewalAt', C, 'It stays in force up to and including 30 June 2028.', '2028-06-30'],
    ['term noticeDays', M, "About ending the agreement: he thinks 60 days' notice is fair for both.", { ask: 'Said only in a mail; the agreement has no notice period.' }],
    ['term paymentDays', C, 'Party A has its bank pay the statement 28 days after receiving it.', 28],
    ['term late.ocean', C, 'Nobody complains about the first 36 hours. Beyond that the shipment is late.', 36],
    ['term late.road', C, 'For the truck leg between workshop and port the grace is 3 hours.', 3],
    ['term onTimeTarget', C, 'Party A looks at the figures twice a year and expects nine shipments in ten to be on time.', 0.9],
    ['term podH', C, 'Party B hands over the signed delivery receipt no more than five days after the container has been emptied.', 120],
    ['term ackH.critical', C, 'A container lost, or in the water, is critical: Party B reports straight away and presents a solution within 12 hours.', { ask: '"Straight away" does not make a number of hours.' }],
    ['term resolveH.critical', C, 'A container lost, or in the water, is critical: Party B reports straight away and presents a solution within 12 hours.', 12],
    ['term ackH.high', C, 'A container rolled to a later ship, or stopped by customs, is high: Party B reports within 3 hours and presents a solution within 36 hours.', 3],
    ['term resolveH.high', C, 'A container rolled to a later ship, or stopped by customs, is high: Party B reports within 3 hours and presents a solution within 36 hours.', 36],
    ['term penalty.perLate', D, 'Party B would pay VND 4,000,000 for each shipment that is late under section III.', { ask: 'Only in a draft that is not agreed, and in VND.' }],
    ['term penalty.cap', D, 'In one quarter the sum would not go above VND 40,000,000.', { ask: 'Only in a draft that is not agreed, and in VND.' }],
    ['rate Pelagora Line|Cat Lai|Los Angeles|20GP|2027-01-04', R, '1420', 1420],
    ['rate Pelagora Line|Cat Lai|Los Angeles|40HC|2027-01-04', R, '2350', { ask: 'The sheet says USD 2,350, the mail of 25 December says 2,480 dollars from January.' }],
    ['rate Meridosa Shipping|Cat Lai|Los Angeles|40HC|2027-01-04', R, '2290', 2290],
    ['rate Pelagora Line|Cat Lai|Felixstowe|20GP|2027-01-04', R, '1610', 1610],
    ['rate Pelagora Line|Cat Lai|Felixstowe|40HC|2027-01-04', R, '2780', 2780],
    ['rate Meridosa Shipping|Cat Lai|Felixstowe|40HC|2027-01-04', R, '2860', 2860],
    ['rate Pelagora Line|Cat Lai|Hamburg|20GP|2027-01-04', R, '1575', 1575],
    ['rate Pelagora Line|Cat Lai|Hamburg|40HC|2027-01-04', R, '2690', 2690],
    ['order PO-88120', O, '9,450 kgs', 9450],
    ['order PO-88121', O, '10,880 kgs', 11000],
    ['order PO-88122', O, 'approx. 4 to 5 tons', { ask: 'Only a rough range is given, not a weight.' }],
    ['order PO-88123', O, '20,670 kgs', 20670],
    ['shipment TLF-B-551', S, '2027-01-27', '2027-01-27'],
    ['shipment TLF-B-552', S, '2027-02-11', { ask: 'The booking list says 11 February, the mail of 25 December says 14 February.' }],
    ['shipment TLF-B-553', S, '2027-02-15', '2027-02-15'],
    ['shipment TLF-B-554', S, 'week 6', { ask: 'Only a week number is given, not a date.' }],
    ['shipment TLF-B-555', S, '2027-02-10', '2027-02-10'],
    ['site Thu Dau Mot Workshop', L, 'Thu Dau Mot Workshop', 'Thu Dau Mot Workshop'],
    ['site Ontario CA Warehouse', L, 'Ontario CA Warehouse', 'Ontario CA Warehouse'],
    ['site Ipswich Warehouse', L, 'Ipswich Warehouse', 'Ipswich Warehouse'],
    ['site Hamburg Warehouse', L, 'Hamburg Warehouse', 'Hamburg Warehouse'],
    ['handling table tops stand on edge', C, 'Table tops stand on edge with foam sheets between them.', 'text'],
    ['handling look over the container floor', C, 'The loaders look over the container floor for nails and wet spots before anything goes in.', 'text'],
    ['handling held with straps, not with rope', C, 'The top row is held with straps, not with rope.', 'text'],
    ['handling at the ramp by 16:00', L, 'Empty container must be at the ramp by 16:00.', '16:00'],
    ['handling containers are emptied by hand', L, 'No forklift here: containers are emptied by hand.', 'text'],
    ['handling hang one moisture strip', M, 'The February weather is humid, so could the loading team hang one moisture strip on each container door?', 'text'],
  ], [
    [C, 'Signed at Thu Dau Mot on 18 December 2026', 'the day it was signed, not the start'],
    [C, 'from 1 April to 31 March', 'the financial year, not the length of the agreement'],
    [C, 'a cargo policy of USD 1.5 million', 'insurance, not the penalty cap'],
    [D, 'Our lawyer needs 10 days', 'a comment, not a term'],
    [R, 'Free time at destination: 7 days', 'free time at the port, not a term asked for or a rate'],
    [M, 'on 16 January at 18:30', 'a party, not a delivery time'],
    [M, 'from 5 to 13 February', 'a holiday, not a term'],
    [L, 'Rack height 9 m', 'a fact about the warehouse, not an instruction'],
  ]);
}

export function blindPacks1(): Pack[] {
  return [zelkova(), virelto(), sobralinho(), ponnari(), olkeri(), jhumroli(), kavrath(), thanhlam()];
}
