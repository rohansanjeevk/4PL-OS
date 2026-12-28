// The file behind the habit lines on Everyday work and Spot loads (#1413), loaded without Suspense. A second lazy part inside a
// lazy screen makes React throw away the screen it was drawing and start again when the part lands, which read the whole log
// twice; and the list waited for it.
import { useEffect, useState } from 'react';

type File = typeof import('./HabitQueue');
let file: File | null = null;
export const loadHabitFile = (): Promise<unknown> => import('./HabitQueue').then((m) => (file = m), () => null); // without it the usual order stands
/** Waits for the file a moment at most, so that a slow one never holds a screen back. */
export const habitFileSoon = () => Promise.race([loadHabitFile(), new Promise((r) => setTimeout(r, 300))]);

/** The file once it is here, and whether it came after the screen was first drawn: then nothing on it may move by itself. */
export function useHabitFile(): { file: File | null; late: boolean } {
  const [late] = useState(() => !file);
  const [, landed] = useState(!late);
  useEffect(() => {
    if (late) void loadHabitFile().then(() => landed(true));
  }, [late]);
  return { file, late };
}
