// Quality and continuous improvement (#724), taught using a simulated practice case.
import type { Track } from '../academy';
import { did, openScreen, question } from './steps';

export const CAPA_TRACK: Track = {
  id: 'quality-capa', title: 'Quality and continuous improvement',
  blurb: 'Turn a recurring problem into an action, then check whether the evidence supports an improvement.',
  badge: 'Quality improver',
  lessons: [{
    id: 'quality-capa-basics', title: 'From a problem to an effectiveness check', minutes: 5,
    why: 'Correcting a problem once does not show that it will stay fixed. Record a cause, name an owner and check later with comparable evidence.',
    steps: [
      openScreen('analytics'),
      { id: 'open-case', do: 'In Quality improvement, add a practice case.', hint: 'Open the Quality improvement tab, including under More if needed. In the sandbox, choose Add practice case.', show: { route: 'analytics', click: ['Quality improvement'] }, check: (c) => did(c, 'CAPA_OPENED', (e) => e.simulated === true), done: 'The simulated case and its practice cause and action are recorded.' },
      { id: 'close-action', do: 'Close the practice action.', hint: 'In the practice case, use Close action.', check: (c) => did(c, 'CAPA_ACTION_CLOSED'), done: 'The action is closed; an effectiveness check can follow.' },
      question('evidence', 'What makes a before-and-after comparison useful?', 'Read the instructions in Effectiveness check.', 'Comparable groups, the same scope and rule, and named evidence', ['Two unrelated estimates added together', 'An action marked closed', 'A lower number without its source']),
      { id: 'review', do: 'Record the practice effectiveness check.', hint: 'Use the simulated counts shown on the case and give each count a practice evidence name.', check: (c) => did(c, 'CAPA_REVIEWED'), done: 'The result and its ranges are shown as simulated.' },
    ],
    wrap: 'Record the source and action, then compare like with like. A person reviews the evidence; closing an action is not proof that it worked.',
  }],
};
