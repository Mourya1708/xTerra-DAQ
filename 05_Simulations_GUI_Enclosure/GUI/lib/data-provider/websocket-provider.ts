/**
 * WebSocketDataProvider — PLACEHOLDER for the future C++ backend.
 *
 * Intentionally not implemented: the backend (C++20, libusb/WinUSB,
 * Boost.Beast) does not exist yet. This file pins down the shape so the
 * real implementation can be dropped in without UI changes. See
 * BACKEND_INTEGRATION.md for the proposed wire protocol.
 */
import type { BackendCapabilities, CanTransmitRequest, HighResWindow, ScenarioId } from "@/types/daq";
import type { CommandResult, DAQDataProvider, PeriodicTransmission, ProviderConfigUpdate, StreamMap, StreamName, Unsubscribe } from "./types";

const NOT_IMPLEMENTED: CommandResult = { ok: false, error: "WebSocketDataProvider is not implemented yet (frontend-only milestone)." };

export class WebSocketDataProvider implements DAQDataProvider {
  readonly kind = "websocket" as const;
  constructor(readonly url: string) {}

  capabilities(): BackendCapabilities {
    throw new Error("Capabilities are reported by the backend in the 'hello' message (not implemented).");
  }
  async connect() { return NOT_IMPLEMENTED; }
  async disconnect() { return NOT_IMPLEMENTED; }
  dispose() {}
  async startAcquisition() { return NOT_IMPLEMENTED; }
  async stopAcquisition() { return NOT_IMPLEMENTED; }
  async updateConfig(_u: ProviderConfigUpdate) { return NOT_IMPLEMENTED; }
  async requestHighResWindow(_n: number): Promise<HighResWindow> {
    throw new Error(NOT_IMPLEMENTED.error);
  }
  async transmitCan(_r: CanTransmitRequest) { return NOT_IMPLEMENTED; }
  async stopPeriodicCan(_id?: string) { return NOT_IMPLEMENTED; }
  listPeriodicCan(): PeriodicTransmission[] { return []; }
  async acknowledgeFault(_id: number) { return NOT_IMPLEMENTED; }
  async clearLatchedFaults() { return NOT_IMPLEMENTED; }
  async setScenario(_id: ScenarioId) { return { ok: false, error: "Scenarios exist only in the simulator." }; }
  async restoreFan() { return { ok: false, error: "Simulator-only action." }; }
  subscribe<K extends StreamName>(_s: K, _cb: (p: StreamMap[K]) => void): Unsubscribe {
    return () => {};
  }
}
