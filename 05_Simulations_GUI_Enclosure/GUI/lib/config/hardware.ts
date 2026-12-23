/**
 * Authoritative hardware configuration for the xTerra DAQ.
 *
 * SINGLE SOURCE OF TRUTH — every page reads hardware figures from here.
 * Each entry carries a provenance tag so the UI can distinguish finalized
 * design specifications from estimates and items pending qualification.
 */
import type { McuProfile, Provenance } from "@/types/daq";

export const HW = {
  mcu: { part: "STM32H7R3Z8T6", package: "LQFP144" },
  adc: { part: "AD4630-20", channels: 2, resolutionBits: 20, transmittedBits: 24 },
  vi: {
    physicalSampleRateHz: 2_000_000,
    voltageRangeV: 100,
    currentRangeA: 200, // target, qualification pending
  },
  thermal: {
    channels: 25,
    rateHz: 100,
    scanPeriodMs: 10,
    readingsPerSecond: 2500,
    minC: -20,
    maxC: 200,
    nominalBeta: 3950,
    nominalR25: 10_000,
  },
  can: { buses: 2, arbitrationBitrate: 1_000_000, maxDataBitrate: 8_000_000, transceiver: "TCAN1044AVDRQ1" },
  ethernet: { phy: "LAN8742Ai", speeds: [10, 100] as const, defaultCaptureLength: 128 },
  aux: { pins: 8, logicLevelV: 3.3 },
  memory: { norFlashBytes: 32 * 1024 * 1024, psramBytes: 32 * 1024 * 1024, internalSramBufferBytes: 256 * 1024 },
  usb: {
    standard: "USB 2.0 High-Speed",
    isolator: "ADuM4166",
    signalingRateBps: 480_000_000,
    applicationThroughputTargetBps: 35_000_000, // bytes/s target (35 MB/s)
    maxInputCurrentA: 2,
  },
  aggregateDataRateBps: 12_800_000, // ≈12.8 MB/s estimate
  fan: { part: "Noctua NF-A4x10 5V", wires: 3, tachPin: "PC7", nominalRpm: 4500 },
  cpu: { utilizationTarget: 0.5 },
  filter: { defaultCutoffHz: 200_000, maxCutoffHz: 500_000, location: "laptop-side" },
} as const;

export const MCU_PROFILES: Record<McuProfile["id"], McuProfile> = {
  "300MHz": {
    id: "300MHz",
    frequencyHz: 300_000_000,
    label: "300 MHz (default)",
    qualified: true,
    note: "Default operating profile.",
  },
  "400MHz": {
    id: "400MHz",
    frequencyHz: 400_000_000,
    label: "400 MHz (optional)",
    qualified: false,
    note: "Optional profile — qualification pending.",
  },
};

/** Rates that the frontend keeps strictly separate. */
export const RATES = {
  /** Physical ADC sample rate per V/I channel (design spec). */
  physicalHz: HW.vi.physicalSampleRateHz,
  /** Rate of the continuous simulated waveform stream delivered to the UI. */
  simStreamHz: 200_000,
  /** Rate of on-demand high-resolution windows (equal to physical rate). */
  highResHz: HW.vi.physicalSampleRateHz,
  /** Simulation engine tick period. */
  engineTickMs: 20,
  /** Target plot refresh rate. */
  plotFps: 30,
  /** Dashboard metric refresh rate. */
  metricsHz: 4,
} as const;

/** Ring buffer sizing for the live stream (power of two). */
export const STREAM_BUFFER_SAMPLES = 1 << 19; // 524 288 samples ≈ 2.62 s at 200 kSPS
export const THERMAL_HISTORY_SCANS = 100 * 120; // 120 s at 100 Hz
export const CAN_HISTORY_FRAMES = 20_000; // per bus
export const ETH_HISTORY_PACKETS = 10_000;
export const EVENT_HISTORY = 500;

export interface SpecRow {
  parameter: string;
  value: string;
  provenance: Provenance;
}

export const SPEC_TABLE: SpecRow[] = [
  { parameter: "MCU", value: `${HW.mcu.part} (${HW.mcu.package})`, provenance: "design-spec" },
  { parameter: "CPU frequency", value: "300 MHz default · 400 MHz optional", provenance: "design-spec" },
  { parameter: "400 MHz profile", value: "Qualification pending", provenance: "pending" },
  { parameter: "Sustained CPU utilization target", value: "< 50 %", provenance: "design-spec" },
  { parameter: "External ADC", value: `${HW.adc.part}, 2 simultaneous ch, 20-bit`, provenance: "design-spec" },
  { parameter: "V / I sampling", value: "2 MSPS per channel, 24-bit transmitted width", provenance: "design-spec" },
  { parameter: "Voltage range", value: "Up to 100 V", provenance: "design-spec" },
  { parameter: "Current range", value: "Up to 200 A target", provenance: "pending" },
  { parameter: "Thermistors", value: "25 ch · 100 Hz · 10 ms scan · 2 500 readings/s", provenance: "design-spec" },
  { parameter: "Temperature range", value: "−20 °C to 200 °C", provenance: "design-spec" },
  { parameter: "Thermistor calibration", value: "Individual two-point Beta / R25", provenance: "design-spec" },
  { parameter: "CAN FD", value: `2 buses · ${HW.can.transceiver} · data ≤ 8 Mbps`, provenance: "design-spec" },
  { parameter: "CAN arbitration rate", value: "1 Mbps", provenance: "pending" },
  { parameter: "Ethernet", value: `Optional 10/100BASE-TX · ${HW.ethernet.phy}`, provenance: "design-spec" },
  { parameter: "AUX GPIO", value: "8 programmable pins · 3.3 V", provenance: "design-spec" },
  { parameter: "External memory", value: "32 MB NOR flash · 32 MB PSRAM", provenance: "design-spec" },
  { parameter: "USB", value: "USB 2.0 HS (480 Mbps) · ADuM4166 isolated", provenance: "design-spec" },
  { parameter: "USB application throughput", value: "35 MB/s target", provenance: "estimate" },
  { parameter: "Aggregate data rate", value: "≈ 12.8 MB/s", provenance: "estimate" },
  { parameter: "Power", value: "USB only · ≤ 2 A input", provenance: "design-spec" },
  { parameter: "Cooling", value: "Noctua NF-A4x10 5V, 3-wire, tach on PC7", provenance: "design-spec" },
  { parameter: "Digital LPF", value: "Laptop-side · 200 kHz default · 500 kHz max", provenance: "design-spec" },
];

/**
 * Bytes per second produced by the device for the host link, used by the
 * pipeline model. Breakdown is an engineering estimate.
 */
export function estimateProducedRate(opts: {
  viActive: boolean;
  canFramesPerS: number;
  ethBytesPerS: number;
  auxBytesPerS: number;
}): { viBps: number; thermalBps: number; canBps: number; ethBps: number; auxBps: number; framingBps: number; total: number } {
  const viBps = opts.viActive ? HW.vi.physicalSampleRateHz * 2 * (HW.adc.transmittedBits / 8) : 0; // 12 MB/s
  const thermalBps = opts.viActive ? HW.thermal.readingsPerSecond * 3 : 0;
  const canBps = opts.canFramesPerS * (16 + 64) * 0.5; // header + avg payload (estimate)
  const ethBps = opts.ethBytesPerS;
  const auxBps = opts.auxBytesPerS;
  const subtotal = viBps + thermalBps + canBps + ethBps + auxBps;
  const framingBps = subtotal * 0.04; // packet headers, sequence numbers, CRC (estimate)
  return { viBps, thermalBps, canBps, ethBps, auxBps, framingBps, total: subtotal + framingBps };
}
