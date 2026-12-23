// A short Academy track for the IBP monthly cycle (#715).
import type { Track } from '../academy';
import { did, openScreen, question } from './steps';

export const IBP_CYCLE_TRACK: Track = {
  id: 'ibp-cycle', title: 'The IBP monthly cycle', badge: 'Integrated planner',
  blurb: 'Bring demand, supply, assumptions and decisions together each month, then follow up with actuals.',
  lessons: [{
    id: 'ibp-monthly-cycle', title: 'Run the monthly planning cycle', minutes: 6,
    why: 'A monthly review brings the demand and supply plans into one decision. A named person signs it, and the next cycle checks what actually happened.',
    steps: [
      openScreen('analytics'),
      { id: 'cycle', do: 'In IBP monthly cycle, open a practice cycle for the team.', hint: 'Open the IBP monthly cycle tab, choose Open a cycle, and enter the month, stage owners and approver. In the sandbox the cycle is simulated.', show: { route: 'analytics', click: ['IBP monthly cycle'] }, check: (c) => did(c, 'IBP_CYCLE_OPENED', (e) => e.simulated === true), done: 'The practice cycle and named owners are recorded.' },
      question('assumptions', 'What should a scenario say?', 'Use the scenarios section; it asks for the source and assumptions as well as each range.', 'Its scope, source, assumptions and the range of each available estimate', ['One exact number with no source', 'Estimated savings added to measured cost', 'The decision has already been executed']),
      { id: 'stage', do: 'Complete the first stage as its named owner.', hint: 'Use Complete next to data close. Stages are completed in order by their named owners.', check: (c) => did(c, 'IBP_STAGE_COMPLETED', (e) => e.stage === 'data close'), done: 'Data close is recorded in the event log.' },
      question('sign', 'Who can sign off the decision?', 'Read the cycle’s approver and the decision section.', 'The named approver', ['Any team member', 'The forecast model', 'The client automatically']),
    ],
    wrap: 'A saved scenario can carry a client volume assumption into Plan in money for an estimated comparison. Complete the stages, compare the recorded scenarios and ask the named approver to sign. The next cycle keeps estimates and sourced actuals apart.',
  }, {
    id: 'planning-desk', title: 'Between meetings: a jump or a wobble?', minutes: 4,
    why: 'Sales never match the plan exactly. If every wobble raised an alarm nobody would listen, and if a real jump waited for the monthly meeting the shelf could be empty by then. The [[Planning desk]] is an agent that watches between meetings. It raises a decision only when a change has lasted, is larger than chance, and is worth acting on. It never orders anything.',
    steps: [
      openScreen('analytics'),
      question('ordinary', 'Open “Planning desk” and press “Show an ordinary month”. What does the desk raise?', 'It is under “See how it judges, on made-up sales”, at the foot of the screen. The practice sales go up and down a little every week, as real ones do.', 'Nothing: the ups and downs are what this item usually does', ['A decision for every item above its plan', 'A message to the client', 'An order for the items running low'], { show: { route: 'analytics', click: ['Planning desk'], target: 'See how it judges' } }),
      question('jump', 'Now press “Show a jump in demand”. Why is this one decided before the monthly meeting?', 'Read the line beside the item’s name, and the reason under “Suggested”.', 'Waiting until the meeting is estimated to cost more than acting now', ['Every change is decided at once', 'The client asked for it', 'The desk has already moved the stock'], { show: { route: 'analytics', click: ['Planning desk'], target: 'See how it judges' } }),
      question('options', 'In the options, moving stock spends money and doing nothing does not. Why can moving still be the suggestion?', 'Compare “Extra spend” with “Estimated cost in all”, which adds the margin lost on units short and the cost of holding stock.', 'Doing nothing loses sales, and that costs more than the move', ['The desk always prefers to spend', 'Moving stock is free', 'Doing nothing is never allowed']),
      question('takeup', 'You press “Take up the suggestion”. What happens to the stock?', 'Read the line under the buttons. The desk proposes only.', 'Nothing yet: your decision is recorded, and a person makes the move on its own screen', ['It is moved at once', 'The supplier is told', 'The plan is changed by itself']),
      question('shadow', 'The desk is in [[Shadow mode]] and shows you no answer. Why?', 'It is being compared with what people decide. Seeing its answer first would spoil the comparison.', 'So that you decide without seeing its answer, and the two can be compared', ['It is broken', 'It found nothing', 'It acts without telling you']),
    ],
    wrap: 'A lasting change, more than chance, and worth acting on: all three before the desk speaks. Its costs are estimates with ranges, its assumptions are listed, and the decision is yours. Its options can go straight into the monthly cycle as alternatives.',
  }],
};
