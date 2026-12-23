// Academy track: ocean and air (#543, part A). Reading a booking, documents read by rules or Claude, settling a
// difference from the booking, free time and demurrage, and landed cost. Practice cases are in opscases.ts.
import type { Track } from '../academy';
import { did, openScreen, openShipment, pick } from './opsteps';
import './opscases';
import { E_TRADE_LESSON } from './etrade';
import { CUSTOMS_READY_LESSON } from './customsready';

export const OCEAN_AIR: Track = {
  id: 'ocean-air',
  title: 'Ocean and air',
  blurb: 'Containers and air freight: reading a booking, checking the papers against it, the clock on a container at the port and what the goods really cost once they land.',
  badge: 'Ocean and air',
  lessons: [
    {
      id: 'oa-booking',
      title: 'Read an ocean booking',
      why: 'An ocean shipment is known by several numbers: the [[container]], the [[bill of lading]], the [[vessel]] and its voyage. Clients, ports and customs brokers will each use a different one, so you need to find them fast. Your practice container from Shanghai is being unloaded at the port right now.',
      minutes: 4,
      situation: 'ocean-arriving',
      steps: [
        openShipment(),
        {
          id: 'vessel',
          do: 'Which ship is the container on?',
          hint: 'In the Timeline tab, the line under “Leg 1 · Ocean” names the shipping line and lists the vessel, voyage, container and equipment.',
          show: { route: 'shipments', open: 'shipment', click: ['Timeline'], target: 'Timeline' },
          ask: { choices: pick('vesselChoices'), answer: (f) => String(f.vessel) },
          done: (f) => `Right: the ${f.vessel}.`,
        },
        {
          id: 'container',
          do: 'And the container number?',
          hint: 'Same line, after “container”. It is four letters and seven digits; the last digit is a check digit.',
          show: { route: 'shipments', open: 'shipment', click: ['Timeline'], target: 'Timeline' },
          ask: { choices: pick('containerChoices'), answer: (f) => String(f.container) },
          done: 'Right. The References section at the bottom of the panel lists every number the shipment is known by.',
        },
        {
          id: 'discharged',
          do: (f) => `The port has told you the container came off the ship. Record when it was [[discharged|discharge]] at ${f.port}.`,
          hint: 'In the Timeline, on the “Discharged” row, press “Record” in the Actual column, keep or change the time, and press “Record actual”.',
          show: { route: 'shipments', open: 'shipment', click: ['Timeline'], target: 'Timeline' },
          check: (c) => did(c, 'MILESTONE', (e) => e.shipmentId === c.facts.shipmentId && e.classifier === 'ACT' && e.code === 'DISCHARGED'),
          done: 'Recorded. The [[free time]] at the port starts from this moment.',
        },
      ],
      wrap: 'Planned, estimated and actual times sit side by side for every step. Record an actual only when someone has told you it happened.',
    },
    {
      id: 'oa-docs',
      title: 'Read an air waybill',
      why: 'Every air shipment travels on an [[air waybill|AWB]]. The OS reads the document, with Claude or with fixed rules when Claude is not available, and compares each field with the booking. Differences are listed for a person to settle; nothing is changed by itself. Your practice air shipment is flying to Frankfurt now.',
      minutes: 4,
      situation: 'air-export',
      steps: [
        openShipment(),
        {
          id: 'attach',
          do: 'Attach its air waybill and have it read by rules.',
          hint: 'Open the Documents tab and press “Attach a document”. In the sandbox press “Use a sample document” (or paste a document’s text), then press “Read with rules and attach”.',
          show: { route: 'shipments', open: 'shipment', click: ['Documents'], target: 'Attach a document' },
          check: (c) => did(c, 'DOC_ATTACHED', (e) => e.shipmentId === c.facts.shipmentId),
          done: 'Read and attached. Below it, each field it found is listed with the words it came from.',
        },
        {
          id: 'diff',
          do: 'Which field on the air waybill differs from the booking?',
          hint: 'Under “Differences”, each card shows the document’s value on the left and the booking’s on the right.',
          show: { route: 'shipments', open: 'shipment', click: ['Documents'] },
          ask: { choices: pick('diffChoices'), answer: (f) => String(f.diffField) },
          done: (f) => `Right: the ${String(f.diffField).toLowerCase()}. A difference like this raises an exception until someone settles it.`,
        },
      ],
      wrap: 'Rules read the common layouts reliably; Claude reads the rest. Either way the evidence for each field is shown, so you can check it.',
    },
    {
      id: 'oa-mismatch',
      title: 'Settle a difference from the booking',
      why: 'When the [[bill of lading]] and the booking disagree, one of them is wrong, and the wrong one costs money later: at customs, on the carrier’s invoice or on a claim. A person decides which is right and says why, and the decision is kept. Your practice container’s bill of lading has already been read, and something does not match.',
      minutes: 3,
      situation: 'ocean-doc',
      steps: [
        openShipment(),
        {
          id: 'which',
          do: 'Which field differs from the booking?',
          hint: 'Open the Documents tab. Under “Differences”, the card names the field, with the bill of lading’s value on the left and the booking’s on the right.',
          show: { route: 'shipments', open: 'shipment', click: ['Documents'] },
          ask: { choices: pick('diffChoices'), answer: (f) => String(f.diffField) },
        },
        {
          id: 'settle',
          do: 'Decide which is right, with a short note.',
          hint: 'Type a note such as “Checked with the shipping line” and press “Document is right” or “Booking is right”. In live work you would check with the shipper or the line first.',
          show: { route: 'shipments', open: 'shipment', click: ['Documents'] },
          check: (c) => did(c, 'DOC_MISMATCH_DECIDED', (e) => e.shipmentId === c.facts.shipmentId),
          done: 'Settled and recorded with your name and note; the exception closes.',
        },
      ],
      wrap: 'A small difference in weight or packages is allowed; beyond it, the OS asks a person. Settle each one before the goods reach customs.',
    },
    {
      id: 'oa-free-time',
      title: 'Free time and demurrage',
      why: 'Once a container is unloaded at the port, the shipping line gives a few [[free days|free time]]. After that it charges [[demurrage]] every day the box stays in the terminal, and the cost grows fast. Catching a box before its free time ends is one of the cheapest savings there is. Your practice container has been at the port for six and a half days, held at customs.',
      minutes: 4,
      situation: 'ocean-free-time',
      steps: [
        openScreen('open-audit', 'audit', 'Audit'),
        {
          id: 'where',
          do: (f) => `Open the Demurrage and detention tab and find ${f.ref}. Where is the container now?`,
          hint: (f) => `Click the “Demurrage and detention” tab. The row for ${f.ref} shows the port, “Where it is” and the clock with its free days.`,
          show: { route: 'audit', click: ['Demurrage and detention'] },
          ask: { choices: pick('whereChoices'), answer: (f) => String(f.where) },
          done: 'Right: still in the terminal, so the demurrage clock is running.',
        },
        {
          id: 'charging',
          do: 'Is it being charged yet?',
          hint: 'The clock bar shows the free days and the days used; “Charged so far” is the money already owed.',
          show: { route: 'audit', click: ['Demurrage and detention'] },
          ask: { choices: () => ['Yes: its free days are used up', 'No: it is still inside its free time'], answer: () => 'Yes: its free days are used up' },
          done: 'Right. Every further day adds the same charge again, until the box leaves the terminal.',
        },
        {
          id: 'ack',
          do: 'Take it on: acknowledge its free time exception.',
          hint: (f) => `Open Exceptions, choose the rule “Container free time” in the box at the top right, click the row for ${f.ref} (“Demurrage running at ${f.port}”) and press “Acknowledge”.`,
          show: { route: 'exceptions', open: 'exception', target: 'Acknowledge' },
          check: (c) => did(c, 'EXC_ACK', (e) => e.exceptionId === c.facts.exceptionId),
          done: 'Yours now. Next: chase the customs clearance and line up the truck to take the box out.',
        },
      ],
      wrap: 'Work the list from the top: it puts first the boxes that will cost most over the next seven days. [[Detention]] works the same way once the box has left the port.',
    },
    {
      id: 'oa-landed',
      title: 'Landed cost',
      why: 'The price of goods from abroad is not what they cost by the time they reach the warehouse. [[Landed cost]] adds the freight to the port, insurance and the [[duty]] and taxes at import. The OS works it out from the declared value on the documents, the contract freight and the duty rates, and keeps measured and estimated figures apart. Your practice container’s bill of lading carries its declared value.',
      minutes: 3,
      situation: 'ocean-doc',
      steps: [
        openShipment(),
        {
          id: 'declared',
          do: 'What is the declared value of the goods?',
          hint: 'Open the Documents tab and find the “Landed cost” box. The first line, “Goods, declared”, shows the value and the document it was read from.',
          show: { route: 'shipments', open: 'shipment', click: ['Documents'], target: 'Landed cost' },
          ask: { choices: pick('declaredChoices'), answer: (f) => String(f.declared) },
          done: 'Right: read from the bill of lading, then turned into rupees at the exchange rate.',
        },
        {
          id: 'duties',
          do: 'The duties and taxes in that box are…',
          hint: 'Read the duty lines of the box and the notes under it. Duties are worked out on the goods plus the freight to the port and insurance, so they wait until every leg to the port has a rate card.',
          ask: { choices: () => ['An estimate, once the freight to the port is priced', 'The amount customs charged', 'The carrier’s invoice', 'Part of the freight'], answer: () => 'An estimate, once the freight to the port is priced' },
          done: 'Right. Duties are estimated from a table of sample rates, and the declared and contract figures are kept apart from the estimated ones, never added into one total.',
        },
      ],
      wrap: 'Landed cost helps a client compare suppliers and modes. Duties here are estimates until the bill of entry comes back from customs.',
    },
    CUSTOMS_READY_LESSON, // papers found missing before an import arrives (#1186)
    E_TRADE_LESSON, // bills of lading and the eFTI-style data set (#1035)
  ],
};
