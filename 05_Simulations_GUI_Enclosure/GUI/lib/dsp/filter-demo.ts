/**
 * Filter demonstration pipeline (pure function; runs in a Web Worker).
 * Applies a Butterworth LPF designed for the ACTUAL sample rate of the
 * supplied window, and reports spectra, the exact frequency response and
 * noise metrics.
 */
import { amplitudeSpectrum, bandRms, type Spectrum } from "./fft";
import { designButterworthLowpass, filtfilt, frequencyResponse, responseAt, sosFilter, validateButterworth, type FrequencyResponse } from "./butterworth";
import { computeStats } from "./stats";

export interface FilterDemoInput {
  signal: Float32Array;
  sampleRateHz: number;
  cutoffHz: number;
  order: number;
  zeroPhase: boolean;
  enabled: boolean;
}

export interface CompactSpectrum {
  freqHz: Float64Array;
  amplitude: Float64Array;
  binWidthHz: number;
  n: number;
}

export interface FilterDemoResult {
  ok: boolean;
  error?: string;
  sampleRateHz: number;
  filtered: Float32Array;
  rawSpectrum: CompactSpectrum;
  filteredSpectrum: CompactSpectrum;
  response: FrequencyResponse | null;
  sections: { b0: number; b1: number; b2: number; a1: number; a2: number }[];
  metrics: {
    rawRms: number;
    filteredRms: number;
    rawAcRms: number;
    filteredAcRms: number;
    rawHfRms: number;
    filteredHfRms: number;
    hfReductionDb: number;
    minus3dbHz: number;
    attenuationDb: { freqHz: number; db: number }[];
  };
}

/** Reduce a spectrum to ≤ maxPoints using per-bucket maxima (keeps peaks visible). */
export function compactSpectrum(s: Spectrum, maxPoints = 2048): CompactSpectrum {
  const n = s.freqHz.length;
  if (n <= maxPoints) return { freqHz: s.freqHz, amplitude: s.amplitude, binWidthHz: s.binWidthHz, n: s.n };
  const per = Math.ceil(n / maxPoints);
  const m = Math.ceil(n / per);
  const f = new Float64Array(m);
  const a = new Float64Array(m);
  for (let b = 0; b < m; b++) {
    let best = 0;
    let bi = b * per;
    for (let k = b * per; k < Math.min(n, (b + 1) * per); k++) {
      if (s.amplitude[k] > best) {
        best = s.amplitude[k];
        bi = k;
      }
    }
    f[b] = s.freqHz[bi];
    a[b] = best;
  }
  return { freqHz: f, amplitude: a, binWidthHz: s.binWidthHz, n: s.n };
}

export function runFilterDemo(inp: FilterDemoInput): FilterDemoResult {
  const { signal, sampleRateHz: fs, cutoffHz, order } = inp;
  const rawSpec = amplitudeSpectrum(signal, fs, { window: "hann", maxN: 1 << 17 });
  const err = validateButterworth(order, cutoffHz, fs);
  const rawStats = computeStats(signal);
  const empty = {
    ok: false,
    error: err ?? undefined,
    sampleRateHz: fs,
    filtered: signal,
    rawSpectrum: compactSpectrum(rawSpec),
    filteredSpectrum: compactSpectrum(rawSpec),
    response: null,
    sections: [],
    metrics: { rawRms: rawStats.rms, filteredRms: rawStats.rms, rawAcRms: rawStats.std, filteredAcRms: rawStats.std, rawHfRms: NaN, filteredHfRms: NaN, hfReductionDb: 0, minus3dbHz: NaN, attenuationDb: [] },
  };
  if (err) return empty;
  const design = designButterworthLowpass(order, cutoffHz, fs);
  const resp = frequencyResponse(design, 600, 1000);
  if (!inp.enabled) return { ...empty, ok: true, error: undefined, response: resp, sections: design.sections };
  const y64 = inp.zeroPhase ? filtfilt(design, signal) : sosFilter(design, signal);
  const filtered = Float32Array.from(y64);
  // discard the first 2 % of the causal output (filter settling) for statistics
  const skip = inp.zeroPhase ? 0 : Math.floor(filtered.length * 0.02);
  const fStats = computeStats(filtered, skip);
  const rStats = computeStats(signal, skip);
  const filtSpec = amplitudeSpectrum(filtered, fs, { window: "hann", maxN: 1 << 17 });
  const nyq = fs / 2;
  const rawHf = bandRms(rawSpec, cutoffHz, nyq);
  const filtHf = bandRms(filtSpec, cutoffHz, nyq);
  const attenuationDb = [100_000, 300_000, 650_000].filter((f) => f < nyq).map((f) => {
    const h = responseAt(design, f);
    const mag = Math.hypot(h.re, h.im);
    return { freqHz: f, db: 20 * Math.log10(inp.zeroPhase ? mag * mag : mag) };
  });
  return {
    ok: true,
    sampleRateHz: fs,
    filtered,
    rawSpectrum: compactSpectrum(rawSpec),
    filteredSpectrum: compactSpectrum(filtSpec),
    response: resp,
    sections: design.sections,
    metrics: {
      rawRms: rStats.rms,
      filteredRms: fStats.rms,
      rawAcRms: rStats.std,
      filteredAcRms: fStats.std,
      rawHfRms: rawHf,
      filteredHfRms: filtHf,
      hfReductionDb: 20 * Math.log10(Math.max(rawHf, 1e-12) / Math.max(filtHf, 1e-12)),
      minus3dbHz: resp.minus3dbHz,
      attenuationDb,
    },
  };
}
