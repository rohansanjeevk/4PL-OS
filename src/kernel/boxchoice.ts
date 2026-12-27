// The container types a load can go in, and a lane's sea leg: what the kernel needs to record the choice (#180).
// What each option costs, and the cheapest that fits, is in boxcost.ts, which only the load screen needs (#1392).
import { laneLegTemplates } from './lanes';

export type BoxType = '20GP' | '40GP' | '40HC' | 'LCL';
export const BOX_TYPES: BoxType[] = ['20GP', '40GP', '40HC', 'LCL'];
export const BOX_LABEL: Record<BoxType, string> = { '20GP': '20 ft', '40GP': '40 ft', '40HC': '40 ft high cube', LCL: 'LCL (shared container)' };
/** LCL is charged on at least this many revenue tonnes. */
export const LCL_MIN_WM = 1;
/** Revenue tonnes for LCL: the larger of cubic metres and tonnes, at least the minimum. */
export const revenueTonnes = (kg: number, cbm: number) => Math.max(LCL_MIN_WM, cbm, kg / 1000);

/** The ocean leg of a lane, the first one if there are several. */
export function oceanLeg(laneId: string): { from: string; to: string } | null {
  const l = laneLegTemplates(laneId).find((x) => x.mode === 'ocean');
  return l ? { from: l.from, to: l.to } : null;
}
