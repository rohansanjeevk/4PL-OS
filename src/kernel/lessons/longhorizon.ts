// A short Academy track for the long horizon, IBP part 6 (#718). Its lesson is also the last lesson of the IBP
// process track in processes.ts.
import type { Track } from '../academy';
import { did, openScreen, question } from './steps';

export const LONG_HORIZON_TRACK: Track = {
  id: 'ibp-long-horizon', title: 'The long horizon', badge: 'Long-range planner',
  blurb: 'Plan 24 to 36 months ahead: volume, new business, renewals at risk and the capacity investments that close the gaps.',
  lessons: [{
    id: 'an-long-horizon', title: 'Plan the next three years', minutes: 6,
    why: 'Sites, fleets and automation take a year or more to put in place, so the gaps have to be seen early. The long horizon carries today’s measured volume forward with a trend and its range, adds new business from the pipeline weighted by how likely each deal is, takes off renewals at risk, and sets the result against the capacity held, so investments are decided before the gap arrives.',
    steps: [
      openScreen('analytics'),
      { id: 'invest', do: 'In Long horizon, record a capacity investment.', hint: 'Open the Long horizon tab. In the practice workspace press “Add practice long-horizon figures”, or fill in “Record investment” with a name, month in service, cost range, the capacity it adds and its assumption. Recording plans it; nothing is spent.', show: { route: 'analytics', click: ['Long horizon'] }, check: (c) => did(c, 'LONG_INVESTMENT_SET', (e) => e.investment != null), done: 'The investment adds its capacity from the month it comes into service.' },
      question('weighted', 'A prospect in proposal would send 100 shipments a month and proposals are set at 25%. What does the plan add?', 'Read New business from the pipeline: volume times the chance of its stage.', '25 shipments a month, with its range, as an estimate', ['100 shipments a month', 'Nothing until the contract is signed', '25 shipments added to last month’s measured figure']),
      { id: 'version', do: 'Save a plan version with a named approver.', hint: 'Under “Plan versions and sign-off”, give the version a name and the approver’s ID, and press “Save version”. The quarters and assumptions are kept as they stood.', show: { route: 'analytics', click: ['Long horizon'] }, check: (c) => did(c, 'LONG_PLAN_VERSION_SAVED'), done: 'The version is recorded; it waits for its approver.' },
      question('sign', 'Who can sign off the version?', 'Read the version’s line: it names its approver.', 'The approver named on the version', ['Whoever saved it', 'Any admin', 'It is signed when saved']),
    ],
    wrap: 'Measured history stays beside the plan and is never added to it. Revisit the plan each quarter and sign a new version when the gaps or the pipeline change.',
  }],
};
