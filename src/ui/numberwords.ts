/** Whole rupees, with the minus sign before the currency symbol. */
export function wholeInr(value: number): string {
  const rounded = Math.round(value);
  return `${rounded < 0 ? '−' : ''}₹${Math.abs(rounded).toLocaleString('en-IN')}`;
}

/** The ops-room short form keeps its existing lakh threshold and precision. */
export function compactInr(value: number): string {
  return Math.abs(value) >= 1e5 ? `${value < 0 ? '−' : ''}₹${(Math.abs(value) / 1e5).toFixed(1)} lakh` : wholeInr(value);
}

export const legCount = (n: number) => `${n} ${n === 1 ? 'leg' : 'legs'}`;

/** Compare displayed amounts so a value rounded to zero is not described as nonzero. */
export function scaleStart(start: string, zero: string): string {
  return start.replace(/^[−-]/, '') === zero ? `The scale starts at ${zero}.` : `The scale starts at ${start}, rather than zero, so the differences can be seen.`;
}
