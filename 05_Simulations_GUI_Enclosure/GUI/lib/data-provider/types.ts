/**
 * DAQDataProvider — the ONLY boundary between UI and data source.
 *
 * MockDataProvider implements it with the in-browser simulation engine.
 * A future WebSocketDataProvider will implement it against the C++ backend
 * (see BACKEND_INTEGRATION.md). UI code must never import a concrete
 * provider directly except through `getDataProvider()`.
 */
import type {
  AuxEdgeBatch,
  AuxPinConfig,
  BackendCapabilities,
  CanBusConfig,
  CanFrame,
  CanTransmitRequest,
  DaqEvent,
  DeviceStatus,
  Diagnostics,
  EthernetConfig,
  EthernetPacket,
  HighResWindow,
  McuProfileId,
  ScenarioId,
  SensorGroup,
  ThermalBatch,
  WaveformBatch,
} from "@/types/daq";
import type { BusStatsSnapshot } from "@/lib/simulation/engine";

export type { BusStatsSnapshot };

export interface StreamMap {
  status: DeviceStatus;
  waveform: WaveformBatch;
  thermal: ThermalBatch;
  can: CanFrame[];
  ethernet: EthernetPacket[];
  aux: AuxEdgeBatch;
  diagnostics: Diagnostics;
  events: DaqEvent[];
  busStats: BusStatsSnapshot;
}

export type StreamName = keyof StreamMap;
export type Unsubscribe = () => void;

export interface CommandResult {
  ok: boolean;
  error?: string;
}

export interface ProviderConfigUpdate {
  mcuProfile?: McuProfileId;
  can?: [CanBusConfig, CanBusConfig];
  ethernet?: EthernetConfig;
  aux?: AuxPinConfig[];
  sensorGroups?: SensorGroup[];
}

export interface PeriodicTransmission {
  id: string;
  request: CanTransmitRequest;
}

export interface DAQDataProvider {
  readonly kind: "mock" | "websocket";
  capabilities(): BackendCapabilities;

  /* lifecycle */
  connect(): Promise<CommandResult>;
  disconnect(): Promise<CommandResult>;
  dispose(): void;

  /* acquisition */
  startAcquisition(): Promise<CommandResult>;
  stopAcquisition(): Promise<CommandResult>;

  /* configuration */
  updateConfig(update: ProviderConfigUpdate): Promise<CommandResult>;

  /* on-demand data */
  requestHighResWindow(samples: number): Promise<HighResWindow>;

  /* CAN (simulated transmission only) */
  transmitCan(req: CanTransmitRequest): Promise<CommandResult & { periodicId?: string }>;
  stopPeriodicCan(id?: string): Promise<CommandResult>;
  listPeriodicCan(): PeriodicTransmission[];

  /* faults */
  acknowledgeFault(eventId: number): Promise<CommandResult>;
  clearLatchedFaults(): Promise<CommandResult>;

  /* simulation-only controls (no-ops / errors on a real backend) */
  setScenario(id: ScenarioId): Promise<CommandResult>;
  restoreFan(): Promise<CommandResult>;

  /* streams */
  subscribe<K extends StreamName>(stream: K, cb: (payload: StreamMap[K]) => void): Unsubscribe;
}
