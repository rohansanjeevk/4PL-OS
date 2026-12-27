import type { KernelEvent } from '../../src/kernel/types';
/** The daily limit all agents share (#1459), as an admin sets it. Without one nothing that spends goes ahead alone, so a test
 *  about another limit sets this one out of its way. */
export const sharedAt = (at: number, perDayInr = 1e12, actor = 'boss'): KernelEvent =>
  ({ id: `shared${at}:${perDayInr}`, aggregateId: '_agents', shipmentId: '_agents', type: 'AGENT_SHARED_LIMIT_SET', perDayInr, occurredAt: at, recordedAt: at, source: 'manual', actor }) as KernelEvent;
