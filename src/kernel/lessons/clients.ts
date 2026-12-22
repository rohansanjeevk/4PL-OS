// The Academy's clients and carriers track (#543, part B): what a client sees, a request from the client portal,
// carrier scorecards, and a claim against a carrier before its deadline.
import type { Track } from '../academy';
import { did, done, openScreen, question } from './steps';

export const CLIENTS_CARRIERS: Track = {
  id: 'clients-carriers',
  title: 'Clients and carriers',
  blurb: 'The two sides of the business: what clients see and ask for in their [[portal|Client portal]], and how carriers are scored and held to account with [[claims|Claim]].',
  badge: 'Trusted partner',
  lessons: [
    {
      id: 'cc-view',
      title: 'What your client sees',
      why: 'A client sees their own shipments, the steps of each journey and the messages you approve, and nothing else. Your costs, the carriers you pay and your [[margin]] stay inside the team. Knowing exactly what the client sees keeps you from promising something the screen does not show. Your practice case adds a delivered truck for Kestrel.',
      minutes: 3,
      situation: 'delivered-truck',
      steps: [
        openScreen('clients', 'This is the client’s view of their shipments, and the messages that go to them.'),
        question(
          'never',
          'Which of these does a client never see?',
          'The tracking table shows the client’s own shipments: reference, route, status and expected delivery. Cost, the carrier’s price and margin are internal by rule.',
          'Your margin and what you pay the carrier',
          ['Their own shipments', 'Where each shipment is now', 'Delay notices you approved'],
          { show: { route: 'clients', click: ['Tracking'] } },
        ),
        question(
          'reaches',
          'When does a message drafted on this screen reach the client?',
          'Look at the note at the top right of the screen. Every message, including a [[delay notice]] or the weekly summary, waits for a person.',
          'Only after a person approves it',
          ['As soon as it is drafted', 'Every Monday morning', 'When the carrier confirms'],
        ),
        question(
          'delivered',
          (f) => `Is your practice shipment ${f.ref} shown to ${f.clientShort} as delivered?`,
          (f) => `Choose ${f.client} in the Client box, open “Tracking” and tick the box to show delivered shipments, then find ${f.ref}.`,
          'Yes, delivered',
          ['No, still on the road', 'It is not shown to the client at all', 'It is waiting at the port'],
          { show: { route: 'clients', click: ['Tracking'] } },
        ),
      ],
      wrap: 'What the client sees is a promise: it comes from the same events as your own screens, and only approved messages go out.',
    },
    {
      id: 'cc-portal',
      title: 'Answer a price request from the portal',
      why: 'Clients can ask for a price for a shipment in their [[client portal]]. The request lands with the team; a person prices it, checks it and approves it, and only then does the client see the price, never the cost behind it. A quick, careful answer often wins the shipment. Kestrel has just asked for a price for a truck from Bhiwandi to Gurugram.',
      minutes: 4,
      situation: 'portal-request',
      steps: [
        openScreen('orders'),
        {
          id: 'price',
          do: (f) => `Price ${f.client}’s request ${f.po}.`,
          hint: (f) => `Open the “Quotes” tab. Under “Requests from clients”, find the row for ${f.client} (${f.from} to ${f.to}) and press “Price it”. The lane is priced from the rate card; check the margin and press “Save the draft”.`,
          show: { route: 'orders', click: ['Quotes'], target: 'Requests from clients' },
          check: (c) => did(c, 'QUOTE_DRAFTED', (e) => (e.quote as { requestId?: string })?.requestId === c.facts.requestId),
          done: 'A draft [[quote]]: the client has not seen anything yet.',
        },
        {
          id: 'approve',
          do: 'Check the quote and approve it for the client.',
          hint: 'Your draft is open on the right. Read the price per shipment and press “Approve and show the client”. In live work the client then sees the price in their portal.',
          show: { route: 'orders', click: ['Quotes'] },
          check: (c) => {
            const mine = new Set(done(c, 'QUOTE_DRAFTED', (e) => (e.quote as { requestId?: string })?.requestId === c.facts.requestId).map((e) => (e.quote as { id: string }).id));
            return did(c, 'QUOTE_SENT', (e) => mine.has(String(e.quoteId)));
          },
          done: 'Approved and recorded with your name.',
        },
        question(
          'sees',
          'What does the client see of your quote?',
          'The client’s copy carries prices and surcharges only. The freight cost, the carrier and the margin never leave the team.',
          'The price only, never your cost or margin',
          ['The price and your margin', 'The carrier’s rate card', 'Everything on your screen'],
        ),
      ],
      wrap: 'If the client accepts in the portal, the quote becomes an order by itself, ready to plan.',
    },
    {
      id: 'cc-scorecards',
      title: 'Carrier scorecards',
      why: 'Choosing carriers on price alone is expensive in the end: a cheap carrier that is late, gives wrong arrival times or overbills costs more. A [[scorecard]] weighs each carrier on several things the OS measures from its own records, so you can see who to give more work and who to talk to.',
      minutes: 3,
      steps: [
        openScreen('orders'),
        question(
          'parts',
          'Which of these is not part of a carrier’s score?',
          'Open the “Carrier scorecards” tab. The weights along the top list what counts: on time, honest arrival times, invoice accuracy, tender response and emissions.',
          'The client’s margin',
          ['On time', 'Invoice accuracy', 'Tender response'],
          { show: { route: 'orders', click: ['Carrier scorecards'] } },
        ),
        question(
          'weights',
          'You move the weight of “On time” up. What changes?',
          'The weights are yours to try: the scores and the order of the carriers change on your screen, and nothing is saved for the team or sent to anyone.',
          'The scores and the ranking, on your screen only',
          ['The carriers’ rates', 'The team’s settings for everyone', 'Nothing at all'],
        ),
        question(
          'range',
          'A carrier shows 90% on time from 4 deliveries, another 85% from 200. Which figure is surer?',
          'Each figure comes with its [[likely range]]. Four deliveries give a wide range, two hundred a narrow one.',
          'The 85% from 200 deliveries',
          ['The 90% from 4 deliveries', 'They are equally sure', 'Neither can be trusted'],
        ),
      ],
      wrap: 'Open a carrier’s row for the shipments behind each figure, or make a review pack to discuss with them.',
    },
    {
      id: 'cc-claims',
      title: 'Claim before the deadline',
      why: 'When a carrier damages or loses goods, the team can claim the money back, but only if the carrier is told in time. Check the legal notice and filing deadlines as well as contract reminders. Your practice case is a truck delivered with crushed cartons six days ago, with damage noted at handover and a simulated contract follow-up reminder due soon.',
      minutes: 4,
      situation: 'claim-near-deadline',
      steps: [
        openScreen('audit'),
        question(
          'left',
          (f) => `How long is left to give ${f.carrier} the contract follow-up notice about the damage on ${f.ref}?`,
          (f) => `Open the “Claims” tab and click the damage claim on ${f.ref}. The contract reminder and time left are shown beside it, in amber when close.`,
          'About 1 day',
          ['About 7 days', 'About 6 months', 'It has already passed'],
          { show: { route: 'audit', click: ['Claims'], target: (f) => String(f.ref) }, done: (f) => `Right: about ${f.leftH} hours.` },
        ),
        {
          id: 'notice',
          do: 'Record that you have given the carrier notice.',
          hint: 'In live work you email the carrier first. Here, type a reference if you like and press “Record notice given” under “Next step”.',
          show: { route: 'audit', click: ['Claims'], target: 'Record notice given' },
          check: (c) => did(c, 'CLAIM_NOTICE_SENT', (e) => e.claimId === c.facts.claimId),
          done: 'The notice clock has stopped.',
        },
        {
          id: 'file',
          do: (f) => `File the claim for ${f.amount}.`,
          hint: 'Press “Record claim filed”. The evidence (planned and actual times, the delivery receipt, notes) is gathered from the shipment’s own records.',
          show: { route: 'audit', click: ['Claims'], target: 'Record claim filed' },
          check: (c) => did(c, 'CLAIM_FILED', (e) => e.claimId === c.facts.claimId),
        },
        question(
          'why7',
          'Why does this claim show a 7-day notice reminder?',
          'Read the line under the clocks. The practice contract sets the reminder. Indian road law has separate written notice requirements; check these independently of the contract.',
          'The simulated contract sets the reminder; statutory deadlines still apply',
          ['It is the law everywhere', 'The carrier chose it', 'It is the client’s rule'],
        ),
      ],
      wrap: 'Record timely notice and check the statutory requirements before filing the claim. Money recovered reduces the shipment’s cost, and an admin records the settlement.',
    },
  ],
};
