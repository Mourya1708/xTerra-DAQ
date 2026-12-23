/**
 * Live waveform store — high-frequency data lives HERE, outside React.
 *
 * Bounded Float32 ring buffers for V, I and derived P (= V × I, computed
 * from the same synchronized sample index). Charts pull from this store on
 * their own animation frame; React state never holds sample arrays.
 */
import type { TriggerConfig, WaveChannel, WaveformBatch } from "@/types/daq";
import { RATES, STREAM_BUFFER_SAMPLES } from "@/lib/config/hardware";
import { Float32Ring } from "@/lib/buffers/ring-buffer";
import { EdgeTrigger, captureGeometry } from "@/lib/dsp/trigger";

export interface CaptureRecord {
  id: number;
  triggerIndex: number;
  triggerTimeS: number; // relative to acquisition start
  startIndex: number;
  sampleRateHz: number;
  preSamples: number;
  voltage: Float32Array;
  current: Float32Array;
  power: Float32Array;
  config: TriggerConfig;
  wallIso: string;
}

export interface WaveSnapshot {
  startIndex: number;
  voltage: Float32Array;
  current: Float32Array;
  power: Float32Array;
}

export type TriggerArmState = "disarmed" | "armed" | "collecting" | "triggered";

type Listener = () => void;

class WaveformStore {
  readonly rateHz = RATES.simStreamHz;
  readonly v = new Float32Ring(STREAM_BUFFER_SAMPLES);
  readonly i = new Float32Ring(STREAM_BUFFER_SAMPLES);
  readonly p = new Float32Ring(STREAM_BUFFER_SAMPLES);
  /** Absolute stream index corresponding to acquisition start (t = 0). */
  originIndex = 0;
  version = 0;
  lastBatchWallMs = 0;
  gaps = 0;

  // trigger
  private trigger: EdgeTrigger | null = null;
  triggerConfig: TriggerConfig | null = null;
  armState: TriggerArmState = "disarmed";
  private scanFrom = 0;
  private pendingTrigger: number | null = null;
  captures: CaptureRecord[] = [];
  /** Frozen copy shown while visualization is paused (acquisition continues). */
  pausedSnapshot: WaveSnapshot | null = null;
  private captureId = 0;
  private listeners = new Set<Listener>();

  reset(originIndex: number): void {
    this.v.reset(originIndex);
    this.i.reset(originIndex);
    this.p.reset(originIndex);
    this.originIndex = originIndex;
    this.scanFrom = originIndex;
    this.pendingTrigger = null;
    this.trigger?.reset();
    this.version++;
  }

  ingest(b: WaveformBatch): void {
    const n = b.voltage.length;
    if (n === 0) return;
    const end = this.v.endIndex;
    if (end === 0 && this.v.length === 0 && this.originIndex === 0) {
      this.reset(b.firstSampleIndex);
    }
    const gap = b.firstSampleIndex - this.v.endIndex;
    if (gap < 0) {
      // overlapping/older data: drop overlapping part
      const skip = -gap;
      if (skip >= n) return;
      this.ingest({ ...b, firstSampleIndex: b.firstSampleIndex + skip, voltage: b.voltage.subarray(skip), current: b.current.subarray(skip) });
      return;
    }
    if (gap > 0) {
      if (gap >= this.v.capacity) {
        // too large: restart buffers at new position, keep time origin
        this.v.reset(b.firstSampleIndex);
        this.i.reset(b.firstSampleIndex);
        this.p.reset(b.firstSampleIndex);
      } else {
        // mark lost samples as NaN so plots show a visible gap
        const nan = new Float32Array(gap).fill(Number.NaN);
        this.v.push(nan);
        this.i.push(nan);
        this.p.push(nan);
      }
      this.gaps++;
    }
    const pw = new Float32Array(n);
    for (let k = 0; k < n; k++) pw[k] = b.voltage[k] * b.current[k];
    this.v.push(b.voltage);
    this.i.push(b.current);
    this.p.push(pw);
    this.version++;
    this.lastBatchWallMs = Date.now();
    this.runTrigger();
  }

  ring(ch: WaveChannel): Float32Ring {
    return ch === "voltage" ? this.v : ch === "current" ? this.i : this.p;
  }

  timeOf(index: number): number {
    return (index - this.originIndex) / this.rateHz;
  }

  /* ------------------------------ trigger ------------------------------ */

  arm(cfg: TriggerConfig): void {
    this.triggerConfig = { ...cfg };
    this.trigger = new EdgeTrigger(cfg.threshold, cfg.edge, cfg.hysteresis);
    const { pre } = captureGeometry(cfg.captureDurationMs, cfg.preTriggerFraction, this.rateHz);
    // only look for triggers that have enough pre-trigger history
    this.scanFrom = Math.max(this.v.endIndex, this.v.startIndex + pre);
    this.pendingTrigger = null;
    this.armState = "armed";
    this.notify();
  }

  disarm(): void {
    this.trigger = null;
    this.armState = "disarmed";
    this.pendingTrigger = null;
    this.notify();
  }

  clearCaptures(): void {
    this.captures = [];
    this.notify();
  }

  private runTrigger(): void {
    if (!this.trigger || !this.triggerConfig) return;
    const cfg = this.triggerConfig;
    const { total, pre, post } = captureGeometry(cfg.captureDurationMs, cfg.preTriggerFraction, this.rateHz);
    if (this.pendingTrigger === null) {
      const ring = this.ring(cfg.source);
      const from = Math.max(this.scanFrom, ring.startIndex);
      const to = ring.endIndex;
      if (to <= from) return;
      const { start, values } = ring.read(from, to);
      const k = this.trigger.scan(values);
      this.scanFrom = to;
      if (k >= 0) {
        this.pendingTrigger = start + k;
        this.armState = "collecting";
        this.notify();
      }
    }
    if (this.pendingTrigger !== null && this.v.endIndex >= this.pendingTrigger + post) {
      const t = this.pendingTrigger;
      const s = t - pre;
      const rec: CaptureRecord = {
        id: ++this.captureId,
        triggerIndex: t,
        triggerTimeS: this.timeOf(t),
        startIndex: s,
        sampleRateHz: this.rateHz,
        preSamples: pre,
        voltage: this.v.read(s, s + total).values,
        current: this.i.read(s, s + total).values,
        power: this.p.read(s, s + total).values,
        config: { ...cfg },
        wallIso: new Date().toISOString(),
      };
      this.captures = [rec, ...this.captures].slice(0, 20);
      this.pendingTrigger = null;
      this.scanFrom = t + post; // holdoff: re-arm after the capture window
      this.trigger.reset();
      if (cfg.mode === "single") {
        this.trigger = null;
        this.armState = "triggered";
      } else {
        this.armState = "armed";
      }
      this.notify();
    }
  }

  /* ------------------------------ snapshot ------------------------------ */

  snapshot(samples = STREAM_BUFFER_SAMPLES): WaveSnapshot {
    const end = this.v.endIndex;
    const start = Math.max(this.v.startIndex, end - samples);
    return {
      startIndex: start,
      voltage: this.v.read(start, end).values,
      current: this.i.read(start, end).values,
      power: this.p.read(start, end).values,
    };
  }

  onChange(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private notify(): void {
    for (const l of this.listeners) l();
  }
}

export const waveformStore = new WaveformStore();
export type { WaveformStore };
