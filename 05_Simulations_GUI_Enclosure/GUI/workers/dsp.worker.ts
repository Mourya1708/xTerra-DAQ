/// <reference lib="webworker" />
/**
 * DSP worker: FFT and filter demonstrations run off the main thread so
 * waveform rendering stays smooth.
 */
import { amplitudeSpectrum, type WindowKind } from "@/lib/dsp/fft";
import { compactSpectrum, runFilterDemo, type FilterDemoInput } from "@/lib/dsp/filter-demo";

export type DspRequest =
  | { id: number; type: "spectrum"; signal: Float32Array; sampleRateHz: number; window: WindowKind; maxPoints: number }
  | { id: number; type: "filterDemo"; input: FilterDemoInput };

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (ev: MessageEvent<DspRequest>) => {
  const msg = ev.data;
  try {
    if (msg.type === "spectrum") {
      const s = amplitudeSpectrum(msg.signal, msg.sampleRateHz, { window: msg.window, maxN: 1 << 17 });
      const c = compactSpectrum(s, msg.maxPoints);
      ctx.postMessage({ id: msg.id, ok: true, result: c }, [c.freqHz.buffer, c.amplitude.buffer]);
    } else if (msg.type === "filterDemo") {
      const r = runFilterDemo(msg.input);
      ctx.postMessage({ id: msg.id, ok: true, result: r });
    }
  } catch (e) {
    ctx.postMessage({ id: msg.id, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
};
