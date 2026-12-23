import type { BackendCapabilities, CanTransmitRequest, HighResWindow, ScenarioId } from "@/types/daq";
import { HW, RATES } from "@/lib/config/hardware";
import { validateCanFrame } from "@/lib/can/can-utils";
import { validateAuxConfig } from "@/lib/gpio/capabilities";
import { SimulationEngine, type EngineConfig } from "@/lib/simulation/engine";
import type { CommandResult, DAQDataProvider, PeriodicTransmission, ProviderConfigUpdate, StreamMap, StreamName, Unsubscribe } from "./types";

type Listener<K extends StreamName> = (payload: StreamMap[K]) => void;

/**
 * MockDataProvider — drives the SimulationEngine on a timer and fans the
 * results out to typed subscribers. Ingestion is completely decoupled from
 * rendering: subscribers write into ring buffers / stores; charts pull at
 * their own frame rate.
 */
export class MockDataProvider implements DAQDataProvider {
  readonly kind = "mock" as const;
  private engine: SimulationEngine;
  private listeners: { [K in StreamName]: Set<Listener<K>> } = {
    status: new Set(), waveform: new Set(), thermal: new Set(), can: new Set(), ethernet: new Set(), aux: new Set(), diagnostics: new Set(), events: new Set(), busStats: new Set(),
  };
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastWall = 0;
  private disposed = false;

  constructor(config: EngineConfig, private readonly tickMs: number = RATES.engineTickMs) {
    this.engine = new SimulationEngine(config);
    this.startClock();
  }

  /** Exposed for tests only. */
  get _engine(): SimulationEngine {
    return this.engine;
  }

  capabilities(): BackendCapabilities {
    return {
      providerKind: "mock",
      physicalSampleRateHz: HW.vi.physicalSampleRateHz,
      streamSampleRateHz: RATES.simStreamHz,
      highResWindowRateHz: RATES.highResHz,
      maxHighResWindowSamples: 1 << 17,
      thermistorChannels: HW.thermal.channels,
      thermistorRateHz: HW.thermal.rateHz,
      canBuses: HW.can.buses,
      ethernet: true,
      auxPins: HW.aux.pins,
      supportsCanTransmit: true,
      supportsRecording: true,
      supportsCalibrationWrite: false,
    };
  }

  private startClock(): void {
    if (this.timer || typeof setInterval === "undefined") return;
    this.lastWall = Date.now();
    this.timer = setInterval(() => this.pump(), this.tickMs);
  }

  /**
   * Advance the virtual clock by real elapsed time (capped so a hidden tab
   * does not cause a burst of minutes of data on return).
   */
  pump(forcedDtMs?: number): void {
    if (this.disposed) return;
    const now = Date.now();
    let dt = forcedDtMs ?? now - this.lastWall;
    this.lastWall = now;
    dt = Math.max(1, Math.min(dt, 100));
    const out = this.engine.tick(dt, now);
    this.emit("status", out.status);
    for (const w of out.waveform) this.emit("waveform", w);
    if (out.thermal.length) this.emit("thermal", { scans: out.thermal, scanRateHz: HW.thermal.rateHz });
    if (out.can.length) this.emit("can", out.can);
    if (out.ethernet.length) this.emit("ethernet", out.ethernet);
    for (const a of out.aux) this.emit("aux", a);
    if (out.events.length) this.emit("events", out.events);
    if (out.diagnostics) this.emit("diagnostics", out.diagnostics);
    if (out.busStats) this.emit("busStats", out.busStats);
  }

  private emit<K extends StreamName>(stream: K, payload: StreamMap[K]): void {
    for (const cb of this.listeners[stream] as Set<Listener<K>>) {
      try {
        cb(payload);
      } catch (err) {
        console.error(`[MockDataProvider] subscriber error on "${stream}"`, err);
      }
    }
  }

  subscribe<K extends StreamName>(stream: K, cb: (payload: StreamMap[K]) => void): Unsubscribe {
    const set = this.listeners[stream] as Set<Listener<K>>;
    set.add(cb);
    return () => {
      set.delete(cb);
    };
  }

  async connect(): Promise<CommandResult> {
    this.engine.connect();
    return { ok: true };
  }

  async disconnect(): Promise<CommandResult> {
    this.engine.disconnect();
    return { ok: true };
  }

  async startAcquisition(): Promise<CommandResult> {
    const r = this.engine.startAcquisition();
    return r.ok ? { ok: true } : { ok: false, error: r.reason };
  }

  async stopAcquisition(): Promise<CommandResult> {
    this.engine.stopAcquisition("user");
    return { ok: true };
  }

  async updateConfig(update: ProviderConfigUpdate): Promise<CommandResult> {
    if (update.aux) {
      const errs = validateAuxConfig(update.aux);
      if (errs.length) return { ok: false, error: errs.map((e) => e.message).join(" ") };
    }
    this.engine.updateConfig({
      ...(update.mcuProfile ? { mcuProfile: update.mcuProfile } : {}),
      ...(update.can ? { can: update.can } : {}),
      ...(update.aux ? { aux: update.aux } : {}),
      ...(update.sensorGroups ? { sensorGroups: update.sensorGroups } : {}),
      ...(update.ethernet ? { ethernetEnabled: update.ethernet.enabled, ethCaptureLength: update.ethernet.captureLength } : {}),
    });
    return { ok: true };
  }

  async requestHighResWindow(samples: number): Promise<HighResWindow> {
    const n = Math.max(1024, Math.min(samples, this.capabilities().maxHighResWindowSamples));
    if (this.engine.connection === "disconnected") throw new Error("Device is not connected.");
    return this.engine.highResWindow(n);
  }

  async transmitCan(req: CanTransmitRequest): Promise<CommandResult & { periodicId?: string }> {
    const cfg = this.engine.config.can[req.bus - 1];
    if (!cfg) return { ok: false, error: `Bus ${req.bus} does not exist.` };
    if (cfg.mode !== "active") return { ok: false, error: `Bus ${req.bus} is in passive monitoring mode. Switch it to active (simulated) mode to transmit.` };
    if (this.engine.connection !== "connected") return { ok: false, error: "Device is not connected." };
    if (this.engine.acquisition !== "running") return { ok: false, error: "Start acquisition before transmitting (frames are captured as TX in the analyzer)." };
    if (!this.engine.optionalLoadsEnabled) return { ok: false, error: "Transmission disabled while safe shutdown is latched." };
    const errs = validateCanFrame(req);
    if (errs.length) return { ok: false, error: errs.join(" ") };
    if (req.periodMs !== undefined && !(req.periodMs >= 1 && req.periodMs <= 10_000)) return { ok: false, error: "Period must be between 1 and 10 000 ms." };
    const id = this.engine.transmitCan(req);
    return { ok: true, periodicId: id ?? undefined };
  }

  async stopPeriodicCan(id?: string): Promise<CommandResult> {
    this.engine.can.stopPeriodic(id);
    return { ok: true };
  }

  listPeriodicCan(): PeriodicTransmission[] {
    return this.engine.can.listPeriodic().map((p) => ({ id: p.id, request: p.req }));
  }

  async acknowledgeFault(eventId: number): Promise<CommandResult> {
    this.engine.acknowledge(eventId);
    return { ok: true };
  }

  async clearLatchedFaults(): Promise<CommandResult> {
    const r = this.engine.clearLatched();
    return r.ok ? { ok: true } : { ok: false, error: r.reason };
  }

  async setScenario(id: ScenarioId): Promise<CommandResult> {
    this.engine.setScenario(id);
    return { ok: true };
  }

  async restoreFan(): Promise<CommandResult> {
    this.engine.restoreFan();
    return { ok: true };
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const k of Object.keys(this.listeners) as StreamName[]) this.listeners[k].clear();
  }
}
