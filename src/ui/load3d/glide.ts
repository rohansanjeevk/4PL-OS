/** How much of what is left of a turn the view takes in a frame that lasted `ms`: a tenth for each sixtieth of a second, however
 *  fast this machine draws. Counted in frames instead, a slow one glided for eight seconds (#1606). */
export const glideShare = (ms: number) => 1 - Math.pow(0.9, Math.max(1, ms) / (1000 / 60));
