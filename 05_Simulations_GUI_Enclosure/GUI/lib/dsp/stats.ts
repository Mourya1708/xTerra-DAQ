/** Descriptive statistics over a numeric array (NaN values are skipped). */
export interface SignalStats {
  count: number;
  min: number;
  max: number;
  mean: number;
  rms: number;
  peakToPeak: number;
  std: number;
}

export function computeStats(x: ArrayLike<number>, from = 0, to = x.length): SignalStats {
  let n = 0;
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let sumSq = 0;
  for (let i = from; i < to; i++) {
    const v = x[i];
    if (Number.isNaN(v)) continue;
    n++;
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
    sumSq += v * v;
  }
  if (n === 0) return { count: 0, min: NaN, max: NaN, mean: NaN, rms: NaN, peakToPeak: NaN, std: NaN };
  const mean = sum / n;
  const variance = Math.max(0, sumSq / n - mean * mean);
  return { count: n, min, max, mean, rms: Math.sqrt(sumSq / n), peakToPeak: max - min, std: Math.sqrt(variance) };
}

/**
 * Estimates the fundamental frequency of a signal by counting mean-crossings
 * with hysteresis. Returns NaN when fewer than two full periods are present
 * (frequency is then not meaningful).
 */
export function estimateFrequency(x: ArrayLike<number>, sampleRateHz: number, from = 0, to = x.length): number {
  const s = computeStats(x, from, to);
  if (s.count < 8 || !(s.peakToPeak > 0)) return NaN;
  const hyst = s.peakToPeak * 0.1;
  const hi = s.mean + hyst;
  const lo = s.mean - hyst;
  let state: 0 | 1 | -1 = 0;
  let firstRise = -1;
  let lastRise = -1;
  let rises = 0;
  for (let i = from; i < to; i++) {
    const v = x[i];
    if (state !== 1 && v > hi) {
      if (state === -1) {
        rises++;
        if (firstRise < 0) firstRise = i;
        lastRise = i;
      }
      state = 1;
    } else if (state !== -1 && v < lo) {
      state = -1;
    }
  }
  if (rises < 3 || lastRise <= firstRise) return NaN;
  return ((rises - 1) * sampleRateHz) / (lastRise - firstRise);
}
