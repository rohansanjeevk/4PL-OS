// Shifts and practice-team credit (#132, #2123): the light seam of kernel/workload.ts. The kernel's sandbox
// seeding (kernel/knowhowpractice.ts) credits simulator steps to practice colleagues, so it reads these
// helpers from here; the workload projection itself is only shown on the Workload screen and stays in
// workload.ts, which re-exports everything here so its other readers are unchanged.
import { H } from './ids';

const D = 24 * H;
/** The team works in India Standard Time. */
export const TEAM_OFFSET = 5.5 * H;
export type ShiftId = 'morning' | 'afternoon' | 'night';
export const SHIFTS: { id: ShiftId; label: string; from: number; to: number }[] = [
  { id: 'morning', label: 'Morning, 6 am to 2 pm', from: 6, to: 14 },
  { id: 'afternoon', label: 'Afternoon, 2 pm to 10 pm', from: 14, to: 22 },
  { id: 'night', label: 'Night, 10 pm to 6 am', from: 22, to: 6 },
];
export const SHIFT_LABEL = Object.fromEntries(SHIFTS.map((s) => [s.id, s.label])) as Record<ShiftId, string>;
const hourOf = (t: number) => (((t + TEAM_OFFSET) % D) + D) % D / H;
export function shiftOf(t: number): ShiftId {
  const h = hourOf(t);
  return h >= 6 && h < 14 ? 'morning' : h >= 14 && h < 22 ? 'afternoon' : 'night';
}
/** When the shift holding t began. */
export function shiftStart(t: number): number {
  const h = hourOf(t);
  const back = h >= 22 ? h - 22 : h < 6 ? h + 2 : h >= 14 ? h - 14 : h - 6;
  return Math.round((t - back * H) / 60000) * 60000;
}

/** Practice names for the sandbox. The simulator acknowledges and resolves as one actor ('sim'); to show what the
 * screen looks like with a team, each of its steps is credited to one of these by the exception's id and the shift. */
export const PRACTICE_TEAM: { id: string; name: string; shift: ShiftId }[] = [
  { id: 'practice:asha', name: 'Asha (practice)', shift: 'morning' },
  { id: 'practice:dev', name: 'Dev (practice)', shift: 'morning' },
  { id: 'practice:meera', name: 'Meera (practice)', shift: 'afternoon' },
  { id: 'practice:kabir', name: 'Kabir (practice)', shift: 'afternoon' },
  { id: 'practice:nisha', name: 'Nisha (practice)', shift: 'night' },
  { id: 'practice:arjun', name: 'Arjun (practice)', shift: 'night' },
];
export const isPractice = (id?: string) => !!id && id.startsWith('practice:');
export const practiceName = (id?: string) => PRACTICE_TEAM.find((p) => p.id === id)?.name;
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
function practiceFor(excId: string, shift: ShiftId): string {
  const on = PRACTICE_TEAM.filter((p) => p.shift === shift);
  return on[hash(excId) % on.length].id;
}
/** Who a step counts against: a person, a practice name for a simulator step in the sandbox, or nobody. */
export function creditTo(excId: string, who: string | undefined, at: number, practice: boolean): string | undefined {
  if (!who || who === 'system') return undefined;
  if (who === 'sim') return practice ? practiceFor(excId, shiftOf(at)) : undefined;
  return who;
}

