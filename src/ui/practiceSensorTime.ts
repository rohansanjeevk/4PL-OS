import { abs } from './format';

/** A sample upload's recorded time is unavailable when it cannot be displayed as a date. */
export function practiceUploadTime(at: number): string {
  return Number.isFinite(at) && Math.abs(at) <= 8.64e15 ? abs(at) : 'unavailable';
}
