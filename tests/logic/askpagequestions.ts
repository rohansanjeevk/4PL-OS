// The scored set for "Ask for a screen" (#1411): questions as people ask them, and what the page must hold.
//
// Written and committed before the rules that read them (kernel/pages/rules.ts). `TUNE` may be looked at while the rules
// are written. `HELD` is run once, at the end, and the rules are not changed for it afterwards: its score is the honest one.
// Both were written by the same author as the rules, so a team's own questions will score lower than either.
//
//   want    blocks the page must have: headline, table:shipments, table:exceptions, timeline, map, decisions,
//           figure:<measure>, chart:<measure>:<by>, action:<what it opens>
//   f       the filter, exactly: anything the question did not say must not be there
//   needs   the question names nobody ("this client") and the page must ask which
//   cannot  nothing on record answers it, and the page must say so instead of guessing
export interface AskCase {
  q: string;
  want?: string[];
  f?: { client?: string; mode?: string; carrier?: string; place?: string; refs?: string[]; states?: string[]; when?: string };
  needs?: 'client';
  cannot?: true;
  /** the name is not on record, and this one is offered in its place ('' when nothing is near) */
  unknown?: string;
}

export const TUNE: AskCase[] = [
  // Follow-up cases (#1664): the three data-backed triage pages and the
  // defined meaning of “best”. Chennai is scored separately after clarification.
  { q: 'give me a quick picture of the day', want: ['headline', 'decisions', 'table:exceptions', 'figure:shipments', 'figure:onTime'], f: {} },
  { q: 'anything on fire', want: ['headline', 'decisions', 'table:exceptions', 'action:exceptions'], f: {} },
  { q: 'who should I call first', want: ['headline', 'decisions', 'table:exceptions', 'action:exceptions'], f: {} },
  { q: 'who is our best client', want: ['headline', 'figure:onTime', 'chart:onTime:client'], f: {} },
  { q: 'are the kestrel fridges in chennai yet', unknown: 'Chennai port' },
  { q: 'how much money is waiting to be recovered', want: ['recovery'], f: {} },
  { q: 'any carrier turning down loads', want: ['declines'], f: {} },
  { q: 'what changed since yesterday', want: ['changes'], f: {} },
  // a client, and how it is going for them
  { q: 'why is Kestrel unhappy?', want: ['headline', 'figure:onTime', 'table:shipments', 'action:updates'], f: { client: 'KES' } },
  { q: 'Why is this client unhappy?', needs: 'client' },
  { q: 'how are we doing for Aurum', want: ['headline', 'figure:onTime', 'table:shipments'], f: { client: 'AUR' } },
  { q: 'I have a call with Northwind in ten minutes, what do I need to know', want: ['headline', 'figure:onTime', 'table:shipments', 'table:exceptions'], f: { client: 'NWA' } },
  { q: 'Velo is complaining again', want: ['headline', 'figure:onTime', 'table:shipments', 'action:updates'], f: { client: 'VEL' } },
  { q: 'prepare me for the Kestrel review', want: ['headline', 'figure:onTime', 'table:exceptions'], f: { client: 'KES' } },
  { q: 'which client is worst served', want: ['chart:onTime:client'], f: {} },
  { q: 'which customers should I be worried about', want: ['chart:onTime:client'], f: {} },
  // what to decide
  { q: 'What should I decide before lunch?', want: ['headline', 'decisions', 'table:exceptions'], f: {} },
  { q: 'what needs me today', want: ['headline', 'decisions'], f: {} },
  { q: 'what is waiting for approval', want: ['decisions', 'action:plans'], f: {} },
  { q: 'what should I do first', want: ['headline', 'decisions'], f: {} },
  { q: 'anything urgent?', want: ['headline', 'decisions', 'table:exceptions'], f: {} },
  { q: 'my priorities this morning', want: ['headline', 'decisions'], f: {} },
  { q: 'which plans are waiting for a yes', want: ['decisions', 'action:plans'], f: {} },
  // late and at risk
  { q: 'what is late', want: ['headline', 'table:shipments', 'action:shipments'], f: { states: ['late'] } },
  { q: 'which ocean shipments are running late?', want: ['headline', 'table:shipments', 'timeline'], f: { mode: 'ocean', states: ['late'] } },
  { q: 'show me everything at risk this week', want: ['headline', 'table:shipments'], f: { states: ['at_risk'], when: 'this week' } },
  { q: 'Kestrel shipments that might be late', want: ['headline', 'table:shipments'], f: { client: 'KES', states: ['at_risk'] } },
  { q: 'delays through Nhava Sheva', want: ['headline', 'table:shipments'], f: { place: 'INNSA', states: ['late'] } },
  { q: 'what is behind plan with Maersk', want: ['headline', 'table:shipments'], f: { carrier: 'MAEU', states: ['late'] } },
  { q: 'why are air shipments delayed', want: ['headline', 'table:shipments', 'table:exceptions'], f: { mode: 'air', states: ['late'] } },
  // where things are
  { q: 'where are my shipments right now', want: ['map', 'table:shipments'], f: {} },
  { q: 'where is 4PL-2612-0042?', want: ['headline', 'map', 'timeline'], f: { refs: ['4PL-2612-0042'] } },
  { q: 'map of Aurum shipments in transit', want: ['map', 'table:shipments'], f: { client: 'AUR', states: ['in_transit'] } },
  { q: 'what is on the water', want: ['headline', 'map', 'table:shipments'], f: { mode: 'ocean', states: ['in_transit'] } },
  { q: 'what is happening with 4PL-2612-0007', want: ['headline', 'timeline', 'table:exceptions'], f: { refs: ['4PL-2612-0007'] } },
  // arrivals
  { q: 'what arrives tomorrow', want: ['headline', 'timeline', 'table:shipments'], f: { when: 'tomorrow' } },
  { q: 'what is due in the next 3 days for Kestrel', want: ['headline', 'timeline', 'table:shipments'], f: { client: 'KES', when: 'next 3 days' } },
  { q: 'arrivals at Bhiwandi this week', want: ['headline', 'timeline', 'table:shipments'], f: { place: 'BHW', when: 'this week' } },
  { q: 'which trucks land today', want: ['headline', 'timeline', 'table:shipments'], f: { mode: 'road', when: 'today' } },
  // customs and problems
  { q: 'What is in customs right now?', want: ['headline', 'table:shipments'], f: { states: ['customs'] } },
  { q: 'what is stuck in customs at Nhava Sheva', want: ['headline', 'table:shipments', 'table:exceptions'], f: { place: 'INNSA', states: ['customs'] } },
  { q: 'open problems for Velo', want: ['headline', 'table:exceptions', 'action:exceptions'], f: { client: 'VEL', states: ['exceptions'] } },
  { q: 'show all exceptions', want: ['headline', 'table:exceptions', 'action:exceptions'], f: { states: ['exceptions'] } },
  { q: 'what went wrong with air freight', want: ['headline', 'table:exceptions'], f: { mode: 'air', states: ['exceptions'] } },
  // how it went
  { q: 'how did we do last week', want: ['headline', 'figure:onTime', 'figure:shipments'], f: { when: 'last week' } },
  { q: 'on time performance last month', want: ['headline', 'figure:onTime'], f: { when: 'last month' } },
  { q: 'on-time rate by carrier', want: ['figure:onTime', 'chart:onTime:carrier'], f: {} },
  { q: 'how many shipments did we deliver last month', want: ['headline', 'figure:shipments'], f: { when: 'last month' } },
  { q: 'volume by client in the last 30 days', want: ['figure:shipments', 'chart:shipments:client'], f: { when: 'last 30 days' } },
  { q: 'how much weight did we move for Northwind', want: ['figure:weight'], f: { client: 'NWA' } },
  { q: 'is our service getting better or worse', want: ['headline', 'figure:onTime', 'chart:onTime:week'], f: {} },
  { q: 'on time by lane for ocean', want: ['figure:onTime', 'chart:onTime:lane'], f: { mode: 'ocean' } },
  // carriers
  { q: 'which carrier is the least reliable', want: ['chart:onTime:carrier'], f: {} },
  { q: 'how is Maersk performing', want: ['headline', 'figure:onTime', 'figure:delay'], f: { carrier: 'MAEU' } },
  { q: 'compare the airlines', want: ['chart:onTime:carrier'], f: { mode: 'air' } },
  { q: 'should I keep using Delhivery', want: ['headline', 'figure:onTime', 'figure:delay'], f: { carrier: 'DLV' } },
  { q: 'best ocean carrier', want: ['chart:onTime:carrier'], f: { mode: 'ocean' } },
  // money
  { q: 'what are we spending on freight', want: ['figure:cost', 'figure:costPerKg'], f: {} },
  { q: 'cost per kg by lane', want: ['figure:costPerKg', 'chart:costPerKg:lane'], f: {} },
  { q: 'why is air so expensive', want: ['figure:costPerKg'], f: { mode: 'air' } },
  { q: 'are we making money on Kestrel', want: ['figure:margin', 'figure:marginPct'], f: { client: 'KES' } },
  { q: 'margin by client last month', want: ['figure:margin', 'chart:marginPct:client'], f: { when: 'last month' } },
  { q: 'which carrier invoices need checking', want: ['decisions', 'action:invoices'], f: {} },
  { q: 'open claims against carriers', want: ['decisions', 'action:claims'], f: {} },
  // carbon
  { q: 'what are our emissions', want: ['figure:co2', 'figure:co2Measured', 'figure:intensity'], f: {} },
  { q: 'carbon footprint for Aurum last month', want: ['figure:co2', 'figure:intensity'], f: { client: 'AUR', when: 'last month' } },
  { q: 'which mode pollutes most', want: ['figure:intensity', 'chart:intensity:mode'], f: {} },
  // what is not on record
  { q: 'will it rain in Mumbai tomorrow', cannot: true },
  { q: 'who is the best person on my team', cannot: true },
  { q: 'write me a poem about containers', cannot: true },
  { q: 'what is our share price', cannot: true },
  { q: 'how do competitors price Mumbai to Rotterdam', cannot: true },
  { q: 'send Kestrel an apology', cannot: true },
];

export const HELD: AskCase[] = [
  { q: 'Northwind is furious, what happened', want: ['headline', 'figure:onTime', 'table:shipments', 'action:updates'], f: { client: 'NWA' } },
  { q: 'give me the picture on Aurum Pharma', want: ['headline', 'figure:onTime', 'table:shipments'], f: { client: 'AUR' } },
  { q: 'why do they keep escalating?', needs: 'client' },
  { q: 'what do I have to sign off today', want: ['headline', 'decisions'], f: {} },
  { q: 'where should I start', want: ['headline', 'decisions'], f: {} },
  { q: 'anything overdue on the road', want: ['headline', 'table:shipments'], f: { mode: 'road', states: ['late'] } },
  { q: 'Velo loads slipping next week', want: ['headline', 'table:shipments'], f: { client: 'VEL', states: ['at_risk'], when: 'next week' } },
  { q: 'track 4PL-2612-0019', want: ['headline', 'map', 'timeline'], f: { refs: ['4PL-2612-0019'] } },
  { q: 'show Lufthansa freight in the air on a map', want: ['map', 'table:shipments'], f: { mode: 'air', carrier: 'LH', states: ['in_transit'] } },
  { q: 'what lands at Gurugram in the next 5 days', want: ['headline', 'timeline', 'table:shipments'], f: { place: 'GGN', when: 'next 5 days' } },
  { q: 'containers held by customs in Chennai', want: ['headline', 'table:shipments'], f: { mode: 'ocean', place: 'INMAA', states: ['customs'] } },
  { q: 'what issues does Kestrel have', want: ['headline', 'table:exceptions', 'action:exceptions'], f: { client: 'KES', states: ['exceptions'] } },
  { q: 'were we on time for Velo last month', want: ['headline', 'figure:onTime'], f: { client: 'VEL', when: 'last month' } },
  { q: 'deliveries per week', want: ['figure:shipments', 'chart:shipments:week'], f: {} },
  { q: 'who is our slowest haulier', want: ['chart:onTime:carrier'], f: { mode: 'road' } },
  { q: 'is Hapag-Lloyd any good', want: ['headline', 'figure:onTime', 'figure:delay'], f: { carrier: 'HLCU' } },
  { q: 'where is the freight budget going', want: ['figure:cost'], f: {} },
  { q: 'which customers lose us money', want: ['figure:margin', 'chart:marginPct:client'], f: {} },
  { q: 'how green is our ocean freight', want: ['figure:intensity'], f: { mode: 'ocean' } },
  { q: 'what will diesel cost next year', cannot: true },
];

/** Ten more, written once the first held-aside set was used up and the rules had been changed, and run once. */
export const FRESH: AskCase[] = [
  { q: 'anything I should tell Aurum about', want: ['headline', 'table:shipments'], f: { client: 'AUR' } },
  { q: 'Auram deliveries last month', unknown: 'Aurum' },
  { q: 'is Tesla happy with us', unknown: '' },
  { q: 'which route is the slowest', want: ['headline', 'chart:onTime:lane'], f: {} },
  { q: 'latest news on 4PL-2612-0033', want: ['headline', 'timeline', 'map'], f: { refs: ['4PL-2612-0033'] } },
  { q: 'have we paid CMA CGM', cannot: true },
  { q: 'what is held up at Mundra', want: ['headline', 'table:shipments'], f: { place: 'INMUN', states: ['customs'] } },
  { q: 'how much CO2 does air freight cause', want: ['figure:co2', 'figure:intensity'], f: { mode: 'air' } },
  { q: 'what did we make on Velo last month', want: ['figure:margin'], f: { client: 'VEL', when: 'last month' } },
  { q: 'exceptions nobody has picked up', want: ['headline', 'table:exceptions'], f: { states: ['exceptions'] } },
];

/** A second fresh set, written 31 December 2026 by Muse, who did not write the rules: paraphrases of the three
 *  projection questions and of the daily picture, triage and unhappy-client pages, beside questions that already
 *  worked. First run before any rule change for it: see askpagetest.ts. */
export const SECOND: AskCase[] = [
  { q: 'how much money can we get back', want: ['recovery'], f: {} },
  { q: 'money waiting to be recovered', want: ['recovery'], f: {} },
  { q: 'which carriers refused our loads', want: ['declines'], f: {} },
  { q: 'carriers turning down our loads', want: ['declines'], f: {} },
  { q: 'what is new since yesterday', want: ['changes'], f: {} },
  { q: 'anything changed overnight', want: ['changes'], f: {} },
  { q: 'who is unhappy with us', want: ['headline', 'chart:onTime:client'], f: {} },
  { q: 'anything critical', want: ['headline', 'decisions', 'table:exceptions'], f: {} },
  { q: 'summary of today', want: ['headline', 'decisions', 'table:exceptions', 'figure:shipments', 'figure:onTime'], f: {} },
  { q: 'how are things today', want: ['headline', 'decisions', 'table:exceptions', 'figure:shipments', 'figure:onTime'], f: {} },
  { q: 'greenest carrier', want: ['figure:intensity', 'chart:intensity:carrier'], f: {} },
  { q: 'Kestrel is threatening to leave', want: ['headline', 'figure:onTime', 'table:shipments', 'action:updates'], f: { client: 'KES' } },
  { q: 'show me delayed containers', want: ['headline', 'table:shipments'], f: { mode: 'ocean', states: ['late'] } },
  { q: 'where are the trucks', want: ['map', 'table:shipments'], f: { mode: 'road' } },
  { q: 'brief me before the Velo call', want: ['headline', 'figure:onTime', 'table:shipments'], f: { client: 'VEL' } },
  { q: 'tonnage by mode', want: ['figure:weight', 'chart:weight:mode'], f: {} },
  { q: 'held at customs in Mundra', want: ['headline', 'table:shipments'], f: { place: 'INMUN', states: ['customs'] } },
  { q: 'pending approvals', want: ['decisions'], f: {} },
  { q: 'worst performing lane', want: ['chart:onTime:lane'], f: {} },
  { q: 'clients at risk of leaving', want: ['chart:onTime:client'], f: {} },
  { q: 'what needs a decision from me', want: ['decisions'], f: {} },
  { q: 'emissions by client', want: ['chart:intensity:client'], f: {} },
  { q: 'how punctual were we last week', want: ['headline', 'figure:onTime'], f: { when: 'last week' } },
  { q: 'open exceptions for Aurum', want: ['headline', 'table:exceptions'], f: { client: 'AUR', states: ['exceptions'] } },
];
