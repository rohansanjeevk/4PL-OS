import type { OrderPath as Path } from '@/kernel/orderpath';
import { abs } from './format';

/** Short, read-only journey for an order. */
export function OrderPath({ path, simulated = true }: { path: Path; simulated?: boolean }) {
  return <div className="max-w-[55rem] whitespace-normal py-1 text-small" data-testid="order-path">
    {simulated && <span className="text-muted">Simulated · </span>}<span className="sr-only">Order to invoice: </span>
    {path.steps.map((s, i) => <span key={s.id} className={s.done ? 'text-ok' : 'text-muted'}>{i > 0 && <span aria-hidden="true"> · </span>}{s.done ? '✓ ' : ''}{s.label}{s.done && s.at != null ? ` (${abs(s.at)})` : ''}</span>)}
    {path.gap && <div className="text-amber">{path.gap.reason} <span className="text-muted">{path.gap.screen}</span></div>}
  </div>;
}
