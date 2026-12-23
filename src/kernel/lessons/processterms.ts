// Glossary terms for the frameworks the end-to-end processes follow (#728, the Processes hub).
import type { Term } from '../glossary';

export const PROCESS_TERMS: Term[] = [
  { term: 'Management by exception', plain: 'Letting rules pick out the few cases that need a person, each with a clock saying how soon, instead of watching everything.' },
  { term: 'Three-way match', plain: 'Paying an invoice only when three things agree: the contract (what was agreed), the events (what happened) and the bill.' },
  { term: 'Gainshare', plain: 'An agreement to split money recovered or saved with the client, at an agreed share, often with a cap and a minimum.' },
  { term: 'Procure to pay', aka: ['P2P'], plain: 'The chain from agreeing a price with a supplier to paying them: rates, orders, invoice checks, payment and the accounts.' },
  { term: 'Order to cash', aka: ['O2C'], plain: 'The chain from a client’s order or price request to the cash arriving: quote, delivery, invoice, credit notes and collection.' },
  { term: 'IBP', aka: ['integrated business planning'], plain: 'Integrated business planning: one monthly plan agreed across sales, operations, finance and leadership. It extends S&OP with money and strategy, so the plan is also the budget.' },
  { term: 'S&OP', aka: ['sales and operations planning'], plain: 'Sales and operations planning: a monthly meeting of demand and supply to agree one plan. IBP is its fuller, current form.' },
  { term: 'S&OE', aka: ['sales and operations execution'], plain: 'Sales and operations execution: the weekly review of the plan against what really happened, with short-term actions and owners.' },
  { term: 'Consensus plan', aka: ['consensus forecast'], plain: 'The demand plan everyone agrees: the statistical forecast, changed where sales or marketing know better, each change with a reason.' },
  { term: 'Continuous re-planning', aka: ['re-planning'], plain: 'Checking an approved plan again whenever its facts change, and proposing a better one only when the gain clears a set threshold. A person decides.' },
  { term: 'Planning desk', plain: 'The agent that watches demand, supply and stock between the monthly planning meetings. When one leaves its range for good it prepares a decision with priced options. A person decides.' },
  { term: 'Shadow mode', plain: 'An agent working unseen: it records what it would have done and is compared with what people did, before it is allowed to propose anything.' },
  { term: 'TDABC', aka: ['time-driven activity-based costing'], plain: 'Time-driven activity-based costing: each activity has a time equation (minutes per order, per piece, per exception) and a cost per hour, giving an estimated cost to serve.' },
  { term: 'Whale curve', plain: 'Clients lined up best first by what they earn, added up as you go. It rises to a peak, then falls as the clients that lose money give part of it back.' },
  { term: 'QBR', aka: ['quarterly business review'], plain: 'Quarterly business review: a regular meeting with a client on service, cost, issues and improvements against the contract.' },
  { term: 'Contract lifecycle management', aka: ['CLM'], plain: 'Keeping every contract in one register with its dates, obligations and versions, so renewals and missed value are caught in time.' },
  { term: 'Time to recover', aka: ['TTR', 'time to survive', 'TTS'], plain: 'How long a site or supplier takes to work again after a disruption (TTR), set against how long the chain can last without it (TTS). Where recovery takes longer than survival, fix that first.' },
  { term: 'CAPA', aka: ['corrective and preventive action'], plain: 'Corrective and preventive action: fixing the cause of a problem, not just the problem, with an owner and a due date, then checking later that it did not come back.' },
  { term: 'PDCA', aka: ['plan-do-check-act'], plain: 'Plan, do, check, act: a cycle for improvements. Try a change on a small scale, measure it, and keep it only if it worked.' },
  { term: 'Kraljic matrix', plain: 'A grid that places each spend category by how much is spent and how risky its supply is, with a buying strategy for each corner.' },
  { term: 'Science-based target', aka: ['SBTi'], plain: 'An emissions target set to the pace climate science calls for, from a base year along a pathway.' },
  { term: 'Marginal abatement cost curve', aka: ['MACC', 'cost curve'], plain: 'Ways to cut emissions ranked by cost per tonne saved, each drawn as wide as the tonnes it saves.' },
  { term: 'Four-eyes approval', aka: ['four eyes'], plain: 'A change takes effect only when a second person approves it; the person who proposed it cannot.' },
  { term: 'Process certificate', aka: ['certificate'], plain: 'A dated record that you completed every lesson of a process’s Academy track in the sandbox.' },
];
