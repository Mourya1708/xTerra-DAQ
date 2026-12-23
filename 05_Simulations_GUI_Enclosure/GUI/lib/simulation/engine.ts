/**
 * SimulationEngine — a single virtual xTerra DAQ attached to a virtual robot.
 *
 * One common virtual device clock drives every subsystem. Data is
 * "produced" at the device while acquisition runs, flows through the
 * pipeline model and is "delivered" to the host only when the pipeline
 * allows it, so USB outages, host stalls, backlog and data loss all affect
 * what the UI receives — consistently across every stream.
 */
import type {
  AcquisitionState,
  AuxEdgeBatch,
  AuxPinConfig,
  CanBusConfig,
  CanFrame,
  CanTransmitRequest,
  ConnectionState,
  DaqEvent,
  DeviceStatus,
  Diagnostics,
  EthernetPacket,
  FaultCode,
  HighResWindow,
  McuProfileId,
  ScenarioId,
  SensorGroup,
  Severity,
  ThermistorScan,
  WaveformBatch,
  CanBusStats,
  EthernetStats,
  CanNodeHealth,
} from "@/types/daq";
import { HW, MCU_PROFILES, RATES, estimateProducedRate } from "@/lib/config/hardware";
import { ElectricalModel, type SynthOptions } from "./electrical";
import { CanModel } from "./can-model";
import { EthernetModel } from "./ethernet-model";
import { AuxModel } from "./aux-model";
import { ThermalModel } from "./thermal-model";
import { PipelineModel } from "./pipeline-model";
import { Rng } from "./rng";
import { FAN_MODEL, HOST_STALL, USB_OUTAGE } from "./scenarios";

export const STREAM_DT_US = 1e6 / RATES.simStreamHz; // 5 µs

export interface EngineConfig {
  seed: number;
  mcuProfile: McuProfileId;
  can: [CanBusConfig, CanBusConfig];
  ethernetEnabled: boolean;
  ethCaptureLength: number;
  aux: AuxPinConfig[];
  sensorGroups: SensorGroup[];
}

export interface BusStatsSnapshot {
  can: [CanBusStats, CanBusStats];
  ethernet: EthernetStats;
  nodes: CanNodeHealth[];
  calibrationReference: { active: boolean; bathTempC: number } | null;
}

export interface TickOutput {
  status: DeviceStatus;
  waveform: WaveformBatch[];
  thermal: ThermistorScan[];
  can: CanFrame[];
  ethernet: EthernetPacket[];
  aux: AuxEdgeBatch[];
  events: DaqEvent[];
  diagnostics: Diagnostics | null; // null while the USB link is down (stale)
  busStats: BusStatsSnapshot | null;
}

interface Segment {
  t0: number;
  t1: number;
  bytes: number;
  consumedBytes: number;
}

const SALT_STREAM = 1234;
const SALT_HIRES = 98765;

export class SimulationEngine {
  readonly electrical = new ElectricalModel();
  readonly can: CanModel;
  readonly eth: EthernetModel;
  readonly aux: AuxModel;
  readonly thermal: ThermalModel;
  readonly pipeline = new PipelineModel();
  private rng: Rng;
  private cfg: EngineConfig;

  // clock & state
  timeUs = 0;
  connection: ConnectionState = "disconnected";
  acquisition: AcquisitionState = "idle";
  acquisitionStartUs: number | null = null;
  scenario: ScenarioId = "normal";
  scenarioStartUs = 0;
  safeShutdownLatched = false;
  optionalLoadsEnabled = true;
  lastDeliveryWallMs: number | null = null;

  // plant state
  private iBase = 30;
  private iTarget = 45;
  private ou = 0;
  private vOc = 50.2;
  private rInt = 0.028;
  private nextTransientUs = 2e6;
  private nextRegenUs = 12e6;
  private regenUntilUs = 0;
  private iSqAvg = 2000;
  private lastStartupCycle = -1;

  // housekeeping
  fanRpm: number = FAN_MODEL.nominalRpm;
  fanFailed = false;
  private fanFailStartUs: number | null = null;
  private fanLowSinceUs: number | null = null;
  internalTempC = 42;
  private cpu = 0.3;

  // production / delivery
  private producedUs = 0;
  private deliveredUs = 0;
  private segments: Segment[] = [];
  private lostRanges: { t0: number; t1: number }[] = [];
  private seq = 0;
  private pendingThermal: ThermistorScan[] = [];
  private pendingCan: CanFrame[] = [];
  private pendingEth: EthernetPacket[] = [];
  private pendingAux: AuxEdgeBatch[] = [];
  private pendingEvents: DaqEvent[] = [];
  private nextScanUs = 0;
  private counters = { dmaOverruns: 0, crcErrors: 0, sequenceGaps: 0, lostSamples: 0 };

  // faults
  private eventId = 0;
  private activeFaults = new Map<string, DaqEvent>();
  private sagSinceUs: number | null = null;

  constructor(cfg: EngineConfig) {
    this.cfg = cfg;
    this.rng = new Rng(cfg.seed);
    this.can = new CanModel(cfg.seed, cfg.can);
    this.eth = new EthernetModel(cfg.seed);
    this.eth.captureLength = cfg.ethCaptureLength;
    this.eth.enabled = cfg.ethernetEnabled;
    this.aux = new AuxModel(cfg.seed);
    this.aux.setConfig(cfg.aux);
    this.thermal = new ThermalModel(cfg.seed, cfg.sensorGroups);
    // pre-roll the plant so control history exists from t = 0
    this.advancePlant(0, 1000);
  }

  /* ------------------------------------------------------------ */
  /* Configuration & control                                      */
  /* ------------------------------------------------------------ */

  updateConfig(partial: Partial<EngineConfig>): void {
    this.cfg = { ...this.cfg, ...partial };
    if (partial.can) this.can.setConfig(partial.can);
    if (partial.aux) this.aux.setConfig(partial.aux);
    if (partial.sensorGroups) this.thermal.setGroups(partial.sensorGroups);
    if (partial.ethCaptureLength !== undefined) this.eth.captureLength = partial.ethCaptureLength;
    if (partial.ethernetEnabled !== undefined) this.eth.enabled = partial.ethernetEnabled && this.optionalLoadsEnabled;
  }

  get config(): EngineConfig {
    return this.cfg;
  }

  connect(): void {
    if (this.connection === "connected") return;
    this.connection = "connected";
    this.acquisition = this.safeShutdownLatched ? "fault-stopped" : "idle";
    this.lastDeliveryWallMs = null;
    this.emit("info", "CONFIG", "device", "Simulated device connected (USB 2.0 HS, simulated enumeration).", false);
  }

  disconnect(): void {
    if (this.acquisition === "running") this.stopAcquisition("user");
    this.connection = "disconnected";
    this.pipeline.reset();
    this.segments = [];
    this.pendingThermal = [];
    this.pendingCan = [];
    this.pendingEth = [];
    this.pendingAux = [];
    this.emit("info", "CONFIG", "device", "Simulated device disconnected.", false);
  }

  startAcquisition(): { ok: boolean; reason?: string } {
    if (this.connection !== "connected") return { ok: false, reason: "Device is not connected." };
    if (this.safeShutdownLatched) return { ok: false, reason: "Safe shutdown is latched. Clear the latched fault first." };
    if (this.acquisition === "running") return { ok: true };
    this.acquisition = "running";
    this.acquisitionStartUs = this.timeUs;
    this.producedUs = this.timeUs;
    this.deliveredUs = this.timeUs;
    this.segments = [];
    this.lostRanges = [];
    this.nextScanUs = Math.ceil(this.timeUs / 10_000) * 10_000;
    this.emit("info", "ACQ_STARTED", "acquisition", "Acquisition started: V/I 2 MSPS (physical), thermistors 100 Hz, CAN/Ethernet capture, AUX.", false);
    return { ok: true };
  }

  stopAcquisition(reason: "user" | "fault"): void {
    if (this.acquisition !== "running") return;
    this.acquisition = reason === "fault" ? "fault-stopped" : "stopped";
    this.emit(reason === "fault" ? "critical" : "info", "ACQ_STOPPED", "acquisition", reason === "fault" ? "Acquisition stopped by protection logic." : "Acquisition stopped by user.", false);
  }

  setScenario(id: ScenarioId): void {
    this.scenario = id;
    this.scenarioStartUs = this.timeUs;
    // Reset scenario-specific modifiers
    this.fanFailed = false;
    this.fanFailStartUs = null;
    this.fanLowSinceUs = null;
    this.can.floodBus1 = false;
    this.can.bmsSilent = false;
    this.can.resetNodes();
    this.can.resetErrorCounters();
    this.eth.burst = false;
    this.thermal.extraTargetC.fill(0);
    this.thermal.faults.fill("none");
    this.thermal.bathMode = id === "thermistor-calibration";
    this.thermal.bathStartS = this.timeUs / 1e6;
    this.vOc = 50.2;
    this.rInt = 0.028;
    this.lastStartupCycle = -1;
    if (this.connection === "link-lost") this.connection = "connected";
    for (const key of [...this.activeFaults.keys()]) {
      const f = this.activeFaults.get(key)!;
      if (!f.latched) this.clearFault(f.code, f.source);
    }
    this.emit("info", "SCENARIO", "simulation", `Scenario: ${id}`, false);
  }

  acknowledge(id: number): void {
    for (const f of this.activeFaults.values()) if (f.id === id) f.acknowledged = true;
  }

  clearLatched(): { ok: boolean; reason?: string } {
    if (!this.safeShutdownLatched) return { ok: true };
    if (this.fanFailed) return { ok: false, reason: "Fan fault still present. Restore the fan (select another scenario) before clearing." };
    if (this.internalTempC >= FAN_MODEL.recoveryBelowC) {
      return { ok: false, reason: `Internal temperature ${this.internalTempC.toFixed(1)} °C must fall below ${FAN_MODEL.recoveryBelowC} °C before clearing.` };
    }
    this.safeShutdownLatched = false;
    this.optionalLoadsEnabled = true;
    this.eth.enabled = this.cfg.ethernetEnabled;
    this.aux.outputsEnabled = true;
    if (this.acquisition === "fault-stopped") this.acquisition = "idle";
    for (const f of [...this.activeFaults.values()]) if (f.latched) this.clearFault(f.code, f.source, true);
    this.emit("info", "SAFE_SHUTDOWN", "protection", "Latched safe shutdown cleared by operator. Acquisition may be restarted.", false);
    return { ok: true };
  }

  restoreFan(): void {
    this.fanFailed = false;
    this.fanFailStartUs = null;
  }

  transmitCan(req: CanTransmitRequest): string | null {
    return this.can.queueTransmit(req, this.timeUs);
  }

  /* ------------------------------------------------------------ */
  /* High-resolution window (2 MSPS) — synthesised from history   */
  /* ------------------------------------------------------------ */

  highResWindow(samples: number): HighResWindow {
    const rate = RATES.highResHz;
    const endUs = this.acquisition === "running" ? this.deliveredUs : this.producedUs || this.timeUs;
    const startIndex = Math.floor((endUs * rate) / 1e6) - samples;
    const v = new Float32Array(samples);
    const i = new Float32Array(samples);
    const opts: SynthOptions = { includeHf: true, currentNoiseA: 0.18, voltageNoiseV: 0.012, salt: SALT_HIRES };
    this.electrical.synthesize(startIndex, samples, rate, opts, v, i);
    return {
      sampleRateHz: rate,
      startTimeUs: (startIndex * 1e6) / rate,
      voltage: v,
      current: i,
      note: "Finite demonstration window synthesised at 2 MSPS from the same simulated plant state as the live stream.",
    };
  }

  /* ------------------------------------------------------------ */
  /* Main tick                                                     */
  /* ------------------------------------------------------------ */

  tick(dtMs: number, wallMs: number): TickOutput {
    const out: TickOutput = { status: null as unknown as DeviceStatus, waveform: [], thermal: [], can: [], ethernet: [], aux: [], events: [], diagnostics: null, busStats: null };
    if (this.connection === "disconnected") {
      out.status = this.status();
      out.events = this.drainEvents(true);
      return out;
    }
    const dtUs = Math.round(dtMs * 1000);
    const fromUs = this.timeUs;
    const toUs = fromUs + dtUs;
    const sT = (toUs - this.scenarioStartUs) / 1e6;

    // 1. Scenario-level modifiers
    this.applyScenario(sT, toUs);

    // 2. Plant (always runs — the robot exists whether or not we acquire)
    this.advancePlant(fromUs, toUs);
    this.timeUs = toUs;

    // 3. Housekeeping: fan, internal temperature, CPU
    this.housekeeping(dtUs / 1e6, sT);

    // 4. Acquisition: produce data at the device
    const acquiring = this.acquisition === "running";
    let producedBytes = 0;
    if (acquiring) {
      const ctx = { currentA: this.electrical.lowFrequencyCurrent(toUs), voltageV: this.electrical.terminalVoltage(toUs), motorRpm: this.motorRpm(), maxTempC: this.thermal.maxTrueTemp() };
      const frames = this.can.step(fromUs, toUs, ctx, true);
      const pkts = this.eth.step(fromUs, toUs, true);
      this.aux.motorRpm = ctx.motorRpm;
      const auxBatch = this.aux.step(fromUs, toUs);
      const scans: ThermistorScan[] = [];
      while (this.nextScanUs <= toUs) {
        const r = new Float32Array(HW.thermal.channels);
        this.thermal.measure(r);
        scans.push({ timeUs: this.nextScanUs, resistanceOhm: r });
        this.nextScanUs += 10_000;
      }
      const rate = estimateProducedRate({
        viActive: true,
        canFramesPerS: (frames.length * 1e6) / dtUs,
        ethBytesPerS: (this.eth.lastCaptureBytes * 1e6) / dtUs,
        auxBytesPerS: auxBatch.edges.reduce((a, e) => a + e.timeUs.length * 9, 0) * (1e6 / dtUs),
      });
      producedBytes = (rate.total * dtUs) / 1e6;
      this.segments.push({ t0: this.producedUs, t1: toUs, bytes: producedBytes, consumedBytes: 0 });
      this.producedUs = toUs;
      this.pendingCan.push(...frames);
      this.pendingEth.push(...pkts);
      this.pendingAux.push(auxBatch);
      this.pendingThermal.push(...scans);
    } else {
      // keep schedules advancing without capture so counters stay frozen
      this.can.step(fromUs, toUs, { currentA: 0, voltageV: 0, motorRpm: 0, maxTempC: 0 }, false);
      this.eth.step(fromUs, toUs, false);
    }

    // 5. Pipeline: what reaches the host this tick?
    const linkUp = this.connection === "connected";
    const stalled = this.isHostStalled(sT);
    const res = this.pipeline.step(dtUs / 1e6, producedBytes, linkUp, stalled);
    if (res.lostBytes > 0 && acquiring) this.recordLoss(res.lostBytes, producedBytes, fromUs, toUs);
    const delivered = this.consume(res.consumedBytes);
    if (delivered.length) this.lastDeliveryWallMs = wallMs;

    // 6. Assemble delivered streams
    for (const r of delivered) {
      const i0 = Math.ceil(r.t0 / STREAM_DT_US);
      const i1 = Math.ceil(r.t1 / STREAM_DT_US);
      const n = i1 - i0;
      if (n <= 0) continue;
      const v = new Float32Array(n);
      const i = new Float32Array(n);
      this.electrical.synthesize(i0, n, RATES.simStreamHz, { includeHf: false, currentNoiseA: 0.08, voltageNoiseV: 0.006, salt: SALT_STREAM }, v, i);
      out.waveform.push({ firstSampleIndex: i0, sampleRateHz: RATES.simStreamHz, voltage: v, current: i, sequence: ++this.seq });
    }
    const horizon = this.deliveredUs;
    out.thermal = this.release(this.pendingThermal, horizon, (x) => x.timeUs, (arr) => (this.pendingThermal = arr));
    out.can = this.release(this.pendingCan, horizon, (x) => x.timeUs, (arr) => (this.pendingCan = arr));
    out.ethernet = this.release(this.pendingEth, horizon, (x) => x.timeUs, (arr) => (this.pendingEth = arr));
    out.aux = this.release(this.pendingAux, horizon, (x) => x.windowEndUs, (arr) => (this.pendingAux = arr));

    // 7. Fault evaluation
    this.evaluateFaults(sT, stalled);

    out.status = this.status();
    out.events = this.drainEvents(linkUp);
    if (linkUp) {
      out.diagnostics = this.diagnostics(acquiring, res.usbBytes, dtUs);
      out.busStats = {
        can: this.can.getStats(),
        ethernet: this.eth.getStats(),
        nodes: this.can.getNodes(),
        calibrationReference: this.thermal.bathMode ? { active: true, bathTempC: this.thermal.bathTemperature(toUs / 1e6) } : null,
      };
    }
    return out;
  }

  /* ------------------------------------------------------------ */
  /* Internals                                                     */
  /* ------------------------------------------------------------ */

  private motorRpm(): number {
    return Math.max(-3000, Math.min(6000, this.iBase * 55));
  }

  private isHostStalled(sT: number): boolean {
    if (this.scenario !== "host-stall") return false;
    const t = sT % HOST_STALL.periodS;
    return t >= HOST_STALL.startS && t < HOST_STALL.startS + HOST_STALL.durationS;
  }

  private applyScenario(sT: number, nowUs: number): void {
    switch (this.scenario) {
      case "usb-interruption": {
        const down = sT >= USB_OUTAGE.startS && sT < USB_OUTAGE.startS + USB_OUTAGE.durationS;
        if (down && this.connection === "connected") {
          this.connection = "link-lost";
          this.raise("critical", "USB_LINK_LOST", "usb", "USB link lost — no data is reaching the host. Displayed readings are stale.");
        } else if (!down && this.connection === "link-lost") {
          this.connection = "connected";
          this.clearFault("USB_LINK_LOST", "usb");
          this.emit("info", "USB_LINK_LOST", "usb", "USB link restored; draining device backlog from PSRAM.", false);
        }
        break;
      }
      case "can-high-load":
        this.can.floodBus1 = sT > 1.5;
        break;
      case "can-node-timeout":
        this.can.bmsSilent = sT > 3;
        break;
      case "ethernet-burst":
        this.eth.burst = sT > 1.5 && (sT % 20) < 12;
        break;
      case "thermistor-overheat": {
        for (let k = 12; k < 16; k++) this.thermal.extraTargetC[k] = sT > 1 ? 45 + (k === 13 ? 25 : (k - 12) * 4) : 0;
        if (sT > 25) this.thermal.faults[18] = "open";
        break;
      }
      case "fan-failure":
        if (sT >= FAN_MODEL.failureStartS && !this.fanFailed && this.fanFailStartUs === null) {
          this.fanFailed = true;
          this.fanFailStartUs = nowUs;
        }
        break;
      default:
        break;
    }
  }

  /** Advance the electrical/thermal plant at 1 kHz control rate. */
  private advancePlant(fromUs: number, toUs: number): void {
    const startMs = Math.max(this.electrical.controlEndMs, Math.floor(fromUs / 1000));
    const endMs = Math.floor(toUs / 1000);
    for (let ms = startMs; ms <= endMs; ms++) {
      const tUs = ms * 1000;
      const sT = (tUs - this.scenarioStartUs) / 1e6;
      this.plantStep(tUs, sT);
      const ripple = 2.2 + 0.025 * Math.abs(this.iBase);
      this.electrical.writeControl(ms, this.iBase, this.vOc, this.rInt, ripple);
      const iLf = this.electrical.lowFrequencyCurrent(tUs);
      this.iSqAvg += (iLf * iLf - this.iSqAvg) * 0.0002;
      if (ms % 10 === 0) this.thermal.step(0.01, this.iSqAvg, tUs / 1e6);
    }
  }

  private plantStep(tUs: number, sT: number): void {
    const t = tUs / 1e6;
    const dt = 0.001;
    // Ornstein–Uhlenbeck load fluctuation
    this.ou += -this.ou * dt / 0.8 + this.rng.gauss(0, 3.2) * Math.sqrt(dt);
    let target = 48 + 9 * Math.sin((2 * Math.PI * t) / 9) + 4 * Math.sin((2 * Math.PI * t) / 2.3) + this.ou;
    let tau = 0.08;

    // regenerative braking every ~12 s for 1.2 s
    if (tUs >= this.nextRegenUs) {
      this.regenUntilUs = tUs + 1.2e6;
      this.nextRegenUs = tUs + this.rng.uniform(10e6, 14e6);
    }
    if (tUs < this.regenUntilUs) target = -24 + this.ou * 0.3;

    switch (this.scenario) {
      case "motor-startup": {
        const cycle = Math.floor(sT / 8);
        const ct = sT - cycle * 8;
        if (ct < 1) {
          target = 3;
          tau = 0.05;
        } else if (ct < 6) {
          target = 60 + this.ou * 0.5;
          tau = 0.6;
          if (this.lastStartupCycle !== cycle) {
            this.lastStartupCycle = cycle;
            this.addTransient(tUs, 138 + this.rng.uniform(-6, 10), 80, 22_000, "Motor start inrush");
          }
        } else if (ct < 6.5) {
          target = -15;
          tau = 0.1;
        } else {
          target = 2;
          tau = 0.1;
        }
        break;
      }
      case "voltage-sag": {
        const f = Math.min(1, sT / 8);
        this.rInt = 0.028 + 0.057 * f;
        this.vOc = 50.2 - 2.6 * f;
        target = (Math.floor(sT / 3) % 2 === 0 ? 55 : 92) + this.ou * 0.4;
        tau = 0.15;
        break;
      }
      case "fan-failure":
      case "thermistor-calibration":
        break;
      default:
        break;
    }

    // stochastic transients
    if (tUs >= this.nextTransientUs) {
      if (this.scenario === "high-current-transient") {
        this.addTransient(tUs, this.rng.uniform(88, 122), this.rng.uniform(25, 60), this.rng.uniform(1800, 4000), "Current transient");
        this.nextTransientUs = tUs + this.rng.uniform(1.2e6, 2.0e6);
      } else if (this.scenario !== "motor-startup") {
        this.addTransient(tUs, this.rng.uniform(18, 38), this.rng.uniform(60, 120), this.rng.uniform(2000, 5000), "Load step");
        this.nextTransientUs = tUs + this.rng.uniform(2.5e6, 5e6);
      } else {
        this.nextTransientUs = tUs + 1e6;
      }
    }

    // slow pack discharge (normal scenarios)
    if (this.scenario !== "voltage-sag") {
      this.vOc += (50.2 - this.vOc) * 0.0005;
      this.rInt += (0.028 - this.rInt) * 0.002;
    }
    this.iBase += (target - this.iBase) * (1 - Math.exp(-dt / tau));
  }

  private addTransient(tUs: number, peakA: number, tauRiseUs: number, tauDecayUs: number, label: string): void {
    this.electrical.addTransient({ t0Us: tUs, peakA, tauRiseUs, tauDecayUs });
    const total = this.iBase + peakA * 0.9;
    if (total > 100 && this.acquisition === "running") {
      this.emit(total > 140 ? "warning" : "info", "OVERCURRENT_TRANSIENT", "current", `${label}: ≈${total.toFixed(0)} A peak (base ${this.iBase.toFixed(0)} A, rise τ ${tauRiseUs.toFixed(0)} µs).`, false, tUs);
    }
  }

  private housekeeping(dtS: number, sT: number): void {
    // Fan dynamics
    const targetRpm = this.fanFailed ? 0 : FAN_MODEL.nominalRpm;
    const tau = this.fanFailed ? FAN_MODEL.decayTauS : 0.8;
    this.fanRpm += (targetRpm - this.fanRpm) * (1 - Math.exp(-dtS / tau));
    this.fanRpm = Math.max(0, this.fanRpm + this.rng.gauss(0, this.fanFailed ? 2 : 12));
    if (this.fanFailed && this.fanRpm < 30) this.fanRpm = 0;

    // Illustrative board thermal model (time-accelerated)
    const power = (this.optionalLoadsEnabled ? FAN_MODEL.boardPowerW : FAN_MODEL.boardPowerSafeW) * (this.acquisition === "running" ? 1 : 0.8);
    const rth = this.fanRpm > 500 ? FAN_MODEL.rthFanOn : FAN_MODEL.rthFanOff;
    const target = FAN_MODEL.ambientC + power * rth;
    this.internalTempC += (target - this.internalTempC) * (1 - Math.exp(-dtS / FAN_MODEL.tauS));

    // CPU utilisation estimate
    const prof = MCU_PROFILES[this.cfg.mcuProfile];
    const scale = 300e6 / prof.frequencyHz;
    const canLoad = this.can.getStats().reduce((a, s) => a + s.frameRate, 0) / 20000;
    const ethLoad = this.eth.getStats().packetRate / 40000;
    const base = this.acquisition === "running" ? 0.3 : 0.07;
    const backlog = this.pipeline.state.psramBytes > 0 ? 0.06 : 0;
    const targetCpu = (base + canLoad * 0.12 + ethLoad * 0.15 + backlog) * scale;
    this.cpu += (targetCpu - this.cpu) * Math.min(1, dtS / 0.4) + this.rng.gauss(0, 0.003);
    this.cpu = Math.max(0.02, Math.min(0.99, this.cpu));
    void sT;
  }

  private recordLoss(lostBytes: number, producedBytes: number, fromUs: number, toUs: number): void {
    const frac = Math.min(1, lostBytes / Math.max(1, producedBytes));
    const lostUs = frac * (toUs - fromUs);
    const seg = this.segments[this.segments.length - 1];
    if (seg && seg.t1 === toUs) {
      seg.t1 = toUs - lostUs;
      seg.bytes -= lostBytes;
      if (seg.t1 <= seg.t0 + 0.5) this.segments.pop();
    }
    const last = this.lostRanges[this.lostRanges.length - 1];
    if (last && Math.abs(last.t1 - (toUs - lostUs)) < 1) last.t1 = toUs;
    else this.lostRanges.push({ t0: toUs - lostUs, t1: toUs });
    if (this.lostRanges.length > 64) this.lostRanges.shift();
    this.counters.lostSamples += Math.round((lostUs / 1e6) * HW.vi.physicalSampleRateHz * 2);
    this.counters.dmaOverruns += 1;
  }

  /** Pop consumed bytes from the produced-segment FIFO → delivered time ranges. */
  private consume(bytes: number): { t0: number; t1: number }[] {
    const ranges: { t0: number; t1: number }[] = [];
    let left = bytes;
    while (left > 1e-6 && this.segments.length) {
      const s = this.segments[0];
      const remain = s.bytes - s.consumedBytes;
      const take = Math.min(left, remain);
      const startT = s.t0 + (s.consumedBytes / s.bytes) * (s.t1 - s.t0);
      s.consumedBytes += take;
      left -= take;
      const endT = s.t0 + (s.consumedBytes / s.bytes) * (s.t1 - s.t0);
      if (startT > this.deliveredUs + 1) {
        // a gap: data lost at the device
        this.counters.sequenceGaps += 1;
      }
      ranges.push({ t0: startT, t1: endT });
      this.deliveredUs = endT;
      if (s.consumedBytes >= s.bytes - 1e-6) this.segments.shift();
    }
    // merge contiguous ranges
    const merged: { t0: number; t1: number }[] = [];
    for (const r of ranges) {
      const m = merged[merged.length - 1];
      if (m && Math.abs(m.t1 - r.t0) < 0.5) m.t1 = r.t1;
      else merged.push({ ...r });
    }
    return merged;
  }

  private inLostRange(t: number): boolean {
    for (const r of this.lostRanges) if (t >= r.t0 && t < r.t1) return true;
    return false;
  }

  private release<T>(list: T[], horizon: number, timeOf: (x: T) => number, set: (arr: T[]) => void): T[] {
    if (!list.length) return [];
    const ready: T[] = [];
    const keep: T[] = [];
    for (const x of list) {
      const t = timeOf(x);
      if (t <= horizon) {
        if (!this.inLostRange(t)) ready.push(x);
      } else keep.push(x);
    }
    set(keep);
    return ready;
  }

  /* ---------------- faults & events ---------------- */

  private emit(severity: Severity, code: FaultCode, source: string, message: string, active: boolean, timeUs = this.timeUs, latched = false): DaqEvent {
    const ev: DaqEvent = { id: ++this.eventId, timeUs, wallIso: new Date().toISOString(), severity, code, source, message, active, acknowledged: false, latched };
    this.pendingEvents.push(ev);
    if (this.pendingEvents.length > 1000) this.pendingEvents.splice(0, this.pendingEvents.length - 1000);
    return ev;
  }

  private raise(severity: Severity, code: FaultCode, source: string, message: string, latched = false): void {
    const key = `${code}:${source}`;
    if (this.activeFaults.has(key)) return;
    const ev = this.emit(severity, code, source, message, true, this.timeUs, latched);
    this.activeFaults.set(key, ev);
  }

  private clearFault(code: FaultCode, source: string, force = false): void {
    const key = `${code}:${source}`;
    const f = this.activeFaults.get(key);
    if (!f || (f.latched && !force)) return;
    this.activeFaults.delete(key);
    // a clearing record with the same id and active=false
    this.pendingEvents.push({ ...f, active: false, timeUs: this.timeUs, wallIso: new Date().toISOString() });
  }

  private drainEvents(linkUp: boolean): DaqEvent[] {
    // USB_LINK_LOST is detected host-side, so it is always delivered.
    if (!linkUp) {
      const hostSide = this.pendingEvents.filter((e) => e.code === "USB_LINK_LOST" || e.code === "SCENARIO" || e.code === "CONFIG");
      this.pendingEvents = this.pendingEvents.filter((e) => !hostSide.includes(e));
      return hostSide;
    }
    const out = this.pendingEvents;
    this.pendingEvents = [];
    return out;
  }

  private evaluateFaults(sT: number, stalled: boolean): void {
    const acquiring = this.acquisition === "running";
    // Voltage sag (requires acquisition to observe)
    const vNow = this.electrical.terminalVoltage(this.timeUs);
    if (acquiring && vNow < 45) {
      this.sagSinceUs ??= this.timeUs;
      if (this.timeUs - this.sagSinceUs > 50_000) this.raise("warning", "VOLTAGE_SAG", "battery", `Battery voltage sag: ${vNow.toFixed(2)} V under load (< 45 V).`);
    } else if (vNow > 46 || !acquiring) {
      this.sagSinceUs = null;
      this.clearFault("VOLTAGE_SAG", "battery");
    }

    // CAN
    if (acquiring) {
      const stats = this.can.getStats();
      for (const s of stats) {
        if (s.utilization > 0.8) this.raise("warning", "CAN_HIGH_LOAD", `can${s.bus}`, `CAN bus ${s.bus} utilization ${(s.utilization * 100).toFixed(0)} % (> 80 %).`);
        else if (s.utilization < 0.7) this.clearFault("CAN_HIGH_LOAD", `can${s.bus}`);
        if (s.errorState === "bus-off") this.raise("critical", "CAN_BUS_OFF", `can${s.bus}`, `CAN bus ${s.bus} controller entered bus-off.`);
        else this.clearFault("CAN_BUS_OFF", `can${s.bus}`);
      }
      for (const n of this.can.getNodes()) {
        if (n.status === "timeout") this.raise("warning", "CAN_NODE_TIMEOUT", n.name, `${n.name} (bus ${n.bus}, reply 0x${n.replyId.toString(16).toUpperCase()}) not responding — ${n.timeouts} timeouts.`);
        else this.clearFault("CAN_NODE_TIMEOUT", n.name);
      }
      const es = this.eth.getStats();
      if (es.rxRateBps > 50e6) this.raise("warning", "ETH_BURST", "ethernet", `Ethernet burst ${(es.rxRateBps / 1e6).toFixed(0)} Mbit/s — capture budget exceeded, ${es.droppedCaptures} captures dropped.`);
      else if (es.rxRateBps < 30e6) this.clearFault("ETH_BURST", "ethernet");
    }

    // Pipeline
    if (stalled) this.raise("warning", "HOST_STALL", "host", "Laptop processing stalled — host queue filling, device backlog growing in PSRAM.");
    else this.clearFault("HOST_STALL", "host");
    const psramFrac = this.pipeline.state.psramBytes / HW.memory.psramBytes;
    if (psramFrac > 0.5) this.raise("warning", "PSRAM_HIGH", "psram", `PSRAM backlog ${(psramFrac * 100).toFixed(0)} % of 32 MB.`);
    else if (psramFrac < 0.3) this.clearFault("PSRAM_HIGH", "psram");
    if (this.pipeline.state.lostBytesTotal > 0 && psramFrac >= 0.999) this.raise("critical", "DATA_LOSS", "psram", "PSRAM full — newest samples are being dropped (sequence gap).");
    else if (psramFrac < 0.9) this.clearFault("DATA_LOSS", "psram");

    // Fan failure sequence
    if (this.fanRpm < FAN_MODEL.stallDetectRpm && this.fanFailed) {
      this.fanLowSinceUs ??= this.timeUs;
      if (this.timeUs - this.fanLowSinceUs > FAN_MODEL.stallDetectHoldS * 1e6) {
        this.raise("warning", "FAN_FAULT", "fan", `Fan tachometer (PC7) reports ${this.fanRpm.toFixed(0)} rpm — fan stall detected.`);
      }
    } else if (!this.fanFailed && this.fanRpm > FAN_MODEL.stallDetectRpm * 2) {
      this.fanLowSinceUs = null;
      this.clearFault("FAN_FAULT", "fan");
    }
    if (this.internalTempC > FAN_MODEL.warningC) this.raise("warning", "INTERNAL_TEMP_WARNING", "board", `Internal temperature ${this.internalTempC.toFixed(1)} °C > ${FAN_MODEL.warningC} °C.`);
    else if (this.internalTempC < FAN_MODEL.warningC - 3) this.clearFault("INTERNAL_TEMP_WARNING", "board");
    if (this.internalTempC > FAN_MODEL.criticalC && !this.safeShutdownLatched) {
      this.raise("critical", "INTERNAL_TEMP_CRITICAL", "board", `Internal temperature ${this.internalTempC.toFixed(1)} °C reached critical ${FAN_MODEL.criticalC} °C.`, true);
      this.stopAcquisition("fault");
      this.optionalLoadsEnabled = false;
      this.eth.enabled = false;
      this.aux.outputsEnabled = false;
      this.can.stopPeriodic();
      this.safeShutdownLatched = true;
      this.acquisition = "fault-stopped";
      this.emit("warning", "SAFE_SHUTDOWN", "protection", "Optional loads disabled (Ethernet PHY, AUX outputs, CAN transmission).", false);
      this.raise("critical", "SAFE_SHUTDOWN", "protection", "Safe shutdown latched. Explicit fault clearance required.", true);
    }
    void sT;
  }

  private status(): DeviceStatus {
    return {
      connection: this.connection,
      acquisition: this.acquisition,
      deviceTimeUs: this.timeUs,
      acquisitionStartUs: this.acquisitionStartUs,
      lastDataWallMs: this.lastDeliveryWallMs,
      safeShutdownLatched: this.safeShutdownLatched,
      optionalLoadsEnabled: this.optionalLoadsEnabled,
      scenario: this.scenario,
      scenarioElapsedS: (this.timeUs - this.scenarioStartUs) / 1e6,
      mcuProfile: this.cfg.mcuProfile,
    };
  }

  private diagnostics(acquiring: boolean, usbBytes: number, dtUs: number): Diagnostics {
    const p = this.pipeline.state;
    const prof = MCU_PROFILES[this.cfg.mcuProfile];
    const psramOcc = p.psramBytes / HW.memory.psramBytes;
    const hostOcc = p.hostQueueBytes / (16 * 1024 * 1024);
    const sramOcc = p.sramBytes / HW.memory.internalSramBufferBytes;
    const boardW = (this.optionalLoadsEnabled ? FAN_MODEL.boardPowerW : FAN_MODEL.boardPowerSafeW) * (acquiring ? 1 : 0.8);
    const produced = p.producedBpsAvg;
    void usbBytes;
    void dtUs;
    return {
      timeUs: this.timeUs,
      mcuClockHz: prof.frequencyHz,
      cpuUtilization: this.cpu,
      usbConnected: this.connection === "connected",
      usbThroughputBps: p.usbBpsAvg,
      usbCurrentAdvertisementMa: 3000,
      usbInputCurrentA: boardW / 5 / 0.92 + (this.fanRpm > 0 ? 0.06 : 0),
      powerGood: true,
      efuseOk: true,
      adcStatus: acquiring ? "running" : this.acquisition === "fault-stopped" ? "fault" : "stopped",
      dmaOverruns: this.counters.dmaOverruns,
      crcErrors: this.counters.crcErrors,
      sequenceGaps: this.counters.sequenceGaps,
      lostSamples: this.counters.lostSamples,
      sramOccupancy: sramOcc,
      psramOccupancy: psramOcc,
      hostQueueOccupancy: hostOcc,
      fanRpm: this.fanRpm,
      fanCommanded: true,
      internalTempC: this.internalTempC,
      aggregateProducedBps: produced,
      pipeline: [
        { id: "adc", label: "ADC / peripherals", rateBps: produced, occupancy: null, capacityBytes: null, status: acquiring ? "ok" : this.acquisition === "fault-stopped" ? "fault" : "idle" },
        { id: "dma", label: "DMA", rateBps: produced, occupancy: null, capacityBytes: null, status: acquiring ? (this.counters.dmaOverruns > 0 && psramOcc > 0.99 ? "fault" : "ok") : "idle" },
        { id: "sram", label: "Internal SRAM", rateBps: produced, occupancy: sramOcc, capacityBytes: HW.memory.internalSramBufferBytes, status: !acquiring ? "idle" : sramOcc > 0.95 ? "warning" : "ok" },
        { id: "psram", label: "External PSRAM (backlog)", rateBps: Math.max(0, produced - p.usbBpsAvg), occupancy: psramOcc, capacityBytes: HW.memory.psramBytes, status: psramOcc > 0.99 ? "fault" : psramOcc > 0.5 ? "warning" : psramOcc > 0 ? "ok" : "idle" },
        { id: "usb", label: "USB 2.0 HS", rateBps: p.usbBpsAvg, occupancy: null, capacityBytes: null, status: this.connection !== "connected" ? "fault" : acquiring ? "ok" : "idle" },
        { id: "host", label: "Laptop (host queue)", rateBps: p.consumedBpsAvg, occupancy: hostOcc, capacityBytes: 16 * 1024 * 1024, status: hostOcc > 0.9 ? "fault" : hostOcc > 0.3 ? "warning" : acquiring ? "ok" : "idle" },
      ],
    };
  }
}
