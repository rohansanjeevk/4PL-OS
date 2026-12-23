// The mark of an ops room agent: the same two letters wherever that agent works.
import type { AgentId } from '@/kernel/ops';
import { cx } from './bits';

export function AgentMark({ a }: { a: AgentId }) {
  const init = { twin: 'TW', lead: 'TL', carrier: 'CD', customs: 'CU', finance: 'FI', comms: 'CC' }[a];
  return <span className={cx('grid h-7 w-7 shrink-0 place-items-center rounded-[5px] text-[10.5px] font-semibold', a === 'twin' ? 'bg-aibg text-ai' : a === 'lead' ? 'bg-ink text-bg' : 'border border-line bg-raise text-ink')}>{init}</span>;
}
