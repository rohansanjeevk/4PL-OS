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
  }],
};
