// The mark of an ops room agent: the same two letters wherever that agent works.
import { AGENT, type AgentId } from '@/kernel/ops';
import { cx } from './bits';

export function AgentMark({ a }: { a: AgentId }) {
  return <span aria-hidden="true" className={cx('grid h-7 w-7 shrink-0 place-items-center rounded-[5px] text-[10.5px] font-semibold', a === 'twin' ? 'bg-aibg text-ai' : a === 'lead' ? 'bg-ink text-bg' : 'border border-line bg-raise text-ink')}>{AGENT[a].mark}</span>;
}
