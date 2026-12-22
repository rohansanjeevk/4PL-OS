// The Academy's first track (#542): a first day on the operations desk. Each lesson sets up its own practice case
// (a late truck, `lateTruck` in academy.ts) so a learner can take them in any order and start again at will.
import { didOnShipment, type Track } from '../academy';

const fd = (f: Record<string, string | number>) => `${f.ref}`;

export const FIRST_DAY: Track = {
  id: 'first-day',
  title: 'First day',
  blurb: 'The four things everyone on the desk does every day: find a shipment, read where it is, deal with a problem and keep the client informed.',
  badge: 'First day on the desk',
  tour: 'day',
  lessons: [
    {
      id: 'fd-find',
      title: 'Find a shipment',
      why: 'Clients, carriers and colleagues will ask you about a shipment by its reference many times a day. Finding it in seconds is the first skill of the desk. For this lesson we have set up a practice shipment just for you: a truck carrying goods for a client from Bhiwandi to Gurugram.',
      minutes: 2,
      situation: 'late-truck',
      steps: [
        {
          id: 'open-list',
          do: 'Open the Shipments screen.',
          hint: 'The dark bar on the left lists the screens. Click “Shipments”.',
          show: { target: 'sel:nav[aria-label="Apps"] button[title^="Shipments"]' },
          check: (c) => c.ui.route === 'shipments',
          done: 'This list holds every shipment the team is tracking.',
        },
        {
          id: 'open-it',
          do: (f) => `Find your practice shipment ${fd(f)} and open it.`,
          hint: (f) => `Type ${f.ref} into the box that says “Filter by ref…”, then click the row that is left. You can also press Ctrl K (⌘K on a Mac) anywhere and type the reference.`,
          show: { route: 'shipments', target: 'Filter shipments' },
          check: (c) => c.ui.selected === c.facts.shipmentId,
          done: 'The panel on the right is the shipment’s record. Everything about it is here.',
        },
      ],
      wrap: 'You can find any shipment by its reference, its container, its [[LR]] or its order number from the same box.',
    },
    {
      id: 'fd-timeline',
      title: 'Read its timeline',
      why: 'Before you can answer “where is my shipment?” you need to read its [[timeline]]: each step of the journey with when it was planned, when it is now expected and when it really happened. This practice truck has had a problem on the road; let us see what the timeline says.',
      minutes: 3,
      situation: 'late-truck',
      steps: [
        {
          id: 'open-it',
          do: (f) => `Open your practice shipment ${fd(f)}.`,
          hint: (f) => `Go to Shipments, type ${f.ref} in the filter box and click the row. Or press Ctrl K (⌘K) and type the reference.`,
          show: { route: 'shipments', target: 'Filter shipments', open: 'shipment' },
          check: (c) => c.ui.selected === c.facts.shipmentId,
        },
        {
          id: 'carrier',
          do: 'Which company is carrying it?',
          hint: 'In the shipment panel, the Timeline tab shows each [[leg]] of the journey. Under “Leg 1 · Road” is the name of the [[carrier]], the company that owns the truck.',
          show: { target: 'Timeline' },
          ask: { choices: (f) => String(f.carrierChoices).split('|'), answer: (f) => String(f.carrier) },
          done: 'That is who you would call about the truck.',
        },
        {
          id: 'delay',
          do: 'How far behind plan is the delivery now expected?',
          hint: 'Look at the “Delivered” row of the timeline: the Planned column, the Estimated column and Δ, the difference in hours. The “Drift” box at the top says the same.',
          show: { target: 'Timeline' },
          ask: { choices: () => ['It is on time', 'About 4 hours', 'About 20 hours', 'About 3 days'], answer: () => 'About 20 hours' },
          done: (f) => `Right: the carrier reported a breakdown and the new [[ETA]] is about ${f.delayH} hours late.`,
        },
      ],
      wrap: 'Planned is what was agreed, estimated is the latest news from the carrier, actual is what happened. The gap between planned and estimated is the [[drift]].',
    },
    {
      id: 'fd-exception',
      title: 'Resolve an exception',
      why: 'When something goes wrong, the OS raises an [[exception]]: a problem that needs a person. Each one has a clock: acknowledge it quickly so the team knows you have it, then resolve it with the reason, so everyone can see what happened. Your practice truck has broken down and is running late.',
      minutes: 3,
      situation: 'late-truck',
      steps: [
        {
          id: 'open-exceptions',
          do: 'Open the Exceptions screen.',
          hint: 'Click “Exceptions” in the dark bar on the left.',
          show: { target: 'sel:nav[aria-label="Apps"] button[title^="Exceptions"]' },
          check: (c) => c.ui.route === 'exceptions',
          done: 'These are the open problems for the whole team, the most urgent first.',
        },
        {
          id: 'ack',
          do: (f) => `Acknowledge the exception on ${fd(f)}.`,
          hint: (f) => `Find the row “Delivery running … late” with ${f.ref} under it and click it. On the right, press “Acknowledge”. You can also open the shipment and press Acknowledge in its Exceptions box.`,
          show: { route: 'exceptions', open: 'exception', target: 'Acknowledge' },
          check: (c) => didOnShipment(c, 'EXC_ACK'),
          done: 'The team can now see that you have it, and the first clock has stopped.',
        },
        {
          id: 'resolve',
          do: 'Resolve it with the reason.',
          hint: 'Press “Resolve…”, leave the reason as “Carrier confirmed new ETA” (the carrier has told us the new time), add a note if you like, and press Resolve.',
          show: { route: 'exceptions', open: 'exception', target: 'Resolve…' },
          check: (c) => didOnShipment(c, 'EXC_RESOLVE'),
          done: 'Resolved, with who did it, when and why, kept in the shipment’s history.',
        },
      ],
      wrap: '[[Acknowledge]] fast, [[resolve]] with a true reason. The reasons you choose feed the reports on why shipments go wrong.',
    },
    {
      id: 'fd-update',
      title: 'Send the client an update',
      why: 'Clients would rather hear about a delay from you than discover it. The OS drafts a [[delay notice]] when a delivery slips far enough, but nothing reaches a client until a person has read and approved it. That person is you. In the [[sandbox]] nothing is actually sent.',
      minutes: 3,
      situation: 'late-truck',
      steps: [
        {
          id: 'open-notices',
          do: 'Open the Client updates screen.',
          hint: 'Click “Client updates” in the dark bar on the left.',
          show: { target: 'sel:nav[aria-label="Apps"] button[title^="Client updates"]' },
          check: (c) => c.ui.route === 'clients',
        },
        {
          id: 'approve',
          do: (f) => `Approve the delay notice for ${fd(f)}.`,
          hint: (f) => `Make sure the Client box at the top says ${f.client}, then open the “Delay notices” tab. Find the notice for ${f.ref}, press “Draft notice”, read the message (change it if you like) and press Approve.`,
          show: { route: 'clients', click: ['Delay notices'], target: (f) => `Delay notice for ${f.ref}` },
          check: (c) => didOnShipment(c, 'CLIENT_NOTICE_APPROVED', (e) => e.type === 'CLIENT_NOTICE_APPROVED' && e.kind === 'delay'),
          done: 'Approved and recorded. In live work you would now send it, or save it as an email draft.',
        },
      ],
      wrap: 'Every message to a client is approved by a person first. That is a rule the OS enforces, not a habit.',
    },
  ],
};
