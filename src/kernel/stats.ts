// The ranges put around a share and around a median: plain arithmetic, no measure. metrics.ts passes both on, so a screen
// reads them from there with the measures. The kernel and the engines it loads at the start import them from here,
// because metrics.ts is large and the first screen does not need it (#1392). What a figure means, and `change()`,
// stay in metrics.ts.
/** Wilson score interval for a share: behaves sensibly at 0%, 100% and small counts. */
export function wilson(k: number, n: number): [number, number] {
  if (!n) return [NaN, NaN];
  const z = 1.96,
    p = k / n,
    d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n),
    w = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - w) / d), Math.min(1, (c + w) / d)];
}
/** Range for a median from the order statistics around it (distribution-free). */
export function medianRange(s: number[]): [number, number] | null {
  const n = s.length;
  if (n < 6) return null;
  const h = 0.98 * Math.sqrt(n);
  return [s[Math.max(0, Math.floor(n / 2 - h))], s[Math.min(n - 1, Math.ceil(n / 2 + h))]];
}
