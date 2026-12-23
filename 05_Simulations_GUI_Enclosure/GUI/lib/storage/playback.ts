/**
 * Playback data assembly. Playback reads ONLY recorded data from IndexedDB —
 * it never generates samples.
 */
import type { CanFrame, DaqEvent, RecordingChunk, RecordingSession } from "@/types/daq";
import { HW } from "@/lib/config/hardware";
import { getChunks } from "./recording-db";

export interface PlaybackData {
  session: RecordingSession;
  waveformRateHz: number;
  /** Seconds since session start for sample k = k / rate. */
  voltage: Float32Array;
  current: Float32Array;
  power: Float32Array;
  thermalRateHz: number;
  temps: Float32Array; // [scan * 25 + ch]
  thermalScans: number;
  events: (DaqEvent & { tRelS: number })[];
  canFrames: CanFrame[];
}

export function assemblePlayback(session: RecordingSession, chunks: RecordingChunk[]): PlaybackData {
  let nWave = 0;
  let nTemps = 0;
  let scans = 0;
  for (const c of chunks) {
    nWave += c.voltage?.length ?? 0;
    nTemps += c.temps?.length ?? 0;
    scans += c.thermalScans;
  }
  const voltage = new Float32Array(nWave);
  const current = new Float32Array(nWave);
  const power = new Float32Array(nWave);
  const temps = new Float32Array(nTemps);
  let o = 0;
  let ot = 0;
  const events: (DaqEvent & { tRelS: number })[] = [];
  const canFrames: CanFrame[] = [];
  for (const c of chunks) {
    if (c.voltage && c.current) {
      voltage.set(c.voltage, o);
      current.set(c.current, o);
      for (let k = 0; k < c.voltage.length; k++) power[o + k] = c.voltage[k] * c.current[k];
      o += c.voltage.length;
    }
    if (c.temps) {
      temps.set(c.temps, ot);
      ot += c.temps.length;
    }
    for (const e of c.events) events.push({ ...e, tRelS: (e.timeUs - session.startTimeUs) / 1e6 });
    canFrames.push(...c.canFrames);
  }
  return { session, waveformRateHz: session.waveformRateHz, voltage, current, power, thermalRateHz: session.thermalRateHz, temps, thermalScans: scans, events, canFrames };
}

export async function loadPlayback(session: RecordingSession): Promise<PlaybackData> {
  const chunks = await getChunks(session.id);
  return assemblePlayback(session, chunks);
}

/** CSV export of a playback range (decimated to at most maxRows rows). */
export function playbackToCsv(d: PlaybackData, fromS = 0, toS = Infinity, maxRows = 200_000): string {
  const rows: string[] = ["time_s,voltage_V,current_A,power_W"];
  const i0 = Math.max(0, Math.floor(fromS * d.waveformRateHz));
  const i1 = Math.min(d.voltage.length, Math.ceil(toS * d.waveformRateHz));
  const step = Math.max(1, Math.ceil((i1 - i0) / maxRows));
  for (let k = i0; k < i1; k += step) {
    rows.push(`${(k / d.waveformRateHz).toFixed(6)},${d.voltage[k].toFixed(4)},${d.current[k].toFixed(4)},${d.power[k].toFixed(3)}`);
  }
  if (d.thermalScans > 0) {
    rows.push("");
    rows.push(["time_s", ...Array.from({ length: HW.thermal.channels }, (_, c) => `T${String(c + 1).padStart(2, "0")}_C`)].join(","));
    for (let s = 0; s < d.thermalScans; s++) {
      const t = s / d.thermalRateHz;
      if (t < fromS || t > toS) continue;
      const vals = Array.from(d.temps.subarray(s * HW.thermal.channels, (s + 1) * HW.thermal.channels), (v) => (Number.isFinite(v) ? v.toFixed(2) : "NaN"));
      rows.push([t.toFixed(2), ...vals].join(","));
    }
  }
  if (d.events.length) {
    rows.push("");
    rows.push("event_time_s,severity,code,message");
    for (const e of d.events) rows.push(`${e.tRelS.toFixed(4)},${e.severity},${e.code},"${e.message.replace(/"/g, '""')}"`);
  }
  return rows.join("\n");
}
