/**
 * Shared, strongly typed data model for the xTerra DAQ frontend.
 *
 * These types are the contract between the UI and any DAQDataProvider
 * implementation (MockDataProvider today, WebSocketDataProvider later).
 * All timestamps are DEVICE time in microseconds since acquisition epoch
 * (the virtual device clock) unless explicitly named otherwise.
 */

/* ------------------------------------------------------------------ */
/* Provenance — every value shown in the UI is one of these categories  */
/* ------------------------------------------------------------------ */

export type Provenance =
  | "simulated" // produced by the simulation engine
  | "design-spec" // a finalized design specification
  | "estimate" // an engineering estimate / calculation
  | "pending" // hardware validation / qualification pending
  | "measured"; // reserved for real hardware data (never produced by the mock)

/* ------------------------------------------------------------------ */
/* Device configuration & capabilities                                 */
/* ------------------------------------------------------------------ */

export type McuProfileId = "300MHz" | "400MHz";

export interface McuProfile {
  id: McuProfileId;
  frequencyHz: number;
  label: string;
  qualified: boolean;
  note: string;
}

export interface BackendCapabilities {
  providerKind: "mock" | "websocket";
  physicalSampleRateHz: number; // per V/I channel
  streamSampleRateHz: number; // rate actually delivered to the UI as waveform batches
  highResWindowRateHz: number; // rate of on-demand high-resolution windows
  maxHighResWindowSamples: number;
  thermistorChannels: number;
  thermistorRateHz: number;
  canBuses: number;
  ethernet: boolean;
  auxPins: number;
  supportsCanTransmit: boolean;
  supportsRecording: boolean;
  supportsCalibrationWrite: boolean; // false: calibration is stored locally only
}

export interface DeviceConfig {
  mcuProfile: McuProfileId;
  filter: FilterConfig;
  trigger: TriggerConfig;
  thermal: ThermalConfig;
  can: [CanBusConfig, CanBusConfig];
  ethernet: EthernetConfig;
  aux: AuxPinConfig[];
}

/* ------------------------------------------------------------------ */
/* Connection / acquisition state                                      */
/* ------------------------------------------------------------------ */

export type ConnectionState = "disconnected" | "connecting" | "connected" | "link-lost";

export type AcquisitionState =
  | "idle" // connected, not acquiring
  | "running"
  | "stopped" // explicitly stopped by the user
  | "fault-stopped"; // stopped by a protection mechanism (latched)

export interface DeviceStatus {
  connection: ConnectionState;
  acquisition: AcquisitionState;
  /** Device time of the latest status, µs. */
  deviceTimeUs: number;
  acquisitionStartUs: number | null;
  /** Wall-clock (ms) when the last data batch reached the host. */
  lastDataWallMs: number | null;
  safeShutdownLatched: boolean;
  optionalLoadsEnabled: boolean;
  scenario: ScenarioId;
  scenarioElapsedS: number;
  mcuProfile: McuProfileId;
}

/* ------------------------------------------------------------------ */
/* Waveforms (voltage / current / derived power)                       */
/* ------------------------------------------------------------------ */

export type WaveChannel = "voltage" | "current" | "power";

/**
 * A contiguous batch of synchronized V/I samples. Power is derived on the
 * host as P = V × I from the same sample index — it is never generated
 * independently.
 */
export interface WaveformBatch {
  /** Absolute index of the first sample in the stream. */
  firstSampleIndex: number;
  sampleRateHz: number;
  voltage: Float32Array; // volts
  current: Float32Array; // amperes, negative = regenerative
  /** Optional sequence number for loss detection. */
  sequence: number;
}

export interface HighResWindow {
  sampleRateHz: number;
  startTimeUs: number;
  voltage: Float32Array;
  current: Float32Array;
  note: string;
}

/* ------------------------------------------------------------------ */
/* Thermal                                                            */
/* ------------------------------------------------------------------ */

export type SensorGroup = "battery" | "motor" | "motor-driver" | "connector" | "compute" | "other";

export type SensorHealth = "ok" | "warning" | "critical" | "open" | "short" | "uncalibrated";

export interface ThermistorMeta {
  index: number; // 0..24
  id: string; // T01..T25
  name: string;
  group: SensorGroup;
}

export interface ThermalConfig {
  warningC: number;
  criticalC: number;
  rateWarningCPerS: number;
  sensors: ThermistorMeta[];
}

/** One 10 ms scan of all channels. */
export interface ThermistorScan {
  timeUs: number;
  /** Measured resistance per channel, Ω (Infinity = open, ~0 = short). */
  resistanceOhm: Float32Array;
}

export interface ThermalBatch {
  scans: ThermistorScan[];
  scanRateHz: number;
}

/* ------------------------------------------------------------------ */
/* Calibration                                                         */
/* ------------------------------------------------------------------ */

export interface CalibrationPoint {
  temperatureC: number;
  resistanceOhm: number;
}

export interface CalibrationRecord {
  sensorIndex: number;
  sensorId: string;
  beta: number;
  r25Ohm: number;
  point1: CalibrationPoint;
  point2: CalibrationPoint;
  calibratedAtIso: string;
  validUntilIso: string;
  source: "default" | "two-point";
  storage: "browser-local"; // never written to device EEPROM/NOR in this demo
}

/* ------------------------------------------------------------------ */
/* CAN FD                                                              */
/* ------------------------------------------------------------------ */

export type CanBusId = 1 | 2;
export type CanBusMode = "passive" | "active";
export type CanErrorState = "error-active" | "error-passive" | "bus-off";

export interface CanBusConfig {
  bus: CanBusId;
  mode: CanBusMode;
  arbitrationBitrate: number;
  dataBitrate: number;
  terminationEnabled: boolean;
}

export interface CanFrame {
  seq: number;
  timeUs: number;
  bus: CanBusId;
  id: number;
  extended: boolean;
  fd: boolean;
  brs: boolean;
  esi: boolean;
  dlc: number;
  data: Uint8Array;
  direction: "rx" | "tx";
  error: null | "crc" | "form" | "stuff" | "ack";
  /** Estimated on-wire duration, µs. */
  durationUs: number;
}

export interface CanBusStats {
  bus: CanBusId;
  rxCount: number;
  txCount: number;
  errorFrames: number;
  tec: number;
  rec: number;
  errorState: CanErrorState;
  utilization: number; // 0..1
  frameRate: number; // frames/s
  mode: CanBusMode;
}

export interface CanTransmitRequest {
  bus: CanBusId;
  id: number;
  extended: boolean;
  fd: boolean;
  brs: boolean;
  data: Uint8Array;
  periodMs?: number; // periodic transmission if set
}

export interface CanNodeHealth {
  bus: CanBusId;
  name: string;
  requestId: number;
  replyId: number;
  lastReplyUs: number | null;
  latencyUsAvg: number;
  latencyUsMax: number;
  timeouts: number;
  status: "ok" | "late" | "timeout";
}

/* ------------------------------------------------------------------ */
/* Ethernet                                                            */
/* ------------------------------------------------------------------ */

export interface EthernetConfig {
  enabled: boolean;
  captureLength: number; // bytes, default 128
  promiscuous: boolean;
}

export interface EthernetPacket {
  seq: number;
  timeUs: number;
  srcMac: string;
  dstMac: string;
  etherType: number;
  protocol: string; // derived label (ARP, IPv4/UDP, ...)
  wireLength: number;
  capturedLength: number;
  truncated: boolean;
  data: Uint8Array; // captured bytes only
  info: string;
  fcsError: boolean;
}

export interface EthernetStats {
  link: boolean;
  speedMbps: 10 | 100 | 0;
  fullDuplex: boolean;
  rxPackets: number;
  txPackets: number;
  rxBytes: number;
  fcsErrors: number;
  droppedCaptures: number;
  rxRateBps: number;
  packetRate: number;
  protocolCounts: Record<string, number>;
}

/* ------------------------------------------------------------------ */
/* AUX GPIO                                                            */
/* ------------------------------------------------------------------ */

export type AuxMode =
  | "disabled"
  | "digital-in"
  | "digital-out"
  | "pwm"
  | "ppm"
  | "uart"
  | "spi"
  | "i2c"
  | "encoder"
  | "interrupt"
  | "enable";

export interface AuxPinConfig {
  aux: number; // 1..8
  mode: AuxMode;
  label: string;
  /** Mode-specific parameters (frequency, duty, baud, ...). */
  pwmFreqHz: number;
  pwmDuty: number; // 0..1
  outputLevel: 0 | 1;
  uartBaud: number;
}

export interface AuxEdgeBatch {
  /** Per-AUX list of transitions: [timeUs, level] pairs. */
  edges: { aux: number; timeUs: Float64Array; level: Uint8Array }[];
  annotations: AuxAnnotation[];
  windowEndUs: number;
}

export interface AuxAnnotation {
  aux: number;
  startUs: number;
  endUs: number;
  text: string;
  kind: "uart" | "spi" | "i2c" | "ppm";
}

/* ------------------------------------------------------------------ */
/* Diagnostics                                                         */
/* ------------------------------------------------------------------ */

export interface PipelineStage {
  id: "adc" | "dma" | "sram" | "psram" | "usb" | "host";
  label: string;
  rateBps: number;
  occupancy: number | null; // 0..1 if the stage has a buffer
  capacityBytes: number | null;
  status: "ok" | "warning" | "fault" | "idle";
}

export interface Diagnostics {
  timeUs: number;
  mcuClockHz: number;
  cpuUtilization: number; // 0..1
  usbConnected: boolean;
  usbThroughputBps: number;
  usbCurrentAdvertisementMa: number;
  usbInputCurrentA: number; // estimated
  powerGood: boolean;
  efuseOk: boolean;
  adcStatus: "running" | "stopped" | "fault";
  dmaOverruns: number;
  crcErrors: number;
  sequenceGaps: number;
  lostSamples: number;
  sramOccupancy: number;
  psramOccupancy: number;
  hostQueueOccupancy: number;
  fanRpm: number;
  fanCommanded: boolean;
  internalTempC: number;
  pipeline: PipelineStage[];
  aggregateProducedBps: number;
}

/* ------------------------------------------------------------------ */
/* Events / faults                                                     */
/* ------------------------------------------------------------------ */

export type Severity = "info" | "warning" | "critical";

export type FaultCode =
  | "OVERCURRENT_TRANSIENT"
  | "VOLTAGE_SAG"
  | "THERMAL_WARNING"
  | "THERMAL_CRITICAL"
  | "THERMISTOR_OPEN"
  | "THERMISTOR_SHORT"
  | "CAN_NODE_TIMEOUT"
  | "CAN_HIGH_LOAD"
  | "CAN_BUS_OFF"
  | "ETH_BURST"
  | "HOST_STALL"
  | "PSRAM_HIGH"
  | "DATA_LOSS"
  | "USB_LINK_LOST"
  | "FAN_FAULT"
  | "INTERNAL_TEMP_WARNING"
  | "INTERNAL_TEMP_CRITICAL"
  | "SAFE_SHUTDOWN"
  | "ACQ_STARTED"
  | "ACQ_STOPPED"
  | "SCENARIO"
  | "RECORDING"
  | "CONFIG"
  | "CALIBRATION";

export interface DaqEvent {
  id: number;
  timeUs: number;
  wallIso: string;
  severity: Severity;
  code: FaultCode;
  source: string;
  message: string;
  /** Faults stay active until cleared; info events are not "active". */
  active: boolean;
  acknowledged: boolean;
  latched: boolean;
}

/* ------------------------------------------------------------------ */
/* Trigger & filter                                                    */
/* ------------------------------------------------------------------ */

export type TriggerEdge = "rising" | "falling" | "either";
export type TriggerMode = "auto" | "normal" | "single";

export interface TriggerConfig {
  source: WaveChannel;
  threshold: number;
  edge: TriggerEdge;
  captureDurationMs: number;
  preTriggerFraction: number; // 0..1
  hysteresis: number;
  mode: TriggerMode;
}

export type FilterType = "butterworth-lpf";

export interface FilterConfig {
  enabled: boolean;
  type: FilterType;
  cutoffHz: number;
  order: number;
  zeroPhase: boolean;
}

/* ------------------------------------------------------------------ */
/* Recording                                                           */
/* ------------------------------------------------------------------ */

export interface RecordingChannels {
  voltageCurrent: boolean;
  thermal: boolean;
  can: boolean;
  events: boolean;
}

export interface RecordingSession {
  id: string;
  name: string;
  createdIso: string;
  startTimeUs: number;
  endTimeUs: number;
  durationS: number;
  channels: RecordingChannels;
  waveformRateHz: number;
  thermalRateHz: number;
  chunkCount: number;
  bytes: number;
  scenario: ScenarioId;
  eventCount: number;
  canFrameCount: number;
  notes: string;
}

export interface RecordingChunk {
  sessionId: string;
  index: number;
  startTimeUs: number;
  voltage: Float32Array | null;
  current: Float32Array | null;
  /** Thermal temperatures [scan][25], flattened. */
  temps: Float32Array | null;
  thermalScans: number;
  canFrames: CanFrame[];
  events: DaqEvent[];
}

/* ------------------------------------------------------------------ */
/* Scenarios                                                           */
/* ------------------------------------------------------------------ */

export type ScenarioId =
  | "normal"
  | "motor-startup"
  | "high-current-transient"
  | "voltage-sag"
  | "thermistor-overheat"
  | "can-node-timeout"
  | "can-high-load"
  | "ethernet-burst"
  | "host-stall"
  | "usb-interruption"
  | "fan-failure"
  | "thermistor-calibration";

export interface ScenarioInfo {
  id: ScenarioId;
  label: string;
  description: string;
  affects: string[];
}

/* ------------------------------------------------------------------ */
/* Low-rate metrics snapshot (published ~4 Hz)                         */
/* ------------------------------------------------------------------ */

export interface MetricsSnapshot {
  timeUs: number;
  voltageV: number;
  currentA: number;
  powerW: number;
  avgPowerW: number;
  peakCurrentA: number;
  minVoltageV: number;
  energyWh: number;
  maxTempC: number;
  maxTempSensor: number;
  usbThroughputBps: number;
  cpuUtilization: number;
  psramOccupancy: number;
  fanRpm: number;
  can: [CanBusStats, CanBusStats];
  ethernet: EthernetStats;
  nodes: CanNodeHealth[];
  calibrationReference: { active: boolean; bathTempC: number } | null;
}
