/**
 * Digital Butterworth low-pass filter design (IIR, second-order sections).
 *
 * Method: analog Butterworth prototype → bilinear transform with frequency
 * pre-warping at the cutoff, so the digital −3 dB point is exactly at fc.
 * Each conjugate pole pair becomes one biquad (equivalent to the RBJ
 * low-pass section with the Butterworth pole Q); odd orders add one
 * first-order section. Properties: maximally flat pass-band, monotonic
 * response, −20·N dB/decade roll-off, non-linear phase (use zero-phase
 * forward–backward filtering for offline comparison).
 */

export interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number; // a0 normalised to 1
  a2: number;
}

export interface ButterworthDesign {
  order: number;
  cutoffHz: number;
  sampleRateHz: number;
  sections: Biquad[];
  poleQ: number[];
}

export const MAX_ORDER = 8;

export function validateButterworth(order: number, cutoffHz: number, sampleRateHz: number): string | null {
  if (!Number.isInteger(order) || order < 1 || order > MAX_ORDER) return `Order must be an integer from 1 to ${MAX_ORDER}.`;
  if (!(sampleRateHz > 0)) return "Sample rate must be positive.";
  if (!(cutoffHz > 0)) return "Cutoff must be positive.";
  if (cutoffHz >= 0.45 * sampleRateHz) {
    return `Cutoff ${(cutoffHz / 1e3).toFixed(1)} kHz is too close to Nyquist (${(sampleRateHz / 2e3).toFixed(1)} kHz) for fs = ${(sampleRateHz / 1e3).toFixed(0)} kSPS. The signal is inadequately sampled for this filter.`;
  }
  return null;
}

/** Q factors of the analog Butterworth pole pairs for order N. */
export function butterworthPoleQ(order: number): number[] {
  const qs: number[] = [];
  for (let k = 1; k <= order; k++) {
    const angle = (Math.PI * (2 * k + order - 1)) / (2 * order); // pole angle in s-plane (π/2..3π/2)
    const im = Math.sin(angle);
    if (im > 1e-12) {
      // angle from negative real axis
      const fromNegReal = Math.PI - angle;
      qs.push(1 / (2 * Math.cos(fromNegReal)));
    }
  }
  return qs.sort((a, b) => a - b);
}

export function designButterworthLowpass(order: number, cutoffHz: number, sampleRateHz: number): ButterworthDesign {
  const err = validateButterworth(order, cutoffHz, sampleRateHz);
  if (err) throw new Error(err);
  const K = Math.tan((Math.PI * cutoffHz) / sampleRateHz); // pre-warped analog cutoff (normalised)
  const sections: Biquad[] = [];
  const poleQ = butterworthPoleQ(order);
  for (const Q of poleQ) {
    const K2 = K * K;
    const norm = 1 / (1 + K / Q + K2);
    sections.push({
      b0: K2 * norm,
      b1: 2 * K2 * norm,
      b2: K2 * norm,
      a1: 2 * (K2 - 1) * norm,
      a2: (1 - K / Q + K2) * norm,
    });
  }
  if (order % 2 === 1) {
    const norm = 1 / (1 + K);
    sections.push({ b0: K * norm, b1: K * norm, b2: 0, a1: (K - 1) * norm, a2: 0 });
  }
  return { order, cutoffHz, sampleRateHz, sections, poleQ };
}

/** Complex frequency response at frequency f (Hz). */
export function responseAt(design: ButterworthDesign, f: number): { re: number; im: number } {
  const w = (2 * Math.PI * f) / design.sampleRateHz;
  const c1 = Math.cos(w);
  const s1 = -Math.sin(w);
  const c2 = Math.cos(2 * w);
  const s2 = -Math.sin(2 * w);
  let hr = 1;
  let hi = 0;
  for (const q of design.sections) {
    const nr = q.b0 + q.b1 * c1 + q.b2 * c2;
    const ni = q.b1 * s1 + q.b2 * s2;
    const dr = 1 + q.a1 * c1 + q.a2 * c2;
    const di = q.a1 * s1 + q.a2 * s2;
    const den = dr * dr + di * di;
    const sr = (nr * dr + ni * di) / den;
    const si = (ni * dr - nr * di) / den;
    const tr = hr * sr - hi * si;
    hi = hr * si + hi * sr;
    hr = tr;
  }
  return { re: hr, im: hi };
}

export interface FrequencyResponse {
  freqHz: Float64Array;
  magnitudeDb: Float64Array;
  phaseDeg: Float64Array; // unwrapped
  minus3dbHz: number;
}

export function frequencyResponse(design: ButterworthDesign, points = 512, fMin = 1_000): FrequencyResponse {
  const fMax = design.sampleRateHz / 2 * 0.999;
  const freqHz = new Float64Array(points);
  const magnitudeDb = new Float64Array(points);
  const phaseDeg = new Float64Array(points);
  const lMin = Math.log10(fMin);
  const lMax = Math.log10(fMax);
  let prev = 0;
  let offset = 0;
  for (let i = 0; i < points; i++) {
    const f = 10 ** (lMin + ((lMax - lMin) * i) / (points - 1));
    const h = responseAt(design, f);
    freqHz[i] = f;
    magnitudeDb[i] = 10 * Math.log10(Math.max(h.re * h.re + h.im * h.im, 1e-30));
    let ph = Math.atan2(h.im, h.re);
    if (i > 0) {
      while (ph + offset - prev > Math.PI) offset -= 2 * Math.PI;
      while (ph + offset - prev < -Math.PI) offset += 2 * Math.PI;
    }
    ph += offset;
    prev = ph;
    phaseDeg[i] = (ph * 180) / Math.PI;
  }
  return { freqHz, magnitudeDb, phaseDeg, minus3dbHz: findMinus3db(design) };
}

/** Numerically locate the −3.0103 dB frequency (bisection on monotonic |H|). */
export function findMinus3db(design: ButterworthDesign): number {
  const target = 1 / Math.SQRT2;
  let lo = 1;
  let hi = design.sampleRateHz / 2 - 1;
  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (lo + hi);
    const h = responseAt(design, mid);
    if (Math.hypot(h.re, h.im) > target) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

function sectionDcGain(q: Biquad): number {
  return (q.b0 + q.b1 + q.b2) / (1 + q.a1 + q.a2);
}

/**
 * Causal filtering, direct-form II transposed, with the filter state
 * initialised to steady state for the first input sample (avoids a start-up
 * step transient).
 */
export function sosFilter(design: ButterworthDesign, x: ArrayLike<number>): Float64Array {
  const y = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i];
  for (const q of design.sections) {
    const u = y.length ? y[0] : 0;
    const g = sectionDcGain(q);
    let z2 = q.b2 * u - q.a2 * g * u;
    let z1 = q.b1 * u - q.a1 * g * u + z2;
    for (let i = 0; i < y.length; i++) {
      const xi = y[i];
      const yi = q.b0 * xi + z1;
      z1 = q.b1 * xi - q.a1 * yi + z2;
      z2 = q.b2 * xi - q.a2 * yi;
      y[i] = yi;
    }
  }
  return y;
}

/** Zero-phase forward–backward filtering (magnitude response squared). */
export function filtfilt(design: ButterworthDesign, x: ArrayLike<number>): Float64Array {
  const fwd = sosFilter(design, x);
  fwd.reverse();
  const back = sosFilter(design, fwd);
  back.reverse();
  return back;
}
