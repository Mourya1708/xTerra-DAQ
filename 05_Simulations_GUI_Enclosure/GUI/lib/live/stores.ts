/**
 * Non-React live stores for medium/high-rate streams. Each store keeps a
 * bounded history and a monotonically increasing `version` so views can
 * poll cheaply (at their own refresh rate) instead of re-rendering on every
 * incoming batch.
 */
import type { AuxAnnotation, AuxEdgeBatch, CanFrame, EthernetPacket, SensorHealth } from "@/types/daq";
import { CAN_HISTORY_FRAMES, ETH_HISTORY_PACKETS, HW } from "@/lib/config/hardware";
import { BoundedQueue, Float32Ring } from "@/lib/buffers/ring-buffer";
import { classifyResistance, temperatureFromResistance, type BetaParams } from "@/lib/thermal/thermistor";

/* ------------------------------------------------------------------ */
/* Thermal                                                             */
/* ------------------------------------------------------------------ */

const THERMAL_RING = 1 << 14; // 163 s at 100 Hz

class ThermalStore {
  readonly n = HW.thermal.channels;
  readonly time = new Float32Ring(THERMAL_RING); // seconds since origin
  readonly temps: Float32Ring[] = Array.from({ length: HW.thermal.channels }, () => new Float32Ring(THERMAL_RING));
  readonly latestR = new Float64Array(HW.thermal.channels).fill(Number.NaN);
  readonly latestT = new Float64Array(HW.thermal.channels).fill(Number.NaN);
  readonly sessionMin = new Float64Array(HW.thermal.channels).fill(Infinity);
  readonly sessionMax = new Float64Array(HW.thermal.channels).fill(-Infinity);
  readonly electrical: ("ok" | "open" | "short")[] = new Array(HW.thermal.channels).fill("ok");
  originUs: number | null = null;
  version = 0;
  lastWallMs = 0;
  /** Calibration parameters used for conversion (kept in sync with the calibration store). */
  params: BetaParams[] = [];

  setParams(p: BetaParams[]): void {
    this.params = p;
  }

  reset(): void {
    this.originUs = null;
    this.time.reset(0);
    this.temps.forEach((r) => r.reset(0));
    this.sessionMin.fill(Infinity);
    this.sessionMax.fill(-Infinity);
    this.version++;
  }

  ingest(scans: { timeUs: number; resistanceOhm: Float32Array }[]): void {
    if (!scans.length) return;
    if (this.originUs === null) this.originUs = scans[0].timeUs;
    const tArr = new Float32Array(scans.length);
    const perCh: Float32Array[] = this.temps.map(() => new Float32Array(scans.length));
    scans.forEach((s, k) => {
      tArr[k] = (s.timeUs - (this.originUs ?? 0)) / 1e6;
      for (let c = 0; c < this.n; c++) {
        const r = s.resistanceOhm[c];
        const cls = classifyResistance(r);
        this.electrical[c] = cls;
        this.latestR[c] = r;
        const p = this.params[c];
        const t = cls === "ok" && p ? temperatureFromResistance(r, p) : Number.NaN;
        perCh[c][k] = t;
        this.latestT[c] = t;
        if (Number.isFinite(t)) {
          if (t < this.sessionMin[c]) this.sessionMin[c] = t;
          if (t > this.sessionMax[c]) this.sessionMax[c] = t;
        }
      }
    });
    this.time.push(tArr);
    perCh.forEach((arr, c) => this.temps[c].push(arr));
    this.version++;
    this.lastWallMs = Date.now();
  }

  /** Rate of rise (°C/s) for channel c over the last `windowS` seconds. */
  rateOfRise(c: number, windowS = 2): number {
    const end = this.time.endIndex;
    const back = Math.round(windowS * HW.thermal.rateHz);
    if (end - back < this.time.startIndex + 1) return Number.NaN;
    const t1 = this.time.at(end - 1);
    const t0 = this.time.at(end - 1 - back);
    const y1 = avgAround(this.temps[c], end - 1, 10);
    const y0 = avgAround(this.temps[c], end - 1 - back, 10);
    return (y1 - y0) / (t1 - t0);
  }

  health(c: number, warningC: number, criticalC: number, calibrated: boolean): SensorHealth {
    const e = this.electrical[c];
    if (e !== "ok") return e;
    const t = this.latestT[c];
    if (t >= criticalC) return "critical";
    if (t >= warningC) return "warning";
    if (!calibrated) return "uncalibrated";
    return "ok";
  }
}

function avgAround(r: Float32Ring, idx: number, n: number): number {
  let s = 0;
  let k = 0;
  for (let i = idx - n + 1; i <= idx; i++) {
    const v = r.at(i);
    if (Number.isFinite(v)) {
      s += v;
      k++;
    }
  }
  return k ? s / k : Number.NaN;
}

/* ------------------------------------------------------------------ */
/* CAN                                                                 */
/* ------------------------------------------------------------------ */

export interface CanIdStats {
  key: string;
  bus: 1 | 2;
  id: number;
  extended: boolean;
  fd: boolean;
  count: number;
  lastUs: number;
  periodAvgUs: number;
  periodMinUs: number;
  periodMaxUs: number;
  lastLength: number;
}

class CanStore {
  frames = new BoundedQueue<CanFrame>(CAN_HISTORY_FRAMES * 2);
  idStats = new Map<string, CanIdStats>();
  version = 0;
  captureEnabled = true; // UI "pause" of the frame list (acquisition continues)
  lastWallMs = 0;

  ingest(list: CanFrame[]): void {
    for (const f of list) {
      const key = `${f.bus}:${f.extended ? "x" : "s"}:${f.id}`;
      let s = this.idStats.get(key);
      if (!s) {
        s = { key, bus: f.bus, id: f.id, extended: f.extended, fd: f.fd, count: 0, lastUs: f.timeUs, periodAvgUs: 0, periodMinUs: Infinity, periodMaxUs: 0, lastLength: f.data.length };
        this.idStats.set(key, s);
      } else {
        const d = f.timeUs - s.lastUs;
        if (d > 0) {
          s.periodAvgUs = s.periodAvgUs ? s.periodAvgUs * 0.95 + d * 0.05 : d;
          s.periodMinUs = Math.min(s.periodMinUs, d);
          s.periodMaxUs = Math.max(s.periodMaxUs, d);
        }
        s.lastUs = f.timeUs;
      }
      s.count++;
      s.lastLength = f.data.length;
      s.fd = f.fd;
    }
    if (this.captureEnabled) this.frames.pushMany(list);
    this.version++;
    this.lastWallMs = Date.now();
  }

  clear(): void {
    this.frames.clear();
    this.idStats.clear();
    this.version++;
  }
}

/* ------------------------------------------------------------------ */
/* Ethernet                                                            */
/* ------------------------------------------------------------------ */

class EthStore {
  packets = new BoundedQueue<EthernetPacket>(ETH_HISTORY_PACKETS);
  version = 0;
  captureEnabled = true;
  ingest(list: EthernetPacket[]): void {
    if (this.captureEnabled) this.packets.pushMany(list);
    this.version++;
  }
  clear(): void {
    this.packets.clear();
    this.version++;
  }
}

/* ------------------------------------------------------------------ */
/* AUX                                                                 */
/* ------------------------------------------------------------------ */

const EDGE_CAP = 1 << 15;

class AuxChannelEdges {
  t = new Float64Array(EDGE_CAP);
  l = new Uint8Array(EDGE_CAP);
  end = 0;
  push(t: number, l: number): void {
    const k = this.end % EDGE_CAP;
    this.t[k] = t;
    this.l[k] = l;
    this.end++;
  }
  get start(): number {
    return Math.max(0, this.end - EDGE_CAP);
  }
  /** Level at time t and edges in [t0, t1]. */
  window(t0: number, t1: number): { initial: number; times: number[]; levels: number[] } {
    const times: number[] = [];
    const levels: number[] = [];
    let initial = 0;
    for (let i = this.start; i < this.end; i++) {
      const k = i % EDGE_CAP;
      const tt = this.t[k];
      if (tt < t0) initial = this.l[k];
      else if (tt <= t1) {
        times.push(tt);
        levels.push(this.l[k]);
      } else break;
    }
    return { initial, times, levels };
  }
}

class AuxStore {
  channels = Array.from({ length: HW.aux.pins }, () => new AuxChannelEdges());
  annotations = new BoundedQueue<AuxAnnotation>(4000);
  latestUs = 0;
  version = 0;
  ingest(b: AuxEdgeBatch): void {
    for (const e of b.edges) {
      const ch = this.channels[e.aux - 1];
      if (!ch) continue;
      for (let i = 0; i < e.timeUs.length; i++) ch.push(e.timeUs[i], e.level[i]);
    }
    this.annotations.pushMany(b.annotations);
    this.latestUs = Math.max(this.latestUs, b.windowEndUs);
    this.version++;
  }
  clear(): void {
    this.channels = Array.from({ length: HW.aux.pins }, () => new AuxChannelEdges());
    this.annotations.clear();
    this.version++;
  }
}

/* ------------------------------------------------------------------ */
/* Low-rate telemetry history (for trend plots)                        */
/* ------------------------------------------------------------------ */

export const HISTORY_FIELDS = [
  "t",
  "usbMBps",
  "producedMBps",
  "psram",
  "sram",
  "hostQueue",
  "cpu",
  "can1",
  "can2",
  "ethMbps",
  "fanRpm",
  "boardTemp",
  "vAvg",
  "iAvg",
  "pAvg",
  "maxTemp",
] as const;
export type HistoryField = (typeof HISTORY_FIELDS)[number];

const HISTORY_LEN = 1 << 10; // ≈ 4 min at 4 Hz

class HistoryStore {
  rings = Object.fromEntries(HISTORY_FIELDS.map((f) => [f, new Float32Ring(HISTORY_LEN)])) as Record<HistoryField, Float32Ring>;
  version = 0;
  push(sample: Partial<Record<HistoryField, number>>): void {
    for (const f of HISTORY_FIELDS) this.rings[f].push([sample[f] ?? Number.NaN]);
    this.version++;
  }
  series(field: HistoryField, lastN = HISTORY_LEN): Float32Array {
    const r = this.rings[field];
    return r.read(r.endIndex - lastN, r.endIndex).values;
  }
}

export const thermalStore = new ThermalStore();
export const canStore = new CanStore();
export const ethStore = new EthStore();
export const auxStore = new AuxStore();
export const historyStore = new HistoryStore();
