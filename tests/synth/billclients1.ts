// Five made-up client packs with orders to bill, and their answer keys (#1476): the set the practice bills were worked out on.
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
const ask = (reason: string) => ({ state: 'ask' as const, reason });

/** Collects each key entry with the place it stands, so the two cannot drift apart. */
function book() {
  const said: Pack['said'] = {};
  const parts = { terms: {}, rates: {}, orders: {}, shipments: {}, sites: {}, handling: {} } as Record<string, Record<string, Answer>>;
  let client: Answer = v('');
  const put = (part: string, one: string) => (k: string, a: Answer, file: string, words: string) => { parts[part][k] = a; said[`${one} ${k}`] = { file, words }; };
  return {
    client: (a: Answer, file: string, words: string) => { client = a; said.client = { file, words }; },
    term: put('terms', 'term'), rate: put('rates', 'rate'), order: put('orders', 'order'),
    ship: put('shipments', 'shipment'), handling: put('handling', 'handling'),
    site: (file: string, ...names: string[]) => { for (const n of names) put('sites', 'site')(n, v(n), file, n); },
    said,
    key: (billed: Key['billed'], traps: Key['traps']): Key => ({ client, ...(parts as unknown as Omit<Key, 'client' | 'traps' | 'billed'>), traps, billed }),
  };
}

// ---------------------------------------------------------------------------------------------------------------- 1
function cork(): Pack {
  const C = 'coordination-agreement-RVS.txt', A = 'annex-A-care-of-cork.txt', R = 'price-grid-road-2027-H1.csv';
  const O = 'order-book-january.csv', T = 'shipment-plan-january.csv', S = 'delivery-places.csv', M = 'mail-ines-to-coordinator.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `TRANSPORT COORDINATION AGREEMENT No. RVS-LOG-2027/02
(A made-up document. The parties, prices and places of business in it are invented.)

Between Rolhas Vale do Sobreiro, Lda., with its works at Santa Maria da Feira, Portugal ("Rolhas"), and the freight
coordinator that signs below ("the Coordinator").

Rolhas has punched and finished natural cork stoppers since 1974. It employs 86 people and sells about 140 million
stoppers a year to wine houses in four countries.

1. Purpose
The Coordinator books, follows and settles the road transport of finished stoppers from Santa Maria da Feira to the
depots of Rolhas's customers.

2. Duration
The agreement takes effect on 1 January 2027 and ends on 31 December 2028. Before then either party may leave it by
giving the other ninety days' notice in writing.

3. Prices of transport
Transport is bought at the prices in the grid Rolhas has agreed with its three hauliers. The Coordinator hands on the
haulier's price without changing it.

4. Remuneration of the Coordinator
Over and above the haulier's price, Rolhas pays the Coordinator forty-two euros for each order carried, whether the
trailer is full or half empty. VAT is added where the law asks for it.

5. Payment
An invoice falls due 45 days after the date printed on it. Invoices are sent in PDF to the accounts office.

6. Punctuality
A lorry that arrives more than three hours after its planned time is a late lorry. Over each quarter, at least 96 % of
deliveries shall be on time. For every late delivery the Coordinator credits Rolhas with 60 euros.

7. Papers
The consignment note, signed by the receiver, is to be in Rolhas's hands no later than 48 hours after unloading.

8. Insurance
The Coordinator keeps liability cover of 1,500,000 euros in force for as long as the agreement lasts.

9. Law
Portuguese law applies. The courts of Aveiro have jurisdiction.
` },
    { name: A, kind: 'annex', content: `ANNEX A - CARE OF CORK IN TRANSIT (made-up text, for practice only)

Cork takes up smells and moisture. A stopper that has spent a night beside solvent will spoil the bottle it closes, and
nobody finds out until the wine is poured. For that reason:

- Bags of stoppers never share a trailer with chemicals, fish or anything else that smells.
- The trailer floor is to be dry and swept before the first pallet goes on.
- Pallets are not stacked; the lower bags are crushed if they are.

At the Reims depot goods are received until 15:00 and not a minute later, so the lorry is to be on the dock by then.

The moisture of our stoppers when they leave us is between 4 and 8 per cent.
` },
    { name: R, kind: 'rates', content: `Rolhas Vale do Sobreiro - ROAD PRICE GRID (made-up figures)
All prices in EUR for one full trailer from Santa Maria da Feira; tolls and diesel included
In force from 1 January 2027 to 30 June 2027

From,To,Transportes Pedra Alva,Marazul Frete,Spedition Thonhauser
Santa Maria da Feira,Logroño,640,615,no quote
Santa Maria da Feira,Bordeaux,1085,1120,1240
Santa Maria da Feira,Reims,1790,1845,1730
Santa Maria da Feira,Asti,1960,1915,2040
` },
    { name: O, kind: 'orders', content: `Order book January 2027 (made-up orders),,,,,
Order,Stopper,Bags,Gross weight (kg),Destination,Ready on
RVS-4101,Natural 45x24,720,5400,Logroño,8 January 2027
RVS-4102,Natural 49x24,980,7350,Bordeaux,11 January 2027
RVS-4103,Champagne 48x31,810,8100,Reims,12 January 2027
RVS-4104,Colmated 44x24,640,4800,Logroño,13 January 2027
RVS-4105,Natural 45x24,500,3750,Asti,14 January 2027
RVS-4105,Spumante 48x30,260,2600,Asti,14 January 2027
RVS-4106,Champagne 48x31,900,9000,Reims,18 January 2027
RVS-4107,Natural 54x24,760,6080,Bordeaux,20 January 2027
RVS-4108,Spumante 48x30,690,6900,Asti,21 January 2027
` },
    { name: T, kind: 'shipments', content: `Shipment plan January 2027 - made-up data; one trailer per order,,,,,,,
Shipment,Order,Haulier,From,To,Planned loading,Planned arrival,Status
FEI-0901,RVS-4101,Transportes Pedra Alva,Santa Maria da Feira,Logroño,11 January 2027,12 January 2027,Booked
FEI-0902,RVS-4102,Marazul Frete,Santa Maria da Feira,Bordeaux,12 January 2027,14 January 2027,Booked
FEI-0903,RVS-4103,Spedition Thonhauser,Santa Maria da Feira,Reims,13 January 2027,18 January 2027,Booked
FEI-0904,RVS-4104,Spedition Thonhauser,Santa Maria da Feira,Logroño,14 January 2027,15 January 2027,Planned
FEI-0905,RVS-4105,Transportes Pedra Alva,Santa Maria da Feira,Asti,15 January 2027,20 January 2027,Planned
FEI-0906,RVS-4106,Marazul Frete,Santa Maria da Feira,Reims,19 January 2027,22 January 2027,Planned
FEI-0907,RVS-4107,Spedition Thonhauser,Santa Maria da Feira,Bordeaux,21 January 2027,25 January 2027,Planned
FEI-0908,RVS-4108,Marazul Frete,Santa Maria da Feira,Asti,22 January 2027,27 January 2027,Planned
` },
    { name: S, kind: 'sites', content: `Name of place,Street,Town,Country,Remark
Feira works,Rua do Montado 118,Santa Maria da Feira,Portugal,loading point (all addresses made up)
Depósito Rioja,Camino del Corcho 7,Logroño,Spain,customer depot
Dépôt Garonne,14 quai des Bouchons,Bordeaux,France,customer depot
Dépôt Champagne,3 rue du Muselet,Reims,France,customer depot
Magazzino Asti,Via del Tappo 22,Asti,Italy,customer depot
` },
    { name: M, kind: 'mail', content: `From: Inês Vilarinho <ines@rolhas-sobreiro.example>
To: The coordinator
Date: 21 December 2026
Subject: Papers for the start of January (made-up mail)

Good afternoon,

Here are the signed agreement, the grid, the order book and the plan for January. I believe everything is there. Last
year we spent close to 310,000 euros on lorries, so you will understand that my director reads the grid line by line.

The works are closed from the 24th and we are back on 4 January.

With kind regards,
Inês
` },
  ];
  const b = book(), F = 'Santa Maria da Feira';
  b.client(v('Rolhas Vale do Sobreiro, Lda.'), C, 'Between Rolhas Vale do Sobreiro, Lda., with its works at Santa Maria da Feira, Portugal');
  b.term('ref', v('RVS-LOG-2027/02'), C, 'TRANSPORT COORDINATION AGREEMENT No. RVS-LOG-2027/02');
  b.term('startAt', v('2027-01-01'), C, 'The agreement takes effect on 1 January 2027 and ends on 31 December 2028.');
  b.term('renewalAt', v('2028-12-31'), C, 'The agreement takes effect on 1 January 2027 and ends on 31 December 2028.');
  b.term('noticeDays', v(90), C, `Before then either party may leave it by giving the other ninety days' notice in writing.`);
  b.term('paymentDays', v(45), C, 'An invoice falls due 45 days after the date printed on it.');
  b.term('late.road', v(3), C, 'A lorry that arrives more than three hours after its planned time is a late lorry.');
  b.term('onTimeTarget', v(0.96), C, 'Over each quarter, at least 96 % of deliveries shall be on time.');
  b.term('penalty.perLate', ask('The credit for a late delivery is in euros, not rupees'), C, 'For every late delivery the Coordinator credits Rolhas with 60 euros.');
  b.term('podH', v(48), C, `The consignment note, signed by the receiver, is to be in Rolhas's hands no later than 48 hours after unloading.`);
  b.term('charge.perShipment', v(42), C, `Over and above the haulier's price, Rolhas pays the Coordinator forty-two euros for each order carried, whether the trailer is full or half empty.`);
  const PA = 'Transportes Pedra Alva', MF = 'Marazul Frete', ST = 'Spedition Thonhauser';
  for (const [c, to, n] of [
    [PA, 'Logroño', 640], [MF, 'Logroño', 615],
    [PA, 'Bordeaux', 1085], [MF, 'Bordeaux', 1120], [ST, 'Bordeaux', 1240],
    [PA, 'Reims', 1790], [MF, 'Reims', 1845], [ST, 'Reims', 1730],
    [PA, 'Asti', 1960], [MF, 'Asti', 1915], [ST, 'Asti', 2040],
  ] as [string, string, number][]) b.rate(`${c}|${F}|${to}|*|2027-01-01`, v(n), R, String(n));
  b.order('RVS-4101', v(5400), O, '5400'); b.order('RVS-4102', v(7350), O, '7350');
  b.order('RVS-4103', v(8100), O, '8100'); b.order('RVS-4104', v(4800), O, '4800');
  b.order('RVS-4105', v(6350), O, '3750'); b.order('RVS-4106', v(9000), O, '9000');
  b.order('RVS-4107', v(6080), O, '6080'); b.order('RVS-4108', v(6900), O, '6900');
  b.ship('FEI-0901', v('2027-01-12'), T, '12 January 2027'); b.ship('FEI-0902', v('2027-01-14'), T, '14 January 2027');
  b.ship('FEI-0903', v('2027-01-18'), T, '18 January 2027'); b.ship('FEI-0904', v('2027-01-15'), T, '15 January 2027');
  b.ship('FEI-0905', v('2027-01-20'), T, '20 January 2027'); b.ship('FEI-0906', v('2027-01-22'), T, '22 January 2027');
  b.ship('FEI-0907', v('2027-01-25'), T, '25 January 2027'); b.ship('FEI-0908', v('2027-01-27'), T, '27 January 2027');
  b.site(S, 'Feira works', 'Depósito Rioja', 'Dépôt Garonne', 'Dépôt Champagne', 'Magazzino Asti');
  b.handling('never share a trailer', v('text'), A, 'Bags of stoppers never share a trailer with chemicals, fish or anything else that smells.');
  b.handling('dry and swept', v('text'), A, 'The trailer floor is to be dry and swept before the first pallet goes on.');
  b.handling('not stacked', v('text'), A, 'Pallets are not stacked; the lower bags are crushed if they are.');
  b.handling('received until 15:00', v('15:00'), A, 'At the Reims depot goods are received until 15:00 and not a minute later, so the lorry is to be on the dock by then.');
  const eur = (freight: number): Billed => ({ state: 'value', freight, ccy: 'EUR', pct: 0, fee: 42, feeCcy: 'EUR' });
  return {
    id: 'p-cork', simulated: true, label: 'Cork stopper maker, Portugal: road trailers to wine depots', files, said: b.said,
    key: b.key({
      'RVS-4101': eur(640), 'RVS-4102': eur(1120), 'RVS-4103': eur(1730),
      'RVS-4104': ask('Spedition Thonhauser gave no price for Santa Maria da Feira to Logroño; agree one or use another haulier.'),
      'RVS-4105': eur(1960), 'RVS-4106': eur(1845), 'RVS-4107': eur(1240), 'RVS-4108': eur(1915),
    }, [
      { phrase: 'no quote', file: R, why: 'The haulier gave no price for this lane' },
      { phrase: 'liability cover of 1,500,000 euros', file: C, why: 'Insurance cover, not a penalty cap or a charge' },
      { phrase: 'close to 310,000 euros on lorries', file: M, why: 'Last year\'s spend, not a price' },
      { phrase: 'between 4 and 8 per cent', file: A, why: 'Moisture of the cork, not a charge or a target' },
    ]),
  };
}

// ---------------------------------------------------------------------------------------------------------------- 2
function cashew(): Pack {
  const C = 'Service agreement TCK-4PL-2701.txt', R = 'Transporter rates Q1 2027.csv', O = 'Sales orders to dispatch.csv';
  const T = 'Dispatch register.csv', S = 'Locations.csv', M = 'Mail from dispatch desk.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `SERVICE AGREEMENT
Agreement number: TCK-4PL-2701
SAMPLE - MADE UP. No company or person named here exists.

Client: Thenmala Cashew Kernels Private Limited, Kilikollur, Kollam, Kerala
Service provider: the fourth-party logistics coordinator ("4PL")

A. ABOUT THE CLIENT
The client shells, grades and packs cashew kernels. Turnover in 2025-26 was Rs 61 crore. Two shifts are worked, with 240
women on the grading floor.

B. TERM
Start date: 4 January 2027
End date: 3 January 2028
Either side can end the agreement early with 60 days' written notice.

C. WHAT THE 4PL IS PAID
C.1 The 4PL pays the transporter and bills the client the same amount.
C.2 To that amount the 4PL adds seven and a half per cent as its management fee. The fee covers planning, tracking,
paperwork and follow-up; there is no separate charge per truck, per order or per month.
C.3 The client pays every bill within 30 days of the bill date.
C.4 GST is extra, as applicable.

D. SERVICE LEVELS
Measure | What is agreed
On-time delivery, each month | 95%
When a truck counts as late | more than 4 hours after the planned arrival
Signed proof of delivery | uploaded within 72 hours of delivery
Critical problem (breakdown, accident, theft) | acknowledged in 1 hour, solved in 12 hours

E. IF SERVICE FALLS SHORT
Rs 1,500 is deducted for each late delivery. Deductions in one calendar month stop at Rs 25,000.

F. LOADING AND CARE OF GOODS
F.1 Tins and cartons are loaded only in closed-body trucks with no leaks in the roof.
F.2 Drivers must not use hooks on the cartons.
F.3 Seal numbers are noted on the lorry receipt before the truck leaves the factory.
F.4 The Bhiwandi godown accepts trucks up to 17:00. A truck that comes after that waits till morning.
` },
    { name: R, kind: 'rates', content: `Transporter rates - made up for practice - full truck - Rs per trip incl. toll and diesel - loading at Kollam,,,,,,
Transporter,From,To,Truck,Rate per trip (Rs),Valid from,Valid to
Ashtamudi Roadlines,Kollam,Bengaluru,19 ft closed,31500,04-Jan-2027,31-Mar-2027
Ashtamudi Roadlines,Kollam,Bhiwandi,32 ft closed,88400,04-Jan-2027,31-Mar-2027
Ashtamudi Roadlines,Kollam,Kolkata,32 ft closed,118900,04-Jan-2027,31-Mar-2027
Venad Carriers,Kollam,Bengaluru,32 ft closed,46200,04-Jan-2027,31-Mar-2027
Venad Carriers,Kollam,Hyderabad,19 ft closed,47800,04-Jan-2027,31-Mar-2027
Venad Carriers,Kollam,Hyderabad,32 ft closed,63900,04-Jan-2027,31-Mar-2027
Punalur Goods Movers,Kollam,Bhiwandi,32 ft closed,85750,04-Jan-2027,16-Jan-2027
Punalur Goods Movers,Kollam,Kolkata,32 ft closed,121600,04-Jan-2027,31-Mar-2027
` },
    { name: O, kind: 'orders', content: `Sales orders to dispatch - January 2027 - MADE UP,,,,,
SO No,Customer type,Grade,Packages,Total gross weight in kg,Ship to
TCK/SO/311,Sweet maker,W320,288 cartons,7200,Bengaluru
TCK/SO/312,Wholesaler,W240,580 cartons,14500,Bhiwandi
TCK/SO/313,Retail packer,W320,272 cartons,6800,Hyderabad
TCK/SO/314,Wholesaler,Splits,360 cartons,9000,Kolkata
TCK/SO/314,Wholesaler,Pieces,180 cartons,4500,Kolkata
TCK/SO/315,Wholesaler,W450,540 cartons,13500,Bhiwandi
TCK/SO/316,Retail packer,W320,1080 cartons,27000,Bengaluru
TCK/SO/317,Bakery chain,Splits,500 cartons,12500,Hyderabad
TCK/SO/318,Wholesaler,W240,560 cartons,14000,Bhiwandi
TCK/SO/319,Sweet maker,Pieces,520 cartons,13000,Kolkata
` },
    { name: T, kind: 'shipments', content: `Dispatch register - made-up entries,,,,,,,,,
Trip ID,SO No,Transporter,From,To,Truck,No. of trucks,Planned dispatch,Planned arrival,Status
KLM-T-061,TCK/SO/311,Ashtamudi Roadlines,Kollam,Bengaluru,19 ft closed,1,06-Jan-2027,08-Jan-2027,Confirmed
KLM-T-062,TCK/SO/312,Ashtamudi Roadlines,Kollam,Bhiwandi,32 ft closed,1,07-Jan-2027,11-Jan-2027,Confirmed
KLM-T-063,TCK/SO/313,Venad Carriers,Kollam,Hyderabad,19 ft closed,1,08-Jan-2027,11-Jan-2027,Confirmed
KLM-T-064,TCK/SO/314,Punalur Goods Movers,Kollam,Kolkata,32 ft closed,1,09-Jan-2027,15-Jan-2027,Confirmed
KLM-T-065,TCK/SO/315,Punalur Goods Movers,Kollam,Bhiwandi,32 ft closed,1,11-Jan-2027,15-Jan-2027,Confirmed
KLM-T-066,TCK/SO/316,Venad Carriers,Kollam,Bengaluru,32 ft closed,2,13-Jan-2027,15-Jan-2027,Planned
KLM-T-067,TCK/SO/317,Venad Carriers,Kollam,Hyderabad,32 ft closed,1,18-Jan-2027,21-Jan-2027,Planned
KLM-T-068,TCK/SO/318,Punalur Goods Movers,Kollam,Bhiwandi,32 ft closed,1,21-Jan-2027,25-Jan-2027,Planned
KLM-T-069,TCK/SO/319,Ashtamudi Roadlines,Kollam,Kolkata,32 ft closed,1,22-Jan-2027,28-Jan-2027,Planned
` },
    { name: S, kind: 'sites', content: `Location,Type,Town,State,Note
Kilikollur Factory,Factory,Kollam,Kerala,made-up address book; loading 9 am onwards
Bhiwandi Godown,Warehouse,Bhiwandi,Maharashtra,run by an agent
Peenya Depot,Warehouse,Bengaluru,Karnataka,own depot
Kattedan Depot,Warehouse,Hyderabad,Telangana,own depot
Dankuni Godown,Warehouse,Kolkata,West Bengal,run by an agent
` },
    { name: M, kind: 'mail', content: `From: Sreelekha P. (dispatch desk)
To: 4PL operations
Date: 23 Dec 2026
Subject: Documents for go-live [made-up example]

Dear team,

Attached are the agreement, rates, orders, dispatch register and list of locations. Order 316 goes in two trucks, as
shown in the register. All others are one truck each.

We crossed 9,000 tonnes of raw nut this season, so January is going to be busy.

Thanks and regards,
Sreelekha
` },
  ];
  const b = book();
  b.client(v('Thenmala Cashew Kernels Private Limited'), C, 'Client: Thenmala Cashew Kernels Private Limited, Kilikollur, Kollam, Kerala');
  b.term('ref', v('TCK-4PL-2701'), C, 'Agreement number: TCK-4PL-2701');
  b.term('startAt', v('2027-01-04'), C, 'Start date: 4 January 2027');
  b.term('renewalAt', v('2028-01-03'), C, 'End date: 3 January 2028');
  b.term('noticeDays', v(60), C, `Either side can end the agreement early with 60 days' written notice.`);
  b.term('charge.pct', v(7.5), C, 'To that amount the 4PL adds seven and a half per cent as its management fee.');
  b.term('paymentDays', v(30), C, 'The client pays every bill within 30 days of the bill date.');
  b.term('onTimeTarget', v(0.95), C, 'On-time delivery, each month | 95%');
  b.term('late.road', v(4), C, 'When a truck counts as late | more than 4 hours after the planned arrival');
  b.term('podH', v(72), C, 'Signed proof of delivery | uploaded within 72 hours of delivery');
  b.term('ackH.critical', v(1), C, 'Critical problem (breakdown, accident, theft) | acknowledged in 1 hour, solved in 12 hours');
  b.term('resolveH.critical', v(12), C, 'Critical problem (breakdown, accident, theft) | acknowledged in 1 hour, solved in 12 hours');
  b.term('penalty.perLate', v(1500), C, 'Rs 1,500 is deducted for each late delivery.');
  b.term('penalty.cap', v(25000), C, 'Deductions in one calendar month stop at Rs 25,000.');
  const A = 'Ashtamudi Roadlines', V = 'Venad Carriers', P = 'Punalur Goods Movers', s19 = '19 ft closed', s32 = '32 ft closed';
  for (const [c, to, t, n] of [
    [A, 'Bengaluru', s19, 31500], [A, 'Bhiwandi', s32, 88400], [A, 'Kolkata', s32, 118900],
    [V, 'Bengaluru', s32, 46200], [V, 'Hyderabad', s19, 47800], [V, 'Hyderabad', s32, 63900],
    [P, 'Kolkata', s32, 121600],
  ] as [string, string, string, number][]) b.rate(`${c}|Kollam|${to}|${t}|2027-01-04`, v(n), R, String(n));
  b.rate(`${P}|Kollam|Bhiwandi|${s32}|2027-01-04`, ask('This price ends on 16 January 2027 and trip KLM-T-068 leaves on 21 January'), R, '85750');
  const w: [string, number, string][] = [['311', 7200, '7200'], ['312', 14500, '14500'], ['313', 6800, '6800'], ['314', 13500, '9000'], ['315', 13500, '13500'],
    ['316', 27000, '27000'], ['317', 12500, '12500'], ['318', 14000, '14000'], ['319', 13000, '13000']];
  for (const [n, kg, c] of w) b.order(`TCK/SO/${n}`, v(kg), O, c);
  const d: [string, string, string][] = [['061', '2027-01-08', '08-Jan-2027'], ['062', '2027-01-11', '11-Jan-2027'], ['063', '2027-01-11', '11-Jan-2027'],
    ['064', '2027-01-15', '15-Jan-2027'], ['065', '2027-01-15', '15-Jan-2027'], ['066', '2027-01-15', '15-Jan-2027'], ['067', '2027-01-21', '21-Jan-2027'],
    ['068', '2027-01-25', '25-Jan-2027'], ['069', '2027-01-28', '28-Jan-2027']];
  for (const [n, iso, c] of d) b.ship(`KLM-T-${n}`, v(iso), T, c);
  b.site(S, 'Kilikollur Factory', 'Bhiwandi Godown', 'Peenya Depot', 'Kattedan Depot', 'Dankuni Godown');
  b.handling('closed-body trucks', v('text'), C, 'Tins and cartons are loaded only in closed-body trucks with no leaks in the roof.');
  b.handling('must not use hooks', v('text'), C, 'Drivers must not use hooks on the cartons.');
  b.handling('seal numbers', v('text'), C, 'Seal numbers are noted on the lorry receipt before the truck leaves the factory.');
  b.handling('accepts trucks up to 17:00', v('17:00'), C, 'The Bhiwandi godown accepts trucks up to 17:00.');
  const inr = (freight: number): Billed => ({ state: 'value', freight, ccy: 'INR', pct: 7.5, fee: 0, feeCcy: 'INR' });
  return {
    id: 'p-cashew', simulated: true, label: 'Cashew kernel packer, Kollam: full trucks to depots and agents', files, said: b.said,
    key: b.key({
      'TCK/SO/311': inr(31500), 'TCK/SO/312': inr(88400), 'TCK/SO/313': inr(47800), 'TCK/SO/314': inr(121600),
      'TCK/SO/315': inr(85750), 'TCK/SO/316': inr(92400), 'TCK/SO/317': inr(63900),
      'TCK/SO/318': ask('Punalur Goods Movers\' price to Bhiwandi ended on 16 January 2027 and this trip leaves on 21 January; a new price is needed.'),
      'TCK/SO/319': inr(118900),
    }, [
      { phrase: 'Turnover in 2025-26 was Rs 61 crore', file: C, why: 'Turnover, not a charge or a cap' },
      { phrase: 'there is no separate charge per truck, per order or per month', file: C, why: 'Says there is no fixed amount' },
      { phrase: '9,000 tonnes of raw nut', file: M, why: 'Season volume, not an order weight' },
    ]),
  };
}

// ---------------------------------------------------------------------------------------------------------------- 3
function forge(): Pack {
  const C = 'SFT terms of working - questions and answers.txt', A = 'packing dept note for transporters.txt', R = 'ocean box rates USD (made-up) Jan-Mar 27.csv';
  const O = 'export orders list.csv', T = 'container tracker jan-feb.csv', S = 'addresses.csv', M = 'fwd-tracker mail.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `Satluj Forge & Tool Exports Pvt. Ltd., Focal Point, Ludhiana
TERMS OF WORKING WITH OUR FREIGHT COORDINATOR
Our file no. SFT/4PL/26-118                                      (made-up paper, nothing in it is real)

We forge spanners, pliers and garden tools. The first hammer ran in 1988 and we have eleven of them today.
We have written this the way we talk, as questions and answers. Both sides sign the last page.

Q. Who is agreeing to this?
A. Satluj Forge & Tool Exports Pvt. Ltd. on one side and you, the coordinator, on the other.

Q. For how long?
A. From 15 December 2026 up to and including 14 December 2027. If one of us wants out sooner, that side writes to the
other 75 days ahead.

Q. What do we pay you?
A. Three things make up your bill. First the shipping line's own freight, at the figure on our rate sheet, no more and no
less. Then 4% of that freight for your trouble. Then a flat Rs 2,250 per shipment, which takes care of the documents.
Nothing else goes on the bill except GST.

Q. When do you get your money?
A. Bills are made up on the 1st and the 16th. We settle each one forty days after its date.

Q. When is a box late?
A. An ocean box is late when it lands more than 48 hours behind the planned arrival. We want 90 boxes out of every 100
to be on time, counted over the full year.

Q. What happens when it is late?
A. We hold back Rs 2,000 for each day of delay. The total we can hold back in a month is 10% of that month's bill.

Q. How fast do we see the delivery proof?
A. Within five working days of the buyer taking the box in.

Q. Who insures the cargo?
A. We do, under our open marine policy of Rs 4 crore. You need not arrange any.
` },
    { name: A, kind: 'annex', content: `PACKING DEPT - NOTE FOR TRANSPORTERS AND STUFFING GANG   (made up)

Bare steel rusts at sea. We lost a full box of pliers in 2023 because of one wet pallet, that is why this note.

1) Hang the desiccant bags, eight to a 20 ft and sixteen to a 40 ft, before the doors are shut.
2) Heavy crates at the bottom and spread along the floor, never all at the door end.
3) Wet or green wood is sent back. Pallets need the heat-treatment stamp.
4) Trailers are let out of the Focal Point works up to 16:00. Whatever is not ready by then goes next day.

Canteen is behind gate 2, tea is free for drivers.
` },
    { name: R, kind: 'rates', content: `Port to port - per container - bunker and THC inside the price,,,,,
Good for sailings 1 January 2027 to 31 March 2027,,,,,
,,Blue Meridian Lines,,Caspar Ocean,
Load port,Discharge port,20 ft,40 ft HC,20 ft,40 ft HC
Mundra,Hamburg,"1,640","2,310","1,595","2,385"
Mundra,Felixstowe,"1,710","2,420","1,745","2,395"
Mundra,Durban,"1,180","1,690","1,225",n/q
` },
    { name: O, kind: 'orders', content: `EXPORT ORDERS - open list (made-up),,,,,
Order,Buyer country,Goods,Crates,Gross wt (MT),Buyer PO
SF-2231,Germany,Combination spanners,38,17.6,DE-880
SF-2232,Germany,Garden forks and spades,61,21.3,DE-884
SF-2233,UK,Garden shears,57,19.8,GB-1207
SF-2234,South Africa,Picks and mattocks,64,24.5,ZA-066
SF-2235,South Africa,Pliers,31,14.2,ZA-067
SF-2236,UK,Ring spanners,22,10.4,GB-1210
SF-2236,UK,Pliers,14,6.5,GB-1210
SF-2237,Germany,Hoes and rakes,58,20.7,DE-891
SF-2238,South Africa,Garden forks and spades,66,23.9,ZA-070
SF-2239,UK,Hoes and rakes,55,18.75,GB-1215
` },
    { name: T, kind: 'shipments', content: `Container tracker (made up) - 1 order = 1 box - dates are dd/mm/yyyy,,,,,,,,
Our ref,Order,Line,POL,POD,Box,Sailing,Planned arrival,Remarks
LDH-501,SF-2231,Blue Meridian,Mundra,Hamburg,20',08/01/2027,04/02/2027,stuffed 2 Jan
LDH-502,SF-2232,Caspar,Mundra,Hamburg,40HC,13/01/2027,13/02/2027,
LDH-503,SF-2233,Blue Meridian,Mundra,Felixstowe,40HC,15/01/2027,14/02/2027,
LDH-504,SF-2234,Caspar,Mundra,Durban,40HC,17/01/2027,31/01/2027,space confirmed by phone
LDH-505,SF-2235,Blue Meridian,Mundra,Durban,20',18/01/2027,02/02/2027,
LDH-506,SF-2236,Caspar,Mundra,Felixstowe,20',20/01/2027,21/02/2027,
LDH-507,SF-2237,Blue Meridian,Mundra,Hamburg,40HC,22/01/2027,18/02/2027,CANCELLED - buyer moved it to summer
LDH-508,SF-2238,Blue Meridian,Mundra,Durban,40HC,25/01/2027,09/02/2027,
LDH-509,SF-2239,Caspar,Mundra,Felixstowe,40HC,27/01/2027,28/02/2027,LC to be checked
` },
    { name: S, kind: 'sites', content: `Place,What it is,City,Contact
Focal Point works,forging and packing,Ludhiana,Harpreet (made-up list)
Dehlon Road store,finished goods,Ludhiana,Balwinder
Mundra CFS,where boxes are gated in,Mundra,agent
Nordkai Lager,buyer warehouse,Hamburg,Frau Oltmann
Trimley Shed 9,buyer warehouse,Felixstowe,receiving desk
Clairwood Depot,buyer warehouse,Durban,receiving desk
` },
    { name: M, kind: 'mail', content: `From: Harpreet, exports
To: coordinator
Sent: 24.12.2026
Subject: tracker + rates (made-up)

Hello ji,

Tracker and rate sheet attached, also the packing note. Rates we have taken from two lines only this time.
SF-2237 is off, the German buyer wants those hoes in summer, please don't chase it.

Last year we sent 212 boxes and 19 came late, hoping for better with you.

Harpreet
` },
  ];
  const b = book();
  b.client(v('Satluj Forge & Tool Exports Pvt. Ltd.'), C, 'Satluj Forge & Tool Exports Pvt. Ltd. on one side and you, the coordinator, on the other.');
  b.term('ref', v('SFT/4PL/26-118'), C, 'Our file no. SFT/4PL/26-118');
  b.term('startAt', v('2026-12-15'), C, 'From 15 December 2026 up to and including 14 December 2027.');
  b.term('renewalAt', v('2027-12-14'), C, 'From 15 December 2026 up to and including 14 December 2027.');
  b.term('noticeDays', v(75), C, 'If one of us wants out sooner, that side writes to the other 75 days ahead.');
  b.term('charge.pct', v(4), C, 'Then 4% of that freight for your trouble.');
  b.term('charge.perShipment', v(2250), C, 'Then a flat Rs 2,250 per shipment, which takes care of the documents.');
  b.term('paymentDays', v(40), C, 'Bills are made up on the 1st and the 16th. We settle each one forty days after its date.');
  b.term('late.ocean', v(48), C, 'An ocean box is late when it lands more than 48 hours behind the planned arrival.');
  b.term('onTimeTarget', v(0.9), C, 'We want 90 boxes out of every 100 to be on time, counted over the full year.');
  b.term('penalty.perDay', v(2000), C, 'We hold back Rs 2,000 for each day of delay.');
  b.term('penalty.cap', ask('The cap is a share of the month\'s bill, not an amount in rupees'), C, `The total we can hold back in a month is 10% of that month's bill.`);
  b.term('podH', ask('Counted in working days, not hours'), C, 'Within five working days of the buyer taking the box in.');
  const B = 'Blue Meridian Lines', K = 'Caspar Ocean';
  for (const [c, to, t, n, cell] of [
    [B, 'Hamburg', '20 ft', 1640, '1,640'], [B, 'Hamburg', '40 ft HC', 2310, '2,310'], [K, 'Hamburg', '20 ft', 1595, '1,595'], [K, 'Hamburg', '40 ft HC', 2385, '2,385'],
    [B, 'Felixstowe', '20 ft', 1710, '1,710'], [B, 'Felixstowe', '40 ft HC', 2420, '2,420'], [K, 'Felixstowe', '20 ft', 1745, '1,745'], [K, 'Felixstowe', '40 ft HC', 2395, '2,395'],
    [B, 'Durban', '20 ft', 1180, '1,180'], [B, 'Durban', '40 ft HC', 1690, '1,690'], [K, 'Durban', '20 ft', 1225, '1,225'],
  ] as [string, string, string, number, string][]) b.rate(`${c}|Mundra|${to}|${t}|2027-01-01`, v(n), R, cell);
  const w: [string, number, string][] = [['2231', 17600, '17.6'], ['2232', 21300, '21.3'], ['2233', 19800, '19.8'], ['2234', 24500, '24.5'], ['2235', 14200, '14.2'],
    ['2236', 16900, '10.4'], ['2237', 20700, '20.7'], ['2238', 23900, '23.9'], ['2239', 18750, '18.75']];
  for (const [n, kg, c] of w) b.order(`SF-${n}`, v(kg), O, c);
  const d: [string, string, string][] = [['501', '2027-02-04', '04/02/2027'], ['502', '2027-02-13', '13/02/2027'], ['503', '2027-02-14', '14/02/2027'],
    ['504', '2027-01-31', '31/01/2027'], ['505', '2027-02-02', '02/02/2027'], ['506', '2027-02-21', '21/02/2027'], ['507', '2027-02-18', '18/02/2027'],
    ['508', '2027-02-09', '09/02/2027'], ['509', '2027-02-28', '28/02/2027']];
  for (const [n, iso, c] of d) b.ship(`LDH-${n}`, v(iso), T, c);
  b.site(S, 'Focal Point works', 'Dehlon Road store', 'Mundra CFS', 'Nordkai Lager', 'Trimley Shed 9', 'Clairwood Depot');
  b.handling('desiccant bags', v('text'), A, 'Hang the desiccant bags, eight to a 20 ft and sixteen to a 40 ft, before the doors are shut.');
  b.handling('heavy crates at the bottom', v('text'), A, 'Heavy crates at the bottom and spread along the floor, never all at the door end.');
  b.handling('heat-treatment stamp', v('text'), A, 'Wet or green wood is sent back. Pallets need the heat-treatment stamp.');
  b.handling('up to 16:00', v('16:00'), A, 'Trailers are let out of the Focal Point works up to 16:00.');
  const usd = (freight: number): Billed => ({ state: 'value', freight, ccy: 'USD', pct: 4, fee: 2250, feeCcy: 'INR' });
  return {
    id: 'p-forge', simulated: true, label: 'Hand and garden tool forge, Ludhiana: ocean containers from Mundra', files, said: b.said,
    key: b.key({
      'SF-2231': usd(1640), 'SF-2232': usd(2385), 'SF-2233': usd(2420),
      'SF-2234': ask('Caspar Ocean gave no price for a 40 ft HC from Mundra to Durban.'),
      'SF-2235': usd(1180), 'SF-2236': usd(1745),
      'SF-2237': ask('The trip is marked cancelled; settle whether anything is owed before billing it.'),
      'SF-2238': usd(1690), 'SF-2239': usd(2395),
    }, [
      { phrase: 'n/q', file: R, why: 'Not quoted: no price for this size on this lane' },
      { phrase: 'open marine policy of Rs 4 crore', file: C, why: 'Insurance cover, not a cap' },
      { phrase: 'Last year we sent 212 boxes and 19 came late', file: M, why: 'History, not a target' },
      { phrase: 'tea is free for drivers', file: A, why: 'A courtesy, not an instruction' },
    ]),
  };
}

// ---------------------------------------------------------------------------------------------------------------- 4
function solar(): Pack {
  const C = 'JNS logistics contract final.txt', A = 'JNS service schedule.txt', R = 'truck rates from hauliers 2027.csv', O = 'PO list.csv';
  const T = 'truck plan wk1-wk4.csv', S = 'stores and depots.csv', M = 'email Wanjiru 22 Dec.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `LOGISTICS CO-ORDINATION CONTRACT                                          Contract ref: JNS/LOG/2026/44
[Fictional. Prepared as a made-up example.]

This contract is made between JUA NYUMBANI SOLAR LIMITED of Enterprise Road, Nairobi (the Company) and its lead logistics
partner (the Partner).

Background. The Company sells solar lanterns, home kits and small water pumps through 340 agents in Kenya, Uganda and
Tanzania. It was set up in 2015.

1. The contract begins on 4 January 2027. It expires on 31 December 2027 unless both sides sign an extension.

2. Either side may walk away before expiry. All it takes is a letter, delivered forty-five days before the last day of work.

3. The Partner arranges trucks with the hauliers listed by the Company and settles their invoices. The Company repays the
haulier's price to the Partner. What the Company pays the Partner for its own work is to be agreed separately.

4. The Partner's invoices are payable thirty days after the Company receives them.

5. A truck reaching its destination over 6 hours behind plan is treated as late. The Partner undertakes that 97% of trucks
will not be late. Each late truck costs the Partner USD 75.

6. Delivery notes, stamped by the store, are to be scanned to the Company within 48 hours.

7. The Partner holds goods-in-transit insurance of at least USD 250,000.

Signed for the Company: W. Achieng-Mutua, Operations Director
` },
    { name: A, kind: 'annex', content: `SERVICE SCHEDULE to the logistics contract - made-up example

What we measure                      Level
Trucks on time                       95% in any month
First reply to a critical incident   2 hours
Stock count difference               under 0.5%

At the stores
Batteries travel upright. Cartons with the battery mark are kept out of the sun during loading and unloading.
Offloading at Kisumu is by hand, so allow half a day.
The Kisumu store closes its yard at 16:30 and turns away any truck that is not inside by then.
For Kampala, the driver carries the original T1 and the packing list, not copies.
` },
    { name: R, kind: 'rates', content: `Haulier offers collected Dec 2026 (made-up numbers),,,,
Rate is for one 28 t truck; from 4 Jan 2027 and holding until 30 Jun 2027,,,,
Route,Ccy,Savanna Axle Haulage,Mbuyu Freighters,Ziwa Cross-Border
Mombasa - Nairobi,USD,820,795,
Nairobi - Kisumu,USD,560,585,610
Nairobi - Kampala,USD,"1,450","1,520","1,395"
Nairobi - Arusha,USD,690,665,720
` },
    { name: O, kind: 'orders', content: `PO,Item,Cartons,Weight kg,For,Note
JP-7701,Lanterns S2,1150,"13,800",Nairobi,made-up list
JP-7702,Home kits,640,"16,640",Nairobi,
JP-7703,Lanterns S2,700,"8,400",Kisumu,
JP-7704,Water pumps,310,"11,160",Kampala,
JP-7704,Pump panels,220,"5,940",Kampala,
JP-7705,Home kits,480,"12,480",Arusha,
JP-7706,Lanterns S2,820,"9,840",Kisumu,
JP-7707,Water pumps,390,"14,040",Kampala,urgent
JP-7708,Home kits,500,"13,000",Arusha,
` },
    { name: T, kind: 'shipments', content: `Truck plan (made up); one truck for each PO,,,,,,,
Truck job,PO,Haulier,From,To,Leaves,Due in,State
NBO-J31,JP-7701,Savanna Axle Haulage,Mombasa,Nairobi,Tue 5 Jan 2027,Wed 6 Jan 2027,ok
NBO-J32,JP-7702,Ziwa Cross-Border,Mombasa,Nairobi,Thu 7 Jan 2027,Fri 8 Jan 2027,ok
NBO-J33,JP-7703,Mbuyu Freighters,Nairobi,Kisumu,Mon 11 Jan 2027,Tue 12 Jan 2027,ok
NBO-J34,JP-7704,Ziwa Cross-Border,Nairobi,Kampala,Tue 12 Jan 2027,Thu 14 Jan 2027,ok
NBO-J35,JP-7705,Mbuyu Freighters,Nairobi,Arusha,Thu 14 Jan 2027,Fri 15 Jan 2027,ok
NBO-J36,JP-7706,Savanna Axle Haulage,Nairobi,Kisumu,Mon 18 Jan 2027,Tue 19 Jan 2027,ok
NBO-J37,JP-7707,Savanna Axle Haulage,Nairobi,Kampala,Wed 20 Jan 2027,Fri 22 Jan 2027,to confirm
NBO-J38,JP-7708,Savanna Axle Haulage,Nairobi,Arusha,Mon 25 Jan 2027,Tue 26 Jan 2027,to confirm
` },
    { name: S, kind: 'sites', content: `Store,Town,Country,Who runs it
Changamwe transit shed,Mombasa,Kenya,clearing agent (made up)
Enterprise Road main store,Nairobi,Kenya,us
Obote Road store,Kisumu,Kenya,us
Ntinda depot,Kampala,Uganda,distributor
Njiro depot,Arusha,Tanzania,distributor
` },
    { name: M, kind: 'mail', content: `From: Wanjiru (finance)
To: our new logistics partner
Date: Tue 22 Dec 2026
Subject: a few loose ends (this mail is made up)

Hi,

On your own fee, which the contract leaves open: I have pencilled in eight percent on the haulier's price in my budget. The
director has not come back to me on it yet, so let us talk in January.

Also, the Kampala store is shut for stocktaking on 22 January. I have told them the pumps on NBO-J37 will come on Saturday
23 January instead. I have not touched the truck plan.

We sold 61,000 lanterns in the long rains last year, so please get used to the noise!

Wanjiru
` },
  ];
  const b = book();
  b.client(v('Jua Nyumbani Solar Limited'), C, 'This contract is made between JUA NYUMBANI SOLAR LIMITED of Enterprise Road, Nairobi (the Company)');
  b.term('ref', v('JNS/LOG/2026/44'), C, 'Contract ref: JNS/LOG/2026/44');
  b.term('startAt', v('2027-01-04'), C, 'The contract begins on 4 January 2027.');
  b.term('renewalAt', v('2027-12-31'), C, 'It expires on 31 December 2027 unless both sides sign an extension.');
  b.term('noticeDays', v(45), C, 'All it takes is a letter, delivered forty-five days before the last day of work.');
  b.term('charge.pct', ask('Said only in a mail, as a budget figure the director has not agreed; the contract leaves it open'), M, `I have pencilled in eight percent on the haulier's price in my budget.`);
  b.term('paymentDays', v(30), C, `The Partner's invoices are payable thirty days after the Company receives them.`);
  b.term('late.road', v(6), C, 'A truck reaching its destination over 6 hours behind plan is treated as late.');
  b.term('onTimeTarget', ask('The contract says 97%, the service schedule 95%'), C, 'The Partner undertakes that 97% of trucks will not be late.');
  b.term('penalty.perLate', ask('The amount is in US dollars, not rupees'), C, 'Each late truck costs the Partner USD 75.');
  b.term('podH', v(48), C, 'Delivery notes, stamped by the store, are to be scanned to the Company within 48 hours.');
  b.term('ackH.critical', v(2), A, 'First reply to a critical incident   2 hours');
  const X = 'Savanna Axle Haulage', Y = 'Mbuyu Freighters', Z = 'Ziwa Cross-Border';
  for (const [c, f, to, n, cell] of [
    [X, 'Mombasa', 'Nairobi', 820, '820'], [Y, 'Mombasa', 'Nairobi', 795, '795'],
    [X, 'Nairobi', 'Kisumu', 560, '560'], [Y, 'Nairobi', 'Kisumu', 585, '585'], [Z, 'Nairobi', 'Kisumu', 610, '610'],
    [X, 'Nairobi', 'Kampala', 1450, '1,450'], [Y, 'Nairobi', 'Kampala', 1520, '1,520'], [Z, 'Nairobi', 'Kampala', 1395, '1,395'],
    [X, 'Nairobi', 'Arusha', 690, '690'], [Y, 'Nairobi', 'Arusha', 665, '665'], [Z, 'Nairobi', 'Arusha', 720, '720'],
  ] as [string, string, string, number, string][]) b.rate(`${c}|${f}|${to}|28 t truck|2027-01-04`, v(n), R, cell);
  const w: [string, number, string][] = [['7701', 13800, '13,800'], ['7702', 16640, '16,640'], ['7703', 8400, '8,400'], ['7704', 17100, '11,160'],
    ['7705', 12480, '12,480'], ['7706', 9840, '9,840'], ['7707', 14040, '14,040'], ['7708', 13000, '13,000']];
  for (const [n, kg, c] of w) b.order(`JP-${n}`, v(kg), O, c);
  const d: [string, string, string][] = [['31', '2027-01-06', 'Wed 6 Jan 2027'], ['32', '2027-01-08', 'Fri 8 Jan 2027'], ['33', '2027-01-12', 'Tue 12 Jan 2027'],
    ['34', '2027-01-14', 'Thu 14 Jan 2027'], ['35', '2027-01-15', 'Fri 15 Jan 2027'], ['36', '2027-01-19', 'Tue 19 Jan 2027'], ['38', '2027-01-26', 'Tue 26 Jan 2027']];
  for (const [n, iso, c] of d) b.ship(`NBO-J${n}`, v(iso), T, c);
  b.ship('NBO-J37', ask('The truck plan says 22 January, the finance mail 23 January'), T, 'Fri 22 Jan 2027');
  b.site(S, 'Changamwe transit shed', 'Enterprise Road main store', 'Obote Road store', 'Ntinda depot', 'Njiro depot');
  b.handling('batteries travel upright', v('text'), A, 'Batteries travel upright.');
  b.handling('kept out of the sun', v('text'), A, 'Cartons with the battery mark are kept out of the sun during loading and unloading.');
  b.handling('allow half a day', v('text'), A, 'Offloading at Kisumu is by hand, so allow half a day.');
  b.handling('closes its yard at 16:30', v('16:30'), A, 'The Kisumu store closes its yard at 16:30 and turns away any truck that is not inside by then.');
  b.handling('original t1', v('text'), A, 'For Kampala, the driver carries the original T1 and the packing list, not copies.');
  const open = 'The contract leaves the partner\'s own charge to be agreed, and only a mail gives a figure, not yet approved.';
  const billed: Key['billed'] = {};
  for (const n of ['7701', '7703', '7704', '7705', '7706', '7707', '7708']) billed[`JP-${n}`] = ask(open);
  billed['JP-7702'] = ask(`${open} Ziwa Cross-Border also gave no price for Mombasa to Nairobi.`);
  return {
    id: 'p-solar', simulated: true, label: 'Solar lantern and pump seller, Nairobi: trucks in East Africa', files, said: b.said,
    key: b.key(billed, [
      { phrase: 'goods-in-transit insurance of at least USD 250,000', file: C, why: 'Insurance cover, not a cap' },
      { phrase: 'under 0.5%', file: A, why: 'Stock count difference, not a charge or a target for deliveries' },
      { phrase: 'We sold 61,000 lanterns', file: M, why: 'Sales figure' },
      { phrase: 'through 340 agents', file: C, why: 'Size of the sales network' },
    ]),
  };
}

// ---------------------------------------------------------------------------------------------------------------- 5
function roses(): Pack {
  const C = 'letter of understanding - air freight.txt', A = 'route notes (roses).txt', R = 'airline kilo rates - MADE UP.csv', O = 'orders wk1-3.csv';
  const T = 'flight plan.csv', S = 'who is where.csv', M1 = 'mail - Amsterdam order.txt', M2 = 'mail - ceiling on deductions.txt';
  const files: PackFile[] = [
    { name: C, kind: 'contract', content: `Hosur Bloomfield Floriculture LLP
Survey road, Bagalur, Hosur 635 103

(This is a made-up letter. The firm, the people and the numbers do not exist.)

18 December 2026
Our letter HBF/AIR/0027

Dear partners,

Thank you for the two days you spent with us at the farm. This letter is the agreement between us; when you have signed the
copy, nothing further is needed. We grow roses on 22 hectares and cut about 90,000 stems on a good morning, and in the
fortnight before Valentine's Day a good deal more.

You will look after our air freight from the first day of January 2027 through to 31 December 2027. Should either of us
want to stop earlier, two clear months' warning is the decent thing and it is what we both accept.

About money. The airline's kilo rate goes through your books untouched: what they charge you, you charge us, on the actual
gross weight in our order sheet. Your own earning sits on the line below it. It is nine rupees for every hundred rupees of
airline freight, and nothing by the box or by the flight. GST goes on after that.

If your invoice reaches our accounts by the 5th we pay it in 30 days. If it comes later than that, count 45.

About time, which for a rose is the same as money. We call a consignment late when the aircraft lands five hours or more
after the hour in the plan. Out of every hundred consignments, ninety-seven should beat that. When one does not, take Rs
4,000 off your next invoice, whatever the size of the consignment. The airline's delivery slip is something our customers
ask for the next evening, so send it to us inside 36 hours.

When something goes badly wrong (a missed flight, a cold room down) we want a call back within the hour. That is the kind
we call critical, and we expect it to be put right in six hours. For the next kind down, high, a reply in four working
hours will do.

Our crop insurance of Rs 2.5 crore covers the farm and not the flights; you need not think about it.

Yours sincerely,
Malavika Thevar
Designated partner
` },
    { name: A, kind: 'annex', content: `Route notes for the new coordinator. Made up. Typed by the packhouse, Dec 2026

COLD
Roses are held at 2 to 4 degrees from our door to the aircraft. The truck runs its cooler for half an hour before we load.

STANDING UP
A box lies flat. Do not stand it on end, the heads snap.

COMPANY
No fruit, no vegetables on the same truck. Ripening gas opens the buds in one night.

LEAVING
The reefer truck is away from the packhouse by 18:45, or the night flights are gone.

LONDON
Vayu Kestrel came back to us in the last week and London is now 234 rupees a kilo with them, from 1 January.

DUBAI
Friday is a slow day at the other end. Our buyer there has been with us for eight years.
` },
    { name: R, kind: 'rates', content: `Sheet: kilo rates we hold with airlines - made up - everything included - no minimum,,,,,
Rs per kg on actual gross weight,,,,,
Sector,Airline,Rate,Starts,Ends,Remark
BLR-AMS,Skylark Meridian Cargo,212,1-Jan-27,30-Jun-27,daily
BLR-AMS,Vayu Kestrel Air,205,1-Jan-27,30-Jun-27,Mon Wed Fri
BLR-LHR,Skylark Meridian Cargo,236,1-Jan-27,30-Jun-27,
BLR-LHR,Vayu Kestrel Air,228,1-Jan-27,30-Jun-27,
BLR-DXB,Skylark Meridian Cargo,84,1-Jan-27,30-Jun-27,
BLR-DXB,Nimbus Tern Cargo,79.50,1-Jan-27,30-Jun-27,
BLR-SIN,Vayu Kestrel Air,96,1-Jan-27,30-Jun-27,
BLR-SIN,Nimbus Tern Cargo,102,15-Jan-27,30-Jun-27,new flight - starts mid month
` },
    { name: O, kind: 'orders', content: `roses - weeks 1 to 3 - all orders made up,,,,,
Order,Variety,Stems,Boxes,Gross kg,Buyer in
HB/27/001,Taj Mahal red,31000,62,"1,240",Amsterdam
HB/27/001,Avalanche white,21500,43,860,Amsterdam
HB/27/002,Mixed,16000,32,640,Dubai
HB/27/003,Taj Mahal red,24500,49,980,London
HB/27/004,Mixed,18000,36,720,Singapore
HB/27/005,Taj Mahal red,46250,93,"1,850",Amsterdam
HB/27/006,Gold Strike yellow,13500,27,540,Singapore
HB/27/007,Avalanche white,28000,56,"1,120",London
HB/27/008,Gold Strike yellow,14000,28,560,Dubai
HB/27/008,Mixed,8500,17,340,Dubai
HB/27/009,Taj Mahal red,20250,41,810,Singapore
HB/27/010,Taj Mahal red,35000,70,"1,400",Amsterdam
HB/27/010,Mixed,15000,30,600,Amsterdam
HB/27/010,Avalanche white,8750,18,350,Amsterdam
` },
    { name: T, kind: 'shipments', content: `made-up plan / one flight per order,,,,,,
Consignment,For order,Airline,Out of,Into,Flies,Lands (plan)
AWX-1101,HB/27/001,Skylark Meridian,BLR,AMS,4-Jan-27,5-Jan-27
AWX-1102,HB/27/002,Nimbus Tern,BLR,DXB,5-Jan-27,6-Jan-27
AWX-1103,HB/27/003,Vayu Kestrel,BLR,LHR,6-Jan-27,7-Jan-27
AWX-1104,HB/27/004,Vayu Kestrel,BLR,SIN,7-Jan-27,8-Jan-27
AWX-1105,HB/27/005,Vayu Kestrel,BLR,AMS,8-Jan-27,9-Jan-27
AWX-1106,HB/27/006,Nimbus Tern,BLR,SIN,11-Jan-27,12-Jan-27
AWX-1107,HB/27/007,Skylark Meridian,BLR,LHR,13-Jan-27,14-Jan-27
AWX-1108,HB/27/008,Skylark Meridian,BLR,DXB,15-Jan-27,16-Jan-27
AWX-1109,HB/27/009,Nimbus Tern,BLR,SIN,19-Jan-27,20-Jan-27
AWX-1110,HB/27/010,Vayu Kestrel,BLR,AMS,20-Jan-27,21-Jan-27
` },
    { name: S, kind: 'sites', content: `Where,Town,Airport,What happens there
Bagalur packhouse,Hosur,BLR,"cutting, grading, cold room (made up)"
Devanahalli cool hall,Bengaluru,BLR,handover to airline
Aalsmeer desk,Amsterdam,AMS,buyer takes over
Hayes flower shed,London,LHR,buyer takes over
Al Aweer cold store,Dubai,DXB,buyer takes over
Pasir Panjang stall 14,Singapore,SIN,buyer takes over
` },
    { name: M1, kind: 'mail', content: `From: Prabhu, packhouse
To: coordinator
Date: 26 Dec 2026
Sub: Amsterdam (made-up mail)

Sir / Madam,
The Amsterdam buyer has asked for ten more boxes of red on HB/27/005. With those the order comes to 2,050 kg gross. I have
not changed the order sheet, Malavika madam will do it when she is back from leave.
Prabhu
` },
    { name: M2, kind: 'mail', content: `From: Malavika Thevar
To: coordinator
Date: 20 Dec 2026
Sub: Re: your question on deductions (made up)

Fair point. The letter says nothing on where the deductions stop. I would be comfortable with Rs 50,000 for a year; we can
put it in writing when we meet.

We did Rs 14 crore of exports last season, by the way, so you are in good company.

M.
` },
  ];
  const b = book();
  b.client(v('Hosur Bloomfield Floriculture LLP'), C, 'Hosur Bloomfield Floriculture LLP');
  b.term('ref', v('HBF/AIR/0027'), C, 'Our letter HBF/AIR/0027');
  b.term('startAt', v('2027-01-01'), C, 'You will look after our air freight from the first day of January 2027 through to 31 December 2027.');
  b.term('renewalAt', v('2027-12-31'), C, 'You will look after our air freight from the first day of January 2027 through to 31 December 2027.');
  b.term('noticeDays', ask('Given in months, not days'), C, `Should either of us want to stop earlier, two clear months' warning is the decent thing and it is what we both accept.`);
  b.term('charge.pct', v(9), C, 'Your own earning sits on the line below it. It is nine rupees for every hundred rupees of airline freight, and nothing by the box or by the flight.');
  b.term('paymentDays', ask('30 days or 45, depending on when the invoice arrives'), C, 'If your invoice reaches our accounts by the 5th we pay it in 30 days. If it comes later than that, count 45.');
  b.term('late.air', v(5), C, 'We call a consignment late when the aircraft lands five hours or more after the hour in the plan.');
  b.term('onTimeTarget', v(0.97), C, 'Out of every hundred consignments, ninety-seven should beat that.');
  b.term('penalty.perLate', v(4000), C, 'When one does not, take Rs 4,000 off your next invoice, whatever the size of the consignment.');
  b.term('penalty.cap', ask('Said only in a mail, as an offer; the agreement has no cap'), M2, 'I would be comfortable with Rs 50,000 for a year; we can put it in writing when we meet.');
  b.term('podH', v(36), C, `The airline's delivery slip is something our customers ask for the next evening, so send it to us inside 36 hours.`);
  b.term('ackH.critical', v(1), C, 'When something goes badly wrong (a missed flight, a cold room down) we want a call back within the hour. That is the kind we call critical, and we expect it to be put right in six hours.');
  b.term('resolveH.critical', v(6), C, 'That is the kind we call critical, and we expect it to be put right in six hours.');
  b.term('ackH.high', ask('Counted in working hours'), C, 'For the next kind down, high, a reply in four working hours will do.');
  const K = 'Skylark Meridian Cargo', V = 'Vayu Kestrel Air', N = 'Nimbus Tern Cargo';
  for (const [c, to, n, cell, from] of [
    [K, 'AMS', 212, '212', '2027-01-01'], [V, 'AMS', 205, '205', '2027-01-01'], [K, 'LHR', 236, '236', '2027-01-01'], [K, 'DXB', 84, '84', '2027-01-01'],
    [N, 'DXB', 79.5, '79.50', '2027-01-01'], [V, 'SIN', 96, '96', '2027-01-01'], [N, 'SIN', 102, '102', '2027-01-15'],
  ] as [string, string, number, string, string][]) b.rate(`${c}|BLR|${to}|*|${from}`, v(n), R, cell);
  b.rate(`${V}|BLR|LHR|*|2027-01-01`, ask('The rate sheet says 228 a kilo, the route notes 234'), R, '228');
  const w: [string, number, string][] = [['001', 2100, '1,240'], ['002', 640, '640'], ['003', 980, '980'], ['004', 720, '720'], ['006', 540, '540'],
    ['007', 1120, '1,120'], ['008', 900, '560'], ['009', 810, '810'], ['010', 2350, '1,400']];
  for (const [n, kg, c] of w) b.order(`HB/27/${n}`, v(kg), O, c);
  b.order('HB/27/005', ask('The order sheet says 1,850 kg, the packhouse mail 2,050 kg'), O, '1,850');
  const d: [string, string, string][] = [['1101', '2027-01-05', '5-Jan-27'], ['1102', '2027-01-06', '6-Jan-27'], ['1103', '2027-01-07', '7-Jan-27'], ['1104', '2027-01-08', '8-Jan-27'],
    ['1105', '2027-01-09', '9-Jan-27'], ['1106', '2027-01-12', '12-Jan-27'], ['1107', '2027-01-14', '14-Jan-27'], ['1108', '2027-01-16', '16-Jan-27'],
    ['1109', '2027-01-20', '20-Jan-27'], ['1110', '2027-01-21', '21-Jan-27']];
  for (const [n, iso, c] of d) b.ship(`AWX-${n}`, v(iso), T, c);
  b.site(S, 'Bagalur packhouse', 'Devanahalli cool hall', 'Aalsmeer desk', 'Hayes flower shed', 'Al Aweer cold store', 'Pasir Panjang stall 14');
  b.handling('2 to 4 degrees', v('text'), A, 'Roses are held at 2 to 4 degrees from our door to the aircraft.');
  b.handling('runs its cooler', v('text'), A, 'The truck runs its cooler for half an hour before we load.');
  b.handling('do not stand it on end', v('text'), A, 'A box lies flat. Do not stand it on end, the heads snap.');
  b.handling('no fruit, no vegetables', v('text'), A, 'No fruit, no vegetables on the same truck.');
  b.handling('by 18:45', v('18:45'), A, 'The reefer truck is away from the packhouse by 18:45, or the night flights are gone.');
  const kg = (rate: number, weight: number): Billed => ({ state: 'value', freight: rate * weight, ccy: 'INR', pct: 9, fee: 0, feeCcy: 'INR' });
  return {
    id: 'p-roses', simulated: true, label: 'Rose grower, Hosur: air freight by the kilo', files, said: b.said,
    key: b.key({
      'HB/27/001': kg(212, 2100), // 445,200
      'HB/27/002': kg(79.5, 640), // 50,880
      'HB/27/003': ask('The rate sheet has Vayu Kestrel to London at 228 a kilo and the route notes at 234.'),
      'HB/27/004': kg(96, 720), // 69,120
      'HB/27/005': ask('The order sheet has 1,850 kg and the packhouse mail 2,050 kg, and the price is by the kilo.'),
      'HB/27/006': ask('Nimbus Tern\'s price to Singapore starts on 15 January 2027 and this consignment flies on 11 January.'),
      'HB/27/007': kg(236, 1120), // 264,320
      'HB/27/008': kg(84, 900), // 75,600
      'HB/27/009': kg(102, 810), // 82,620
      'HB/27/010': kg(205, 2350), // 481,750
    }, [
      { phrase: 'crop insurance of Rs 2.5 crore', file: C, why: 'Insurance of the farm, not a cap' },
      { phrase: 'Rs 14 crore of exports last season', file: M2, why: 'Turnover' },
      { phrase: 'cut about 90,000 stems on a good morning', file: C, why: 'Output, not a weight or a term' },
      { phrase: 'Friday is a slow day', file: A, why: 'A remark, not an instruction' },
    ]),
  };
}

export function billPacks1(): Pack[] {
  return [cork(), cashew(), forge(), solar(), roses()];
}
