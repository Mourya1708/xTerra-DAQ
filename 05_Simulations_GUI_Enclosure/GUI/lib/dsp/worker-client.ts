"use client";
/**
 * Promise-based client for the DSP Web Worker, with a synchronous
 * main-thread fallback when workers are unavailable.
 */
import { amplitudeSpectrum, type WindowKind } from "./fft";
import { compactSpectrum, runFilterDemo, type CompactSpectrum, type FilterDemoInput, type FilterDemoResult } from "./filter-demo";

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function getWorker(): Worker | null {
  if (typeof window === "undefined" || typeof Worker === "undefined") return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL("../../workers/dsp.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (ev: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const p = pending.get(ev.data.id);
      if (!p) return;
      pending.delete(ev.data.id);
      if (ev.data.ok) p.resolve(ev.data.result);
      else p.reject(new Error(ev.data.error));
    };
    worker.onerror = (e) => {
      console.error("DSP worker error", e);
    };
  } catch {
    worker = null;
  }
  return worker;
}

function call<T>(msg: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> {
  const w = getWorker();
  if (!w) return Promise.reject(new Error("no-worker"));
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    w.postMessage({ ...msg, id }, transfer);
  });
}

export async function computeSpectrum(signal: Float32Array, sampleRateHz: number, window: WindowKind = "hann", maxPoints = 2048): Promise<CompactSpectrum> {
  try {
    const copy = signal.slice();
    return await call<CompactSpectrum>({ type: "spectrum", signal: copy, sampleRateHz, window, maxPoints }, [copy.buffer]);
  } catch {
    return compactSpectrum(amplitudeSpectrum(signal, sampleRateHz, { window }), maxPoints);
  }
}

export async function computeFilterDemo(input: FilterDemoInput): Promise<FilterDemoResult> {
  try {
    return await call<FilterDemoResult>({ type: "filterDemo", input });
  } catch {
    return runFilterDemo(input);
  }
}
