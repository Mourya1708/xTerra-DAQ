import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { MockDataProvider } from "@/lib/data-provider/mock-provider";
import { defaultSettings } from "@/lib/config/defaults";
import { Recorder } from "@/lib/storage/recorder";
import { deleteSession, listSessions, renameSession } from "@/lib/storage/recording-db";
import { loadPlayback, playbackToCsv } from "@/lib/storage/playback";
import { NOMINAL_BETA } from "@/lib/thermal/thermistor";
import { validateSettings } from "@/lib/config/validation";

function provider() {
  const s = defaultSettings();
  return new MockDataProvider({ seed: 7, mcuProfile: "300MHz", can: s.can, ethernetEnabled: true, ethCaptureLength: 128, aux: s.aux, sensorGroups: s.thermal.sensors.map((x) => x.group) }, 1_000_000);
}

describe("recording and playback", () => {
  it("records decimated data and plays back exactly the recorded samples", async () => {
    const p = provider();
    await p.connect();
    await p.startAcquisition();
    const recorded: number[] = [];
    p.subscribe("waveform", (b) => recorded.push(...b.current));
    let stopped = "";
    const rec = new Recorder(
      p,
      { name: "unit", channels: { voltageCurrent: true, thermal: true, can: true, events: true }, waveformRateHz: 20_000, maxDurationS: 60, storageLimitBytes: 100e6, scenario: "normal", calibration: () => Array(25).fill(NOMINAL_BETA) },
      () => {},
      (r) => (stopped = r),
    );
    await rec.start();
    for (let k = 0; k < 125; k++) p.pump(20); // 2.5 s
    const sess = await rec.stop("user");
    expect(stopped).toBe("user");
    expect(sess.chunkCount).toBeGreaterThanOrEqual(2);
    const list = await listSessions();
    expect(list.find((s) => s.id === sess.id)).toBeDefined();
    const pb = await loadPlayback(sess);
    expect(pb.waveformRateHz).toBe(20_000);
    expect(pb.current.length).toBeGreaterThan(45_000);
    // first decimated sample equals the average of the first 10 recorded stream samples
    const avg = recorded.slice(0, 10).reduce((a, b) => a + b, 0) / 10;
    expect(pb.current[0]).toBeCloseTo(avg, 3);
    // power is derived from recorded V and I
    expect(pb.power[100]).toBeCloseTo(pb.voltage[100] * pb.current[100], 3);
    expect(pb.thermalScans).toBeGreaterThan(15);
    expect(playbackToCsv(pb, 0, 0.001).split("\n")[0]).toBe("time_s,voltage_V,current_A,power_W");
    await renameSession(sess.id, "renamed");
    expect((await listSessions()).find((s) => s.id === sess.id)?.name).toBe("renamed");
    await deleteSession(sess.id);
    expect((await listSessions()).find((s) => s.id === sess.id)).toBeUndefined();
    p.dispose();
  });

  it("enforces the maximum duration", async () => {
    const p = provider();
    await p.connect();
    await p.startAcquisition();
    let reason = "";
    const rec = new Recorder(
      p,
      { name: "short", channels: { voltageCurrent: true, thermal: false, can: false, events: false }, waveformRateHz: 5_000, maxDurationS: 2, storageLimitBytes: 100e6, scenario: "normal", calibration: () => Array(25).fill(NOMINAL_BETA) },
      () => {},
      (r) => (reason = r),
    );
    await rec.start();
    for (let k = 0; k < 200; k++) p.pump(20);
    await new Promise((r) => setTimeout(r, 50));
    expect(reason).toBe("max-duration");
    expect(rec.session.durationS).toBeLessThan(3.5);
    p.dispose();
  });
});

describe("configuration validation", () => {
  it("defaults are valid", () => {
    expect(validateSettings(defaultSettings())).toEqual({});
  });
  it("rejects invalid configurations", () => {
    const s = defaultSettings();
    expect(Object.keys(validateSettings({ ...s, filter: { ...s.filter, cutoffHz: 600_000 } }))).toContain("filter.cutoffHz");
    expect(Object.keys(validateSettings({ ...s, thermal: { ...s.thermal, criticalC: 50 } }))).toContain("thermal.criticalC");
    expect(Object.keys(validateSettings({ ...s, mcuProfile: "600MHz" as never }))).toContain("mcuProfile");
    expect(Object.keys(validateSettings({ ...s, trigger: { ...s.trigger, preTriggerFraction: 1.5 } }))).toContain("trigger.preTriggerFraction");
    expect(Object.keys(validateSettings({ ...s, ethernet: { ...s.ethernet, captureLength: 20 } }))).toContain("ethernet.captureLength");
    const can = [...s.can] as typeof s.can;
    can[0] = { ...can[0], dataBitrate: 10_000_000 };
    expect(Object.keys(validateSettings({ ...s, can }))).toContain("can.1.dataBitrate");
  });
});
