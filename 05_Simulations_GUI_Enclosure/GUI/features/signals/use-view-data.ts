"use client";
import type { WaveChannel } from "@/types/daq";
import { indexOfTime, timeOfIndex, type WaveSource } from "@/lib/live/wave-source";
import type { ViewWindow } from "@/components/charts/waveform-chart";

/** Resolve a view (tail or explicit range) into absolute indices for a source. */
export function resolveView(src: WaveSource, view: ViewWindow): { i0: number; i1: number; t0: number; t1: number } {
  let i0: number;
  let i1: number;
  if (view.range) {
    i0 = indexOfTime(src, view.range[0]);
    i1 = indexOfTime(src, view.range[1]);
  } else {
    i1 = src.endIndex;
    i0 = i1 - Math.round((view.tailS ?? 0.02) * src.rateHz);
  }
  i0 = Math.max(i0, src.startIndex);
  i1 = Math.min(i1, src.endIndex);
  return { i0, i1, t0: timeOfIndex(src, i0), t1: timeOfIndex(src, i1) };
}

export function valueAt(src: WaveSource, ch: WaveChannel, t: number): number {
  const i = indexOfTime(src, t);
  if (i < src.startIndex || i >= src.endIndex) return Number.NaN;
  const a = src.read(ch, i, i + 1);
  return a.length ? a[0] : Number.NaN;
}

export function rangeToCsv(src: WaveSource, i0: number, i1: number, maxRows = 200_000): string {
  const v = src.read("voltage", i0, i1);
  const c = src.read("current", i0, i1);
  const p = src.read("power", i0, i1);
  const step = Math.max(1, Math.ceil(v.length / maxRows));
  const rows = [`# xTerra DAQ export — SIMULATED data, ${src.rateHz} S/s stream (physical acquisition rate 2 MSPS), decimation step ${step}`, "time_s,voltage_V,current_A,power_W"];
  for (let k = 0; k < v.length; k += step) {
    rows.push(`${timeOfIndex(src, i0 + k).toFixed(7)},${v[k].toFixed(4)},${c[k].toFixed(4)},${p[k].toFixed(3)}`);
  }
  return rows.join("\n");
}
