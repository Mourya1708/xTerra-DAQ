"use client";
/**
 * Centralised LOW-FREQUENCY application state (≈4 Hz). High-rate sample
 * data never enters this store — see lib/live/*.
 */
import { create } from "zustand";
import type { DaqEvent, DeviceStatus, Diagnostics, MetricsSnapshot, ScenarioId } from "@/types/daq";
import { EVENT_HISTORY } from "@/lib/config/hardware";

export interface RecordingUiState {
  active: boolean;
  sessionId: string | null;
  name: string;
  startedWallMs: number | null;
  bytes: number;
  durationS: number;
  error: string | null;
}

interface DaqState {
  status: DeviceStatus;
  diagnostics: Diagnostics | null;
  diagnosticsWallMs: number | null;
  metrics: MetricsSnapshot | null;
  metricsWallMs: number | null;
  events: DaqEvent[];
  activeFaults: DaqEvent[];
  visualizationPaused: boolean;
  recording: RecordingUiState;
  toast: { id: number; kind: "info" | "error" | "success"; text: string } | null;

  setStatus: (s: DeviceStatus) => void;
  setDiagnostics: (d: Diagnostics) => void;
  setMetrics: (m: MetricsSnapshot) => void;
  addEvents: (e: DaqEvent[]) => void;
  ackLocal: (id: number) => void;
  setPaused: (p: boolean) => void;
  setRecording: (r: Partial<RecordingUiState>) => void;
  notify: (kind: "info" | "error" | "success", text: string) => void;
  clearEvents: () => void;
}

const initialStatus: DeviceStatus = {
  connection: "disconnected",
  acquisition: "idle",
  deviceTimeUs: 0,
  acquisitionStartUs: null,
  lastDataWallMs: null,
  safeShutdownLatched: false,
  optionalLoadsEnabled: true,
  scenario: "normal" as ScenarioId,
  scenarioElapsedS: 0,
  mcuProfile: "300MHz",
};

let toastId = 0;

export const useDaqStore = create<DaqState>()((set, get) => ({
  status: initialStatus,
  diagnostics: null,
  diagnosticsWallMs: null,
  metrics: null,
  metricsWallMs: null,
  events: [],
  activeFaults: [],
  visualizationPaused: false,
  recording: { active: false, sessionId: null, name: "", startedWallMs: null, bytes: 0, durationS: 0, error: null },
  toast: null,

  setStatus: (s) => set({ status: s }),
  setDiagnostics: (d) => set({ diagnostics: d, diagnosticsWallMs: Date.now() }),
  setMetrics: (m) => set({ metrics: m, metricsWallMs: Date.now() }),
  addEvents: (incoming) => {
    if (!incoming.length) return;
    const active = new Map(get().activeFaults.map((f) => [f.id, f]));
    const newLog: DaqEvent[] = [];
    for (const e of incoming) {
      if (e.active) {
        active.set(e.id, e);
        newLog.push(e);
      } else if (active.has(e.id)) {
        // clearing record for a previously active fault
        active.delete(e.id);
        newLog.push({ ...e, message: `Cleared: ${e.message}`, severity: "info" });
      } else {
        newLog.push(e);
      }
    }
    const events = [...newLog.reverse(), ...get().events].slice(0, EVENT_HISTORY);
    set({ events, activeFaults: [...active.values()].sort((a, b) => b.timeUs - a.timeUs) });
  },
  ackLocal: (id) =>
    set({
      activeFaults: get().activeFaults.map((f) => (f.id === id ? { ...f, acknowledged: true } : f)),
      events: get().events.map((f) => (f.id === id ? { ...f, acknowledged: true } : f)),
    }),
  setPaused: (p) => set({ visualizationPaused: p }),
  setRecording: (r) => set({ recording: { ...get().recording, ...r } }),
  notify: (kind, text) => set({ toast: { id: ++toastId, kind, text } }),
  clearEvents: () => set({ events: [] }),
}));
