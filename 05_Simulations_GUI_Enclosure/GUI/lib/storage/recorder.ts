/**
 * Demonstration recorder. Subscribes to the data provider (not to the UI)
 * and stores DECIMATED, BOUNDED data in IndexedDB as 1-second chunks.
 *
 * Full-resolution 2 MSPS production recording is the C++ backend's job;
 * this recorder deliberately enforces explicit duration and storage limits.
 */
import type { CanFrame, DaqEvent, RecordingChannels, RecordingChunk, RecordingSession, ScenarioId } from "@/types/daq";
import type { DAQDataProvider, Unsubscribe } from "@/lib/data-provider/types";
import { HW } from "@/lib/config/hardware";
import { temperatureFromResistance, type BetaParams } from "@/lib/thermal/thermistor";
import { putChunk, putSession, totalStoredBytes } from "./recording-db";

export interface RecorderOptions {
  name: string;
  channels: RecordingChannels;
  waveformRateHz: number;
  maxDurationS: number;
  storageLimitBytes: number;
  scenario: ScenarioId;
  calibration: () => BetaParams[];
}

export const MAX_CAN_FRAMES_PER_CHUNK = 4000;
export const THERMAL_RECORD_HZ = 10;

export type RecorderStopReason = "user" | "max-duration" | "storage-limit" | "error" | "acquisition-stopped";

interface Pending {
  startTimeUs: number;
  v: number[];
  i: number[];
  temps: number[];
  scans: number;
  can: CanFrame[];
  events: DaqEvent[];
}

export class Recorder {
  readonly session: RecordingSession;
  private unsubs: Unsubscribe[] = [];
  private pending: Pending | null = null;
  private acc = { v: 0, i: 0, n: 0 };
  private decim: number;
  private chunkIndex = 0;
  private thermalCounter = 0;
  private writes: Promise<void> = Promise.resolve();
  private storedBefore = 0;
  private stopped = false;
  private nextSampleTimeUs: number | null = null;

  constructor(
    private provider: DAQDataProvider,
    private opts: RecorderOptions,
    private onUpdate: (s: RecordingSession) => void,
    private onStop: (reason: RecorderStopReason, s: RecordingSession, error?: string) => void,
  ) {
    const streamRate = provider.capabilities().streamSampleRateHz;
    this.decim = Math.max(1, Math.round(streamRate / opts.waveformRateHz));
    this.session = {
      id: `rec-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      name: opts.name.trim() || `Session ${new Date().toLocaleString()}`,
      createdIso: new Date().toISOString(),
      startTimeUs: 0,
      endTimeUs: 0,
      durationS: 0,
      channels: { ...opts.channels },
      waveformRateHz: streamRate / this.decim,
      thermalRateHz: THERMAL_RECORD_HZ,
      chunkCount: 0,
      bytes: 0,
      scenario: opts.scenario,
      eventCount: 0,
      canFrameCount: 0,
      notes: "Browser demonstration recording (decimated, bounded). Not a full-resolution 2 MSPS capture.",
    };
  }

  async start(): Promise<void> {
    this.storedBefore = await totalStoredBytes().catch(() => 0);
    if (this.storedBefore >= this.opts.storageLimitBytes) {
      throw new Error(`Storage limit reached (${(this.storedBefore / 1e6).toFixed(1)} MB used). Delete sessions first.`);
    }
    await putSession(this.session);
    const p = this.provider;
    const ch = this.opts.channels;
    if (ch.voltageCurrent) {
      this.unsubs.push(
        p.subscribe("waveform", (b) => {
          const dtUs = 1e6 / b.sampleRateHz;
          for (let k = 0; k < b.voltage.length; k++) {
            const t = (b.firstSampleIndex + k) * dtUs;
            this.ensureChunk(t);
            this.acc.v += b.voltage[k];
            this.acc.i += b.current[k];
            this.acc.n++;
            if (this.acc.n >= this.decim) {
              this.pending!.v.push(this.acc.v / this.acc.n);
              this.pending!.i.push(this.acc.i / this.acc.n);
              this.acc = { v: 0, i: 0, n: 0 };
            }
            this.maybeRoll(t);
          }
        }),
      );
    }
    if (ch.thermal) {
      this.unsubs.push(
        p.subscribe("thermal", (batch) => {
          const params = this.opts.calibration();
          const every = Math.max(1, Math.round(HW.thermal.rateHz / THERMAL_RECORD_HZ));
          for (const s of batch.scans) {
            this.ensureChunk(s.timeUs);
            if (this.thermalCounter++ % every !== 0) continue;
            for (let c = 0; c < HW.thermal.channels; c++) this.pending!.temps.push(temperatureFromResistance(s.resistanceOhm[c], params[c]));
            this.pending!.scans++;
            if (!ch.voltageCurrent) this.maybeRoll(s.timeUs);
          }
        }),
      );
    }
    if (ch.can) {
      this.unsubs.push(
        p.subscribe("can", (frames) => {
          if (!this.pending) return;
          const room = MAX_CAN_FRAMES_PER_CHUNK - this.pending.can.length;
          if (room > 0) this.pending.can.push(...frames.slice(0, room));
        }),
      );
    }
    if (ch.events) {
      this.unsubs.push(
        p.subscribe("events", (evs) => {
          if (this.pending) this.pending.events.push(...evs);
        }),
      );
    }
    this.unsubs.push(
      p.subscribe("status", (st) => {
        if (st.acquisition !== "running" && this.pending) void this.stop("acquisition-stopped");
      }),
    );
  }

  private ensureChunk(tUs: number): void {
    if (this.pending) return;
    if (this.session.startTimeUs === 0) this.session.startTimeUs = tUs;
    this.pending = { startTimeUs: tUs, v: [], i: [], temps: [], scans: 0, can: [], events: [] };
    this.nextSampleTimeUs = tUs + 1e6;
  }

  private maybeRoll(tUs: number): void {
    if (this.nextSampleTimeUs !== null && tUs >= this.nextSampleTimeUs) this.flush(tUs);
  }

  private flush(endUs: number): void {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    const chunk: RecordingChunk = {
      sessionId: this.session.id,
      index: this.chunkIndex++,
      startTimeUs: p.startTimeUs,
      voltage: this.opts.channels.voltageCurrent ? Float32Array.from(p.v) : null,
      current: this.opts.channels.voltageCurrent ? Float32Array.from(p.i) : null,
      temps: this.opts.channels.thermal ? Float32Array.from(p.temps) : null,
      thermalScans: p.scans,
      canFrames: p.can,
      events: p.events,
    };
    const bytes = (p.v.length + p.i.length + p.temps.length) * 4 + p.can.length * 48 + p.events.length * 200 + 64;
    const s = this.session;
    s.chunkCount = this.chunkIndex;
    s.bytes += bytes;
    s.endTimeUs = endUs;
    s.durationS = (endUs - s.startTimeUs) / 1e6;
    s.canFrameCount += p.can.length;
    s.eventCount += p.events.length;
    this.writes = this.writes.then(() => putChunk(chunk)).then(() => putSession({ ...s }));
    this.writes.catch((e: unknown) => this.stop("error", e instanceof Error ? e.message : String(e)));
    this.onUpdate({ ...s });
    if (s.durationS >= this.opts.maxDurationS) void this.stop("max-duration");
    else if (this.storedBefore + s.bytes >= this.opts.storageLimitBytes) void this.stop("storage-limit");
  }

  async stop(reason: RecorderStopReason = "user", error?: string): Promise<RecordingSession> {
    if (this.stopped) return this.session;
    this.stopped = true;
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    if (this.pending) this.flush(this.pending.startTimeUs + Math.max(1, this.pending.v.length) * (1e6 / this.session.waveformRateHz));
    try {
      await this.writes;
      await putSession({ ...this.session });
    } catch (e) {
      error ??= e instanceof Error ? e.message : String(e);
      reason = "error";
    }
    this.onStop(reason, { ...this.session }, error);
    return this.session;
  }
}
