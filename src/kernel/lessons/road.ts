// Academy track: road operations (#543, part A). Client orders, trip planning, loading and the 3D view, carton labels
// and piece counts, documents made from a shipment, proof of delivery from the driver, and re-planning when the facts
// change (#696). Practice cases are in
// opscases.ts.
import type { LessonCtx, Track } from '../academy';
import type { KernelEvent } from '../types';
import { did, openScreen, openShipment, pick } from './opsteps';
import { orderIdsOf } from './opscases';
import { MAPS_LESSON } from './maps';

/** Whether a list of order ids includes one of the case's orders. */
const hasMine = (c: LessonCtx, ids: unknown) => Array.isArray(ids) && ids.some((id) => orderIdsOf(c.facts).includes(String(id)));
/** The loads the learner planned from the case's orders since the lesson began. */
const myLoads = (c: LessonCtx) =>
  c.since.filter((e): e is Extract<KernelEvent, { type: 'LOAD_PLANNED' }> => e.type === 'LOAD_PLANNED' && e.actor === c.me && hasMine(c, e.load.orderIds)).map((e) => e.load.id);

export const ROAD: Track = {
  id: 'road',
  title: 'Road operations',
  blurb: 'A truck from order to proof of delivery: client orders, sharing a truck, how the goods are loaded, labels and piece counts, the papers that travel with it and the driver’s proof of delivery.',
  badge: 'Road operations',
  tour: 'commercial',
  lessons: [
    {
      id: 'rd-orders',
      title: 'Client orders',
      why: 'Everything on the road starts with a client’s order: a [[PO]] with goods ready at one place and needed at another by a date. Reading orders well is how you spot goods that can share a truck and dates that are tight. We have put four practice orders for a client on your desk.',
      minutes: 3,
      situation: 'road-orders',
      steps: [
        openScreen('open-orders', 'orders', 'Orders', 'Open orders are listed by the time the goods are ready.'),
        {
          id: 'where',
          do: (f) => `Your four orders start with ${f.ref}. Where are they going?`,
          hint: (f) => `In the Orders tab, find the rows ${f.orderRefs}. The Lane column shows where each starts and ends.`,
          show: { route: 'orders', click: ['Orders'] },
          ask: { choices: pick('toChoices'), answer: (f) => String(f.to) },
          done: (f) => `Right: all four go from ${f.from} to ${f.to}, ready on the same morning. Good candidates to share a truck.`,
        },
        {
          id: 'new',
          do: 'Enter an order yourself.',
          hint: 'Press “New order”, type a PO number, pick the client, the origin and destination (the line under them must name a lane), the dates, the goods, weight and volume, then press “Create order”.',
          show: { route: 'orders', click: ['Orders'], target: 'New order' },
          check: (c) => did(c, 'ORDER_CREATED'),
          done: 'Created. In live work orders also arrive from the client’s systems or a spreadsheet.',
        },
      ],
      wrap: 'An order says what, from where, to where and by when. Everything later, the truck, the papers and the bill, is built from it.',
    },
    {
      id: 'rd-trips',
      title: 'Plan a truck trip',
      why: 'A truck that leaves half empty costs almost as much as a full one. [[Trip planning|Trip]] puts a client’s open orders leaving one site on one day on as few trucks as will carry them on time, in the right stop order. Your four practice orders are ready tomorrow morning.',
      minutes: 4,
      situation: 'road-orders',
      steps: [
        openScreen('open-orders', 'orders', 'Orders'),
        {
          id: 'approve',
          do: 'Plan the trips for your orders and approve one as a load.',
          hint: (f) => `Open the Trips tab. Set From to ${f.from}, Client to ${f.clientShort} and the day to ${f.readyDay}, then press “Plan trips for … orders”. Each trip shows its truck, how full it is, the stops and the cost. Press “Approve as a load” on a trip with your orders (${f.orderRefs}).`,
          show: { route: 'orders', click: ['Trips'] },
          check: (c) => did(c, 'TRIP_APPROVED', (e) => Array.isArray(e.stops) && (e.stops as { orderIds: string[] }[]).some((s) => hasMine(c, s.orderIds))),
          done: 'Approved: the trip is now a [[load]], with its truck and stop order recorded.',
        },
        {
          id: 'next',
          do: 'What happens to a trip once you approve it?',
          hint: 'Read the line at the top of the Trips tab: “Nothing is booked until a person approves a trip, which makes it a load.”',
          ask: { choices: () => ['It becomes a load, ready to offer to carriers', 'A truck is booked and paid at once', 'The client is told the delivery time', 'Nothing is recorded'], answer: () => 'It becomes a load, ready to offer to carriers' },
          done: 'Right. Next the load is offered to carriers in a [[tender]], under Loads & tenders.',
        },
      ],
      wrap: 'Trips are a suggestion with the sums shown. You approve the ones that make sense; the empty run home is not priced.',
    },
    {
      id: 'rd-loading',
      title: 'Loading and the 3D view',
      why: 'How the goods sit in the truck matters: heavy at the bottom, the last stop’s goods loaded first, and everything strapped so it cannot shift. The loading plan shows each package in 3D and lists the [[load securing]] needed. Plan a load from your practice orders and check it.',
      minutes: 5,
      situation: 'road-orders',
      steps: [
        openScreen('open-orders', 'orders', 'Orders'),
        {
          id: 'plan',
          do: 'Plan a load from your practice orders.',
          hint: (f) => `In the Orders tab, tick the boxes beside ${f.orderRefs}, press “Plan load from 4 orders”, untick Autopilot if you like, and press “Plan load”.`,
          show: { route: 'orders', click: ['Orders'] },
          check: (c) => myLoads(c).length > 0,
          done: 'Planned: the load now has a truck chosen to fit the goods.',
        },
        {
          id: 'colours',
          do: 'Open the Loading tab and pick your load. In the 3D view, what does each colour stand for?',
          hint: 'Under “Loads being planned” on the left, click your load. Scroll to the 3D view: the small key beside it says what each colour is.',
          show: { route: 'orders', click: ['Loading'], target: 'Loads to pack' },
          ask: { choices: () => ['One order (or one stop of a trip)', 'How heavy the package is', 'How late it is', 'Which carrier owns it'], answer: () => 'One order (or one stop of a trip)' },
          done: 'Right. You can see at a glance that one order’s goods sit together.',
        },
        {
          id: 'secure',
          do: 'Tick a line of the load securing list once it is done.',
          hint: 'Under the 3D view, “Load securing against the CTU Code” lists the straps, bags and battens needed for each truck. Tick the box beside a line to record it as done.',
          show: { route: 'orders', click: ['Loading'], target: 'Load securing' },
          check: (c) => {
            const loads = myLoads(c);
            return did(c, 'SECURING_TICKED', (e) => loads.includes(String(e.loadId)) && e.done === true);
          },
          done: 'Recorded with your name: who checked the load, and when.',
        },
      ],
      wrap: 'Package sizes and axle allowances in the sandbox are sample figures; the plan shows how the goods would sit, not a measured load.',
    },
    {
      id: 'rd-labels',
      title: 'Carton labels and piece counts',
      why: 'Goods go missing at hand-overs: at pickup and at delivery. Every piece gets a label with a code, and someone scans them at each hand-over. The count is checked against the pieces expected, so a missing carton is caught where it went missing, not days later. Your practice truck is about to be picked up.',
      minutes: 4,
      situation: 'road-pickup',
      steps: [
        openShipment(),
        {
          id: 'how-many',
          do: 'How many pieces is the truck booked to carry?',
          hint: 'Open the Pieces tab of the shipment. The first line says how many pieces it carries and where that number comes from.',
          show: { route: 'shipments', open: 'shipment', click: ['Pieces'] },
          ask: { choices: pick('pieceChoices'), answer: (f) => String(f.pieces) },
          done: 'Right: 12 pieces, so 12 labels to print and 12 to scan.',
        },
        {
          id: 'count',
          do: 'Count the pieces at pickup and record the count.',
          hint: 'In the Pieces tab, under “Count the pieces”, keep “At pickup”. Scan with the camera, or in the sandbox press “Practice: scan all but one”. Then press “Record the pickup count”.',
          show: { route: 'shipments', open: 'shipment', click: ['Pieces'], target: 'Count the pieces' },
          check: (c) => did(c, 'PIECES_COUNTED', (e) => e.forShipment === c.facts.shipmentId),
          done: 'Recorded: the count, the pieces missing and who counted.',
        },
        {
          id: 'short',
          do: 'If a piece is missing at a hand-over, what does the OS do?',
          hint: 'Look at the shipment’s exceptions after a short count, or the Exceptions screen.',
          ask: { choices: () => ['Raises an exception for the missing piece', 'Nothing until delivery', 'Cancels the shipment', 'Emails the client'], answer: () => 'Raises an exception for the missing piece' },
          done: 'Right. A later full count at the same hand-over clears it.',
        },
      ],
      wrap: 'Print the labels before pickup, scan every piece at every hand-over, and a short count tells you exactly which piece and where.',
    },
    {
      id: 'rd-docs',
      title: 'Papers made from a shipment',
      why: 'A truck in India travels with papers: the [[LR]] (lorry receipt) the carrier issues, and a [[delivery challan]] listing the goods. The OS fills them from what it already holds, so nothing is typed twice and nothing is guessed. Your practice truck needs its lorry receipt.',
      minutes: 3,
      situation: 'road-pickup',
      steps: [
        openShipment(),
        {
          id: 'make',
          do: 'Make and print a lorry receipt for it.',
          hint: 'Open the Documents tab. Under “Make a document” press “Lorry receipt”, look over the page, then press “Print lorry receipt”.',
          show: { route: 'shipments', open: 'shipment', click: ['Documents'], target: 'Make a document' },
          check: (c) => did(c, 'DOCUMENT_GENERATED', (e) => e.forShipment === c.facts.shipmentId && e.kind === 'LR'),
          done: 'Printed and recorded on the shipment, with its number and version.',
        },
        {
          id: 'blank',
          do: 'A field the OS does not hold, such as the vehicle number, is…',
          hint: 'Read the line above the page: “Not held, left blank: …”.',
          ask: { choices: () => ['Left blank to fill in by hand', 'Guessed from past trips', 'Made up', 'Copied from another shipment'], answer: () => 'Left blank to fill in by hand' },
          done: 'Right. A paper that travels with goods never carries a guessed fact.',
        },
      ],
      wrap: 'The same button makes a delivery challan, shipping instructions and a [[packing list]]. Each print is recorded, so a reprint gets a new version.',
    },
    {
      id: 'rd-driver',
      title: 'Proof of delivery from the driver',
      why: 'The [[POD]] proves the goods arrived and in what condition. Drivers send it from a delivery link on their phone: a photo, the receiver’s signature and name, and the place if they allow it. The link is made for live shipments in the standalone app. Here a practice truck has delivered and its driver has sent the proof.',
      minutes: 3,
      situation: 'road-pod',
      steps: [
        openShipment(),
        {
          id: 'signed',
          do: 'Who signed for the delivery?',
          hint: 'Scroll down the shipment panel to “Proof of delivery from the driver”: it says who signed, when the phone took it and when it arrived here.',
          show: { route: 'shipments', open: 'shipment', target: 'Proof of delivery from the driver' },
          ask: { choices: pick('signedChoices'), answer: (f) => String(f.signedBy) },
          done: (f) => `Right: ${f.signedBy} signed, and the photo and signature are kept in the team’s private storage.`,
        },
        {
          id: 'link',
          do: 'Can you make a delivery link for this practice shipment?',
          hint: 'Read the panel: delivery links are for live shipments only, made in the standalone app signed in to the team.',
          ask: { choices: () => ['No: links are only for live shipments in the standalone app', 'Yes, from the Pieces tab', 'Yes, the client makes it', 'Only after the invoice is paid'], answer: () => 'No: links are only for live shipments in the standalone app' },
          done: 'Right. In live work you copy the link and send it to the driver yourself; it works once and expires.',
        },
      ],
      wrap: 'A proof of delivery from the link carries the phone’s time and the time it arrived, so a late upload is easy to see. In live work, under a driver photo you can ask Claude for a damage suggestion: it gives a likely yes or no, a confidence and a short reason, and only pre-fills the note. It is a suggestion, not a decision — only a person pressing “Damage seen” or “No damage” decides, and only that raises the damage exception. With no Claude, or AI off for a client, there is no suggestion: rules cannot see a photo. The same screen can make a pickup link for a leg whose first milestone is the pickup: the phone asks for a photo of the goods as collected and the name and signature of the person handing over, and the shipment then shows the pickup and delivery photos side by side, either of which can be judged for damage. In the sandbox, a practice shipment with no driver capture can attach sample driver photos (simulated): drawn pickup and delivery pictures, labelled simulated and not from a real driver, so the side-by-side view and the damage decision can be practised without recording a milestone.',
    },
    {
      id: 'rd-replan',
      title: 'When the facts change: re-planning',
      why: 'A trip is planned on the facts of the moment. Then a pickup slips, an order is cancelled or a city closes its roads, and the plan you approved is no longer the best one. The OS checks again whenever the facts behind an approved trip change, and proposes a better plan when the gain clears the thresholds. Nothing changes until you approve. In your practice case, one of two orders on a trip has just been cancelled.',
      minutes: 3,
      situation: 'road-replan',
      steps: [
        openScreen('open-orders', 'orders', 'Orders'),
        {
          id: 'approve',
          do: (f) => `Approve the proposal for your trip ${f.loadRef}.`,
          hint: (f) => `Open the Re-planning tab. Under “Proposals waiting” find the trip from ${f.from} for ${f.clientShort} (it may take a few seconds to appear). Read why it was raised and the differences, then press “Approve the new plan”.`,
          show: { route: 'orders', click: ['Re-planning'] },
          check: (c) => did(c, 'REPLAN_APPROVED', (e) => Array.isArray(e.loadIds) && (e.loadIds as string[]).includes(String(c.facts.loadId))),
          done: (f) => `Approved: ${f.loadRef} now has the smaller truck and only the orders still to go.`,
        },
        {
          id: 'down',
          do: 'If you turn a proposal down, when is it raised again?',
          hint: 'Read the line at the top of the Re-planning tab.',
          ask: { choices: () => ['Only when the facts behind the trip change', 'Every hour', 'Never for that trip', 'When the client asks'], answer: () => 'Only when the facts behind the trip change' },
          done: 'Right. A proposal turned down stays down until something it depends on changes.',
        },
      ],
      wrap: 'Re-planning proposes, people decide. Trips already out to tender are left alone, because changing them means talking to the carrier.',
    },
    MAPS_LESSON, // what the maps simplify and estimate (#732)
  ],
};
