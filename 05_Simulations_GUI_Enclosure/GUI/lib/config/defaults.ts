import type {
  CanBusConfig,
  EthernetConfig,
  FilterConfig,
  McuProfileId,
  RecordingChannels,
  ScenarioId,
  SensorGroup,
  ThermalConfig,
  ThermistorMeta,
  TriggerConfig,
  AuxPinConfig,
} from "@/types/daq";
import { HW } from "./hardware";
import { defaultAuxConfig } from "@/lib/gpio/capabilities";

export type ThemeMode = "dark" | "light";

export interface RecordingSettings {
  channels: RecordingChannels;
  maxDurationS: number;
  storageLimitMB: number;
  waveformRateHz: number; // decimated rate stored in IndexedDB
}

export interface AppSettings {
  version: 1;
  theme: ThemeMode;
  acquisition: { plotFps: number; defaultTimebaseMs: number };
  channels: { voltage: boolean; current: boolean; power: boolean };
  mcuProfile: McuProfileId;
  thermal: ThermalConfig;
  filter: FilterConfig;
  trigger: TriggerConfig;
  can: [CanBusConfig, CanBusConfig];
  ethernet: EthernetConfig;
  aux: AuxPinConfig[];
  recording: RecordingSettings;
  simulation: { seed: number; defaultScenario: ScenarioId };
}

export const SENSOR_GROUPS: { id: SensorGroup; label: string }[] = [
  { id: "battery", label: "Battery" },
  { id: "motor", label: "Motor" },
  { id: "motor-driver", label: "Motor driver" },
  { id: "connector", label: "Power connectors" },
  { id: "compute", label: "Compute modules" },
  { id: "other", label: "Other" },
];

/** Default group assignment is editable and does NOT represent physical positions. */
function defaultGroup(i: number): SensorGroup {
  if (i < 8) return "battery";
  if (i < 12) return "motor";
  if (i < 16) return "motor-driver";
  if (i < 20) return "connector";
  if (i < 23) return "compute";
  return "other";
}

export function defaultSensors(): ThermistorMeta[] {
  return Array.from({ length: HW.thermal.channels }, (_, i) => {
    const id = `T${String(i + 1).padStart(2, "0")}`;
    return { index: i, id, name: id, group: defaultGroup(i) };
  });
}

export const DEFAULT_TRIGGER: TriggerConfig = {
  source: "current",
  threshold: 100,
  edge: "rising",
  captureDurationMs: 50,
  preTriggerFraction: 0.2,
  hysteresis: 5,
  mode: "normal",
};

export const DEFAULT_FILTER: FilterConfig = {
  enabled: true,
  type: "butterworth-lpf",
  cutoffHz: HW.filter.defaultCutoffHz,
  order: 4,
  zeroPhase: false,
};

export function defaultSettings(): AppSettings {
  return {
    version: 1,
    theme: "dark",
    acquisition: { plotFps: 30, defaultTimebaseMs: 20 },
    channels: { voltage: true, current: true, power: true },
    mcuProfile: "300MHz",
    thermal: { warningC: 70, criticalC: 90, rateWarningCPerS: 1.0, sensors: defaultSensors() },
    filter: { ...DEFAULT_FILTER },
    trigger: { ...DEFAULT_TRIGGER },
    can: [
      { bus: 1, mode: "passive", arbitrationBitrate: HW.can.arbitrationBitrate, dataBitrate: 5_000_000, terminationEnabled: false },
      { bus: 2, mode: "passive", arbitrationBitrate: HW.can.arbitrationBitrate, dataBitrate: 2_000_000, terminationEnabled: false },
    ],
    ethernet: { enabled: true, captureLength: HW.ethernet.defaultCaptureLength, promiscuous: true },
    aux: defaultAuxConfig(),
    recording: {
      channels: { voltageCurrent: true, thermal: true, can: true, events: true },
      maxDurationS: 120,
      storageLimitMB: 256,
      waveformRateHz: 20_000,
    },
    simulation: { seed: 15_2026, defaultScenario: "normal" },
  };
}
