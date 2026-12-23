/**
 * Radix-2 FFT and single-sided amplitude spectrum.
 *
 * Scaling: the returned amplitude is the PEAK amplitude of each sinusoidal
 * component in the input's units (window coherent gain corrected). A pure
 * tone A·sin(2πft) on a bin centre yields ≈A at bin f. DC is reported as the
 * mean value.
 */

export function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

export function largestPow2AtMost(n: number): number {
  if (n < 1) return 0;
  let p = 1;
  while (p * 2 <= n) p <<= 1;
  return p;
}

/** In-place iterative radix-2 complex FFT. `re`/`im` length must be a power of two. */
export function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  if (n !== im.length || (n & (n - 1)) !== 0) throw new Error("FFT length must be a power of two");
  // Bit reversal
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wRe = Math.cos(ang);
    const wIm = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cRe = 1;
      let cIm = 0;
      for (let k = 0; k < half; k++) {
        const aRe = re[i + k];
        const aIm = im[i + k];
        const bRe = re[i + k + half] * cRe - im[i + k + half] * cIm;
        const bIm = re[i + k + half] * cIm + im[i + k + half] * cRe;
        re[i + k] = aRe + bRe;
        im[i + k] = aIm + bIm;
        re[i + k + half] = aRe - bRe;
        im[i + k + half] = aIm - bIm;
        const nRe = cRe * wRe - cIm * wIm;
        cIm = cRe * wIm + cIm * wRe;
        cRe = nRe;
      }
    }
  }
}

export type WindowKind = "hann" | "rect";

export function makeWindow(n: number, kind: WindowKind): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = kind === "hann" ? 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n) : 1;
  return w;
}

/** Frequency of bin k for an N-point FFT at sample rate fs. */
export function binFrequency(k: number, n: number, sampleRateHz: number): number {
  return (k * sampleRateHz) / n;
}

export interface Spectrum {
  freqHz: Float64Array; // N/2+1 bins, 0..fs/2
  amplitude: Float64Array; // peak amplitude in input units
  binWidthHz: number;
  n: number;
  sampleRateHz: number;
  window: WindowKind;
  /** Equivalent noise bandwidth in bins (1.5 for Hann, 1 for rect). */
  enbwBins: number;
}

/**
 * Single-sided amplitude spectrum of the last power-of-two block of `x`.
 * The mean is removed before windowing when `removeDc` is true.
 */
export function amplitudeSpectrum(
  x: ArrayLike<number>,
  sampleRateHz: number,
  opts: { window?: WindowKind; removeDc?: boolean; maxN?: number } = {},
): Spectrum {
  const kind = opts.window ?? "hann";
  const n = largestPow2AtMost(Math.min(x.length, opts.maxN ?? 1 << 16));
  if (n < 8) {
    return { freqHz: new Float64Array(0), amplitude: new Float64Array(0), binWidthHz: 0, n: 0, sampleRateHz, window: kind, enbwBins: 1 };
  }
  const offset = x.length - n;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += x[offset + i];
  mean /= n;
  const w = makeWindow(n, kind);
  let coherentGain = 0;
  for (let i = 0; i < n; i++) coherentGain += w[i];
  coherentGain /= n;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const sub = opts.removeDc === false ? 0 : mean;
  for (let i = 0; i < n; i++) re[i] = (x[offset + i] - sub) * w[i];
  fftInPlace(re, im);
  const half = n / 2;
  const freqHz = new Float64Array(half + 1);
  const amplitude = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) {
    freqHz[k] = binFrequency(k, n, sampleRateHz);
    const mag = Math.hypot(re[k], im[k]) / (n * coherentGain);
    amplitude[k] = k === 0 || k === half ? mag : 2 * mag;
  }
  if (opts.removeDc !== false) amplitude[0] = Math.abs(mean);
  return { freqHz, amplitude, binWidthHz: sampleRateHz / n, n, sampleRateHz, window: kind, enbwBins: kind === "hann" ? 1.5 : 1 };
}

/** RMS of the content in band [f1, f2] estimated from an amplitude spectrum. */
export function bandRms(spec: Spectrum, f1: number, f2: number): number {
  let p = 0;
  for (let k = 1; k < spec.freqHz.length; k++) {
    const f = spec.freqHz[k];
    if (f < f1 || f > f2) continue;
    // peak amplitude → mean-square per sinusoid is A²/2; divide by ENBW for noise-like content
    p += (spec.amplitude[k] * spec.amplitude[k]) / 2;
  }
  return Math.sqrt(p / spec.enbwBins);
}

export function toDb(amplitude: number, ref = 1): number {
  return 20 * Math.log10(Math.max(amplitude, 1e-12) / ref);
}
