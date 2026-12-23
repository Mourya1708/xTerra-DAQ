import { describe, expect, it } from "vitest";
import { designButterworthLowpass, findMinus3db, responseAt, butterworthPoleQ, sosFilter, validateButterworth } from "@/lib/dsp/butterworth";
import { amplitudeSpectrum, binFrequency } from "@/lib/dsp/fft";
import { computeStats, estimateFrequency } from "@/lib/dsp/stats";
import { findTriggers, EdgeTrigger, captureGeometry } from "@/lib/dsp/trigger";
import { minMaxEnvelope } from "@/lib/dsp/downsample";
import { runFilterDemo } from "@/lib/dsp/filter-demo";

describe("Butterworth design", () => {
  it("pole Qs match published Butterworth tables", () => {
    expect(butterworthPoleQ(2)[0]).toBeCloseTo(0.7071, 4);
    const q4 = butterworthPoleQ(4);
    expect(q4[0]).toBeCloseTo(0.5412, 4);
    expect(q4[1]).toBeCloseTo(1.3066, 4);
    expect(butterworthPoleQ(3)[0]).toBeCloseTo(1.0, 6);
  });
  it("has unity DC gain and -3.01 dB exactly at fc (bilinear pre-warp)", () => {
    for (const order of [1, 2, 3, 4, 6, 8]) {
      const d = designButterworthLowpass(order, 200_000, 2_000_000);
      const dc = responseAt(d, 0);
      expect(Math.hypot(dc.re, dc.im)).toBeCloseTo(1, 9);
      const h = responseAt(d, 200_000);
      expect(20 * Math.log10(Math.hypot(h.re, h.im))).toBeCloseTo(-3.0103, 3);
      expect(Math.abs(findMinus3db(d) - 200_000)).toBeLessThan(1);
    }
  });
  it("2nd-order coefficients match the analytic bilinear formula", () => {
    const fs = 2e6;
    const fc = 200e3;
    const K = Math.tan((Math.PI * fc) / fs);
    const Q = Math.SQRT1_2;
    const norm = 1 / (1 + K / Q + K * K);
    const d = designButterworthLowpass(2, fc, fs);
    expect(d.sections[0].b0).toBeCloseTo(K * K * norm, 12);
    expect(d.sections[0].a1).toBeCloseTo(2 * (K * K - 1) * norm, 12);
    expect(d.sections[0].a2).toBeCloseTo((1 - K / Q + K * K) * norm, 12);
  });
  it("attenuates by about order x 20 dB/decade well above cutoff", () => {
    const d = designButterworthLowpass(4, 20_000, 2_000_000);
    const h = responseAt(d, 200_000);
    expect(20 * Math.log10(Math.hypot(h.re, h.im))).toBeLessThan(-75);
  });
  it("refuses cutoffs too close to Nyquist (inadequate sampling)", () => {
    expect(validateButterworth(4, 500_000, 200_000)).toMatch(/Nyquist/);
    expect(validateButterworth(4, 500_000, 2_000_000)).toBeNull();
  });
  it("filtering removes a tone above cutoff and keeps one below", () => {
    const fs = 2e6;
    const n = 1 << 15;
    const x = new Float64Array(n);
    for (let i = 0; i < n; i++) x[i] = Math.sin((2 * Math.PI * 20e3 * i) / fs) + Math.sin((2 * Math.PI * 650e3 * i) / fs);
    const y = sosFilter(designButterworthLowpass(4, 200e3, fs), x);
    const s = amplitudeSpectrum(y.subarray(4096), fs);
    const k20 = Math.round(20e3 / s.binWidthHz);
    const k650 = Math.round(650e3 / s.binWidthHz);
    expect(Math.max(...s.amplitude.subarray(k20 - 2, k20 + 3))).toBeGreaterThan(0.95);
    expect(Math.max(...s.amplitude.subarray(k650 - 2, k650 + 3))).toBeLessThan(0.02);
  });
  it("filter demo reports HF noise reduction for a 2 MSPS window", () => {
    const fs = 2e6;
    const n = 1 << 15;
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = 50 + 3 * Math.sin((2 * Math.PI * 20e3 * i) / fs) + 0.5 * Math.sin((2 * Math.PI * 650e3 * i) / fs);
    const r = runFilterDemo({ signal: x, sampleRateHz: fs, cutoffHz: 200e3, order: 4, zeroPhase: false, enabled: true });
    expect(r.ok).toBe(true);
    expect(r.metrics.hfReductionDb).toBeGreaterThan(20);
    expect(Math.abs(r.metrics.minus3dbHz - 200e3)).toBeLessThan(1);
    const bad = runFilterDemo({ signal: x, sampleRateHz: 200_000, cutoffHz: 500e3, order: 4, zeroPhase: false, enabled: true });
    expect(bad.ok).toBe(false);
  });
});

describe("FFT", () => {
  it("frequency axis: bin k = k * fs / N", () => {
    expect(binFrequency(1, 1024, 2_000_000)).toBeCloseTo(1953.125, 9);
    const s = amplitudeSpectrum(new Float32Array(4096), 200_000);
    expect(s.freqHz[s.freqHz.length - 1]).toBeCloseTo(100_000, 9);
    expect(s.binWidthHz).toBeCloseTo(200_000 / 4096, 9);
  });
  it("amplitude scaling recovers sinusoid peak amplitude", () => {
    const fs = 200_000;
    const n = 8192;
    const f = (100 * fs) / n;
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = 3 + 2.5 * Math.sin((2 * Math.PI * f * i) / fs);
    const s = amplitudeSpectrum(x, fs);
    expect(s.amplitude[100]).toBeCloseTo(2.5, 2);
    expect(s.amplitude[0]).toBeCloseTo(3, 3);
  });
});

describe("signal statistics", () => {
  it("computes min/max/mean/rms/pp/std", () => {
    const s = computeStats([1, -1, 1, -1]);
    expect(s.mean).toBe(0);
    expect(s.rms).toBe(1);
    expect(s.peakToPeak).toBe(2);
    expect(s.std).toBe(1);
    expect(s.min).toBe(-1);
  });
  it("sine RMS = A/sqrt2 and frequency estimate", () => {
    const fs = 200_000;
    const x = Float64Array.from({ length: 20_000 }, (_, i) => 10 * Math.sin((2 * Math.PI * 1000 * i) / fs));
    expect(computeStats(x).rms).toBeCloseTo(10 / Math.SQRT2, 3);
    expect(estimateFrequency(x, fs)).toBeCloseTo(1000, 0);
  });
  it("frequency is NaN for non-periodic data", () => {
    expect(estimateFrequency([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 1000)).toBeNaN();
  });
});

describe("trigger", () => {
  it("detects edges at threshold with hysteresis", () => {
    const x = [50, 60, 99, 101, 120, 98, 102, 80, 110];
    expect(findTriggers(x, 100, "rising", 5)).toEqual([3, 8]);
    expect(findTriggers(x, 100, "falling", 5)).toEqual([5]);
  });
  it("keeps state across incremental blocks", () => {
    const t = new EdgeTrigger(100, "rising", 0);
    expect(t.scan([10, 20, 30])).toBe(-1);
    expect(t.scan([150])).toBe(0);
  });
  it("capture geometry honours pre-trigger fraction", () => {
    expect(captureGeometry(50, 0.2, 200_000)).toEqual({ total: 10_000, pre: 2_000, post: 8_000 });
  });
});

describe("min/max envelope", () => {
  it("preserves a single-sample spike", () => {
    const x = new Float32Array(100_000);
    x[54_321] = 150;
    const env = minMaxEnvelope([x], 0, 1, 500);
    expect(Math.max(...env.ys[0])).toBe(150);
    expect(env.x.length).toBe(1000);
  });
});
