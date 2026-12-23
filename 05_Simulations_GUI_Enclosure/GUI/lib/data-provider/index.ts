import type { DAQDataProvider } from "./types";
import { MockDataProvider } from "./mock-provider";
import { getSettings } from "@/stores/settings-store";

let instance: DAQDataProvider | null = null;

/**
 * Returns the process-wide data provider. To switch to the real backend,
 * construct a WebSocketDataProvider here — no UI changes are required.
 */
export function getDataProvider(): DAQDataProvider {
  if (instance) return instance;
  const s = getSettings();
  instance = new MockDataProvider({
    seed: s.simulation.seed,
    mcuProfile: s.mcuProfile,
    can: s.can,
    ethernetEnabled: s.ethernet.enabled,
    ethCaptureLength: s.ethernet.captureLength,
    aux: s.aux,
    sensorGroups: s.thermal.sensors.map((x) => x.group),
  });
  if (s.simulation.defaultScenario !== "normal") void instance.setScenario(s.simulation.defaultScenario);
  return instance;
}

export function disposeDataProvider(): void {
  instance?.dispose();
  instance = null;
}

export type { DAQDataProvider } from "./types";
