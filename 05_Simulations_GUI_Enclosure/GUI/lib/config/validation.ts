import type { AppSettings } from "./defaults";
import type { CanBusConfig, FilterConfig, ThermalConfig, TriggerConfig, EthernetConfig } from "@/types/daq";
import { HW, MCU_PROFILES, RATES } from "./hardware";
import { MAX_ORDER } from "@/lib/dsp/butterworth";
import { validateAuxConfig } from "@/lib/gpio/capabilities";

export type ValidationErrors = Record<string, string>;

export function validateFilter(f: FilterConfig): ValidationErrors {
  const e: ValidationErrors = {};
  if (!(f.cutoffHz >= 1_000) || f.cutoffHz > HW.filter.maxCutoffHz) {
    e["filter.cutoffHz"] = `Cutoff must be between 1 kHz and ${HW.filter.maxCutoffHz / 1000} kHz.`;
  }
  if (!Number.isInteger(f.order) || f.order < 1 || f.order > MAX_ORDER) e["filter.order"] = `Order must be 1–${MAX_ORDER}.`;
  return e;
}

export function validateTrigger(t: TriggerConfig): ValidationErrors {
  const e: ValidationErrors = {};
  const limits = { voltage: [-HW.vi.voltageRangeV, HW.vi.voltageRangeV], current: [-HW.vi.currentRangeA, HW.vi.currentRangeA], power: [-20_000, 20_000] } as const;
  const [lo, hi] = limits[t.source];
  if (!Number.isFinite(t.threshold) || t.threshold < lo || t.threshold > hi) e["trigger.threshold"] = `Threshold must be within ${lo} … ${hi}.`;
  if (!(t.captureDurationMs >= 0.1) || t.captureDurationMs > 1000) e["trigger.captureDurationMs"] = "Capture duration must be 0.1 – 1000 ms.";
  // Capture must fit in the live ring buffer.
  if ((t.captureDurationMs / 1000) * RATES.simStreamHz > (1 << 19) * 0.8) e["trigger.captureDurationMs"] = "Capture exceeds the live buffer length.";
  if (!(t.preTriggerFraction >= 0 && t.preTriggerFraction <= 1)) e["trigger.preTriggerFraction"] = "Pre-trigger must be 0–100 %.";
  if (!(t.hysteresis >= 0)) e["trigger.hysteresis"] = "Hysteresis must be ≥ 0.";
  return e;
}

export function validateThermal(t: ThermalConfig): ValidationErrors {
  const e: ValidationErrors = {};
  if (!(t.warningC > HW.thermal.minC && t.warningC < HW.thermal.maxC)) e["thermal.warningC"] = "Warning threshold must be inside −20 … 200 °C.";
  if (!(t.criticalC > t.warningC)) e["thermal.criticalC"] = "Critical threshold must be greater than the warning threshold.";
  if (t.criticalC > HW.thermal.maxC) e["thermal.criticalC"] = "Critical threshold must be ≤ 200 °C.";
  if (!(t.rateWarningCPerS > 0)) e["thermal.rateWarningCPerS"] = "Rate-of-rise threshold must be positive.";
  if (t.sensors.length !== HW.thermal.channels) e["thermal.sensors"] = `Exactly ${HW.thermal.channels} sensors are required.`;
  const names = new Set<string>();
  t.sensors.forEach((s) => {
    const n = s.name.trim();
    if (!n) e[`thermal.sensors.${s.index}`] = `${s.id}: name cannot be empty.`;
    if (names.has(n)) e[`thermal.sensors.${s.index}`] = `${s.id}: duplicate name "${n}".`;
    names.add(n);
  });
  return e;
}

export function validateCan(buses: CanBusConfig[]): ValidationErrors {
  const e: ValidationErrors = {};
  const arbAllowed = [125_000, 250_000, 500_000, 1_000_000];
  const dataAllowed = [1_000_000, 2_000_000, 4_000_000, 5_000_000, 8_000_000];
  buses.forEach((b) => {
    if (!arbAllowed.includes(b.arbitrationBitrate)) e[`can.${b.bus}.arbitrationBitrate`] = `Bus ${b.bus}: unsupported arbitration bit rate.`;
    if (!dataAllowed.includes(b.dataBitrate)) e[`can.${b.bus}.dataBitrate`] = `Bus ${b.bus}: data bit rate must be one of 1, 2, 4, 5, 8 Mbps.`;
    if (b.dataBitrate < b.arbitrationBitrate) e[`can.${b.bus}.dataBitrate`] = `Bus ${b.bus}: data bit rate must be ≥ arbitration bit rate.`;
    if (b.dataBitrate > HW.can.maxDataBitrate) e[`can.${b.bus}.dataBitrate`] = `Bus ${b.bus}: data bit rate exceeds 8 Mbps.`;
  });
  return e;
}

export function validateEthernet(c: EthernetConfig): ValidationErrors {
  const e: ValidationErrors = {};
  if (!Number.isInteger(c.captureLength) || c.captureLength < 64 || c.captureLength > 1518) e["ethernet.captureLength"] = "Capture length must be 64 – 1518 bytes.";
  return e;
}

export function validateSettings(s: AppSettings): ValidationErrors {
  const e: ValidationErrors = {
    ...validateFilter(s.filter),
    ...validateTrigger(s.trigger),
    ...validateThermal(s.thermal),
    ...validateCan(s.can),
    ...validateEthernet(s.ethernet),
  };
  if (!MCU_PROFILES[s.mcuProfile]) e["mcuProfile"] = "Unknown MCU profile (only 300 MHz and 400 MHz are defined).";
  if (![15, 30, 60].includes(s.acquisition.plotFps)) e["acquisition.plotFps"] = "Plot refresh must be 15, 30 or 60 FPS.";
  if (!(s.recording.maxDurationS >= 5 && s.recording.maxDurationS <= 600)) e["recording.maxDurationS"] = "Max recording duration must be 5 – 600 s.";
  if (!(s.recording.storageLimitMB >= 16 && s.recording.storageLimitMB <= 2048)) e["recording.storageLimitMB"] = "Storage limit must be 16 – 2048 MB.";
  if (![5_000, 10_000, 20_000, 50_000].includes(s.recording.waveformRateHz)) e["recording.waveformRateHz"] = "Recording waveform rate must be 5, 10, 20 or 50 kSPS.";
  if (!Number.isInteger(s.simulation.seed) || s.simulation.seed < 0) e["simulation.seed"] = "Seed must be a non-negative integer.";
  validateAuxConfig(s.aux).forEach((c, i) => (e[`aux.${i}`] = c.message));
  return e;
}
