import { describe, expect, it } from "vitest";
import { SimulationEngine, type EngineConfig, type TickOutput } from "@/lib/simulation/engine";
import { defaultSettings } from "@/lib/config/defaults";
import { MockDataProvider } from "@/lib/data-provider/mock-provider";
import { HW } from "@/lib/config/hardware";

function cfg(): EngineConfig {
  const s = defaultSettings();
  return { seed: 42, mcuProfile: "300MHz", can: s.can, ethernetEnabled: true, ethCaptureLength: 128, aux: s.aux, sensorGroups: s.thermal.sensors.map((x) => x.group) };
}

function run(e: SimulationEngine, seconds: number, cb?: (o: TickOutput) => void): TickOutput[] {
  const outs: TickOutput[] = [];
  for (let k = 0; k < seconds * 50; k++) {
    const o = e.tick(20, k * 20);
    outs.push(o);
    cb?.(o);
  }
  return outs;
}

const samples = (outs: TickOutput[]) => outs.reduce((a, o) => a + o.waveform.reduce((b, w) => b + w.voltage.length, 0), 0);

describe("simulation engine", () => {
  it("delivers no V/I samples before acquisition starts or after it stops", () => {
    const e = new SimulationEngine(cfg());
    e.connect();
    expect(samples(run(e, 1))).toBe(0);
    e.startAcquisition();
    const during = samples(run(e, 1));
    expect(during).toBeGreaterThan(190_000);
    expect(during).toBeLessThanOrEqual(200_010);
    e.stopAcquisition("user");
    const after = run(e, 1);
    // backlog in flight may still drain in the first tick; nothing new afterwards
    expect(samples(after.slice(2))).toBe(0);
    expect(after.slice(2).every((o) => o.thermal.length === 0 && o.can.length === 0)).toBe(true);
  });

  it("is deterministic for a fixed seed", () => {
    const a = new SimulationEngine(cfg());
    const b = new SimulationEngine(cfg());
    for (const e of [a, b]) {
      e.connect();
      e.startAcquisition();
    }
    const oa = run(a, 0.5);
    const ob = run(b, 0.5);
    expect(Array.from(oa[10].waveform[0].current.slice(0, 50))).toEqual(Array.from(ob[10].waveform[0].current.slice(0, 50)));
  });

  it("produces 100 Hz thermistor scans of 25 channels", () => {
    const e = new SimulationEngine(cfg());
    e.connect();
    e.startAcquisition();
    const outs = run(e, 2);
    const scans = outs.flatMap((o) => o.thermal);
    expect(scans.length).toBeGreaterThanOrEqual(198);
    expect(scans.length).toBeLessThanOrEqual(202);
    expect(scans[0].resistanceOhm.length).toBe(HW.thermal.channels);
    expect(scans[1].timeUs - scans[0].timeUs).toBe(10_000);
  });

  it("CAN counters equal the number of generated frames", () => {
    const e = new SimulationEngine(cfg());
    e.connect();
    e.startAcquisition();
    const frames = run(e, 2).flatMap((o) => o.can);
    const stats = e.can.getStats();
    expect(stats[0].rxCount + stats[0].txCount).toBe(frames.filter((f) => f.bus === 1).length);
    expect(stats[1].rxCount + stats[1].txCount).toBe(frames.filter((f) => f.bus === 2).length);
  });

  it("motor startup raises current and sags voltage (correlated)", () => {
    const e = new SimulationEngine(cfg());
    e.connect();
    e.setScenario("motor-startup");
    e.startAcquisition();
    let maxI = -Infinity;
    let vAtMax = NaN;
    let vIdle = NaN;
    run(e, 3, (o) => {
      for (const w of o.waveform) {
        for (let k = 0; k < w.current.length; k++) {
          if (w.current[k] > maxI) {
            maxI = w.current[k];
            vAtMax = w.voltage[k];
          }
        }
        if (Number.isNaN(vIdle) && w.voltage.length) vIdle = w.voltage[0];
      }
    });
    expect(maxI).toBeGreaterThan(130);
    expect(vAtMax).toBeLessThan(vIdle - 2);
  });

  it("host stall fills host queue then PSRAM, and loses data if prolonged", () => {
    const e = new SimulationEngine(cfg());
    e.connect();
    e.setScenario("host-stall");
    e.startAcquisition();
    let maxPsram = 0;
    let maxHost = 0;
    run(e, 6.9, (o) => {
      if (o.diagnostics) {
        maxPsram = Math.max(maxPsram, o.diagnostics.psramOccupancy);
        maxHost = Math.max(maxHost, o.diagnostics.hostQueueOccupancy);
      }
    });
    expect(maxHost).toBeGreaterThan(0.95);
    expect(maxPsram).toBeGreaterThan(0.99);
    expect(e.pipeline.state.lostBytesTotal).toBeGreaterThan(0);
  });

  it("USB interruption stops delivery and marks diagnostics stale", () => {
    const e = new SimulationEngine(cfg());
    e.connect();
    e.setScenario("usb-interruption");
    e.startAcquisition();
    const outs = run(e, 4);
    const during = outs.slice(130, 190); // 2.6 s – 3.8 s
    expect(during.every((o) => o.waveform.length === 0 && o.diagnostics === null)).toBe(true);
    expect(during.every((o) => o.status.connection === "link-lost")).toBe(true);
    const later = run(e, 3);
    expect(later.some((o) => o.waveform.length > 0)).toBe(true);
  });

  it("fan failure: rpm falls, fault, warning, critical → acquisition stops and latches", () => {
    const e = new SimulationEngine(cfg());
    e.connect();
    e.setScenario("fan-failure");
    e.startAcquisition();
    const codes: string[] = [];
    run(e, 90, (o) => o.events.forEach((ev) => ev.active && codes.push(ev.code)));
    expect(e.fanRpm).toBeLessThan(50);
    const order = ["FAN_FAULT", "INTERNAL_TEMP_WARNING", "INTERNAL_TEMP_CRITICAL", "SAFE_SHUTDOWN"].map((c) => codes.indexOf(c));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(e.acquisition).toBe("fault-stopped");
    expect(e.safeShutdownLatched).toBe(true);
    expect(e.optionalLoadsEnabled).toBe(false);
    // no further acquisition while latched
    expect(e.startAcquisition().ok).toBe(false);
    expect(samples(run(e, 1))).toBe(0);
    // clearing requires the fan restored and the board cooled
    expect(e.clearLatched().ok).toBe(false);
    e.setScenario("normal");
    run(e, 60);
    expect(e.clearLatched().ok).toBe(true);
    expect(e.startAcquisition().ok).toBe(true);
  });
});

describe("MockDataProvider", () => {
  it("refuses CAN transmission in passive mode and accepts in active mode", async () => {
    const p = new MockDataProvider(cfg(), 1_000_000);
    await p.connect();
    await p.startAcquisition();
    const req = { bus: 1 as const, id: 0x321, extended: false, fd: true, brs: true, data: new Uint8Array(12) };
    expect((await p.transmitCan(req)).ok).toBe(false);
    const c = cfg().can;
    c[0] = { ...c[0], mode: "active" };
    await p.updateConfig({ can: c });
    expect((await p.transmitCan({ ...req, data: new Uint8Array(13) })).ok).toBe(false);
    expect((await p.transmitCan(req)).ok).toBe(true);
    const got: number[] = [];
    p.subscribe("can", (fs) => fs.forEach((f) => f.direction === "tx" && got.push(f.id)));
    for (let k = 0; k < 5; k++) p.pump(20);
    expect(got).toContain(0x321);
    const per = await p.transmitCan({ ...req, periodMs: 10 });
    expect(per.periodicId).toBeDefined();
    got.length = 0;
    for (let k = 0; k < 10; k++) p.pump(20);
    expect(got.length).toBeGreaterThanOrEqual(15);
    await p.stopPeriodicCan(per.periodicId);
    for (let k = 0; k < 3; k++) p.pump(20);
    got.length = 0;
    for (let k = 0; k < 5; k++) p.pump(20);
    expect(got.length).toBe(0);
    p.dispose();
  });

  it("high-res window is sampled at 2 MSPS", async () => {
    const p = new MockDataProvider(cfg(), 1_000_000);
    await p.connect();
    await p.startAcquisition();
    for (let k = 0; k < 10; k++) p.pump(20);
    const w = await p.requestHighResWindow(65536);
    expect(w.sampleRateHz).toBe(2_000_000);
    expect(w.current.length).toBe(65536);
    p.dispose();
  });
});
