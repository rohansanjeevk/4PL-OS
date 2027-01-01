import type { Severity } from '@/kernel/types';
import type { MarkShape } from './markshape';

/** A reported milestone is no longer overdue. */
export const milestoneShape = (reported: boolean, overdue: boolean): MarkShape => !reported && overdue ? 'triangle' : 'circle';

/** A cluster carries the most urgent shape among its exceptions. */
export function exceptionShape(severities: readonly Severity[]): MarkShape {
  return severities.includes('critical') ? 'diamond' : severities.includes('high') ? 'triangle' : 'circle';
}
