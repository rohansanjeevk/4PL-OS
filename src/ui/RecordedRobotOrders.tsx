import { useMemo } from 'react';
import type { Recording } from '@/kernel/robotreplay';
import { sharedRobotOrders } from '@/kernel/robotsharedorders';

/** This component is rendered only in the sandbox's recorded robot panel. */
export function RecordedRobotOrders({ rec }: { rec: Recording }) {
  const shared = useMemo(() => sharedRobotOrders('sandbox', rec), [rec]);
  return <section className="mt-3 border-t border-line pt-2" aria-label="Order IDs reported by multiple robots">
    <h4 className="font-medium">Order IDs reported by multiple robots</h4>
    <p className="text-[11.5px] text-muted">{rec.sample ? 'Simulated sample. ' : 'Recorded messages, not live. '}
      Matching ID values in this recording do not prove a handoff or completed work. IDs are read up to 80 characters.</p>
    {shared.total === 0 ? <p className="text-[12px]">No order ID was reported by more than one robot in this recording.</p> : <>
      <p className="text-[12px]">{shared.total} matching {shared.total === 1 ? 'ID value' : 'ID values'}{shared.total > shared.rows.length ? `; showing ${shared.rows.length}` : ''}.</p>
      <ul className="mt-1 text-[12px]">{shared.rows.map((r) => <li key={r.id}><strong>{r.id}</strong>: {r.robots.join(', ')}</li>)}</ul>
    </>}
  </section>;
}
