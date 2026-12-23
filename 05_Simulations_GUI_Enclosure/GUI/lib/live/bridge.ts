"use client";
/**
 * Data bridge: subscribes once to the provider and routes every stream to
 * its sink — ring buffers / live stores for high-rate data, Zustand (≤4 Hz)
 * for low-rate state. Also computes host-side metrics (P = V·I, energy by
 * integration) and host-side thermal alarms.
 */
import type { DaqEvent, MetricsSnapshot, Severity, FaultCode } from "@/types/daq";
import type { DAQDataProvider, BusStatsSnapshot } from "@/lib/data-provider/types";
import { RATES } from "@/lib/config/hardware";
import { waveformStore } from "./waveform-store";
import { auxStore, canStore, ethStore, historyStore, thermalStore } from "./stores";
import { useDaqStore } from "@/stores/daq-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useCalibrationStore, isCalibrationValid } from "@/stores/calibration-store";

interface Accumulator {
  n: number;
  sumV: number;
  sumI: number;
  sumP: number;
  peakI: number;
  minV: number;
  lastV: number;
  lastI: number;
}

const freshAcc = (): Accumulator => ({ n: 0, sumV: 0, sumI: 0, sumP: 0, peakI: -Infinity, minV: Infinity, lastV: NaN, lastI: NaN });

export class DataBridge {
  private unsubs: (() => void)[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private acc = freshAcc();
  private session = { energyWh: 0, peakI: -Infinity, minV: Infinity, sumP: 0, nP: 0 };
  private busStats: BusStatsSnapshot | null = null;
  private wasRunning = false;
  private resetPending = false;
  private hostAlarmId = 1_000_000_000;
  private hostAlarms = new Map<string, DaqEvent>();
  private lastDeviceTimeUs = 0;

  constructor(private provider: DAQDataProvider) {}

  attach(): void {
    const p = this.provider;
    const daq = useDaqStore.getState();
    this.syncCalibration();
    this.unsubs.push(useCalibrationStore.subscribe(() => this.syncCalibration()));

    this.unsubs.push(
      p.subscribe("status", (s) => {
        this.lastDeviceTimeUs = s.deviceTimeUs;
        const running = s.acquisition === "running";
        if (running && !this.wasRunning) {
          this.resetPending = true;
          this.session = { energyWh: 0, peakI: -Infinity, minV: Infinity, sumP: 0, nP: 0 };
          thermalStore.reset();
        }
        this.wasRunning = running;
        const prev = useDaqStore.getState().status;
        // avoid re-rendering on every 20 ms tick: only push when something visible changed
        if (prev.connection !== s.connection || prev.acquisition !== s.acquisition || prev.safeShutdownLatched !== s.safeShutdownLatched || prev.scenario !== s.scenario || Math.abs(prev.deviceTimeUs - s.deviceTimeUs) > 250_000 || prev.mcuProfile !== s.mcuProfile) {
          useDaqStore.getState().setStatus(s);
        }
      }),
    );

    this.unsubs.push(
      p.subscribe("waveform", (b) => {
        if (this.resetPending) {
          waveformStore.reset(b.firstSampleIndex);
          this.resetPending = false;
        }
        waveformStore.ingest(b);
        const dtH = 1 / b.sampleRateHz / 3600;
        const a = this.acc;
        for (let k = 0; k < b.voltage.length; k++) {
          const v = b.voltage[k];
          const i = b.current[k];
          const pw = v * i;
          a.n++;
          a.sumV += v;
          a.sumI += i;
          a.sumP += pw;
          if (i > a.peakI) a.peakI = i;
          if (v < a.minV) a.minV = v;
          this.session.energyWh += pw * dtH; // E = ∫ P dt
        }
        a.lastV = b.voltage[b.voltage.length - 1];
        a.lastI = b.current[b.current.length - 1];
        this.session.peakI = Math.max(this.session.peakI, a.peakI);
        this.session.minV = Math.min(this.session.minV, a.minV);
      }),
    );

    this.unsubs.push(p.subscribe("thermal", (t) => thermalStore.ingest(t.scans)));
    this.unsubs.push(p.subscribe("can", (f) => canStore.ingest(f)));
    this.unsubs.push(p.subscribe("ethernet", (e) => ethStore.ingest(e)));
    this.unsubs.push(p.subscribe("aux", (a) => auxStore.ingest(a)));
    this.unsubs.push(p.subscribe("events", (e) => daq.addEvents(e)));
    this.unsubs.push(p.subscribe("busStats", (b) => (this.busStats = b)));

    let lastDiagPush = 0;
    this.unsubs.push(
      p.subscribe("diagnostics", (d) => {
        const now = Date.now();
        if (now - lastDiagPush < 1000 / RATES.metricsHz) return;
        lastDiagPush = now;
        useDaqStore.getState().setDiagnostics(d);
      }),
    );

    this.timer = setInterval(() => this.publishMetrics(), 1000 / RATES.metricsHz);
  }

  private syncCalibration(): void {
    thermalStore.setParams(useCalibrationStore.getState().records.map((r) => ({ beta: r.beta, r25Ohm: r.r25Ohm })));
  }

  private publishMetrics(): void {
    const st = useDaqStore.getState();
    const a = this.acc;
    const running = st.status.acquisition === "running";
    const diag = st.diagnostics;
    const fresh = a.n > 0;
    const avgP = fresh ? a.sumP / a.n : NaN;
    if (fresh) {
      this.session.sumP += a.sumP;
      this.session.nP += a.n;
    }
    // thermal summary + host-side alarms
    const settings = useSettingsStore.getState().settings;
    let maxT = -Infinity;
    let maxIdx = -1;
    for (let c = 0; c < thermalStore.n; c++) {
      const t = thermalStore.latestT[c];
      if (Number.isFinite(t) && t > maxT) {
        maxT = t;
        maxIdx = c;
      }
    }
    if (thermalStore.version > 0 && (running || st.status.acquisition === "fault-stopped")) this.evaluateThermalAlarms();

    const bs = this.busStats;
    const m: MetricsSnapshot = {
      timeUs: this.lastDeviceTimeUs,
      voltageV: fresh ? a.sumV / a.n : NaN,
      currentA: fresh ? a.sumI / a.n : NaN,
      powerW: fresh ? a.lastV * a.lastI : NaN,
      avgPowerW: this.session.nP ? this.session.sumP / this.session.nP : NaN,
      peakCurrentA: this.session.peakI,
      minVoltageV: this.session.minV,
      energyWh: this.session.energyWh,
      maxTempC: maxT,
      maxTempSensor: maxIdx,
      usbThroughputBps: diag?.usbThroughputBps ?? 0,
      cpuUtilization: diag?.cpuUtilization ?? NaN,
      psramOccupancy: diag?.psramOccupancy ?? NaN,
      fanRpm: diag?.fanRpm ?? NaN,
      can: bs?.can ?? [
        { bus: 1, rxCount: 0, txCount: 0, errorFrames: 0, tec: 0, rec: 0, errorState: "error-active", utilization: 0, frameRate: 0, mode: "passive" },
        { bus: 2, rxCount: 0, txCount: 0, errorFrames: 0, tec: 0, rec: 0, errorState: "error-active", utilization: 0, frameRate: 0, mode: "passive" },
      ],
      ethernet: bs?.ethernet ?? { link: false, speedMbps: 0, fullDuplex: false, rxPackets: 0, txPackets: 0, rxBytes: 0, fcsErrors: 0, droppedCaptures: 0, rxRateBps: 0, packetRate: 0, protocolCounts: {} },
      nodes: bs?.nodes ?? [],
      calibrationReference: bs?.calibrationReference ?? null,
    };
    // only publish new instantaneous V/I if data actually arrived (stale otherwise)
    if (fresh || !st.metrics) st.setMetrics(m);
    else st.setMetrics({ ...m, voltageV: st.metrics.voltageV, currentA: st.metrics.currentA, powerW: st.metrics.powerW });

    historyStore.push({
      t: this.lastDeviceTimeUs / 1e6,
      usbMBps: diag ? diag.usbThroughputBps / 1e6 : NaN,
      producedMBps: diag ? diag.aggregateProducedBps / 1e6 : NaN,
      psram: diag ? diag.psramOccupancy * 100 : NaN,
      sram: diag ? diag.sramOccupancy * 100 : NaN,
      hostQueue: diag ? diag.hostQueueOccupancy * 100 : NaN,
      cpu: diag ? diag.cpuUtilization * 100 : NaN,
      can1: bs ? bs.can[0].utilization * 100 : NaN,
      can2: bs ? bs.can[1].utilization * 100 : NaN,
      ethMbps: bs ? bs.ethernet.rxRateBps / 1e6 : NaN,
      fanRpm: diag?.fanRpm ?? NaN,
      boardTemp: diag?.internalTempC ?? NaN,
      vAvg: fresh ? a.sumV / a.n : NaN,
      iAvg: fresh ? a.sumI / a.n : NaN,
      pAvg: avgP,
      maxTemp: Number.isFinite(maxT) ? maxT : NaN,
    });
    void settings;
    this.acc = freshAcc();
  }

  private raiseHost(key: string, severity: Severity, code: FaultCode, source: string, message: string): void {
    if (this.hostAlarms.has(key)) return;
    const ev: DaqEvent = { id: ++this.hostAlarmId, timeUs: this.lastDeviceTimeUs, wallIso: new Date().toISOString(), severity, code, source, message, active: true, acknowledged: false, latched: false };
    this.hostAlarms.set(key, ev);
    useDaqStore.getState().addEvents([ev]);
  }

  private clearHost(key: string): void {
    const ev = this.hostAlarms.get(key);
    if (!ev) return;
    this.hostAlarms.delete(key);
    useDaqStore.getState().addEvents([{ ...ev, active: false, timeUs: this.lastDeviceTimeUs, wallIso: new Date().toISOString() }]);
  }

  /** Host-side thermal alarms: thresholds and calibration are host configuration. */
  private evaluateThermalAlarms(): void {
    const { thermal } = useSettingsStore.getState().settings;
    const records = useCalibrationStore.getState().records;
    for (let c = 0; c < thermalStore.n; c++) {
      const meta = thermal.sensors[c];
      const label = `${meta.id}${meta.name !== meta.id ? ` (${meta.name})` : ""}`;
      const e = thermalStore.electrical[c];
      if (e === "open") this.raiseHost(`open:${c}`, "warning", "THERMISTOR_OPEN", meta.id, `${label}: open circuit detected (R > 1 MΩ) — check probe and cable.`);
      else this.clearHost(`open:${c}`);
      if (e === "short") this.raiseHost(`short:${c}`, "warning", "THERMISTOR_SHORT", meta.id, `${label}: short circuit detected (R < 20 Ω).`);
      else this.clearHost(`short:${c}`);
      const t = thermalStore.latestT[c];
      const ok = Number.isFinite(t);
      if (ok && t >= thermal.criticalC) {
        this.raiseHost(`crit:${c}`, "critical", "THERMAL_CRITICAL", meta.id, `${label}: ${t.toFixed(1)} °C ≥ critical ${thermal.criticalC} °C.`);
      } else if (!ok || t < thermal.criticalC - 2) this.clearHost(`crit:${c}`);
      if (ok && t >= thermal.warningC && t < thermal.criticalC) {
        this.raiseHost(`warn:${c}`, "warning", "THERMAL_WARNING", meta.id, `${label}: ${t.toFixed(1)} °C ≥ warning ${thermal.warningC} °C.`);
      } else if (!ok || t < thermal.warningC - 2 || t >= thermal.criticalC) this.clearHost(`warn:${c}`);
      void isCalibrationValid(records[c]);
    }
  }

  detach(): void {
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
