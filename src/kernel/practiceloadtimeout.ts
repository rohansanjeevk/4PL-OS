// A stalled sandbox sample must not keep the preview loading forever.
export const PRACTICE_LOAD_WAIT_MS = 30_000;
export class PracticeLoadTimeout extends Error {
  constructor() { super('Practice sample timed out.'); }
}
export type PracticeLoadSchedule = (expire: () => void) => () => void;
const scheduleWait: PracticeLoadSchedule = (expire) => {
  const timer = setTimeout(expire, PRACTICE_LOAD_WAIT_MS);
  return () => clearTimeout(timer);
};

/** Reject on timeout and always release the timer; late task completion cannot change the result. */
export function withPracticeLoadTimeout<T>(task: Promise<T>, schedule: PracticeLoadSchedule = scheduleWait): Promise<T> {
  let cancel = () => {};
  const timeout = new Promise<T>((_, reject) => { cancel = schedule(() => reject(new PracticeLoadTimeout())); });
  return Promise.race([task, timeout]).finally(() => cancel());
}
