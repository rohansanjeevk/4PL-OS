// Academy track: the control tower (#543, part A). Exceptions by severity, escalation drafts, the ops room's plans,
// weather warnings on the radar, and what-if in the twin. Practice cases are in opscases.ts.
import type { Track } from '../academy';
import { did, openScreen, pick } from './opsteps';
import './opscases';
import { LEAD_LESSON } from './leadcases';
import { TEACH_LESSON } from './teachroutine';

export const TOWER: Track = {
  id: 'tower',
  title: 'Control tower',
  blurb: 'Watching the whole book at once: which problem to handle first, how to push a carrier, what the ops room proposes, what the weather will do and what a disruption would cost.',
  badge: 'Control tower watch',
  tour: 'disruption',
  lessons: [
    {
      id: 'ct-severity',
      title: 'Handle the worst first',
      why: 'On a busy day there are more [[exceptions|Exception]] than people. Each one has a [[severity]]: low, medium, high or critical, worked out from how far a shipment is behind and what it puts at risk. Handling the most severe first protects the clients who would be hurt most. We have set up two late trucks for you: one far behind plan, one only a little.',
      minutes: 4,
      situation: 'tower-severity',
      steps: [
        openScreen('open-exceptions', 'exceptions', 'Exceptions', 'The list is sorted by the clock: the exception closest to missing its deadline comes first.'),
        {
          id: 'which',
          do: 'Which of your two practice shipments has the more severe exception?',
          hint: (f) => `Find the two rows “Delivery running … late” with ${f.urgentRef} and ${f.otherRef} under them. The coloured tag on the left of each row is its severity: critical is worse than high, high worse than medium.`,
          show: { route: 'exceptions', target: 'Exceptions' },
          ask: { choices: pick('refChoices'), answer: (f) => String(f.urgentRef) },
          done: (f) => `Right: ${f.urgentRef} is ${f.urgentSev}, ${f.otherRef} is ${f.otherSev}.`,
        },
        {
          id: 'ack-urgent',
          do: (f) => `Acknowledge the exception on ${f.urgentRef} first.`,
          hint: (f) => `Click the row with ${f.urgentRef}, then press “Acknowledge” in the panel on the right (or press e).`,
          show: { route: 'exceptions', open: 'exception', target: 'Acknowledge' },
          check: (c) => did(c, 'EXC_ACK', (e) => e.exceptionId === c.facts.urgentExc),
          done: 'The team can see you have the worst one.',
        },
        {
          id: 'take-other',
          do: (f) => `Take the one on ${f.otherRef} too: assign it to yourself.`,
          hint: (f) => `Click the row with ${f.otherRef} and press “Assign to me” (or press m). It moves to your own queue under My work.`,
          show: { route: 'exceptions' },
          check: (c) => did(c, 'EXC_ASSIGN', (e) => e.exceptionId === c.facts.otherExc && e.assignee === c.me),
          done: 'Both are yours now, the worst one acknowledged first.',
        },
      ],
      wrap: 'Work the list from the top, look at the [[severity]] tag before you start, and take what you will handle so no one does it twice.',
    },
    {
      id: 'ct-escalate',
      title: 'Push the carrier: an escalation',
      why: 'When a carrier is the cause of a delay, a clear written [[escalation]] gets a faster answer than a phone call nobody records. The OS drafts the email from the facts of the shipment; you read it, change it if you like, and send it yourself. Nothing goes out on its own. Your practice truck has broken down and is running late.',
      minutes: 4,
      situation: 'late-truck',
      steps: [
        openScreen('open-exceptions', 'exceptions', 'Exceptions'),
        {
          id: 'draft',
          do: (f) => `Draft an escalation to the carrier for ${f.ref} and keep it on record.`,
          hint: (f) => `Click the exception on ${f.ref} and press “Draft escalation”. Press “Draft with Claude”, or write the email yourself in the Body box. Add the carrier’s email in To if you have it, then press “Copy text” (or “Save to Gmail drafts” in Claude). Either one records the draft on the exception.`,
          show: { route: 'exceptions', open: 'exception', target: 'Draft escalation' },
          check: (c) => did(c, 'AI_DRAFT', (e) => e.shipmentId === c.facts.shipmentId),
          done: 'The draft is recorded on the exception, with who approved it.',
        },
        {
          id: 'who-sends',
          do: 'Who sends the escalation to the carrier?',
          hint: 'Read the line under the email: nothing is sent from the OS.',
          ask: { choices: () => ['You do, after reading it', 'The OS sends it on its own', 'The client does', 'Nobody: it is only a note'], answer: () => 'You do, after reading it' },
          done: 'Right. A person reads and sends every message that leaves the team.',
        },
      ],
      wrap: 'An [[escalation]] names the shipment, the delay and what you need by when. Keep it short, factual and on record.',
    },
    {
      id: 'ct-ops-room',
      title: 'Approve an ops room plan',
      why: 'The [[ops room]] is a team of assistants that works one problem together: one prices every recovery move with the [[digital twin]], one checks the cost, one drafts the client notice, and a lead puts it into a plan. A plan is only a proposal: nothing is ordered until a person approves it. We have set up a plan for your broken-down practice truck.',
      minutes: 5,
      situation: 'tower-ops-plan',
      steps: [
        openScreen('open-ops', 'ops', 'Ops room'),
        {
          id: 'move',
          do: (f) => `Open plan ${f.planRef}. What move does it propose for ${f.ref}?`,
          hint: (f) => `On the left, under Plans, click ${f.planRef} (it says “Awaiting you”). The panel on the right lists the moves with their cost and what they save.`,
          show: { route: 'ops', target: 'Plans' },
          ask: { choices: pick('moveChoices'), answer: (f) => String(f.move) },
          done: 'Team drivers, no stops: it wins back hours on the rest of the road.',
        },
        {
          id: 'approve',
          do: 'Read the figures, then approve the plan.',
          hint: 'In the plan panel, check the cost of the move against the lateness it avoids, then press the dark “Approve 1 move…” button under Moves. In the sandbox nothing real is ordered.',
          show: { route: 'ops' },
          check: (c) => did(c, 'OPS_PLAN_DECIDED', (e) => e.planId === c.facts.planId && !e.rejected),
          done: 'Approved and recorded, with your name. The move is ordered and you now own the exception.',
        },
        {
          id: 'alone',
          do: 'When may the room order a move without a person?',
          hint: 'Look under Autonomy on the left: the level and the money limits an admin sets.',
          ask: { choices: () => ['Only within the money limit an admin set', 'Whenever it is sure', 'Never, under any setting', 'When the client asks'], answer: () => 'Only within the money limit an admin set' },
          done: 'Right. The limit starts at zero, so out of the box nothing that costs money happens without you.',
        },
      ],
      wrap: 'Read a plan as a proposal: what it costs, what it saves and what it tells the client. You decide.',
    },
    {
      id: 'ct-weather',
      title: 'Weather warned on a lane',
      why: 'Fog, floods and cyclones are often announced days ahead. A [[weather warning]] entered in the OS shows every shipment due through the area while it lasts, so you can warn the client or change the plan before the trucks are stuck. Your practice truck is heading into a dense fog warning.',
      minutes: 4,
      situation: 'tower-weather',
      steps: [
        openScreen('open-radar', 'radar', 'Radar', 'The [[radar]] watches ports, roads and carriers; weather warnings sit just below its disruptions.'),
        {
          id: 'kind',
          do: (f) => `Find the warning on ${f.to}. What weather is it for?`,
          hint: (f) => `Scroll down to “Weather warned ahead”. The list on the left names each warning; the one on ${f.region} is yours, and the table on the right shows ${f.ref} due through it.`,
          show: { route: 'radar', target: 'Weather warned ahead' },
          ask: { choices: pick('kindChoices'), answer: (f) => String(f.kindLabel) },
          done: (f) => `Right: ${String(f.kindLabel).toLowerCase()}, with ${f.ref} due through it.`,
        },
        {
          id: 'add',
          do: 'Enter a warning yourself.',
          hint: 'Press “Add a warning” and fill in the region, what is coming, the level, the dates and who issued it, then save. In the sandbox you can also press “Add a practice warning”.',
          show: { route: 'radar', target: 'Weather warned ahead' },
          check: (c) => did(c, 'WEATHER_WARNING_SET', (e) => !e.removed),
          done: 'Saved. Every shipment due through it now shows on the warning.',
        },
      ],
      wrap: 'No weather feed is connected yet, so warnings come from people: from weather bulletins, port notices and carriers. Enter them as soon as you hear.',
    },
    {
      id: 'ct-twin',
      title: 'Ask the twin “what if”',
      why: 'Before a disruption happens, or while the news is still unclear, the [[digital twin]] can tell you what it would do to your book. It runs hundreds of possible futures of every shipment in flight, with and without the event, and shows how many more deliveries would be late. It changes nothing real.',
      minutes: 4,
      situation: 'late-truck',
      steps: [
        openScreen('open-twin', 'twin', 'Twin', 'The headline is the outlook as things stand, with its range.'),
        {
          id: 'what',
          do: 'What does the twin do when you press Simulate?',
          hint: 'Read the headline and the line above it on the What if tab: “simulated futures of … shipments”.',
          show: { route: 'twin', click: ['What if'], target: 'Event' },
          ask: { choices: () => ['Runs many possible futures of every shipment in flight, with and without the event', 'Changes the real shipments', 'Emails the carriers', 'Looks up the weather'], answer: () => 'Runs many possible futures of every shipment in flight, with and without the event' },
          done: 'Right. It is a forecast, with a range, never a change to the real book.',
        },
        {
          id: 'trigger',
          do: 'Pick an event that starts now, simulate it, then make it happen in the sandbox.',
          hint: 'On the What if tab choose an event and a place, set “starting” to “now”, and press “Simulate … futures”. Then press “Make it happen in the simulator” below. Only the sandbox has a simulated world to change.',
          show: { route: 'twin', click: ['What if'], target: 'Event' },
          check: (c) => did(c, 'WORLD_EVENT'),
          done: 'Triggered in the simulator. Nothing has told the radar: watch it find the disruption on its own, then compare with the forecast.',
        },
      ],
      wrap: 'Use what-if before you commit: the twin shows which clients would be hit and what the lateness would cost, with ranges.',
    },
    LEAD_LESSON, // the Tower lead's everyday work (#1182)
    TEACH_LESSON, // a routine a person teaches (#1190)
  ],
};
