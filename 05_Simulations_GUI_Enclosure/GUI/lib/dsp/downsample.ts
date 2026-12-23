/**
 * Min/max envelope decimation for plotting.
 *
 * For each pixel bucket the minimum and maximum are emitted (in time
 * order) so that narrow transients survive decimation — unlike naive
 * stride sampling, which aliases and hides spikes.
 */
export interface EnvelopeResult {
  x: Float64Array;
  ys: Float64Array[];
  /** Raw samples represented by one output point pair. */
  samplesPerBucket: number;
}

/**
 * @param series  arrays covering the same samples (index-aligned)
 * @param x0      time of sample 0
 * @param dt      sample period
 * @param buckets target number of buckets (≈ plot width in px)
 */
export function minMaxEnvelope(series: ArrayLike<number>[], x0: number, dt: number, buckets: number): EnvelopeResult {
  const n = series.length ? series[0].length : 0;
  if (n === 0) return { x: new Float64Array(0), ys: series.map(() => new Float64Array(0)), samplesPerBucket: 1 };
  if (n <= buckets * 2) {
    const x = new Float64Array(n);
    for (let i = 0; i < n; i++) x[i] = x0 + i * dt;
    return { x, ys: series.map((s) => Float64Array.from(s as ArrayLike<number>)), samplesPerBucket: 1 };
  }
  const per = n / buckets;
  const x = new Float64Array(buckets * 2);
  const ys = series.map(() => new Float64Array(buckets * 2));
  for (let b = 0; b < buckets; b++) {
    const s = Math.floor(b * per);
    const e = Math.min(n, Math.floor((b + 1) * per));
    x[2 * b] = x0 + s * dt;
    x[2 * b + 1] = x0 + (e - 1) * dt;
    for (let c = 0; c < series.length; c++) {
      const arr = series[c];
      let mn = Infinity;
      let mx = -Infinity;
      let iMn = s;
      let iMx = s;
      for (let i = s; i < e; i++) {
        const v = arr[i];
        if (v < mn) {
          mn = v;
          iMn = i;
        }
        if (v > mx) {
          mx = v;
          iMx = i;
        }
      }
      // preserve temporal order of the extremes; all-NaN bucket → gap
      if (mn === Infinity) {
        ys[c][2 * b] = Number.NaN;
        ys[c][2 * b + 1] = Number.NaN;
      } else if (iMn <= iMx) {
        ys[c][2 * b] = mn;
        ys[c][2 * b + 1] = mx;
      } else {
        ys[c][2 * b] = mx;
        ys[c][2 * b + 1] = mn;
      }
    }
  }
  return { x, ys, samplesPerBucket: per };
}
