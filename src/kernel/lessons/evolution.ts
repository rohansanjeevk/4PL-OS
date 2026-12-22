// The Evolution screen (#1041): what it opens with, how a version is tested, and what may run in Live (#908).
// The lesson engine sees which screen is open, not which tab, so what is on a tab is asked as a question.
import type { Track } from '../academy';
import { question } from './steps';

export const EVOLUTION_TRACK: Track = {
  id: 'evolution',
  title: 'Evolution',
  blurb: 'How the OS improves its own arrival predictions and early warnings, and what keeps that safe.',
  badge: 'Evidence first',
  lessons: [
    {
      id: 'evo-basics',
      title: 'How a new version earns its place',
      why: 'The OS can write new versions of its own arrival predictor and early-warning rule. A version that looks good on paper can still be wrong on real freight, so each one has to prove itself before it is used. This lesson shows where to look and what the proof is.',
      minutes: 3,
      steps: [
        {
          id: 'open-evolution',
          do: 'Open the Evolution screen.',
          hint: 'The dark bar on the left lists the screens. Click “Evolution”. If you cannot see it, scroll the bar.',
          show: { target: 'sel:nav[aria-label="Apps"] button[title^="Evolution"]' },
          check: (c) => c.ui.route === 'evolution',
          done: 'It opens on Overview.',
        },
        question(
          'overview',
          'What does Overview tell you first?',
          'Read the top of the “Overview” tab. With too few deliveries to judge, it says so.',
          'Whether arrival predictions are getting better, and what waits for a decision',
          ['Which shipments are late today', 'How much Claude has cost this month', 'Which carriers to use next'],
          { show: { route: 'evolution', click: ['Overview'] } },
        ),
        question(
          'tests',
          'A new version wins on held-out deliveries, the ones kept back from it. What must it pass next?',
          'The “Versions” tab lists the versions and their test results. Held-out deliveries rank the attempts; the winner is then checked on a final set that no attempt has touched.',
          'A check on an untouched final set',
          ['Nothing: it goes live at once', 'The same held-out test a second time', 'A review by the client'],
          { show: { route: 'evolution', click: ['Versions'] }, done: 'Then an admin approves it. Only if “Autonomous evolution” is switched on can a version that passed both ship without that approval.' },
        ),
        question(
          'live',
          'A new arrival predictor passed both tests, but only on practice shipments. Can it run in Live?',
          'Live is the team’s real work. An arrival predictor or early-warning rule runs there only if it passed both tests on the team’s own real deliveries.',
          'No, it must also pass both on the team’s own real deliveries',
          ['Yes, passing once is enough', 'Yes, if an admin approves it', 'Yes, but only for one client'],
          { done: 'Until then, Live keeps the version it has.' },
        ),
        question(
          'rollback',
          'A version running in Live does badly on practice shipments. What happens in Live?',
          'Practice shipments are simulated, so they are not evidence about real freight. A person can still roll a version back.',
          'It keeps running: practice shipments cannot roll it back',
          ['It is rolled back at once', 'Live stops predicting arrivals', 'The client is told'],
        ),
      ],
      wrap: 'Start on Overview, open Versions to see the evidence, and approve only what the evidence supports. In the sandbox the results come from simulated shipments, so they show how it works, not how well it predicts your freight.',
    },
  ],
};
